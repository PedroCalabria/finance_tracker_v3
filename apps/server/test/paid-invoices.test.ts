import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client, TestEnv } from './helpers';
import { invoiceByRef, setup, signedIn } from './helpers';
import { invoicePdf, multipart, statementPdf } from './import-helpers';

/**
 * Faturas pagas editáveis, faturas passadas pagas automaticamente e itens da fatura
 * (ADR-0005; changes `faturas-pagas-editaveis`). Hoje nos testes: 03/11/2026.
 */
let env: TestEnv;
let c: Client;

type Row = Record<string, any>;
const occ = async (month: string, type = 'expense'): Promise<Row[]> => (await c.get(c.w(`/occurrences?month=${month}&type=${type}`))).json();
const find = (rows: Row[], d: string, month?: string) => rows.find((r) => r.description === d && (!month || r.competenceMonth === month)) as Row;
const invoice = async (month: string, account: string): Promise<Row> => (await invoiceByRef(c, month, account)) as Row;
/** Fatura pelo id, mesmo vazia (a listagem esconde as vazias). */
const invoiceRow = async (month: string, account: string): Promise<Row | undefined> => invoice(month, account);
const card = async (name: string, closingDay = 3, dueDay = 10, bank = 'Banco Teste') =>
  (await c.post(c.w('/accounts'), { name, bank, kind: 'credit_card', closingDay, dueDay })).json().id as string;
const create = async (body: Record<string, unknown>) => {
  const res = await c.post(c.w('/items'), { type: 'expense', form: 'single', method: 'credit', ...body });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json();
};
const detail = async (id: string) => (await c.get(c.w(`/items/${id}`))).json();
const payInvoice = async (inv: Row, realAmountCents: number, amountCents = realAmountCents) => {
  const res = await c.post(c.w(`/invoices/${inv.id}/payments`), { realAmountCents, amountCents, paidAt: '2026-11-03' });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json();
};
/** O ajuste da fatura (pelo mês do vencimento); a linha fica no mês dos gastos da fatura (ADR-0005). */
const adjustmentOf = async (month: string, account: string) => {
  const inv = await invoice(month, account);
  return (await occ(inv.chargeMonth)).find((r) => r.description === 'Ajuste da fatura' && r.account?.id === account && r.invoice?.referenceMonth === month)?.expectedCents as
    | number
    | undefined;
};
/** Corpo da edição como a tela envia, com as mudanças por cima. */
const edit = async (row: Row, changes: Record<string, unknown>) => {
  const item = await detail(row.itemId);
  const dates =
    item.form === 'recurring'
      ? { startMonth: item.startMonth, day: item.method === 'credit' ? Number(item.entryDate.slice(8, 10)) : item.dueDay }
      : item.form === 'installment' && item.method !== 'credit'
        ? { dueDate: row.dueDate }
        : { date: item.entryDate, dueDate: row.invoice ? null : row.dueDate };
  return c.put(c.w(`/items/${row.itemId}`), {
    occurrenceId: row.id,
    type: item.type,
    form: item.form,
    description: item.description,
    categoryId: item.categoryId,
    method: item.method,
    accountId: item.accountId,
    amountCents: item.form === 'installment' ? item.totalCents : row.expectedCents,
    installments: item.installments,
    occurrenceCents: item.form === 'installment' ? row.expectedCents : undefined,
    variableAmount: item.variableAmount,
    ...dates,
    note: row.note,
    version: row.version,
    ...changes,
  });
};
const ok = async (p: Promise<{ statusCode: number; body: string }>) => {
  const res = await p;
  if (res.statusCode >= 300) throw new Error(res.body);
  return res;
};

beforeAll(async () => {
  env = await setup();
  c = await signedIn(env);
});
afterAll(async () => env.close());

describe('fatura paga aceita mudanças: o ajuste mantém o total pago', () => {
  let beta: string;

  beforeAll(async () => {
    // Fecha dia 3, vence dia 10: compras de 03/10 a 02/11 na fatura de nov/2026 (mês atual).
    beta = await card('Beta');
    await create({ description: 'Mercado', accountId: beta, amountCents: 5000, date: '2026-10-10' });
    await create({ description: 'Farmácia', accountId: beta, amountCents: 4000, date: '2026-10-12' });
    await payInvoice(await invoice('2026-11', beta), 10000);
    expect(await adjustmentOf('2026-11', beta)).toBe(1000);
  });

  it('corrigir um valor errado diminui o ajuste', async () => {
    await ok(edit(find(await occ('2026-10'), 'Mercado'), { amountCents: 5500 }));
    expect(await adjustmentOf('2026-11', beta)).toBe(500);
    expect(await invoice('2026-11', beta)).toMatchObject({ status: 'paid', totalCents: 10000 });
  });

  it('compra esquecida que cai na fatura paga: o ajuste some', async () => {
    await create({ description: 'Anuidade', accountId: beta, amountCents: 500, date: '2026-10-20' });
    expect(await adjustmentOf('2026-11', beta)).toBeUndefined();
    expect(await invoice('2026-11', beta)).toMatchObject({ status: 'paid', totalCents: 10000, paidCents: 10000 });
  });

  it('excluir uma compra da fatura paga: o ajuste cobre a diferença', async () => {
    const res = await c.del(c.w(`/items/${find(await occ('2026-10'), 'Farmácia').itemId}`));
    expect(res.statusCode).toBe(204);
    expect(await adjustmentOf('2026-11', beta)).toBe(4000);
    expect(await invoice('2026-11', beta)).toMatchObject({ status: 'paid', totalCents: 10000 });
  });

  it('mudar a data da compra leva a compra para outra fatura; as duas pontas se acertam', async () => {
    await ok(edit(find(await occ('2026-10'), 'Mercado'), { date: '2026-11-05' }));
    const moved = find(await occ('2026-11'), 'Mercado');
    expect(moved.invoice.referenceMonth).toBe('2026-12');
    expect(await adjustmentOf('2026-11', beta)).toBe(9500);
    expect(await invoice('2026-11', beta)).toMatchObject({ status: 'paid', totalCents: 10000 });
  });

  it('fatura encerrada (paga em parte): o ajuste muda e o saldo levado não', async () => {
    const gama = await card('Gama');
    await create({ description: 'TV', accountId: gama, amountCents: 20000, date: '2026-11-05' });
    await payInvoice(await invoice('2026-12', gama), 20000, 15000);
    await ok(edit(find(await occ('2026-11'), 'TV'), { amountCents: 21000 }));
    expect(await adjustmentOf('2026-12', gama)).toBe(-1000);
    expect(await invoice('2026-12', gama)).toMatchObject({ status: 'carried', totalCents: 20000 });
    // O saldo vai para a fatura de jan (compras de dezembro): a linha fica em dezembro.
    const carry = (await occ('2026-12')).find((r) => r.description.startsWith('Saldo restante') && r.account?.id === gama);
    expect(carry?.expectedCents).toBe(5000);
  });
});

describe('edição estrutural, cancelamentos e mover com faturas pagas', () => {
  let delta: string;
  let epsilon: string;

  beforeAll(async () => {
    delta = await card('Delta');
    epsilon = await card('Epsilon');
  });

  it('mudar o nº de parcelas: as faturas pagas ganham o ajuste e as ocorrências mantêm o id', async () => {
    // 10 parcelas de R$ 100,00 nas faturas de nov/2026 a ago/2027.
    await create({ description: 'Sofá', form: 'installment', installments: 10, accountId: delta, amountCents: 100000, date: '2026-10-10' });
    const nov = await invoice('2026-11', delta);
    const dec = await invoice('2026-12', delta);
    await payInvoice(nov, nov.totalCents);
    await payInvoice(dec, dec.totalCents);
    const first = find(await occ('2026-10'), 'Sofá');
    const res = await edit(first, { installments: 8 });
    expect(res.statusCode).toBe(200);
    const after = find(await occ('2026-10'), 'Sofá');
    expect([after.id, after.installmentLabel, after.expectedCents]).toEqual([first.id, '1/8', 12500]);
    expect(await adjustmentOf('2026-11', delta)).toBe(-2500);
    expect(await adjustmentOf('2026-12', delta)).toBe(-2500);
    expect(await invoice('2026-11', delta)).toMatchObject({ status: 'paid', totalCents: 10000 });
  });

  it('cancelar as parcelas futuras também cancela as que estão em fatura paga', async () => {
    const sofa = find(await occ('2026-10'), 'Sofá');
    const res = await c.post(c.w(`/items/${sofa.itemId}/cancel`));
    expect(res.statusCode).toBe(200);
    expect(res.json().occurrences.every((o: Row) => o.status === 'canceled')).toBe(true);
    expect(await adjustmentOf('2026-11', delta)).toBe(10000);
    expect(await invoice('2026-11', delta)).toMatchObject({ status: 'paid', totalCents: 10000 });
  });

  it('trocar o cartão de uma compra numa fatura paga', async () => {
    await create({ description: 'Bicicleta', accountId: delta, amountCents: 20000, date: '2026-10-15' });
    const before = await invoice('2026-11', delta);
    const res = await edit(find(await occ('2026-10'), 'Bicicleta'), { accountId: epsilon });
    expect(res.statusCode).toBe(200);
    expect(find(await occ('2026-10'), 'Bicicleta').account.id).toBe(epsilon);
    expect(await invoice('2026-11', delta)).toMatchObject({ status: 'paid', totalCents: before.totalCents - 20000 + 20000 });
    expect(await invoice('2026-11', epsilon)).toMatchObject({ status: 'open', itemsCents: 20000 });
  });

  it('"Este e os próximos" com a cobrança numa fatura paga', async () => {
    const zeta = await card('Zeta');
    // Cobranças: 05/10 (fatura de nov), 05/11 (dez) e 05/12 (jan, prevista).
    await create({ description: 'Streaming', form: 'recurring', accountId: zeta, amountCents: 3000, startMonth: '2026-10', day: 5 });
    const dec = await invoice('2026-12', zeta);
    await payInvoice(dec, dec.totalCents);
    const decRow = find(await occ('2026-11'), 'Streaming');
    expect(decRow.invoice.referenceMonth).toBe('2026-12');
    const res = await c.post(c.w(`/items/${decRow.itemId}/end`), { occurrenceId: decRow.id });
    expect(res.statusCode).toBe(200);
    expect(await adjustmentOf('2026-12', zeta)).toBe(3000);
    expect(await invoice('2026-12', zeta)).toMatchObject({ status: 'paid', totalCents: 3000 });

    // Mover uma compra para a fatura paga: o ajuste acompanha.
    await create({ description: 'Livro', accountId: zeta, amountCents: 4000, date: '2026-10-20' });
    const livro = find(await occ('2026-10'), 'Livro');
    expect((await c.patch(c.w(`/occurrences/${livro.id}/invoice`), { referenceMonth: '2026-12' })).statusCode).toBe(200);
    expect(await adjustmentOf('2026-12', zeta)).toBe(-1000);
    expect(await invoice('2026-12', zeta)).toMatchObject({ status: 'paid', totalCents: 3000 });
  });
});

describe('faturas passadas pagas automaticamente', () => {
  let alfa: string;

  beforeAll(async () => {
    alfa = await card('Alfa');
  });

  it('compra única antiga: a fatura passada fica paga automaticamente, pela soma, no vencimento', async () => {
    // 15/09 vai para a fatura que fecha em 03/10 e vence em 10/10.
    await create({ description: 'Tênis', accountId: alfa, amountCents: 12000, date: '2026-09-15' });
    const oct = await invoice('2026-10', alfa);
    expect([oct.status, oct.automatic, oct.paidCents, oct.realAmountCents, oct.payments.map((p: Row) => p.paidAt)]).toEqual(['paid', true, 12000, null, ['2026-10-10']]);
    expect(oct.late).toBe(false);
  });

  it('segunda compra na mesma fatura e correção de valor: o pagamento acompanha, sem ajuste', async () => {
    await create({ description: 'Camisa', accountId: alfa, amountCents: 8000, date: '2026-09-20' });
    expect(await invoice('2026-10', alfa)).toMatchObject({ status: 'paid', automatic: true, paidCents: 20000 });
    await ok(edit(find(await occ('2026-09'), 'Camisa'), { amountCents: 9000 }));
    expect(await invoice('2026-10', alfa)).toMatchObject({ status: 'paid', automatic: true, paidCents: 21000, totalCents: 21000 });
    expect(await adjustmentOf('2026-10', alfa)).toBeUndefined();
  });

  it('desfazer o pagamento automático reabre; outra compra não paga de novo; pagar à mão vale', async () => {
    const oct = await invoice('2026-10', alfa);
    expect((await c.del(c.w(`/invoice-payments/${oct.payments[0].id}`))).statusCode).toBe(204);
    expect(await invoice('2026-10', alfa)).toMatchObject({ status: 'open', late: true });
    await create({ description: 'Meia', accountId: alfa, amountCents: 1000, date: '2026-09-25' });
    expect(await invoice('2026-10', alfa)).toMatchObject({ status: 'open', itemsCents: 22000 });
    const paid = await payInvoice(await invoice('2026-10', alfa), 22500);
    expect([paid.status, paid.automatic]).toEqual(['paid', false]);
    expect(await adjustmentOf('2026-10', alfa)).toBe(500);
  });

  it('a fatura do mês atual não é paga automaticamente', async () => {
    await create({ description: 'Jantar', accountId: alfa, amountCents: 7000, date: '2026-10-15' });
    expect(await invoice('2026-11', alfa)).toMatchObject({ status: 'open', automatic: false });
  });

  it('a única compra sai da fatura: o pagamento automático é removido', async () => {
    const eta = await card('Eta');
    const item = await create({ description: 'Relógio', accountId: eta, amountCents: 5000, date: '2026-08-15' });
    expect(await invoice('2026-09', eta)).toMatchObject({ status: 'paid', automatic: true });
    expect((await c.del(c.w(`/items/${item.id}`))).statusCode).toBe(204);
    // Vazia, sai da listagem; a de setembro não aparece como atrasada no mês atual.
    expect(await invoiceRow('2026-09', eta)).toMatchObject({ status: 'open', paidCents: 0, payments: [] });
    expect((await invoiceRow('2026-09', eta))!.late).toBe(false);
  });

  it('recorrente com início no passado: as faturas passadas ficam pagas automaticamente', async () => {
    const theta = await card('Theta');
    // Cobranças em 20/08 (fatura de set), 20/09 (out), 20/10 (nov, mês atual).
    await create({ description: 'Academia', form: 'recurring', accountId: theta, amountCents: 3000, startMonth: '2026-08', day: 20 });
    expect(await invoice('2026-09', theta)).toMatchObject({ status: 'paid', automatic: true, paidCents: 3000 });
    expect(await invoice('2026-10', theta)).toMatchObject({ status: 'paid', automatic: true, paidCents: 3000 });
    expect(await invoice('2026-11', theta)).toMatchObject({ status: 'open' });
  });

  it('parcelada antiga no crédito de outra pessoa: faturas automáticas; o reembolso segue "já foram devolvidas?"', async () => {
    const kappa = await card('Kappa');
    const maria = (await c.post(c.w('/people'), { name: 'Maria' })).json().id;
    const expense = await create({
      description: 'Geladeira da Maria',
      form: 'installment',
      installments: 3,
      accountId: kappa,
      amountCents: 30000,
      date: '2026-08-10',
      personId: maria,
      createReimbursement: true,
      pastInstallmentsPaid: false,
    });
    expect(await invoice('2026-09', kappa)).toMatchObject({ status: 'paid', automatic: true });
    expect(await invoice('2026-10', kappa)).toMatchObject({ status: 'paid', automatic: true });
    const reimbursement = (await detail(expense.id)).reimbursements[0];
    const income = await detail(reimbursement.id);
    expect(income.occurrences.map((o: Row) => o.status)).toEqual(['pending', 'pending', 'pending']);
  });
});

describe('importação com fatura paga automaticamente', () => {
  let bbCard: string;
  let conta: string;

  const send = async (file: Buffer) => {
    const { payload, headers } = multipart(file, 'arquivo.pdf');
    return env.app.inject({ method: 'POST', url: c.w('/imports/preview'), payload, headers: { ...headers, cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
  };
  const decisionsOf = (lines: Row[]) =>
    lines
      .filter((l) => l.suggestion.action !== 'already')
      .map((l) => {
        const s = l.suggestion;
        const base: Row = { index: l.index, action: s.action };
        if (s.action === 'match') base.occurrenceId = s.target.occurrenceId;
        if (s.action === 'invoice_payment') base.invoiceId = s.target.invoiceId;
        if (s.action === 'create') base.create = { description: s.create.description, categoryId: s.create.categoryId, method: s.create.method };
        return base;
      });

  beforeAll(async () => {
    bbCard = await card('Ourocard', 25, 5, 'Banco do Brasil');
    conta = (await c.post(c.w('/accounts'), { name: 'Conta BB', bank: 'Banco do Brasil', kind: 'account' })).json().id;
    // 10/09 vai para a fatura que fecha em 25/09 e vence em 05/10: paga automaticamente.
    await create({ description: 'Mercado', accountId: bbCard, amountCents: 25000, date: '2026-09-10' });
    expect(await invoice('2026-10', bbCard)).toMatchObject({ status: 'paid', automatic: true });
  });

  it('a fatura importada sem pagamento concilia e volta paga automaticamente, com o valor real do banco', async () => {
    const pdf = invoicePdf({
      due: '05/10/2026',
      closing: '25/09/2026',
      lines: [
        { dm: '10/09', desc: 'MERCADO BOM', cents: 25000, section: 'Supermercados' },
        { dm: '15/09', desc: 'LOJA NOVA', cents: 1500, section: 'Lazer' },
      ],
    });
    const preview = (await send(pdf)).json();
    const sugg = (await c.post(c.w('/imports/suggest'), { token: preview.token, accountId: bbCard })).json();
    expect(sugg.invoice.status).toBe('open');
    expect(sugg.lines.map((l: Row) => l.suggestion.action)).toEqual(['match', 'create']);
    const res = await c.post(c.w('/imports/confirm'), { token: preview.token, accountId: bbCard, decisions: decisionsOf(sugg.lines), invoice: { useBankDates: false, realAmountCents: 27000 } });
    expect(res.statusCode).toBe(200);
    const oct = await invoice('2026-10', bbCard);
    expect([oct.status, oct.automatic, oct.realAmountCents, oct.paidCents, oct.totalCents]).toEqual(['paid', true, 27000, 27000, 27000]);
    expect(await adjustmentOf('2026-10', bbCard)).toBe(500);
  });

  it('o pagamento do extrato substitui o automático', async () => {
    const file = statementPdf({ start: '01/10/2026', end: '31/10/2026', opening: 100000, lines: [{ date: '05/10/2026', doc: '7001', h1: 'Pagto cartão crédito', cents: -27000 }] });
    const preview = (await send(file)).json();
    const sugg = (await c.post(c.w('/imports/suggest'), { token: preview.token, accountId: conta })).json();
    expect(sugg.lines[0].suggestion).toMatchObject({ action: 'invoice_payment', target: expect.objectContaining({ referenceMonth: '2026-10', alreadyPaid: null }) });
    const res = await c.post(c.w('/imports/confirm'), { token: preview.token, accountId: conta, decisions: decisionsOf(sugg.lines) });
    expect(res.statusCode).toBe(200);
    const oct = await invoice('2026-10', bbCard);
    expect([oct.status, oct.automatic, oct.payments.map((p: Row) => [p.paidAt, p.amountCents])]).toEqual(['paid', false, [['2026-10-05', 27000]]]);
  });
});

describe('itens da fatura', () => {
  let lambda: string;

  beforeAll(async () => {
    lambda = await card('Lambda');
    // Parcela 4/10 na fatura de nov (compra de 12/07); compra única e recorrente de outubro.
    await create({ description: 'Notebook', form: 'installment', installments: 10, accountId: lambda, amountCents: 300000, date: '2026-07-12' });
    await create({ description: 'Café', accountId: lambda, amountCents: 1500, date: '2026-10-20' });
    await create({ description: 'Nuvem', form: 'recurring', accountId: lambda, amountCents: 990, startMonth: '2026-10', day: 25 });
  });

  it('lista os lançamentos pela data da compra, com o ajuste no fim', async () => {
    const nov = await invoice('2026-11', lambda);
    await payInvoice(nov, nov.totalCents + 1000);
    const res = await c.get(c.w(`/invoices/${nov.id}/items`));
    expect(res.statusCode).toBe(200);
    expect(res.json().map((r: Row) => [r.description, r.installmentLabel, r.purchaseDate, r.person, r.amountCents, r.projected])).toEqual([
      ['Notebook', '4/10', '2026-07-12', null, 30000, false],
      ['Café', 'Única', '2026-10-20', null, 1500, false],
      ['Nuvem', 'Recorrente', '2026-10-25', null, 990, false],
      ['Ajuste da fatura', 'Única', null, null, 1000, false],
    ]);
  });

  it('numa fatura futura, as recorrentes previstas', async () => {
    const jan = await invoice('2027-01', lambda);
    const rows = (await c.get(c.w(`/invoices/${jan.id}/items`))).json();
    expect(rows.map((r: Row) => [r.description, r.installmentLabel, r.purchaseDate, r.projected])).toEqual([
      ['Notebook', '6/10', '2026-07-12', false],
      ['Nuvem', 'Recorrente', '2026-12-25', true],
    ]);
  });

  it('fatura de outra carteira: 404', async () => {
    const nov = await invoice('2026-11', lambda);
    const other = await signedIn(env, 'outra@example.com', 'Outra');
    expect((await other.get(other.w(`/invoices/${nov.id}/items`))).statusCode).toBe(404);
  });
});
