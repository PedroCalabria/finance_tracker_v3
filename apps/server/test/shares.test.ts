import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client, TestEnv } from './helpers';
import { setup, signedIn } from './helpers';

/**
 * Divisão de despesa, "Pagar a outra pessoa", responsabilidade na edição, vínculos nas linhas e
 * a tela Pessoas (ADR-0004). Hoje: 03/11/2026.
 */
let env: TestEnv;
let c: Client;
let conta: string;
/** Fecha dia 25, vence dia 5. */
let nu: string;
let ana: string;
let joao: string;
let maria: string;
let carla: string;

type Row = Record<string, any>;
const occ = async (month: string, type = 'expense'): Promise<Row[]> => (await c.get(c.w(`/occurrences?month=${month}&type=${type}`))).json();
const find = (rows: Row[], d: string) => rows.find((r) => r.description === d)!;
const post = (body: Record<string, unknown>, cl: Client = c) => cl.post(cl.w('/items'), { type: 'expense', form: 'single', method: 'pix', ...body });
const create = async (body: Record<string, unknown>, cl: Client = c) => {
  const res = await post(body, cl);
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json();
};
const detail = async (id: string) => (await c.get(c.w(`/items/${id}`))).json();
const person = async (name: string) => (await c.post(c.w('/people'), { name })).json().id as string;
const part = (personId: string, amountCents: number, method = 'pix') => ({ personId, amountCents, method });
/** As partes como a tela manda na edição (com o id do reembolso que já existe). */
const partsOf = (d: Row) => d.reimbursements.map((r: Row) => ({ reimbursementId: r.id, personId: r.person.id, amountCents: r.amountCents, method: r.method }));
const incomes = async (expenseId: string) => Promise.all(((await detail(expenseId)).reimbursements as Row[]).map((r) => detail(r.id)));
const receive = async (occurrenceId: string, amountCents: number, partial = false) => {
  const res = await c.post(c.w(`/occurrences/${occurrenceId}/payments`), { paidAt: '2026-11-03', amountCents, settlement: partial ? 'partial' : undefined });
  if (res.statusCode >= 300) throw new Error(res.body);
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
    note: row.note,
    version: row.version,
    ...dates,
    ...changes,
  });
};

beforeAll(async () => {
  env = await setup();
  c = await signedIn(env);
  conta = (await c.post(c.w('/accounts'), { name: 'Conta BB', bank: 'Banco do Brasil', kind: 'account' })).json().id;
  nu = (await c.post(c.w('/accounts'), { name: 'Nubank', bank: 'Nubank', kind: 'credit_card', closingDay: 25, dueDay: 5 })).json().id;
  ana = await person('Ana');
  joao = await person('João');
  maria = await person('Maria');
  carla = await person('Carla');
});
afterAll(async () => env.close());

describe('dividir gasto no cadastro', () => {
  it('parcelada no crédito com 2 partes: a despesa fica "Eu" e cada parte vira uma entrada nas mesmas parcelas', async () => {
    const e = await create({
      form: 'installment',
      method: 'credit',
      accountId: nu,
      description: 'Geladeira',
      amountCents: 60000,
      installments: 3,
      date: '2026-11-12',
      mode: 'split',
      shares: [part(ana, 20000), part(joao, 10000, 'transfer')],
    });
    expect(e.person).toBeNull();
    expect(e.reimbursements.map((r: Row) => [r.person.name, r.amountCents, r.method])).toEqual([
      ['Ana', 20000, 'pix'],
      ['João', 10000, 'transfer'],
    ]);
    const [a, j] = await incomes(e.id);
    expect(a.occurrences.map((o: Row) => o.expectedCents)).toEqual([6666, 6666, 6668]);
    expect(j.occurrences.map((o: Row) => o.expectedCents)).toEqual([3333, 3333, 3334]);
    expect(a).toMatchObject({ type: 'income', method: 'pix', person: { name: 'Ana' }, reimburses: { id: e.id } });
    expect(j.method).toBe('transfer');
  });

  it('recorrente com valor variável: a parte é fixa', async () => {
    const e = await create({ form: 'recurring', method: 'boleto', accountId: conta, description: 'Luz', amountCents: 20000, variableAmount: true, startMonth: '2026-11', day: 10, mode: 'split', shares: [part(ana, 5000)] });
    const [a] = await incomes(e.id);
    expect(a).toMatchObject({ form: 'recurring', amountCents: 5000, variableAmount: false, dueDay: 10 });
  });

  it('recusas: soma acima do total, pessoa repetida, opções combinadas; nada é gravado', async () => {
    const bad = async (body: Record<string, unknown>) => {
      const res = await post({ description: 'Recusado', amountCents: 9000, date: '2026-11-04', ...body });
      expect(res.statusCode).toBe(400);
      return res.json().error;
    };
    expect((await bad({ mode: 'split', shares: [part(ana, 5000), part(joao, 5000)] })).message).toBe('As partes somam mais que o valor da despesa.');
    expect((await bad({ mode: 'split', shares: [part(ana, 1000), part(ana, 1000)] })).message).toBe('Essa pessoa já tem uma parte.');
    expect((await bad({ mode: 'split', shares: [part(ana, 1000)], payeePersonId: carla })).message).toBe('Escolha só uma opção: gasto de outra pessoa, dividir ou pagar a outra pessoa.');
    expect((await bad({ createReimbursement: true, personId: ana, mode: 'split', shares: [part(joao, 1000)] })).code).toBe('validation');
    expect(find(await occ('2026-11'), 'Recusado')).toBeUndefined();
  });

  it('parte com pessoa de outra carteira é recusada sem gravar nada', async () => {
    const other = await signedIn(env, 'outra@financas.local');
    const stranger = (await other.post(other.w('/people'), { name: 'Estranha' })).json().id;
    const res = await post({ description: 'Estranho', amountCents: 9000, date: '2026-11-04', mode: 'split', shares: [part(stranger, 1000)] });
    expect(res.statusCode).toBe(400);
    expect(find(await occ('2026-11'), 'Estranho')).toBeUndefined();
  });

  it('o cadastro antigo (createReimbursement + personId) continua funcionando', async () => {
    const e = await create({ description: 'Ingresso', amountCents: 7000, date: '2026-11-04', personId: maria, createReimbursement: true });
    expect(e.person).toMatchObject({ name: 'Maria' });
    expect(e.reimbursements).toMatchObject([{ person: { name: 'Maria' }, amountCents: 7000, method: 'pix' }]);
  });
});

describe('pagar a outra pessoa', () => {
  it('no Pix: fica "Eu", com payee, sem lançamento vinculado; no crédito é recusado', async () => {
    const e = await create({ description: 'Cartão da Carla', amountCents: 15000, date: '2026-11-05', payeePersonId: carla });
    expect(e).toMatchObject({ person: null, payee: { name: 'Carla' }, reimbursements: [] });
    expect(find(await occ('2026-11'), 'Cartão da Carla').payee).toEqual({ id: carla, name: 'Carla' });
    const res = await post({ method: 'credit', accountId: nu, description: 'No crédito', amountCents: 100, date: '2026-11-05', payeePersonId: carla });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Pagar a outra pessoa não vale no crédito.');
  });

  it('na edição: passar para o crédito com payee é recusado; desmarcar grava nulo', async () => {
    const e = await create({ description: 'Pagar Carla', amountCents: 4000, date: '2026-11-06', payeePersonId: carla });
    const row = find(await occ('2026-11'), 'Pagar Carla');
    const toCredit = await edit(row, { method: 'credit', accountId: nu, dueDate: null });
    expect(toCredit.statusCode).toBe(400);
    expect(toCredit.json().error.message).toBe('Pagar a outra pessoa não vale no crédito.');
    const off = await edit(row, { payeePersonId: null });
    expect(off.statusCode).toBe(200);
    expect((await detail(e.id)).payee).toBeNull();
  });
});

describe('responsabilidade na edição', () => {
  it('Eu → terceiro cria o reembolso pelo total; terceiro → Eu exclui', async () => {
    const e = await create({ description: 'Mercado', amountCents: 8000, date: '2026-11-04' });
    const row = find(await occ('2026-11'), 'Mercado');
    const res = await edit(row, { mode: 'third_party', shares: [part(maria, 8000)] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ person: { name: 'Maria' }, reimbursements: [{ person: { name: 'Maria' }, amountCents: 8000 }] });
    const incomeId = res.json().reimbursements[0].id;

    const back = await edit(find(await occ('2026-11'), 'Mercado'), { mode: 'mine', shares: [] });
    expect(back.statusCode).toBe(200);
    expect(back.json()).toMatchObject({ person: null, reimbursements: [] });
    expect((await c.get(c.w(`/items/${incomeId}`))).statusCode).toBe(404);
    expect((await detail(e.id)).person).toBeNull();
  });

  it('reembolso já recebido recusa a remoção e nada muda', async () => {
    const e = await create({ description: 'Farmácia', amountCents: 3000, date: '2026-11-04', personId: maria, createReimbursement: true });
    const [income] = await incomes(e.id);
    await receive(income.occurrences[0].id, 3000);
    const res = await edit(find(await occ('2026-11'), 'Farmácia'), { mode: 'mine', shares: [] });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: 'reimbursement_received', message: 'O reembolso de Maria já tem recebimento. Desfaça o recebimento antes de remover.' });
    expect((await detail(e.id)).person).toMatchObject({ name: 'Maria' });
  });

  it('trocar a pessoa e mudar o valor de uma parte atualizam o reembolso no lugar', async () => {
    const e = await create({ description: 'Pizza', amountCents: 9000, date: '2026-11-04', mode: 'split', shares: [part(ana, 3000), part(joao, 3000)] });
    const d = await detail(e.id);
    const [a, j] = partsOf(d);
    const res = await edit(find(await occ('2026-11'), 'Pizza'), { mode: 'split', shares: [{ ...a, amountCents: 4000 }, { ...j, personId: maria }] });
    expect(res.statusCode).toBe(200);
    const after = res.json().reimbursements;
    expect(after.map((r: Row) => [r.id, r.person.name, r.amountCents])).toEqual([
      [a.reimbursementId, 'Ana', 4000],
      [j.reimbursementId, 'Maria', 3000],
    ]);
  });

  it('o nº de parcelas é repassado mantendo o valor de cada parte', async () => {
    const e = await create({ form: 'installment', method: 'boleto', accountId: conta, description: 'Sofá', amountCents: 60000, installments: 3, date: '2026-11-10', mode: 'split', shares: [part(ana, 20000)] });
    const res = await edit(find(await occ('2026-11'), 'Sofá'), { installments: 4 });
    expect(res.statusCode).toBe(200);
    const [a] = await incomes(e.id);
    expect(a.occurrences.map((o: Row) => [o.expectedCents, o.dueDate])).toEqual([
      [5000, '2026-11-10'],
      [5000, '2026-12-10'],
      [5000, '2027-01-10'],
      [5000, '2027-02-10'],
    ]);
  });

  it('a divisão recusa o valor da despesa abaixo da soma das partes', async () => {
    const e = await create({ description: 'Bar', amountCents: 9000, date: '2026-11-04', mode: 'split', shares: [part(ana, 3000), part(joao, 3000)] });
    const res = await edit(find(await occ('2026-11'), 'Bar'), { amountCents: 5000 });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('As partes somam mais que o valor da despesa.');
    expect(find(await occ('2026-11'), 'Bar').expectedCents).toBe(9000);
    // Mais alto: as partes ficam e a sua parte cresce.
    expect((await edit(find(await occ('2026-11'), 'Bar'), { amountCents: 10000 })).statusCode).toBe(200);
    expect((await detail(e.id)).reimbursements.map((r: Row) => r.amountCents)).toEqual([3000, 3000]);
  });

  it('a descrição acompanha quando era igual; editar só a descrição não cria reembolso', async () => {
    const e = await create({ description: 'Cinema', amountCents: 6000, date: '2026-11-04', personId: joao, createReimbursement: true });
    expect((await edit(find(await occ('2026-11'), 'Cinema'), { description: 'Cinema e pipoca' })).statusCode).toBe(200);
    expect((await detail(e.id)).reimbursements[0].description).toBe('Cinema e pipoca');

    // Gasto de outra pessoa sem reembolso (cadastro antigo): editar não cria nada.
    const old = await create({ description: 'Sem vínculo', amountCents: 2000, date: '2026-11-04', personId: maria });
    expect((await edit(find(await occ('2026-11'), 'Sem vínculo'), { description: 'Sem vínculo ainda' })).statusCode).toBe(200);
    expect((await detail(old.id)).reimbursements).toEqual([]);
  });

  it('vincular uma entrada existente da mesma pessoa, sem mudar valor nem recebimentos', async () => {
    const e = await create({ description: 'Feira', amountCents: 5000, date: '2026-11-04', personId: maria });
    expect(find(await occ('2026-11'), 'Feira').missingReimbursement).toBe(true);
    const inc = await create({ type: 'income', description: 'Maria – feira', amountCents: 4500, date: '2026-11-08', personId: maria });
    await receive(inc.occurrences[0].id, 1000, true);
    const unlinked = (await c.get(c.w(`/people/${maria}/unlinked-incomes`))).json() as Row[];
    expect(unlinked.map((u) => u.id)).toContain(inc.id);

    // Recusas: entrada de outra pessoa, uma despesa no lugar.
    const other = await create({ type: 'income', description: 'Da Ana', amountCents: 100, date: '2026-11-08', personId: ana });
    const row = find(await occ('2026-11'), 'Feira');
    expect((await edit(row, { mode: 'third_party', shares: [{ ...part(maria, 5000), linkIncomeId: other.id }] })).statusCode).toBe(400);
    expect((await edit(row, { mode: 'third_party', shares: [{ ...part(maria, 5000), linkIncomeId: e.id }] })).statusCode).toBe(400);

    const res = await edit(row, { mode: 'third_party', shares: [{ ...part(maria, 5000), linkIncomeId: inc.id }] });
    expect(res.statusCode).toBe(200);
    expect(res.json().reimbursements).toMatchObject([{ id: inc.id, amountCents: 4500, receivedCents: 1000, hasReceipts: true }]);
    expect(find(await occ('2026-11'), 'Feira').missingReimbursement).toBe(false);
    expect((await c.get(c.w(`/people/${maria}/unlinked-incomes`))).json().map((u: Row) => u.id)).not.toContain(inc.id);

    // Já é reembolso de outra despesa.
    await create({ description: 'Outra feira', amountCents: 5000, date: '2026-11-04', personId: maria });
    const res2 = await edit(find(await occ('2026-11'), 'Outra feira'), { mode: 'third_party', shares: [{ ...part(maria, 5000), linkIncomeId: inc.id }] });
    expect(res2.statusCode).toBe(400);
    expect(res2.json().error.message).toBe('Essa entrada já é reembolso de outra despesa.');
  });

  it('excluir com os reembolsos apaga todas as partes', async () => {
    const e = await create({ description: 'Churrasco', amountCents: 12000, date: '2026-11-04', mode: 'split', shares: [part(ana, 4000), part(joao, 4000)] });
    const ids = (await detail(e.id)).reimbursements.map((r: Row) => r.id);
    expect((await c.del(c.w(`/items/${e.id}?withReimbursement=1`))).statusCode).toBe(204);
    for (const id of ids) expect((await c.get(c.w(`/items/${id}`))).statusCode).toBe(404);
  });
});

describe('"isso é meu"', () => {
  it('na única parte: exclui a entrada e a despesa fica "Eu"', async () => {
    const e = await create({ description: 'Teatro', amountCents: 8000, date: '2026-11-04', personId: joao, createReimbursement: true });
    const incomeId = (await detail(e.id)).reimbursements[0].id;
    const res = await c.post(c.w(`/items/${incomeId}/mine`));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ expenseId: e.id });
    expect((await c.get(c.w(`/items/${incomeId}`))).statusCode).toBe(404);
    expect((await detail(e.id))).toMatchObject({ person: null, reimbursements: [] });
  });

  it('numa das partes da divisão: só aquele reembolso sai', async () => {
    const e = await create({ description: 'Rodízio', amountCents: 9000, date: '2026-11-04', mode: 'split', shares: [part(ana, 3000), part(joao, 3000)] });
    const [a, j] = (await detail(e.id)).reimbursements;
    expect((await c.post(c.w(`/items/${j.id}/mine`))).statusCode).toBe(200);
    expect((await detail(e.id)).reimbursements.map((r: Row) => r.id)).toEqual([a.id]);
  });

  it('com recebimento é recusado; numa entrada comum também', async () => {
    const e = await create({ description: 'Uber', amountCents: 2500, date: '2026-11-04', personId: maria, createReimbursement: true });
    const [income] = await incomes(e.id);
    await receive(income.occurrences[0].id, 2500);
    const res = await c.post(c.w(`/items/${income.id}/mine`));
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('reimbursement_received');
    const plain = await create({ type: 'income', description: 'Salário', amountCents: 100000, date: '2026-11-05' });
    expect((await c.post(c.w(`/items/${plain.id}/mine`))).statusCode).toBe(400);
  });
});

describe('vínculos nas linhas e saldos', () => {
  it('reimbursementStatus por parcela (parcelada) e reimburses na entrada', async () => {
    const e = await create({
      form: 'installment',
      method: 'boleto',
      accountId: conta,
      description: 'Notebook',
      amountCents: 30000,
      installments: 3,
      date: '2026-11-15',
      mode: 'split',
      shares: [part(ana, 20000), part(joao, 10000)],
    });
    const [a] = await incomes(e.id);
    await receive(a.occurrences[0].id, 6666);
    expect(find(await occ('2026-11'), 'Notebook').reimbursementStatus).toEqual({ expectedCents: 9999, receivedCents: 6666, parts: 2 });
    expect(find(await occ('2026-12'), 'Notebook').reimbursementStatus).toEqual({ expectedCents: 9999, receivedCents: 0, parts: 2 });
    const incomeRow = (await occ('2026-11', 'income')).find((r) => r.itemId === a.id)!;
    expect(incomeRow.reimburses).toEqual({ itemId: e.id, description: 'Notebook' });
  });

  it('reimbursementStatus por mês na recorrente, também nos meses previstos', async () => {
    await create({ form: 'recurring', method: 'boleto', accountId: conta, description: 'Internet', amountCents: 12000, startMonth: '2026-11', day: 15, mode: 'split', shares: [part(ana, 4000)] });
    expect(find(await occ('2026-11'), 'Internet').reimbursementStatus).toEqual({ expectedCents: 4000, receivedCents: 0, parts: 1 });
    const future = find(await occ('2027-02'), 'Internet');
    expect(future.projected).toBe(true);
    expect(future.reimbursementStatus).toEqual({ expectedCents: 4000, receivedCents: 0, parts: 1 });
  });

  it('saldos por pessoa: vencido, previsto, recorrência mensal e "você deve"', async () => {
    const env2 = await signedIn(env, 'saldos@financas.local');
    const bia = (await env2.post(env2.w('/people'), { name: 'Bia' })).json().id;
    // Bia te deve: 2 parcelas (novembro e dezembro) e a recorrente mensal.
    await create({ form: 'installment', method: 'boleto', description: 'Óculos', amountCents: 20000, installments: 2, date: '2026-11-20', mode: 'split', shares: [part(bia, 10000)] }, env2);
    await create({ form: 'recurring', method: 'boleto', description: 'Streaming', amountCents: 6000, startMonth: '2026-11', day: 20, mode: 'split', shares: [part(bia, 2000)] }, env2);
    // Você deve à Bia: "Pagar a" de outubro, não pago.
    await create({ description: 'Bia pagou', amountCents: 4000, date: '2026-10-10', payeePersonId: bia }, env2);
    const res = await env2.get(env2.w('/people/balances'));
    expect(res.statusCode).toBe(200);
    const [b] = res.json() as Row[];
    expect(b.person).toMatchObject({ name: 'Bia', archived: false });
    expect(b.owesMe).toEqual({ dueCents: 5000 + 2000, upcomingCents: 5000 });
    expect(b.iOwe).toEqual({ dueCents: 4000, upcomingCents: 0 });
    expect(b.recurring).toEqual({ owesMeCents: 2000, iOweCents: 0 });
    expect(b.lines.map((l: Row) => [l.month, l.description, l.remainingCents, l.late])).toEqual([
      ['2026-10', 'Bia pagou', 4000, true],
      ['2026-11', 'Óculos', 5000, false],
      ['2026-11', 'Streaming', 2000, false],
      ['2026-12', 'Óculos', 5000, false],
    ]);
    expect(b.lines.find((l: Row) => l.description === 'Óculos').linkedExpense).toMatchObject({ description: 'Óculos' });

    // Outra carteira não vê nem usa as pessoas daqui.
    expect(((await c.get(c.w('/people/balances'))).json() as Row[]).some((x) => x.person.name === 'Bia')).toBe(false);
    expect((await c.get(c.w(`/people/${bia}/unlinked-incomes`))).statusCode).toBe(404);
  });

  it('mês de uma pessoa: itens dos dois lados, acertados, previstos e saldo compensado', async () => {
    const env3 = await signedIn(env, 'mes-pessoa@financas.local');
    const bia = (await env3.post(env3.w('/people'), { name: 'Bia' })).json().id;
    await create({ form: 'installment', method: 'boleto', description: 'Óculos', amountCents: 20000, installments: 2, date: '2026-11-20', mode: 'split', shares: [part(bia, 10000)] }, env3);
    await create({ form: 'recurring', method: 'boleto', description: 'Streaming', amountCents: 6000, startMonth: '2026-11', day: 20, mode: 'split', shares: [part(bia, 2000)] }, env3);
    await create({ description: 'Bia pagou', amountCents: 4000, date: '2026-11-10', payeePersonId: bia }, env3);
    const month = async (m: string) => {
      const res = await env3.get(env3.w(`/people/${bia}/month?month=${m}`));
      expect(res.statusCode).toBe(200);
      return res.json() as Row;
    };
    // Recebe a parcela de novembro dos óculos.
    const nov0 = await month('2026-11');
    const oculos = nov0.lines.find((l: Row) => l.description === 'Óculos');
    expect((await env3.post(env3.w(`/occurrences/${oculos.occurrenceId}/payments`), { paidAt: '2026-11-03', amountCents: 5000 })).statusCode).toBeLessThan(300);

    const nov = await month('2026-11');
    expect(nov.person).toMatchObject({ name: 'Bia' });
    expect(nov.owesMe).toEqual({ totalCents: 7000, settledCents: 5000, remainingCents: 2000 });
    expect(nov.iOwe).toEqual({ totalCents: 4000, settledCents: 0, remainingCents: 4000 });
    expect(nov.netCents).toBe(-2000);
    // O que falta primeiro (sem data p/ pagamento depois); o recebido fica no fim, com o status.
    expect(nov.lines.map((l: Row) => [l.description, l.type, l.expectedCents, l.remainingCents])).toEqual([
      ['Streaming', 'income', 2000, 2000],
      ['Bia pagou', 'expense', 4000, 4000],
      ['Óculos', 'income', 5000, 0],
    ]);
    expect(nov.lines.at(-1)).toMatchObject({ displayStatus: 'paid', linkedExpense: { description: 'Óculos' } });

    // Mês futuro: a recorrente prevista entra (não gravada).
    const jan = await month('2027-01');
    expect(jan.lines).toEqual([expect.objectContaining({ description: 'Streaming', projected: true, remainingCents: 2000, linkedExpense: expect.objectContaining({ description: 'Streaming' }) })]);
    expect(jan.netCents).toBe(2000);

    // Mês sem nada: zerado.
    expect(await month('2026-08')).toMatchObject({ lines: [], netCents: 0 });
    // Outra carteira não vê a pessoa; mês inválido é recusado.
    expect((await c.get(c.w(`/people/${bia}/month?month=2026-11`))).statusCode).toBe(404);
    expect((await env3.get(env3.w(`/people/${bia}/month?month=2026-13`))).statusCode).toBe(400);
  });
});
