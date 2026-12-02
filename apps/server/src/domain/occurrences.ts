import { and, eq, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  compareDates,
  dateInMonth,
  type ISODate,
  remainingCents,
  statusFromPayments,
  type DisplayStatus,
  type ItemType,
  type Month,
  type OccurrenceRow,
  type OccurrenceUpdateInput,
} from '@ff/shared';
import type { DB, Tx } from '../db/client';
import { accounts, attachments, categories, invoices, items, occurrences, payments, people } from '../db/schema';
import { AppError, badRequest, conflict, notFound } from '../http/errors';
import type { Clock } from './clock';
import { reconcileInvoices } from './invoice-core';
import { ensureMaterialized, invoiceOverrides, materializeProjection, projectionId, projectionsFor, ruleMonthOf, type ProjectedSlot } from './projections';

/**
 * Ocorrências = as linhas da tabela (ADR-0004). Esta camada monta a linha
 * completa (item, categoria, responsável, conta, fatura, pagamentos e comprovantes) e o
 * status exibido, que inclui o "Atrasado" calculado.
 */

type OccRec = typeof occurrences.$inferSelect;
type ItemRec = typeof items.$inferSelect;
type InvoiceRec = typeof invoices.$inferSelect;

export interface OccurrenceFilters {
  month: Month;
  type: ItemType;
  recurring?: boolean;
  onlyOpen?: boolean;
  categoryId?: string;
  accountId?: string;
}

function installmentLabel(item: ItemRec, occ: { installmentNumber: number | null }): string {
  if (item.form === 'recurring') return 'Recorrente';
  if (item.form === 'installment' && occ.installmentNumber) return `${occ.installmentNumber}/${item.installments}`;
  return 'Única';
}

/**
 * Data da transação (ADR-0004): no crédito, a da compra (igual em todas as parcelas, como na fatura do
 * cartão) e, na recorrente, o dia da cobrança no mês da regra; fora dele, a "Data" do cadastro na
 * única e a data p/ pagamento daquele mês na parcelada e na recorrente. Itens de sistema: nula.
 */
export function purchaseDateOf(item: ItemRec, occ: { dueDate: ISODate | null }, ruleMonth: Month): ISODate | null {
  if (item.systemKind) return null;
  if (item.method === 'credit') return item.form === 'recurring' ? dateInMonth(ruleMonth, Number(item.entryDate.slice(8, 10))) : item.entryDate;
  return item.form === 'single' ? item.entryDate : occ.dueDate;
}

function displayStatus(occ: Pick<OccRec, 'status' | 'competenceMonth'>, invoice: InvoiceRec | null, clock: Clock): { status: DisplayStatus; late: boolean } {
  if (occ.status === 'canceled') return { status: 'canceled', late: false };
  if (invoice) {
    if (invoice.status === 'paid') return { status: 'invoice_paid', late: false };
    if (invoice.status === 'carried') return { status: 'invoice_carried', late: false };
    const late = compareDates(invoice.dueDate, clock.today) < 0;
    return { status: late ? 'invoice_late' : 'invoice_open', late };
  }
  if (occ.status === 'paid') return { status: 'paid', late: false };
  const late = occ.competenceMonth < clock.currentMonth;
  return { status: late ? 'late' : occ.status, late };
}

/** Monta as linhas completas a partir de ocorrências gravadas. */
export async function buildRows(tx: Tx, occs: OccRec[], clock: Clock): Promise<OccurrenceRow[]> {
  if (occs.length === 0) return [];
  const itemIds = [...new Set(occs.map((o) => o.itemId))];
  const itemRecs = await tx.query.items.findMany({ where: inArray(items.id, itemIds) });
  const itemById = new Map(itemRecs.map((i) => [i.id, i]));
  const catIds = [...new Set(itemRecs.map((i) => i.categoryId).filter((x): x is string => !!x))];
  const accIds = [...new Set(itemRecs.map((i) => i.accountId).filter((x): x is string => !!x))];
  const personIds = [...new Set(itemRecs.map((i) => i.personId).filter((x): x is string => !!x))];
  const invIds = [...new Set(occs.map((o) => o.invoiceId).filter((x): x is string => !!x))];
  // Em sequência: dentro de uma transação a conexão é uma só.
  const cats = catIds.length ? await tx.query.categories.findMany({ where: inArray(categories.id, catIds) }) : [];
  const accs = accIds.length ? await tx.query.accounts.findMany({ where: inArray(accounts.id, accIds) }) : [];
  const ppl = personIds.length ? await tx.query.people.findMany({ where: inArray(people.id, personIds) }) : [];
  const invs = invIds.length ? await tx.query.invoices.findMany({ where: inArray(invoices.id, invIds) }) : [];
  const pays = await tx.query.payments.findMany({ where: inArray(payments.occurrenceId, occs.map((o) => o.id)), orderBy: payments.paidAt });
  const groupIds = [...new Set(pays.map((p) => p.groupId))];
  const atts = groupIds.length
    ? await tx.query.attachments.findMany({ where: and(inArray(attachments.paymentGroupId, groupIds), isNull(attachments.deletedAt)) })
    : [];
  // Recorrentes no crédito: o mês da regra de cada cobrança (data da compra), com as datas ajustadas do cartão.
  const ruleCtx = new Map<string, { account: typeof accounts.$inferSelect | null; overrides: Awaited<ReturnType<typeof invoiceOverrides>> }>();
  for (const i of itemRecs) {
    if (i.method !== 'credit' || i.form !== 'recurring' || !i.accountId || ruleCtx.has(i.accountId)) continue;
    ruleCtx.set(i.accountId, { account: accs.find((a) => a.id === i.accountId) ?? null, overrides: await invoiceOverrides(tx, i.accountId) });
  }
  const catById = new Map(cats.map((c) => [c.id, c]));
  const accById = new Map(accs.map((a) => [a.id, a]));
  const personById = new Map(ppl.map((p) => [p.id, p]));
  const invById = new Map(invs.map((i) => [i.id, i]));

  const rows = occs.map((occ): OccurrenceRow => {
    const item = itemById.get(occ.itemId)!;
    const cat = item.categoryId ? catById.get(item.categoryId) : undefined;
    const acc = item.accountId ? accById.get(item.accountId) : undefined;
    const person = item.personId ? personById.get(item.personId) : undefined;
    const inv = occ.invoiceId ? (invById.get(occ.invoiceId) ?? null) : null;
    const myPays = pays.filter((p) => p.occurrenceId === occ.id);
    const paidCents = myPays.reduce((s, p) => s + p.amountCents, 0);
    const { status, late } = displayStatus(occ, inv, clock);
    return {
      id: occ.id,
      projected: false,
      itemId: item.id,
      type: item.type,
      form: item.form,
      systemKind: item.systemKind,
      description: item.description,
      category: cat ? { id: cat.id, name: cat.name } : null,
      person: person ? { id: person.id, name: person.name } : null,
      method: item.method,
      account: acc ? { id: acc.id, name: acc.name, bank: acc.bank, kind: acc.kind } : null,
      competenceMonth: occ.competenceMonth,
      chargeMonth: occ.chargeMonth,
      purchaseDate: purchaseDateOf(
        item,
        occ,
        item.method === 'credit' && item.form === 'recurring' && item.accountId
          ? ruleMonthOf(item, ruleCtx.get(item.accountId)!.account, ruleCtx.get(item.accountId)!.overrides, occ.competenceMonth)
          : occ.competenceMonth,
      ),
      installmentNumber: occ.installmentNumber,
      installmentsTotal: item.form === 'installment' ? item.installments : null,
      installmentLabel: installmentLabel(item, occ),
      expectedCents: occ.expectedCents,
      paidCents,
      remainingCents: inv ? 0 : remainingCents(occ.expectedCents, paidCents, occ.status),
      dueDate: occ.dueDate,
      status: occ.status,
      displayStatus: status,
      late,
      settledWithDiscount: occ.settledWithDiscount,
      note: occ.note,
      payments: myPays.map((p) => ({
        id: p.id,
        paidAt: p.paidAt,
        amountCents: p.amountCents,
        groupId: p.groupId,
        paidBy: p.paidBy,
        attachments: atts.filter((a) => a.paymentGroupId === p.groupId).map((a) => ({ id: a.id, name: a.name, mime: a.mime, sizeBytes: a.sizeBytes })),
      })),
      invoice: inv ? { id: inv.id, referenceMonth: inv.referenceMonth, status: inv.status, dueDate: inv.dueDate } : null,
      variableAmount: item.variableAmount,
      version: occ.version,
      ...NO_LINKS,
    };
  });
  return withLinks(tx, rows, clock);
}

const NO_LINKS = { reimbursementStatus: null, reimburses: null, payee: null, missingReimbursement: false } as const;

/**
 * Vínculos com terceiros nas linhas (ADR-0004): o reembolso do mês na despesa (as ocorrências dos
 * reembolsos que correspondem a esta: mesma parcela, mesmo mês do gasto ou a única), a despesa de
 * origem na entrada, "Pagar a" e o gasto de outra pessoa sem reembolso. Vale também para projeções.
 */
export async function withLinks(tx: Tx, rows: OccurrenceRow[], clock: Clock): Promise<OccurrenceRow[]> {
  if (rows.length === 0) return rows;
  const uniq = <T,>(xs: (T | null | undefined)[]) => [...new Set(xs.filter((x): x is T => x != null))];
  const recs = await tx.query.items.findMany({ where: inArray(items.id, uniq(rows.map((r) => r.itemId))) });
  const byId = new Map(recs.map((i) => [i.id, i]));
  const payeeIds = uniq(recs.map((i) => i.payeePersonId));
  const parentIds = uniq(recs.map((i) => i.reimbursesItemId));
  const expenseIds = recs.filter((i) => i.type === 'expense' && !i.systemKind).map((i) => i.id);
  // Em sequência: dentro de uma transação a conexão é uma só.
  const payees = payeeIds.length ? await tx.query.people.findMany({ where: inArray(people.id, payeeIds) }) : [];
  const parents = parentIds.length ? await tx.query.items.findMany({ where: and(inArray(items.id, parentIds), isNull(items.deletedAt)), columns: { id: true, description: true } }) : [];
  const reimbs = expenseIds.length ? await tx.query.items.findMany({ where: and(inArray(items.reimbursesItemId, expenseIds), isNull(items.deletedAt)) }) : [];
  const rOccs = reimbs.length ? await tx.query.occurrences.findMany({ where: inArray(occurrences.itemId, reimbs.map((r) => r.id)) }) : [];
  const rPaid = rOccs.length
    ? await tx
        .select({ occurrenceId: payments.occurrenceId, cents: sql<number>`sum(${payments.amountCents})::int` })
        .from(payments)
        .where(inArray(payments.occurrenceId, rOccs.map((o) => o.id)))
        .groupBy(payments.occurrenceId)
    : [];
  const paidByOcc = new Map(rPaid.map((p) => [p.occurrenceId, p.cents]));

  return rows.map((row) => {
    const item = byId.get(row.itemId);
    if (!item) return row;
    const payee = item.payeePersonId ? payees.find((p) => p.id === item.payeePersonId) : undefined;
    const parent = item.reimbursesItemId ? parents.find((p) => p.id === item.reimbursesItemId) : undefined;
    const mine = reimbs.filter((r) => r.reimbursesItemId === item.id);
    let reimbursementStatus: OccurrenceRow['reimbursementStatus'] = null;
    if (mine.length) {
      let expectedCents = 0;
      let receivedCents = 0;
      let parts = 0;
      for (const r of mine) {
        const occs = rOccs.filter((o) => o.itemId === r.id);
        const matched =
          item.form === 'installment' && r.form === 'installment'
            ? occs.filter((o) => o.installmentNumber === row.installmentNumber)
            : item.form === 'single' && r.form === 'single'
              ? occs
              : occs.filter((o) => o.chargeMonth === row.chargeMonth);
        const live = matched.filter((o) => o.status !== 'canceled');
        if (live.length) {
          parts++;
          for (const o of live) {
            expectedCents += o.expectedCents;
            receivedCents += o.status === 'paid' ? o.expectedCents : Math.min(o.expectedCents, paidByOcc.get(o.id) ?? 0);
          }
        } else if (
          // Recorrente ainda não gravada nesse mês: a projeção do reembolso.
          !matched.length &&
          r.form === 'recurring' &&
          row.chargeMonth > clock.currentMonth &&
          row.chargeMonth >= r.startMonth &&
          (!r.endMonth || row.chargeMonth <= r.endMonth) &&
          !occs.some((o) => o.competenceMonth === row.chargeMonth)
        ) {
          parts++;
          expectedCents += r.amountCents ?? 0;
        }
      }
      if (parts) reimbursementStatus = { expectedCents, receivedCents, parts };
    }
    return {
      ...row,
      reimbursementStatus,
      reimburses: parent ? { itemId: parent.id, description: parent.description } : null,
      payee: payee ? { id: payee.id, name: payee.name } : null,
      missingReimbursement: item.type === 'expense' && !item.systemKind && !!item.personId && mine.length === 0,
    };
  });
}

/** Linha virtual de uma recorrente projetada (mês futuro). */
export function projectedRow(p: ProjectedSlot, cat: { id: string; name: string } | null, person: { id: string; name: string } | null = null): OccurrenceRow {
  const item = p.item;
  return {
    id: projectionId(item.id, p.competenceMonth),
    projected: true,
    itemId: item.id,
    type: item.type,
    form: item.form,
    systemKind: null,
    description: item.description,
    category: cat,
    person,
    method: item.method,
    account: p.account ? { id: p.account.id, name: p.account.name, bank: p.account.bank, kind: p.account.kind } : null,
    competenceMonth: p.competenceMonth,
    chargeMonth: p.chargeMonth,
    purchaseDate: purchaseDateOf(item, p, p.ruleMonth),
    installmentNumber: null,
    installmentsTotal: null,
    installmentLabel: 'Recorrente',
    expectedCents: p.expectedCents,
    paidCents: 0,
    remainingCents: item.method === 'credit' ? 0 : p.expectedCents,
    dueDate: p.dueDate,
    status: 'pending',
    displayStatus: item.method === 'credit' ? 'invoice_open' : 'pending',
    late: false,
    settledWithDiscount: false,
    note: null,
    payments: [],
    invoice: null,
    variableAmount: item.variableAmount,
    version: 0,
    ...NO_LINKS,
  };
}

const sortRows = (a: OccurrenceRow, b: OccurrenceRow) => {
  // Atrasados primeiro, depois por data p/ pagamento (sem data no fim), depois por nome.
  if (a.late !== b.late) return a.late ? -1 : 1;
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return compareDates(a.dueDate, b.dueDate);
  }
  return a.description.localeCompare(b.description, 'pt-BR');
};

export async function listOccurrences(db: DB, walletId: string, f: OccurrenceFilters, clock: Clock): Promise<OccurrenceRow[]> {
  await ensureMaterialized(db, walletId, clock);
  // A tabela é pelo mês do gasto (no crédito, o da compra; ADR-0004). Os atrasados de meses
  // anteriores ficam no mês deles: o mês atual só avisa (`summary.overdue`).
  const monthCond: SQL = eq(occurrences.chargeMonth, f.month);
  const conds: SQL[] = [eq(occurrences.walletId, walletId), monthCond, eq(items.type, f.type), isNull(items.deletedAt)];
  if (f.recurring) conds.push(inArray(items.form, ['installment', 'recurring']));
  if (f.categoryId) conds.push(eq(items.categoryId, f.categoryId));
  if (f.accountId) conds.push(eq(items.accountId, f.accountId));
  const recs = await db
    .select({ occ: occurrences })
    .from(occurrences)
    .innerJoin(items, eq(items.id, occurrences.itemId))
    .where(and(...conds));
  let rows = await buildRows(
    db,
    recs.map((r) => r.occ),
    clock,
  );

  const projections = (await projectionsFor(db, walletId, f.month, clock, 'charge')).filter(
    (p) => p.item.type === f.type && (!f.categoryId || p.item.categoryId === f.categoryId) && (!f.accountId || p.item.accountId === f.accountId),
  );
  if (projections.length) {
    const cats = await db.query.categories.findMany({ where: eq(categories.walletId, walletId) });
    const ppl = await db.query.people.findMany({ where: eq(people.walletId, walletId) });
    const projected = projections.map((p) => {
      const c = cats.find((x) => x.id === p.item.categoryId);
      const who = ppl.find((x) => x.id === p.item.personId);
      return projectedRow(p, c ? { id: c.id, name: c.name } : null, who ? { id: who.id, name: who.name } : null);
    });
    rows = rows.concat(await withLinks(db, projected, clock));
  }
  if (f.onlyOpen) rows = rows.filter((r) => !['paid', 'canceled', 'invoice_paid', 'invoice_carried'].includes(r.displayStatus));
  return rows.sort(sortRows);
}

export async function getOccurrenceChecked(tx: Tx, walletId: string, id: string): Promise<OccRec> {
  const occ = await tx.query.occurrences.findFirst({ where: and(eq(occurrences.id, id), eq(occurrences.walletId, walletId)) });
  if (!occ) throw notFound('Lançamento');
  return occ;
}

export async function getRow(tx: Tx, walletId: string, id: string, clock: Clock): Promise<OccurrenceRow> {
  const occ = await getOccurrenceChecked(tx, walletId, id);
  return (await buildRows(tx, [occ], clock))[0]!;
}

/**
 * "Só este mês" (ADR-0004): o mês de uma recorrente fica Cancelado, sai dos
 * totais, dos atrasados e dos lembretes, e não é recriado (`ensureMaterialized`
 * e as projeções pulam meses que já existem). Mês previsto é gravado antes. Numa
 * fatura paga, o ajuste dela é recalculado (ADR-0005).
 */
export async function cancelRecurringMonth(db: DB, walletId: string, id: string, clock: Clock): Promise<OccurrenceRow> {
  return db.transaction(async (tx) => {
    const realId = await materializeProjection(tx, walletId, id, clock);
    const occ = await getOccurrenceChecked(tx, walletId, realId);
    const item = await tx.query.items.findFirst({ where: and(eq(items.id, occ.itemId), isNull(items.deletedAt)) });
    if (!item) throw notFound('Lançamento');
    if (item.form !== 'recurring') throw new AppError(400, 'not_recurring', 'Só lançamentos recorrentes podem ser excluídos por mês.');
    if (occ.status === 'canceled') return getRow(tx, walletId, occ.id, clock);
    const paid = await tx.query.payments.findFirst({ where: eq(payments.occurrenceId, occ.id), columns: { id: true } });
    if (paid) throw conflict('Este mês já tem pagamento. Desfaça o pagamento antes de excluir o mês.', 'month_has_payment');
    await tx
      .update(occurrences)
      .set({ status: 'canceled', version: sql`${occurrences.version} + 1` })
      .where(eq(occurrences.id, occ.id));
    if (occ.invoiceId) await reconcileInvoices(tx, [occ.invoiceId], { clock, userId: null });
    return getRow(tx, walletId, occ.id, clock);
  });
}

/**
 * Edita só esta ocorrência (valor previsto, data, observação). Numa recorrente,
 * mudar o valor previsto também muda a regra dali em diante (ADR-0004).
 */
export async function updateOccurrence(db: DB, walletId: string, id: string, input: OccurrenceUpdateInput, clock: Clock): Promise<OccurrenceRow> {
  return db.transaction(async (tx) => {
    const realId = await materializeProjection(tx, walletId, id, clock);
    const occ = await getOccurrenceChecked(tx, walletId, realId);
    if (input.version !== undefined && input.version !== 0 && input.version !== occ.version) throw conflict();
    const item = (await tx.query.items.findFirst({ where: eq(items.id, occ.itemId) }))!;
    if (occ.invoiceId && input.dueDate !== undefined) throw badRequest('No crédito, a data vem do vencimento da fatura.');
    if (item.systemKind && input.expectedCents !== undefined) throw badRequest('Esse valor é calculado pela fatura.');
    const invoiceIds = input.expectedCents !== undefined ? await creditInvoicesFrom(tx, item, occ) : [];
    await patchOccurrence(tx, occ, item, input);
    if (invoiceIds.length) await reconcileInvoices(tx, invoiceIds, { clock, userId: null });
    return getRow(tx, walletId, occ.id, clock);
  });
}

/**
 * Faturas cujo total muda quando o valor desta ocorrência muda: a dela e, numa recorrente
 * (o valor vira a regra), as dos meses seguintes gravados.
 */
async function creditInvoicesFrom(tx: Tx, item: ItemRec, occ: OccRec): Promise<string[]> {
  if (item.method !== 'credit') return [];
  const rows =
    item.form === 'recurring'
      ? await tx.query.occurrences.findMany({ where: and(eq(occurrences.itemId, item.id), sql`${occurrences.competenceMonth} >= ${occ.competenceMonth}`), columns: { invoiceId: true } })
      : [occ];
  return [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
}

/**
 * Grava valor previsto, data e observação de uma ocorrência já validada. Numa
 * recorrente, o valor novo vira a regra e os meses seguintes em aberto acompanham.
 */
export async function patchOccurrence(
  tx: Tx,
  occ: OccRec,
  item: ItemRec,
  input: { expectedCents?: number; dueDate?: string | null; note?: string | null; competenceMonth?: Month },
  /**
   * `forward` (padrão): numa recorrente, o valor novo vira a regra dali em diante.
   * `occurrence`: muda só este mês (importação: "só este mês", ADR-0010).
   */
  opts: { ruleScope?: 'forward' | 'occurrence' } = {},
): Promise<void> {
  const patch: Partial<OccRec> = {};
  if (input.expectedCents !== undefined) patch.expectedCents = input.expectedCents;
  if (input.dueDate !== undefined) patch.dueDate = input.dueDate;
  if (input.note !== undefined) patch.note = input.note || null;
  if (input.competenceMonth !== undefined) {
    patch.competenceMonth = input.competenceMonth;
    // Fora do crédito, o mês do gasto acompanha o mês da ocorrência (no crédito, vem da fatura: `moveToInvoice`).
    if (item.method !== 'credit') patch.chargeMonth = input.competenceMonth;
  }
  await tx
    .update(occurrences)
    .set({ ...patch, version: sql`${occurrences.version} + 1` })
    .where(eq(occurrences.id, occ.id));
  if (input.expectedCents !== undefined && item.form === 'recurring' && opts.ruleScope !== 'occurrence') {
    await tx.update(items).set({ amountCents: input.expectedCents, version: sql`${items.version} + 1` }).where(eq(items.id, item.id));
    // Meses seguintes já gravados e sem pagamento acompanham o novo valor.
    await tx
      .update(occurrences)
      .set({ expectedCents: input.expectedCents })
      .where(
        and(
          eq(occurrences.itemId, item.id),
          sql`${occurrences.competenceMonth} > ${occ.competenceMonth}`,
          eq(occurrences.status, 'pending'),
          sql`not exists (select 1 from payments p where p.occurrence_id = ${occurrences.id})`,
        ),
      );
  }
  if (occ.status !== 'canceled' && !occ.invoiceId && input.expectedCents !== undefined) await refreshStatus(tx, occ.id);
}

/** Recalcula o status gravado a partir dos pagamentos (fora do crédito). */
export async function refreshStatus(tx: Tx, occurrenceId: string): Promise<void> {
  const occ = (await tx.query.occurrences.findFirst({ where: eq(occurrences.id, occurrenceId) }))!;
  if (occ.status === 'canceled' || occ.invoiceId) return;
  const [r] = await tx
    .select({ paid: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int` })
    .from(payments)
    .where(eq(payments.occurrenceId, occ.id));
  const paid = r?.paid ?? 0;
  const discount = paid > 0 && occ.settledWithDiscount;
  await tx
    .update(occurrences)
    .set({ status: statusFromPayments(occ.expectedCents, paid, discount), settledWithDiscount: discount })
    .where(eq(occurrences.id, occ.id));
}
