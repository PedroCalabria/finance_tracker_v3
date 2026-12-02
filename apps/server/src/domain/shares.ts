import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  PAYEE_NOT_CREDIT,
  SHARES_OVER_TOTAL,
  ONE_OPTION_ONLY,
  propagateToShare,
  shareInput,
  type IncomeMethod,
  type ItemEditInput,
  type ItemShare,
  type Month,
  type ReimbursedExpense,
  type ReimbursementRef,
  type ShareMode,
  type ShareSpec,
} from '@ff/shared';
import type { Tx } from '../db/client';
import { accounts, categories, items, occurrences, payments, people } from '../db/schema';
import { AppError, conflict } from '../http/errors';
import { getPersonChecked } from './catalog';
import type { Clock } from './clock';
import { createItemTx, editItemTx, softDelete } from './items';
import { invoiceOverrides, projectionId, slotFor } from './projections';

/**
 * Partes de "Gasto de outra pessoa" e de "Dividir gasto" (ADR-0004): cada parte é uma entrada de
 * reembolso vinculada à despesa (`reimburses_item_id`). O modo é derivado: responsável preenchido
 * = gasto de outra pessoa; "Eu" com reembolsos = divisão.
 */

type ItemRec = typeof items.$inferSelect;
type OccRec = typeof occurrences.$inferSelect;

export const REIMBURSEMENT_CATEGORY = 'Gasto de terceiros';

const invalid = (field: string, message: string) => new AppError(400, 'validation', message, { [field]: message });

/** Reembolsos vinculados à despesa (não excluídos), na ordem do cadastro. */
export async function reimbursementsOf(tx: Tx, expenseId: string): Promise<ItemRec[]> {
  return tx.query.items.findMany({ where: and(eq(items.reimbursesItemId, expenseId), isNull(items.deletedAt)), orderBy: [asc(items.createdAt), asc(items.id)] });
}

/** Modo de terceiros de uma despesa já gravada. */
export function modeOf(expense: ItemRec, reimbursements: ItemRec[]): ShareMode {
  if (expense.personId) return 'third_party';
  return reimbursements.length ? 'split' : 'mine';
}

/** Valor na unidade do "Valor" do formulário: total (parcelada), regra (recorrente) ou o da ocorrência (única). */
export async function itemAmount(tx: Tx, item: ItemRec): Promise<number> {
  if (item.form === 'installment') return item.totalCents ?? 0;
  if (item.form === 'recurring') return item.amountCents ?? 0;
  const o = await tx.query.occurrences.findFirst({ where: eq(occurrences.itemId, item.id), columns: { expectedCents: true } });
  return o?.expectedCents ?? item.amountCents ?? 0;
}

/** Total recebido em todas as ocorrências de um lançamento. */
export async function receivedOf(tx: Tx, itemId: string): Promise<{ cents: number; any: boolean }> {
  const [r] = await tx
    .select({ cents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int`, n: sql<number>`count(${payments.id})::int` })
    .from(payments)
    .innerJoin(occurrences, eq(occurrences.id, payments.occurrenceId))
    .where(eq(occurrences.itemId, itemId));
  return { cents: r?.cents ?? 0, any: (r?.n ?? 0) > 0 };
}

/** As partes de uma despesa para a edição (`ItemDetail.reimbursements`). */
export async function reimbursementRefs(tx: Tx, expenseId: string): Promise<ReimbursementRef[]> {
  const list = await reimbursementsOf(tx, expenseId);
  const out: ReimbursementRef[] = [];
  for (const r of list) {
    const who = r.personId ? await tx.query.people.findFirst({ where: eq(people.id, r.personId) }) : undefined;
    const received = await receivedOf(tx, r.id);
    out.push({
      id: r.id,
      description: r.description,
      person: who ? { id: who.id, name: who.name } : null,
      method: (r.method === 'credit' ? 'pix' : r.method) as IncomeMethod,
      amountCents: await itemAmount(tx, r),
      receivedCents: received.cents,
      hasReceipts: received.any,
    });
  }
  // Gravados na mesma transação têm o mesmo `created_at`: a ordem estável é pelo nome.
  return out.sort((a, b) => (a.person?.name ?? '').localeCompare(b.person?.name ?? '', 'pt-BR'));
}

/** No crédito, o mês do gasto da 1ª cobrança da despesa (o do período de compras da fatura dela). */
export async function firstChargeMonth(tx: Tx, expense: ItemRec): Promise<Month | null> {
  if (expense.method !== 'credit' || !expense.accountId) return null;
  if (expense.form === 'recurring') {
    const account = (await tx.query.accounts.findFirst({ where: eq(accounts.id, expense.accountId) })) ?? null;
    return slotFor(expense, account, expense.startMonth, await invoiceOverrides(tx, expense.accountId)).chargeMonth;
  }
  const first = await tx.query.occurrences.findFirst({ where: eq(occurrences.itemId, expense.id), orderBy: [asc(occurrences.installmentNumber)], columns: { chargeMonth: true } });
  return first?.chargeMonth ?? null;
}

/** A despesa gravada no formato da regra pura do reembolso (`shareInput`/`propagateToShare`). */
async function expenseShape(tx: Tx, expense: ItemRec): Promise<ReimbursedExpense> {
  const credit = expense.method === 'credit';
  const single = expense.form === 'single' && !credit ? await tx.query.occurrences.findFirst({ where: eq(occurrences.itemId, expense.id), columns: { dueDate: true } }) : undefined;
  return {
    form: expense.form,
    method: expense.method,
    description: expense.description,
    amountCents: await itemAmount(tx, expense),
    installments: expense.installments,
    variableAmount: expense.variableAmount,
    accountId: expense.accountId,
    personId: null,
    date: expense.entryDate,
    dueDate: single?.dueDate ?? null,
    startMonth: expense.startMonth,
    day: expense.form === 'recurring' ? (credit ? Number(expense.entryDate.slice(8, 10)) : expense.dueDay) : null,
    chargeMonth: await firstChargeMonth(tx, expense),
  };
}

/** A categoria de entrada "Gasto de terceiros" da carteira (ativa); criada na primeira vez. */
async function reimbursementCategory(tx: Tx, walletId: string) {
  const where = and(
    eq(categories.walletId, walletId),
    eq(categories.type, 'income'),
    isNull(categories.archivedAt),
    sql`lower(${categories.name}) = lower(${REIMBURSEMENT_CATEGORY})`,
  );
  const existing = await tx.query.categories.findFirst({ where });
  if (existing) return existing;
  const [created] = await tx.insert(categories).values({ walletId, name: REIMBURSEMENT_CATEGORY, type: 'income' }).returning();
  return created!;
}

/** "Pagar a outra pessoa": da carteira, ativa (ou a atual), só em despesa fora do crédito. */
export async function checkPayee(tx: Tx, walletId: string, type: ItemRec['type'], method: ItemRec['method'], payeeId: string | null, currentId: string | null = null) {
  if (!payeeId) return null;
  if (type !== 'expense') throw invalid('payeePersonId', 'Só despesas podem ser pagas a outra pessoa.');
  if (method === 'credit') throw invalid('payeePersonId', PAYEE_NOT_CREDIT);
  try {
    return await getPersonChecked(tx, walletId, payeeId, currentId);
  } catch (e) {
    if (e instanceof AppError) throw invalid('payeePersonId', e.message);
    throw e;
  }
}

/** Parte normalizada: `createReimbursement` + `personId` (cadastro antigo) vira uma parte pelo total. */
export function sharesOf(input: { type: string; amountCents: number; createReimbursement?: boolean; personId?: string | null; mode?: ShareMode; shares?: ItemShare[] }): {
  mode: ShareMode | null;
  shares: ItemShare[];
} {
  if (input.type !== 'expense') return { mode: null, shares: [] };
  if (input.createReimbursement && input.personId) return { mode: 'third_party', shares: [{ personId: input.personId, amountCents: input.amountCents, method: 'pix' }] };
  if (!input.mode) return { mode: null, shares: [] };
  return { mode: input.mode, shares: input.mode === 'mine' ? [] : (input.shares ?? []) };
}

/** Entrada sem vínculo a ser vinculada a esta despesa: da mesma pessoa, entrada, sem outro reembolso vivo. */
async function linkableIncome(tx: Tx, walletId: string, expenseId: string, share: ItemShare): Promise<ItemRec> {
  const inc = await tx.query.items.findFirst({ where: and(eq(items.id, share.linkIncomeId!), eq(items.walletId, walletId), isNull(items.deletedAt)) });
  if (!inc) throw invalid('shares', 'Entrada não encontrada.');
  if (inc.type !== 'income') throw invalid('shares', 'Escolha uma entrada, não uma despesa.');
  if (inc.personId !== share.personId) throw invalid('shares', 'Essa entrada é de outra pessoa.');
  if (inc.reimbursesItemId && inc.reimbursesItemId !== expenseId) {
    const other = await tx.query.items.findFirst({ where: and(eq(items.id, inc.reimbursesItemId), isNull(items.deletedAt)), columns: { id: true } });
    if (other) throw invalid('shares', 'Essa entrada já é reembolso de outra despesa.');
  }
  return inc;
}

/** Na divisão, a soma das partes (as vinculadas com o valor da própria entrada) não passa do valor da despesa. */
async function checkSum(tx: Tx, walletId: string, expenseId: string, mode: ShareMode, shares: ItemShare[], expenseCents: number): Promise<void> {
  if (mode !== 'split') return;
  let sum = 0;
  for (const s of shares) sum += s.linkIncomeId ? await itemAmount(tx, await linkableIncome(tx, walletId, expenseId, s)) : s.amountCents;
  if (sum > expenseCents) throw invalid('shares', SHARES_OVER_TOTAL);
}

/** Cria (ou vincula) os reembolsos das partes de uma despesa recém-gravada, na mesma transação. */
export async function createShares(
  tx: Tx,
  walletId: string,
  expense: ItemRec,
  mode: ShareMode,
  shares: ItemShare[],
  userId: string,
  clock: Clock,
  opts: { pastInstallmentsPaid?: boolean } = {},
): Promise<void> {
  if (!shares.length) return;
  const shape = await expenseShape(tx, expense);
  await checkSum(tx, walletId, expense.id, mode, shares, shape.amountCents);
  for (const s of shares) {
    await getPersonChecked(tx, walletId, s.personId);
    if (s.linkIncomeId) {
      const inc = await linkableIncome(tx, walletId, expense.id, s);
      await tx.update(items).set({ reimbursesItemId: expense.id, version: sql`${items.version} + 1` }).where(eq(items.id, inc.id));
      continue;
    }
    const amountCents = mode === 'third_party' ? shape.amountCents : s.amountCents;
    const category = await reimbursementCategory(tx, walletId);
    await createItemTx(
      tx,
      walletId,
      {
        ...shareInput(shape, { personId: s.personId, amountCents, method: s.method }, mode === 'third_party' ? 'third_party' : 'split'),
        categoryId: category.id,
        // Parcelas de meses anteriores: "já foram devolvidas?". O "Já foi pago?" da única/recorrente
        // não vale: pagar hoje não quer dizer que a pessoa já devolveu.
        pastInstallmentsPaid: opts.pastInstallmentsPaid,
      },
      userId,
      clock,
      { reimbursesItemId: expense.id },
    );
  }
}

/** Estado antes da edição da despesa, para decidir o que acompanha. */
export interface ShareBefore {
  description: string;
  amountCents: number;
  /** Mês do gasto da linha aberta (a recorrente repassa o valor a partir dele). */
  chargeMonth: Month;
}

export async function shareBefore(tx: Tx, expense: ItemRec, occ: OccRec): Promise<ShareBefore> {
  return { description: expense.description, amountCents: await itemAmount(tx, expense), chargeMonth: occ.chargeMonth };
}

/**
 * Depois da edição da despesa (ADR-0004): com `mode`, os reembolsos ficam iguais às partes do pedido
 * (cria, vincula, atualiza, exclui); sem `mode`, cada reembolso recebe a estrutura da despesa, a
 * descrição (se era igual) e, em "Gasto de outra pessoa", o valor (se mudou).
 */
export async function syncShares(
  tx: Tx,
  walletId: string,
  expenseId: string,
  input: ItemEditInput,
  structural: boolean,
  before: ShareBefore,
  clock: Clock,
  userId: string | null,
): Promise<void> {
  const expense = (await tx.query.items.findFirst({ where: eq(items.id, expenseId) }))!;
  const existing = await reimbursementsOf(tx, expense.id);
  const { mode: asked, shares } = sharesOf(input);
  const newAmount = await itemAmount(tx, expense);
  const amountChanged = newAmount !== before.amountCents;
  const descFollows = (r: ItemRec) => input.description !== before.description && r.description === before.description;

  if (!asked) {
    if (!existing.length) return;
    const mode = modeOf(expense, existing);
    if (mode === 'split') {
      let sum = 0;
      for (const r of existing) sum += await itemAmount(tx, r);
      if (sum > newAmount) throw invalid('shares', SHARES_OVER_TOTAL);
    }
    for (const r of existing) {
      const follows = mode === 'third_party' && r.personId === expense.personId && amountChanged;
      if (!structural && !descFollows(r) && !follows) continue;
      await updateShare(tx, walletId, expense, mode, r, { personId: r.personId, method: r.method, amountCents: follows ? newAmount : null }, before, clock, userId, descFollows(r));
    }
    return;
  }

  // Responsável: a pessoa em "Gasto de outra pessoa"; "Eu" nas outras opções.
  const personId = asked === 'third_party' ? shares[0]!.personId : null;
  if (expense.payeePersonId && asked !== 'mine') throw invalid('shares', ONE_OPTION_ONLY);
  if (personId !== expense.personId) {
    await getPersonChecked(tx, walletId, personId, expense.personId);
    await tx.update(items).set({ personId, version: sql`${items.version} + 1` }).where(eq(items.id, expense.id));
    expense.personId = personId;
  }
  const byId = new Map(existing.map((r) => [r.id, r]));
  for (const s of shares) {
    if (s.reimbursementId && !byId.has(s.reimbursementId)) throw invalid('shares', 'Esse reembolso não é desta despesa.');
    const current = s.reimbursementId ? byId.get(s.reimbursementId)!.personId : null;
    await getPersonChecked(tx, walletId, s.personId, current);
  }
  await checkSum(tx, walletId, expense.id, asked, shares, newAmount);

  // 1. Excluir os que saíram (recusa se já houve recebimento).
  const keep = new Set(shares.map((s) => s.reimbursementId).filter((x): x is string => !!x));
  for (const r of existing) {
    if (keep.has(r.id)) continue;
    if ((await receivedOf(tx, r.id)).any) throw receivedError(await personName(tx, r.personId));
    await softDelete(tx, r);
  }
  // 2. Atualizar os que ficaram; 3. vincular e criar os novos.
  const created: ItemShare[] = [];
  for (const s of shares) {
    if (!s.reimbursementId) {
      created.push(s);
      continue;
    }
    const r = byId.get(s.reimbursementId)!;
    const amount = asked === 'third_party' ? (amountChanged ? newAmount : null) : s.amountCents;
    const changed = structural || descFollows(r) || r.personId !== s.personId || r.method !== s.method || (amount !== null && amount !== (await itemAmount(tx, r)));
    if (changed) await updateShare(tx, walletId, expense, asked, r, { personId: s.personId, method: s.method, amountCents: amount }, before, clock, userId, descFollows(r));
  }
  if (created.length) await createShares(tx, walletId, expense, asked, created, (userId ?? expense.createdBy) as string, clock);
}

const receivedError = (name: string) => conflict(`O reembolso de ${name} já tem recebimento. Desfaça o recebimento antes de remover.`, 'reimbursement_received');

async function personName(tx: Tx, personId: string | null): Promise<string> {
  if (!personId) return 'você';
  return (await tx.query.people.findFirst({ where: eq(people.id, personId), columns: { name: true } }))?.name ?? 'outra pessoa';
}

/**
 * Edita um reembolso com a estrutura da despesa e o valor da parte (`amountCents` nulo = mantém),
 * pela mesma regra da edição de um lançamento (`editItemTx`). Recusas ganham o prefixo
 * "No reembolso de <pessoa>: ".
 */
async function updateShare(
  tx: Tx,
  walletId: string,
  expense: ItemRec,
  mode: ShareMode,
  r: ItemRec,
  share: { personId: string | null; method: ItemRec['method']; amountCents: number | null },
  before: ShareBefore,
  clock: Clock,
  userId: string | null,
  descFollows: boolean,
): Promise<void> {
  const shape = await expenseShape(tx, expense);
  const opened = await shareOccurrence(tx, r, before.chargeMonth, clock);
  // Recorrente: valor igual ao da regra mantém o mês aberto como está (pode ter sido ajustado à mão).
  const keepAmount = share.amountCents === null || (r.form === 'recurring' && share.amountCents === r.amountCents);
  const current = r.form === 'recurring' ? (opened.expectedCents ?? r.amountCents ?? 0) : await itemAmount(tx, r);
  const spec: ShareSpec = { personId: share.personId ?? r.personId!, amountCents: keepAmount ? current : share.amountCents!, method: (share.method === 'credit' ? 'pix' : share.method) as IncomeMethod };
  const fields = propagateToShare(shape, spec, mode === 'third_party' ? 'third_party' : 'split');
  // Em "Gasto de outra pessoa" o valor variável acompanha a despesa; na divisão, a parte é fixa.
  const edit: ItemEditInput = { ...fields, occurrenceId: opened.id, description: descFollows ? expense.description : r.description, categoryId: r.categoryId };
  try {
    await editItemTx(tx, walletId, r, edit, clock, userId);
  } catch (e) {
    if (e instanceof AppError && e.status !== 404) {
      throw new AppError(e.status, e.code, `No reembolso de ${await personName(tx, r.personId)}: ${e.message}`, e.fields);
    }
    throw e;
  }
}

/**
 * A ocorrência do reembolso em que a edição é aberta: a 1ª parcela, a única ou, na recorrente,
 * o mês do gasto correspondente ao da linha aberta da despesa (gravado ou previsto).
 */
async function shareOccurrence(tx: Tx, r: ItemRec, chargeMonth: Month, clock: Clock): Promise<{ id: string; expectedCents: number | null }> {
  const occs = await tx.query.occurrences.findMany({ where: eq(occurrences.itemId, r.id), orderBy: [asc(occurrences.competenceMonth), asc(occurrences.installmentNumber)] });
  if (r.form === 'recurring') {
    const same = occs.find((o) => o.competenceMonth === chargeMonth);
    if (same) return { id: same.id, expectedCents: same.expectedCents };
    const last = occs.reduce<Month | null>((m, o) => (!m || o.competenceMonth > m ? o.competenceMonth : m), null);
    const inRange = chargeMonth >= r.startMonth && (!r.endMonth || chargeMonth <= r.endMonth) && (!last || chargeMonth > last) && chargeMonth > clock.currentMonth;
    if (inRange) return { id: projectionId(r.id, chargeMonth), expectedCents: null };
    const first = occs[0];
    return first ? { id: first.id, expectedCents: first.expectedCents } : { id: projectionId(r.id, r.startMonth), expectedCents: null };
  }
  const o = occs.find((x) => x.installmentNumber === 1) ?? occs[0]!;
  return { id: o.id, expectedCents: o.expectedCents };
}

/**
 * "Isso é meu" (ADR-0004): exclui a entrada de reembolso e, se o responsável da despesa era a
 * pessoa dela e não sobrou outro reembolso, a despesa passa a ser "Eu".
 */
export async function markAsMine(tx: Tx, walletId: string, income: ItemRec): Promise<void> {
  if (income.type !== 'income' || !income.reimbursesItemId) throw invalid('_', 'Essa entrada não é um reembolso.');
  if ((await receivedOf(tx, income.id)).any) throw receivedError(await personName(tx, income.personId));
  await softDelete(tx, income);
  const expense = await tx.query.items.findFirst({ where: and(eq(items.id, income.reimbursesItemId), eq(items.walletId, walletId), isNull(items.deletedAt)) });
  if (!expense || !expense.personId || expense.personId !== income.personId) return;
  if ((await reimbursementsOf(tx, expense.id)).length) return;
  await tx.update(items).set({ personId: null, version: sql`${items.version} + 1` }).where(eq(items.id, expense.id));
}

/** Exclui (lógica) todos os reembolsos de uma despesa. */
export async function deleteShares(tx: Tx, expenseId: string): Promise<void> {
  for (const r of await reimbursementsOf(tx, expenseId)) await softDelete(tx, r);
}

/** Entradas da pessoa sem vínculo vivo, para "Vincular entrada existente". */
export async function unlinkedIncomes(tx: Tx, walletId: string, personId: string): Promise<ItemRec[]> {
  const list = await tx.query.items.findMany({
    where: and(eq(items.walletId, walletId), eq(items.type, 'income'), eq(items.personId, personId), isNull(items.deletedAt), isNull(items.systemKind)),
    orderBy: [asc(items.startMonth), asc(items.description)],
  });
  const linkedTo = [...new Set(list.map((i) => i.reimbursesItemId).filter((x): x is string => !!x))];
  const alive = linkedTo.length ? await tx.query.items.findMany({ where: and(inArray(items.id, linkedTo), isNull(items.deletedAt)), columns: { id: true } }) : [];
  const aliveIds = new Set(alive.map((a) => a.id));
  return list.filter((i) => !i.reimbursesItemId || !aliveIds.has(i.reimbursesItemId));
}
