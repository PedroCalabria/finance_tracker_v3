import { and, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { addMonths, defaultInvoiceDates, invoiceChargeMonth, invoiceMonthForPurchase, type InvoiceDates, type ISODate, type Month } from '@ff/shared';
import type { Tx } from '../db/client';
import { accounts, invoicePayments, invoices, items, occurrences } from '../db/schema';
import type { Clock } from './clock';

/** Núcleo das faturas, sem dependências de outros módulos de domínio (ADR-0005). */

type AccountRow = typeof accounts.$inferSelect;
type InvoiceRec = typeof invoices.$inferSelect;

/** Datas ajustadas manualmente do cartão, para calcular em qual fatura cai uma compra. */
async function overridesFor(tx: Tx, accountId: string, from: Month): Promise<Map<Month, InvoiceDates>> {
  const rows = await tx.query.invoices.findMany({
    where: and(eq(invoices.accountId, accountId), gte(invoices.referenceMonth, from)),
    columns: { referenceMonth: true, closingDate: true, dueDate: true },
  });
  return new Map(rows.map((r) => [r.referenceMonth, { closingDate: r.closingDate, dueDate: r.dueDate }]));
}

export async function invoiceMonthFor(tx: Tx, account: AccountRow, purchaseDate: ISODate): Promise<Month> {
  const overrides = await overridesFor(tx, account.id, purchaseDate.slice(0, 7));
  return invoiceMonthForPurchase(purchaseDate, account.closingDay!, account.dueDay!, overrides);
}

/**
 * Mês do gasto das faturas de um cartão (`invoiceChargeMonth`, com as datas ajustadas).
 * Todo item no crédito que não é de sistema tem o mês do gasto da sua fatura (ADR-0005).
 */
export async function chargeMonthResolver(tx: Tx, account: AccountRow, from: Month): Promise<(referenceMonth: Month) => Month> {
  const overrides = await overridesFor(tx, account.id, addMonths(from, -1));
  return (referenceMonth) => invoiceChargeMonth(referenceMonth, account.closingDay!, account.dueDay!, overrides);
}

/**
 * Recalcula o mês do gasto destas faturas e dos itens delas, inclusive "Ajuste" e "Saldo restante"
 * (depois de mover item ou ajustar datas). A fatura aparece e conta no mês do gasto (ADR-0005).
 */
export async function syncChargeMonths(tx: Tx, account: AccountRow, referenceMonths: Month[]): Promise<void> {
  if (!referenceMonths.length) return;
  const charge = await chargeMonthResolver(tx, account, referenceMonths.reduce((a, b) => (a < b ? a : b)));
  for (const month of referenceMonths) {
    const inv = await tx.query.invoices.findFirst({ where: and(eq(invoices.accountId, account.id), eq(invoices.referenceMonth, month)), columns: { id: true, chargeMonth: true } });
    if (!inv) continue;
    if (inv.chargeMonth !== charge(month)) await tx.update(invoices).set({ chargeMonth: charge(month) }).where(eq(invoices.id, inv.id));
    await tx
      .update(occurrences)
      .set({ chargeMonth: charge(month), version: sql`${occurrences.version} + 1` })
      .where(and(eq(occurrences.invoiceId, inv.id), sql`${occurrences.chargeMonth} <> ${charge(month)}`));
  }
}

/** Busca ou cria (idempotente) a fatura de um cartão num mês. */
export async function ensureInvoice(tx: Tx, account: AccountRow, month: Month): Promise<InvoiceRec> {
  const where = and(eq(invoices.accountId, account.id), eq(invoices.referenceMonth, month));
  const existing = await tx.query.invoices.findFirst({ where });
  if (existing) return existing;
  const d = defaultInvoiceDates(month, account.closingDay!, account.dueDay!);
  // Mês do gasto: pelo fechamento da fatura anterior (ajustado, se houver) e o desta (padrão).
  const chargeMonth = (await chargeMonthResolver(tx, account, month))(month);
  await tx
    .insert(invoices)
    .values({ walletId: account.walletId, accountId: account.id, referenceMonth: month, closingDate: d.closingDate, dueDate: d.dueDate, chargeMonth })
    .onConflictDoNothing();
  return (await tx.query.invoices.findFirst({ where }))!;
}

/** Soma dos itens de uma fatura (ocorrências não canceladas, ajuste incluído). */
export async function itemsSum(tx: Tx, invoiceId: string): Promise<{ cents: number; count: number }> {
  const [r] = await tx
    .select({ cents: sql<number>`coalesce(sum(${occurrences.expectedCents}), 0)::int`, count: sql<number>`count(*)::int` })
    .from(occurrences)
    .innerJoin(items, eq(items.id, occurrences.itemId))
    .where(and(eq(occurrences.invoiceId, invoiceId), ne(occurrences.status, 'canceled'), isNull(items.deletedAt)));
  return { cents: r?.cents ?? 0, count: r?.count ?? 0 };
}

/** Item de sistema único, no crédito, preso a uma fatura (ajuste ou saldo transferido). */
export async function createSystemItem(
  tx: Tx,
  inv: InvoiceRec,
  kind: 'invoice_adjustment' | 'invoice_carryover',
  description: string,
  cents: number,
  sourceInvoiceId: string,
  userId: string | null,
): Promise<void> {
  const [it] = await tx
    .insert(items)
    .values({
      walletId: inv.walletId,
      type: 'expense',
      form: 'single',
      description,
      method: 'credit',
      accountId: inv.accountId,
      amountCents: cents,
      entryDate: inv.closingDate,
      startMonth: inv.referenceMonth,
      systemKind: kind,
      sourceInvoiceId,
      createdBy: userId,
    })
    .returning();
  await tx.insert(occurrences).values({
    walletId: inv.walletId,
    itemId: it!.id,
    competenceMonth: inv.referenceMonth,
    // Mês do gasto = o da fatura (o das compras dela): o ajuste (juros, tarifas) conta junto com as
    // compras; o saldo transferido não é gasto novo e fica fora do consumo pelo `system_kind` (ADR-0005).
    chargeMonth: inv.chargeMonth,
    expectedCents: cents,
    dueDate: inv.dueDate,
    invoiceId: inv.id,
  });
}

/** O "Ajuste da fatura" vivo (item e ocorrência), se houver. */
async function adjustmentOf(tx: Tx, invoiceId: string) {
  const item = await tx.query.items.findFirst({
    where: and(eq(items.sourceInvoiceId, invoiceId), eq(items.systemKind, 'invoice_adjustment'), isNull(items.deletedAt)),
  });
  const occ = item ? await tx.query.occurrences.findFirst({ where: eq(occurrences.itemId, item.id) }) : undefined;
  return item ? { item, occ } : null;
}

/** Soma dos itens da fatura sem o ajuste. */
async function sumWithoutAdjustment(tx: Tx, invoiceId: string): Promise<number> {
  const adj = await adjustmentOf(tx, invoiceId);
  const adjCents = adj?.occ && adj.occ.status !== 'canceled' ? adj.occ.expectedCents : 0;
  return (await itemsSum(tx, invoiceId)).cents - adjCents;
}

/**
 * Ajuste = valor real − soma dos itens que não são o ajuste. Um por fatura: atualizado no
 * lugar quando muda, removido quando a diferença zera, criado quando aparece.
 */
export async function syncAdjustment(tx: Tx, inv: InvoiceRec, realAmountCents: number, userId: string | null): Promise<void> {
  const adj = await adjustmentOf(tx, inv.id);
  const diff = realAmountCents - (await sumWithoutAdjustment(tx, inv.id));
  if (adj?.occ) {
    if (diff === 0) {
      await tx.delete(items).where(eq(items.id, adj.item.id));
    } else if (diff !== adj.occ.expectedCents) {
      await tx.update(items).set({ amountCents: diff, version: sql`${items.version} + 1` }).where(eq(items.id, adj.item.id));
      await tx.update(occurrences).set({ expectedCents: diff, version: sql`${occurrences.version} + 1` }).where(eq(occurrences.id, adj.occ.id));
    }
    return;
  }
  if (adj) await tx.delete(items).where(eq(items.id, adj.item.id));
  if (diff !== 0) await createSystemItem(tx, inv, 'invoice_adjustment', 'Ajuste da fatura', diff, inv.id, userId);
}

/** Faturas (distintas) das ocorrências de um item. */
export async function invoiceIdsOf(tx: Tx, itemId: string): Promise<string[]> {
  const rows = await tx.query.occurrences.findMany({ where: eq(occurrences.itemId, itemId), columns: { invoiceId: true } });
  return [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
}

export interface ReconcileContext {
  /** Necessário só com `autoPayFor` (mês atual). */
  clock?: Clock;
  userId: string | null;
  /**
   * Cadastro ou edição deste lançamento: fatura de mês anterior ao atual, aberta, sem
   * pagamento e só com itens dele é paga automaticamente (`faturas-passadas-pagas`).
   */
  autoPayFor?: string;
  /** Importação: fatura passada que estava paga automaticamente volta a ser, tenha os itens que tiver. */
  autoPayAny?: boolean;
}

/**
 * Deixa consistentes as faturas tocadas por uma escrita em ocorrências (ADR-0005):
 * - paga automaticamente: o pagamento acompanha a soma (sem itens, é removido e a fatura reabre);
 * - paga ou encerrada à mão: o "Ajuste da fatura" é recalculado contra o valor real;
 * - aberta e candidata (`autoPayFor`): paga automaticamente.
 * Idempotente; em sequência (dentro de uma transação a conexão é uma só).
 */
export async function reconcileInvoices(tx: Tx, invoiceIds: Iterable<string>, ctx: ReconcileContext): Promise<void> {
  for (const id of new Set(invoiceIds)) {
    const inv = await tx.query.invoices.findFirst({ where: eq(invoices.id, id) });
    if (!inv) continue;
    const pays = await tx.query.invoicePayments.findMany({ where: eq(invoicePayments.invoiceId, inv.id) });
    if (pays.length === 1 && pays[0]!.automatic) {
      await refreshAutomaticPayment(tx, inv, pays[0]!.id, ctx.userId);
    } else if (inv.status !== 'open') {
      if (inv.realAmountCents != null) await syncAdjustment(tx, inv, inv.realAmountCents, ctx.userId);
    } else if (
      (ctx.autoPayFor || ctx.autoPayAny) &&
      ctx.clock &&
      pays.length === 0 &&
      inv.referenceMonth < ctx.clock.currentMonth &&
      (ctx.autoPayAny ? (await liveItemIds(tx, inv.id)).length > 0 : await onlyItemsOf(tx, inv.id, ctx.autoPayFor!))
    ) {
      await createAutomaticPayment(tx, inv, ctx.userId);
    }
  }
}

/** Itens vivos da fatura: ocorrências não canceladas, de lançamentos não excluídos, sem o ajuste. */
async function liveItemIds(tx: Tx, invoiceId: string): Promise<string[]> {
  const rows = await tx
    .select({ itemId: occurrences.itemId })
    .from(occurrences)
    .innerJoin(items, eq(items.id, occurrences.itemId))
    .where(
      and(
        eq(occurrences.invoiceId, invoiceId),
        ne(occurrences.status, 'canceled'),
        isNull(items.deletedAt),
        sql`${items.systemKind} is distinct from 'invoice_adjustment'`,
      ),
    );
  return rows.map((r) => r.itemId);
}

async function onlyItemsOf(tx: Tx, invoiceId: string, itemId: string): Promise<boolean> {
  const ids = await liveItemIds(tx, invoiceId);
  return ids.length > 0 && ids.every((x) => x === itemId);
}

/** Valor real do pagamento automático: o gravado (importado), se houver; senão, a soma dos itens. */
async function automaticReal(tx: Tx, inv: InvoiceRec): Promise<number> {
  return inv.realAmountCents ?? (await sumWithoutAdjustment(tx, inv.id));
}

async function createAutomaticPayment(tx: Tx, inv: InvoiceRec, userId: string | null): Promise<void> {
  const real = await automaticReal(tx, inv);
  await syncAdjustment(tx, inv, real, userId);
  // O valor real só é gravado na fatura quando veio de fora (importação ou pagamento manual).
  await tx.insert(invoicePayments).values({ walletId: inv.walletId, invoiceId: inv.id, paidAt: inv.dueDate, amountCents: real, paidBy: userId, automatic: true });
  await tx.update(invoices).set({ status: 'paid', version: sql`${invoices.version} + 1` }).where(eq(invoices.id, inv.id));
}

async function refreshAutomaticPayment(tx: Tx, inv: InvoiceRec, paymentId: string, userId: string | null): Promise<void> {
  if ((await liveItemIds(tx, inv.id)).length === 0) {
    await removeAutomaticPayment(tx, inv);
    return;
  }
  const real = await automaticReal(tx, inv);
  await syncAdjustment(tx, inv, real, userId);
  await tx.update(invoicePayments).set({ amountCents: real, paidAt: inv.dueDate }).where(eq(invoicePayments.id, paymentId));
  if (inv.status !== 'paid') await tx.update(invoices).set({ status: 'paid', version: sql`${invoices.version} + 1` }).where(eq(invoices.id, inv.id));
}

/** Tira o pagamento automático e o ajuste: a fatura volta a ficar aberta (importação, fatura vazia). */
export async function removeAutomaticPayment(tx: Tx, inv: InvoiceRec): Promise<void> {
  await tx.delete(invoicePayments).where(and(eq(invoicePayments.invoiceId, inv.id), eq(invoicePayments.automatic, true)));
  await tx.delete(items).where(and(eq(items.sourceInvoiceId, inv.id), eq(items.systemKind, 'invoice_adjustment')));
  await tx.update(invoices).set({ status: 'open', version: sql`${invoices.version} + 1` }).where(eq(invoices.id, inv.id));
}

/** A fatura tem só o pagamento automático? */
export async function isAutomaticallyPaid(tx: Tx, invoiceId: string): Promise<boolean> {
  const pays = await tx.query.invoicePayments.findMany({ where: eq(invoicePayments.invoiceId, invoiceId), columns: { automatic: true } });
  return pays.length === 1 && pays[0]!.automatic;
}
