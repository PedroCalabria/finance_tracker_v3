import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client, TestEnv } from './helpers';
import { invoiceByRef, setup, signedIn } from './helpers';

/**
 * Visão do mês pelo mês dos gastos (change `visao-do-mes-pelo-gasto`, ADR-0004/0005):
 * fatura no mês das compras dela, atrasados no mês deles com o aviso no mês atual e a
 * data da compra nas linhas. Hoje: 03/11/2026.
 */
let env: TestEnv;
let c: Client;

type Row = Record<string, any>;
const occ = async (month: string, cl: Client = c, type = 'expense'): Promise<Row[]> => (await cl.get(cl.w(`/occurrences?month=${month}&type=${type}`))).json();
const find = (rows: Row[], d: string) => rows.find((r) => r.description === d)!;
const invoices = async (month: string, cl: Client = c): Promise<Row[]> => (await cl.get(cl.w(`/invoices?month=${month}`))).json();
const summary = async (month: string, cl: Client = c) => (await cl.get(cl.w(`/summary?month=${month}`))).json();
const create = async (body: Record<string, unknown>, cl: Client = c) => {
  const res = await cl.post(cl.w('/items'), { type: 'expense', form: 'single', method: 'credit', ...body });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json();
};
const card = async (cl: Client, name: string, closingDay: number, dueDay: number) =>
  (await cl.post(cl.w('/accounts'), { name, bank: 'Banco', kind: 'credit_card', closingDay, dueDay })).json().id as string;

beforeAll(async () => {
  env = await setup();
  c = await signedIn(env);
});
afterAll(async () => env.close());

describe('fatura no mês dos gastos', () => {
  it('o bloco do mês mostra a fatura com as compras dele, com o vencimento', async () => {
    const nu = await card(c, 'Nu', 25, 5);
    const alfa = await card(c, 'Alfa', 3, 10);
    const nov = (await invoices('2026-11')).filter((i) => i.account.id === nu);
    expect(nov.map((i) => [i.referenceMonth, i.chargeMonth, i.purchasesFrom, i.purchasesTo, i.dueDate])).toEqual([['2026-12', '2026-11', '2026-10-25', '2026-11-24', '2026-12-05']]);
    // Cartão que fecha no começo do mês: a fatura de nov (compras de 03/10 a 02/11) fica em outubro.
    const oct = (await invoices('2026-10')).filter((i) => i.account.id === alfa);
    expect(oct.map((i) => [i.referenceMonth, i.chargeMonth, i.dueDate])).toEqual([['2026-11', '2026-10', '2026-11-10']]);
    expect((await invoices('2026-11')).some((i) => i.account.id === alfa && i.referenceMonth === '2026-11')).toBe(false);
  });

  it('ajuste no mês das compras; o pagamento sai do caixa desse mês, mesmo feito no seguinte', async () => {
    const d = await signedIn(env, 'ajuste@example.com');
    const k = await card(d, 'Kappa', 25, 5);
    await create({ accountId: k, description: 'Fone', amountCents: 10000, date: '2026-11-10' }, d);
    const dec = (await invoiceByRef(d, '2026-12', k))!;
    const res = await d.post(d.w(`/invoices/${dec.id}/payments`), { realAmountCents: 10500, amountCents: 10500, paidAt: '2026-12-05' });
    expect(res.statusCode).toBe(201);
    const adj = find(await occ('2026-11', d), 'Ajuste da fatura');
    expect([adj.expectedCents, adj.chargeMonth, adj.purchaseDate]).toEqual([500, '2026-11', null]);
    const nov = await summary('2026-11', d);
    expect(nov.expense).toMatchObject({ paidCents: 10500, forecastCents: 10500 });
    expect(nov.balance.realizedCents).toBe(-10500);
    expect((await summary('2026-12', d)).balance.realizedCents).toBe(0);
  });

  it('ajustar o fechamento recalcula o mês dos gastos da fatura e da seguinte', async () => {
    const d = await signedIn(env, 'fechamento@example.com');
    const k = await card(d, 'Lambda', 25, 5);
    const dec = (await invoiceByRef(d, '2026-12', k))!;
    // Fechando em 01/11, a fatura de dez só tem as compras de 25/10 a 31/10 (outubro); a de jan, de 01/11 a 24/12 (novembro).
    const res = await d.patch(d.w(`/invoices/${dec.id}`), { closingDate: '2026-11-01', dueDate: '2026-11-08' });
    expect(res.statusCode).toBe(200);
    expect(res.json().chargeMonth).toBe('2026-10');
    expect((await invoices('2026-11', d)).filter((i) => i.account.id === k).map((i) => i.referenceMonth)).toEqual(['2027-01']);
  });
});

describe('atrasados ficam no mês deles', () => {
  it('o mês atual não soma o que é de meses anteriores e avisa com o resumo', async () => {
    const d = await signedIn(env, 'atrasos@example.com');
    const k = await card(d, 'Mu', 25, 5);
    await create({ method: 'boleto', description: 'Conta de outubro', amountCents: 20000, date: '2026-10-10' }, d);
    await create({ type: 'income', method: 'transfer', description: 'Freela de setembro', amountCents: 30000, date: '2026-09-15' }, d);
    // 10/09 vai para a fatura de out (vence 05/10): paga sozinha, desfeita para ficar atrasada.
    await create({ accountId: k, description: 'Compra de setembro', amountCents: 8000, date: '2026-09-10' }, d);
    const oct = (await invoiceByRef(d, '2026-10', k))!;
    expect((await d.del(d.w(`/invoice-payments/${oct.payments[0].id}`))).statusCode).toBe(204);
    // 10/10 vai para a fatura de nov (compras de outubro), que vence em 05/11: ainda a vencer.
    await create({ accountId: k, description: 'Compra de outubro', amountCents: 12000, date: '2026-10-10' }, d);

    const s = await summary('2026-11', d);
    expect(s.expense).toEqual({ paidCents: 0, pendingCents: 0, lateCents: 0, forecastCents: 0 });
    expect(s.income).toMatchObject({ pendingCents: 0, lateCents: 0, forecastCents: 0 });
    expect(s.overdue).toEqual({
      expense: { count: 1, cents: 20000 },
      income: { count: 1, cents: 30000 },
      lateInvoices: { count: 1, cents: 8000 },
      upcomingInvoices: { count: 1, cents: 12000, nextDueDate: '2026-11-05' },
      oldestMonth: '2026-09',
    });
    expect((await occ('2026-11', d)).length).toBe(0);
    expect((await invoices('2026-11', d)).filter((i) => i.itemCount > 0)).toEqual([]);
    // No mês deles, com o selo de atrasado e somando.
    expect(find(await occ('2026-10', d), 'Conta de outubro').displayStatus).toBe('late');
    expect((await summary('2026-10', d)).expense).toMatchObject({ pendingCents: 20000 + 12000, lateCents: 20000 });
    expect((await summary('2026-10', d)).overdue).toBeNull();
    expect((await summary('2026-12', d)).overdue).toBeNull();
  });
});

describe('data da compra nas linhas', () => {
  it('por forma e método, igual à do modal de itens da fatura', async () => {
    const d = await signedIn(env, 'datas@example.com');
    const k = await card(d, 'Nu', 25, 5);
    await create({ accountId: k, form: 'installment', installments: 3, description: 'TV', amountCents: 90000, date: '2026-09-05' }, d);
    await create({ accountId: k, form: 'recurring', description: 'Streaming', amountCents: 3000, startMonth: '2026-10', day: 28 }, d);
    await create({ method: 'boleto', form: 'recurring', description: 'Luz', amountCents: 15000, startMonth: '2026-11', day: 10 }, d);
    await create({ method: 'boleto', description: 'Conserto', amountCents: 32000, date: '2026-11-02', dueDate: '2026-11-20' }, d);
    await create({ method: 'boleto', form: 'installment', installments: 2, description: 'Curso', amountCents: 40000, date: '2026-11-15' }, d);

    const nov = await occ('2026-11', d);
    expect(find(nov, 'TV')).toMatchObject({ installmentLabel: '3/3', purchaseDate: '2026-09-05' });
    expect(find(nov, 'Streaming').purchaseDate).toBe('2026-10-28');
    expect(find(nov, 'Luz').purchaseDate).toBe('2026-11-10');
    expect(find(nov, 'Conserto').purchaseDate).toBe('2026-11-02');
    expect(find(await occ('2026-12', d), 'Curso').purchaseDate).toBe('2026-12-15');
    // Cobrança prevista: o dia da cobrança no mês da regra.
    const jan = find(await occ('2027-01', d), 'Streaming');
    expect([jan.projected, jan.purchaseDate]).toEqual([true, '2026-12-28']);

    // O modal da fatura de dez (compras de novembro) mostra as mesmas datas, ordenado por elas.
    const dec = (await invoiceByRef(d, '2026-12', k))!;
    const items = (await d.get(d.w(`/invoices/${dec.id}/items`))).json() as Row[];
    expect(items.map((i) => [i.description, i.purchaseDate])).toEqual([
      ['TV', '2026-09-05'],
      ['Streaming', '2026-10-28'],
    ]);
  });
});
