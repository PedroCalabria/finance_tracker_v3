import { and, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { addMonths, type Month, type PersonBalance, type PersonMonth, type PersonMonthSide, type UnlinkedIncome } from '@ff/shared';
import type { DB } from '../db/client';
import { items, occurrences, people } from '../db/schema';
import { notFound } from '../http/errors';
import type { Clock } from './clock';
import { buildRows, projectedRow, withLinks } from './occurrences';
import { ensureMaterialized, projectionsFor } from './projections';
import { itemAmount, unlinkedIncomes } from './shares';

/**
 * Tela Pessoas (ADR-0004): por pessoa, o que ela te deve (entradas dela a receber) e o que você
 * deve a ela (despesas com "Pagar a"). Só as ocorrências gravadas, não canceladas, com restante;
 * vencido = competência até o mês atual. As recorrentes entram também como soma mensal das regras.
 */
export async function peopleBalances(db: DB, walletId: string, clock: Clock): Promise<PersonBalance[]> {
  await ensureMaterialized(db, walletId, clock);
  const recs = await db
    .select({ occ: occurrences })
    .from(occurrences)
    .innerJoin(items, eq(items.id, occurrences.itemId))
    .where(
      and(
        eq(occurrences.walletId, walletId),
        isNull(items.deletedAt),
        ne(occurrences.status, 'canceled'),
        or(and(eq(items.type, 'income'), isNotNull(items.personId)), and(eq(items.type, 'expense'), isNotNull(items.payeePersonId))),
      ),
    );
  const rows = (await buildRows(db, recs.map((r) => r.occ), clock)).filter((r) => r.remainingCents > 0);
  const itemIds = [...new Set(rows.map((r) => r.itemId))];
  const itemRecs = itemIds.length ? await db.query.items.findMany({ where: inArray(items.id, itemIds) }) : [];
  const itemById = new Map(itemRecs.map((i) => [i.id, i]));

  // Recorrentes ativas: reembolsos (entradas da pessoa) e "Pagar a".
  const rules = await db.query.items.findMany({
    where: and(
      eq(items.walletId, walletId),
      eq(items.form, 'recurring'),
      isNull(items.deletedAt),
      or(and(eq(items.type, 'income'), isNotNull(items.personId), isNotNull(items.reimbursesItemId)), and(eq(items.type, 'expense'), isNotNull(items.payeePersonId))),
    ),
  });
  const activeRules = rules.filter((r) => !r.endMonth || r.endMonth >= clock.currentMonth);

  const ppl = await db.query.people.findMany({ where: eq(people.walletId, walletId) });
  const out: PersonBalance[] = [];
  for (const p of ppl) {
    const balance: PersonBalance = {
      person: { id: p.id, name: p.name, archived: !!p.archivedAt },
      owesMe: { dueCents: 0, upcomingCents: 0 },
      iOwe: { dueCents: 0, upcomingCents: 0 },
      recurring: { owesMeCents: 0, iOweCents: 0 },
      lines: [],
    };
    for (const r of rows) {
      const item = itemById.get(r.itemId)!;
      const owesMe = r.type === 'income' && item.personId === p.id;
      const iOwe = r.type === 'expense' && item.payeePersonId === p.id;
      if (!owesMe && !iOwe) continue;
      const side = owesMe ? balance.owesMe : balance.iOwe;
      if (r.competenceMonth <= clock.currentMonth) side.dueCents += r.remainingCents;
      else side.upcomingCents += r.remainingCents;
      balance.lines.push({
        occurrenceId: r.id,
        itemId: r.itemId,
        type: r.type,
        description: r.description,
        installmentLabel: r.installmentLabel,
        month: r.chargeMonth,
        dueDate: r.dueDate,
        remainingCents: r.remainingCents,
        late: r.late,
        linkedExpense: r.reimburses,
      });
    }
    for (const rule of activeRules) {
      if (rule.type === 'income' && rule.personId === p.id) balance.recurring.owesMeCents += rule.amountCents ?? 0;
      if (rule.type === 'expense' && rule.payeePersonId === p.id) balance.recurring.iOweCents += rule.amountCents ?? 0;
    }
    if (!balance.lines.length && !balance.recurring.owesMeCents && !balance.recurring.iOweCents) continue;
    balance.lines.sort((a, b) => (a.month !== b.month ? (a.month < b.month ? -1 : 1) : a.description.localeCompare(b.description, 'pt-BR')));
    out.push(balance);
  }
  return out.sort((a, b) => a.person.name.localeCompare(b.person.name, 'pt-BR'));
}

/**
 * Um mês do gasto de uma pessoa (ADR-0004): as entradas dela e os "Pagar a" ela daquele mês, também
 * os já acertados e as recorrentes previstas (meses futuros), com o total de cada lado e o saldo
 * compensado (o que ela te deve menos o que você deve a ela, só do que falta).
 */
export async function personMonth(db: DB, walletId: string, personId: string, month: Month, clock: Clock): Promise<PersonMonth> {
  const p = await db.query.people.findFirst({ where: and(eq(people.id, personId), eq(people.walletId, walletId)) });
  if (!p) throw notFound('Pessoa');
  await ensureMaterialized(db, walletId, clock);
  const mine = or(and(eq(items.type, 'income'), eq(items.personId, personId)), and(eq(items.type, 'expense'), eq(items.payeePersonId, personId)));
  const recs = await db
    .select({ occ: occurrences })
    .from(occurrences)
    .innerJoin(items, eq(items.id, occurrences.itemId))
    .where(and(eq(occurrences.walletId, walletId), eq(occurrences.chargeMonth, month), isNull(items.deletedAt), ne(occurrences.status, 'canceled'), mine));
  let rows = await buildRows(db, recs.map((r) => r.occ), clock);
  const projections = (await projectionsFor(db, walletId, month, clock, 'charge')).filter((s) =>
    s.item.type === 'income' ? s.item.personId === personId : s.item.payeePersonId === personId,
  );
  if (projections.length) rows = rows.concat(await withLinks(db, projections.map((s) => projectedRow(s, null)), clock));

  const side = (): PersonMonthSide => ({ totalCents: 0, settledCents: 0, remainingCents: 0 });
  const out: PersonMonth = { person: { id: p.id, name: p.name, archived: !!p.archivedAt }, month, owesMe: side(), iOwe: side(), netCents: 0, lines: [] };
  for (const r of rows) {
    const s = r.type === 'income' ? out.owesMe : out.iOwe;
    s.totalCents += r.expectedCents;
    s.remainingCents += r.remainingCents;
    s.settledCents += r.expectedCents - r.remainingCents;
    out.lines.push({
      occurrenceId: r.id,
      itemId: r.itemId,
      type: r.type,
      description: r.description,
      installmentLabel: r.installmentLabel,
      month: r.chargeMonth,
      dueDate: r.dueDate,
      expectedCents: r.expectedCents,
      remainingCents: r.remainingCents,
      displayStatus: r.displayStatus,
      late: r.late,
      projected: r.projected,
      linkedExpense: r.reimburses,
    });
  }
  out.netCents = out.owesMe.remainingCents - out.iOwe.remainingCents;
  // Primeiro o que falta, depois por data p/ pagamento e nome.
  out.lines.sort((a, b) => {
    if (!a.remainingCents !== !b.remainingCents) return a.remainingCents ? -1 : 1;
    if (a.dueDate !== b.dueDate) return !a.dueDate ? 1 : !b.dueDate ? -1 : a.dueDate < b.dueDate ? -1 : 1;
    return a.description.localeCompare(b.description, 'pt-BR');
  });
  return out;
}

/** Entradas da pessoa sem vínculo vivo, para "Vincular entrada existente". */
export async function listUnlinkedIncomes(db: DB, walletId: string, personId: string, clock: Clock): Promise<UnlinkedIncome[]> {
  const person = await db.query.people.findFirst({ where: and(eq(people.id, personId), eq(people.walletId, walletId)) });
  if (!person) throw notFound('Pessoa');
  return db.transaction(async (tx) => {
    const list = await unlinkedIncomes(tx, walletId, personId);
    const out: UnlinkedIncome[] = [];
    for (const i of list) {
      // Recorrente encerrada há tempo não interessa para um gasto de agora.
      if (i.form === 'recurring' && i.endMonth && i.endMonth < addMonths(clock.currentMonth, -12)) continue;
      out.push({
        id: i.id,
        description: i.description,
        form: i.form,
        installmentLabel: i.form === 'installment' ? `${i.installments}x` : i.form === 'recurring' ? 'Recorrente' : 'Única',
        amountCents: await itemAmount(tx, i),
        startMonth: i.startMonth,
      });
    }
    return out;
  });
}
