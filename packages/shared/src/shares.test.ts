import { describe, expect, it } from 'vitest';
import { itemCreateInput, itemEditInput, propagateToShare, shareInput, splitInstallments, type ReimbursedExpense } from './index';

/** Partes de "Gasto de outra pessoa" e de "Dividir gasto" (ADR-0004). */
const PERSON = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const CARD = '33333333-3333-4333-8333-333333333333';
const ANA = '44444444-4444-4444-8444-444444444444';
const JOAO = '55555555-5555-4555-8555-555555555555';
const base = { description: 'Tênis', amountCents: 30000, personId: PERSON } as const;
const expense = (e: Partial<ReimbursedExpense> & Pick<ReimbursedExpense, 'form' | 'method'>): ReimbursedExpense => ({ ...base, ...e });
const valid = (i: object) => expect(itemCreateInput.safeParse(i).success).toBe(true);

describe('partes: entrada de cada parte (shareInput)', () => {
  it('única: valor, método e pessoa da parte; datas e conta da despesa', () => {
    const r = shareInput(expense({ form: 'single', method: 'boleto', date: '2026-11-03', dueDate: '2026-11-20', accountId: ACCOUNT }), {
      personId: ANA,
      amountCents: 3000,
      method: 'transfer',
    });
    expect(r).toMatchObject({ type: 'income', form: 'single', amountCents: 3000, method: 'transfer', personId: ANA, accountId: ACCOUNT, date: '2026-11-20', dueDate: '2026-11-20' });
    valid(r);
  });

  it('única no crédito: dia da compra no mês do gasto, sem conta', () => {
    const r = shareInput(expense({ form: 'single', method: 'credit', date: '2026-10-30', chargeMonth: '2026-11', accountId: CARD }), { personId: ANA, amountCents: 3000, method: 'pix' });
    expect(r).toMatchObject({ accountId: null, date: '2026-11-30', method: 'pix', amountCents: 3000 });
    valid(r);
  });

  it('parcelada: o valor da parte é o total, dividido nas mesmas parcelas (sobra na última)', () => {
    const r = shareInput(expense({ form: 'installment', method: 'credit', installments: 3, amountCents: 60000, date: '2026-11-12', chargeMonth: '2026-11', accountId: CARD }), {
      personId: ANA,
      amountCents: 20000,
      method: 'pix',
    });
    expect(r).toMatchObject({ form: 'installment', installments: 3, amountCents: 20000, date: '2026-11-12' });
    expect(splitInstallments(r.amountCents, r.installments!)).toEqual([6666, 6666, 6668]);
    valid(r);
  });

  it('recorrente: dividida tem valor fixo; gasto de outra pessoa varia como a despesa', () => {
    const rec = expense({ form: 'recurring', method: 'boleto', startMonth: '2026-11', day: 10, variableAmount: true, accountId: ACCOUNT });
    expect(shareInput(rec, { personId: ANA, amountCents: 5000, method: 'pix' })).toMatchObject({ variableAmount: false, amountCents: 5000, day: 10, startMonth: '2026-11' });
    expect(shareInput(rec, { personId: ANA, amountCents: 30000, method: 'pix' }, 'third_party')).toMatchObject({ variableAmount: true });
    valid(shareInput(rec, { personId: ANA, amountCents: 5000, method: 'pix' }));
  });
});

describe('partes: estrutura repassada (propagateToShare)', () => {
  const editOk = (e: ReturnType<typeof propagateToShare>) =>
    expect(itemEditInput.safeParse({ ...e, occurrenceId: 'x', description: 'Tênis', categoryId: null }).success).toBe(true);

  it('parcelada fora do crédito: a 1ª parcela como data desta parcela', () => {
    const e = propagateToShare(expense({ form: 'installment', method: 'boleto', installments: 4, date: '2026-11-10', accountId: ACCOUNT }), {
      personId: ANA,
      amountCents: 20000,
      method: 'pix',
    });
    expect(e).toEqual({
      type: 'income',
      form: 'installment',
      method: 'pix',
      accountId: ACCOUNT,
      amountCents: 20000,
      personId: ANA,
      installments: 4,
      variableAmount: false,
      date: '2026-11-10',
      dueDate: '2026-11-10',
      startMonth: null,
      day: null,
    });
    editOk(e);
  });

  it('recorrente no crédito: mês do gasto da 1ª cobrança e dia da cobrança', () => {
    const e = propagateToShare(expense({ form: 'recurring', method: 'credit', startMonth: '2026-11', day: 28, chargeMonth: '2026-12', accountId: CARD }), {
      personId: ANA,
      amountCents: 5000,
      method: 'pix',
    });
    expect(e).toMatchObject({ form: 'recurring', startMonth: '2026-12', day: 28, date: null, dueDate: null, accountId: null, variableAmount: false });
    editOk(e);
  });

  it('única: a data do recebimento nos dois campos', () => {
    const e = propagateToShare(expense({ form: 'single', method: 'pix', date: '2026-11-03' }), { personId: ANA, amountCents: 30000, method: 'pix' }, 'third_party');
    expect(e).toMatchObject({ form: 'single', date: '2026-11-03', dueDate: '2026-11-03', installments: null });
    editOk(e);
  });
});

describe('opções de terceiros: validação', () => {
  const ok = { type: 'expense', form: 'single', description: 'Jantar', method: 'pix', amountCents: 9000, date: '2026-11-03' } as const;
  const issues = (i: object) => {
    const r = itemCreateInput.safeParse(i);
    return r.success ? {} : Object.fromEntries(r.error.issues.map((x) => [x.path.join('.'), x.message]));
  };
  const part = (personId: string, amountCents: number) => ({ personId, amountCents, method: 'pix' });

  it('divisão: soma até o total, pessoas distintas, pessoa obrigatória', () => {
    expect(issues({ ...ok, mode: 'split', shares: [part(ANA, 3000), part(JOAO, 3000)] })).toEqual({});
    expect(issues({ ...ok, mode: 'split', shares: [part(ANA, 4500), part(JOAO, 4500)] })).toEqual({});
    expect(issues({ ...ok, mode: 'split', shares: [part(ANA, 5000), part(JOAO, 5000)] })).toEqual({ shares: 'As partes somam mais que o valor da despesa.' });
    expect(issues({ ...ok, mode: 'split', shares: [part(ANA, 1000), part(ANA, 1000)] })).toEqual({ shares: 'Essa pessoa já tem uma parte.' });
    expect(issues({ ...ok, mode: 'split', shares: [{ amountCents: 1000, method: 'pix' }] })).toEqual({ 'shares.0.personId': 'Escolha a pessoa.' });
    expect(issues({ ...ok, mode: 'split', shares: [] })).toEqual({ shares: 'Adicione pelo menos uma pessoa.' });
  });

  it('as opções se excluem', () => {
    const msg = 'Escolha só uma opção: gasto de outra pessoa, dividir ou pagar a outra pessoa.';
    expect(issues({ ...ok, createReimbursement: true, personId: ANA, mode: 'split', shares: [part(JOAO, 100)] })).toEqual({ shares: msg });
    expect(issues({ ...ok, payeePersonId: ANA, mode: 'split', shares: [part(JOAO, 100)] })).toEqual({ shares: msg });
    expect(issues({ ...ok, payeePersonId: ANA, createReimbursement: true, personId: JOAO })).toEqual({ shares: msg });
  });

  it('pagar a: só fora do crédito e só na despesa', () => {
    expect(issues({ ...ok, payeePersonId: ANA })).toEqual({});
    expect(issues({ ...ok, method: 'credit', accountId: CARD, payeePersonId: ANA })).toEqual({ payeePersonId: 'Pagar a outra pessoa não vale no crédito.' });
    expect(issues({ ...ok, type: 'income', payeePersonId: ANA })).toHaveProperty('payeePersonId');
  });

  it('gasto de outra pessoa pelas partes: exatamente uma; recorrente fora do crédito pede o dia', () => {
    expect(issues({ ...ok, mode: 'third_party', shares: [part(ANA, 9000)] })).toEqual({});
    expect(issues({ ...ok, mode: 'third_party', shares: [part(ANA, 9000), part(JOAO, 1)] })).toEqual({ shares: 'Gasto de outra pessoa tem uma pessoa só.' });
    expect(issues({ ...ok, form: 'recurring', date: undefined, startMonth: '2026-11', mode: 'split', shares: [part(ANA, 100)] })).toEqual({
      day: 'Informe o dia: o reembolso usa o mesmo dia.',
    });
  });
});
