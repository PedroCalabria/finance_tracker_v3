import { describe, expect, it } from 'vitest';
import { activeColumns, applyFilters, emptyFilters, optionsFor, type ColumnFilters, type OccurrenceRow } from './index';

/** Filtros por coluna da tabela do mês (ADR-0009). */
let seq = 0;
const row = (o: Partial<OccurrenceRow> = {}): OccurrenceRow => ({
  id: `o${++seq}`,
  projected: false,
  itemId: `i${seq}`,
  type: 'expense',
  form: 'single',
  systemKind: null,
  description: 'Algo',
  category: null,
  person: null,
  method: 'pix',
  account: null,
  competenceMonth: '2026-11',
  chargeMonth: '2026-11',
  purchaseDate: null,
  installmentNumber: null,
  installmentsTotal: null,
  installmentLabel: 'Única',
  expectedCents: 1000,
  paidCents: 0,
  remainingCents: 1000,
  dueDate: null,
  status: 'pending',
  displayStatus: 'pending',
  late: false,
  settledWithDiscount: false,
  note: null,
  payments: [],
  invoice: null,
  variableAmount: false,
  version: 1,
  reimbursementStatus: null,
  reimburses: null,
  payee: null,
  missingReimbursement: false,
  ...o,
});
const f = (o: Partial<ColumnFilters>): ColumnFilters => ({ ...emptyFilters(), ...o });
const names = (rows: OccurrenceRow[]) => rows.map((r) => r.description);
const cat = (name: string) => ({ id: name, name });
const acc = (name: string) => ({ id: name, name, bank: 'X', kind: 'account' as const });
const pay = (paidAt: string, amountCents = 1000) => ({ id: paidAt, paidAt, amountCents, groupId: 'g', paidBy: null, attachments: [] });

describe('filtros da tabela: texto', () => {
  const rows = [row({ description: 'Mercado' }), row({ description: 'Supermercado' }), row({ description: 'Mercadão' }), row({ description: 'Conta de água' }), row({ description: 'Luz', note: 'Veio com MULTA' })];

  it('contém, sem diferenciar maiúsculas nem acentos', () => {
    expect(names(applyFilters(rows, f({ text: { service: 'merca' } })))).toEqual(['Mercado', 'Supermercado', 'Mercadão']);
    expect(names(applyFilters(rows, f({ text: { service: 'mercado' } })))).toEqual(['Mercado', 'Supermercado']);
    expect(names(applyFilters(rows, f({ text: { service: 'mercadao' } })))).toEqual(['Mercadão']);
    expect(names(applyFilters(rows, f({ text: { service: 'AGUA' } })))).toEqual(['Conta de água']);
    expect(names(applyFilters(rows, f({ text: { note: 'multa' } })))).toEqual(['Luz']);
  });

  it('texto vazio ou só espaços não filtra', () => {
    expect(applyFilters(rows, f({ text: { service: '   ' } }))).toHaveLength(rows.length);
    expect(activeColumns(f({ text: { service: '   ' } }))).toEqual([]);
  });
});

describe('filtros da tabela: opções', () => {
  it('várias categorias; "Sem categoria" e "Sem banco"', () => {
    const rows = [
      row({ description: 'A', category: cat('Casa'), account: acc('Nubank') }),
      row({ description: 'B', category: cat('Alimentação') }),
      row({ description: 'C', category: cat('Lazer'), account: acc('Itaú') }),
      row({ description: 'D' }),
    ];
    expect(names(applyFilters(rows, f({ options: { category: ['Casa', 'Alimentação'] } })))).toEqual(['A', 'B']);
    expect(names(applyFilters(rows, f({ options: { category: ['Sem categoria'] } })))).toEqual(['D']);
    expect(names(applyFilters(rows, f({ options: { account: ['Sem banco'] } })))).toEqual(['B', 'D']);
    expect(optionsFor(rows, 'category').map((o) => o.label)).toEqual(['Alimentação', 'Casa', 'Lazer', 'Sem categoria']);
  });

  it('"Eu" primeiro, as pessoas e o grupo "Pagar a"', () => {
    const rows = [
      row({ description: 'Meu' }),
      row({ description: 'Da Maria', person: { id: 'm', name: 'Maria' } }),
      row({ description: 'Para a Carla', payee: { id: 'c', name: 'Carla' } }),
      row({ description: 'Da Ana', person: { id: 'a', name: 'Ana' } }),
    ];
    expect(optionsFor(rows, 'person')).toEqual([
      { value: 'Eu', label: 'Eu' },
      { value: 'Ana', label: 'Ana' },
      { value: 'Maria', label: 'Maria' },
      { value: 'Pagar a Carla', label: 'Carla', group: 'payee' },
    ]);
    expect(names(applyFilters(rows, f({ options: { person: ['Eu'] } })))).toEqual(['Meu', 'Para a Carla']);
    expect(names(applyFilters(rows, f({ options: { person: ['Pagar a Carla'] } })))).toEqual(['Para a Carla']);
    expect(names(applyFilters(rows, f({ options: { person: ['Maria', 'Ana'] } })))).toEqual(['Da Maria', 'Da Ana']);
  });

  it('parcela, método e status (projeção = "Previsto"; entrada a receber)', () => {
    const rows = [
      row({ description: 'Única' }),
      row({ description: 'Parcelada', form: 'installment', installmentLabel: '2/5', method: 'credit', displayStatus: 'invoice_open' }),
      row({ description: 'Prevista', form: 'recurring', projected: true }),
      row({ description: 'Entrada', type: 'income', displayStatus: 'pending' }),
      row({ description: 'Paga', displayStatus: 'paid' }),
    ];
    expect(names(applyFilters(rows, f({ options: { installment: ['Parcelada', 'Recorrente'] } })))).toEqual(['Parcelada', 'Prevista']);
    expect(names(applyFilters(rows, f({ options: { method: ['Crédito'] } })))).toEqual(['Parcelada']);
    expect(names(applyFilters(rows, f({ options: { status: ['Previsto'] } })))).toEqual(['Prevista']);
    expect(optionsFor(rows, 'status').map((o) => o.label)).toEqual(['A pagar', 'A receber', 'Fatura em aberto', 'Pago', 'Previsto']);
  });

  it('opção marcada que sumiu continua na lista', () => {
    expect(optionsFor([row({ category: cat('Lazer') })], 'category', ['Casa']).map((o) => o.label)).toEqual(['Casa', 'Lazer']);
  });
});

describe('filtros da tabela: faixas e combinação', () => {
  const rows = [
    row({ description: 'Barata', expectedCents: 5000, dueDate: '2026-11-05' }),
    row({ description: 'Cem', expectedCents: 10000, dueDate: '2026-11-10', payments: [pay('2026-11-09', 10000)], paidCents: 10000, displayStatus: 'paid' }),
    row({ description: 'Desconto', expectedCents: 30000, paidCents: 25000, displayStatus: 'paid', dueDate: '2026-11-20', payments: [pay('2026-11-01', 5000), pay('2026-11-18', 20000)] }),
    row({ description: 'Sem data', expectedCents: 20000 }),
  ];

  it('valor: inclusivo, pelo valor exibido (o pago quando difere)', () => {
    expect(names(applyFilters(rows, f({ range: { value: { from: 10000 } } })))).toEqual(['Cem', 'Desconto', 'Sem data']);
    expect(names(applyFilters(rows, f({ range: { value: { from: 10000, to: 25000 } } })))).toEqual(['Cem', 'Desconto', 'Sem data']);
    expect(names(applyFilters(rows, f({ range: { value: { to: 24999 } } })))).toEqual(['Barata', 'Cem', 'Sem data']);
  });

  it('datas: inclusivas; sem data fica de fora; data do pagamento = a do último', () => {
    expect(names(applyFilters(rows, f({ range: { due: { from: '2026-11-10' } } })))).toEqual(['Cem', 'Desconto']);
    expect(names(applyFilters(rows, f({ range: { due: { to: '2026-11-10' } } })))).toEqual(['Barata', 'Cem']);
    expect(names(applyFilters(rows, f({ range: { paid: { from: '2026-11-10' } } })))).toEqual(['Desconto']);
    expect(applyFilters(rows, f({ range: { due: { from: '', to: null } } }))).toHaveLength(4);
  });

  it('data da compra: inclusiva; sem data fica de fora', () => {
    const more = [row({ description: 'Começo', purchaseDate: '2026-11-01' }), row({ description: 'Meio', purchaseDate: '2026-11-15' }), row({ description: 'Fim', purchaseDate: '2026-11-30' }), row({ description: 'Sistema' })];
    expect(names(applyFilters(more, f({ range: { purchase: { from: '2026-11-01', to: '2026-11-15' } } })))).toEqual(['Começo', 'Meio']);
    expect(activeColumns(f({ range: { purchase: { to: '2026-11-15' } } }))).toEqual(['purchase']);
  });

  it('colunas diferentes se somam (E)', () => {
    const more = [
      row({ description: 'Uber centro', account: acc('Nubank') }),
      row({ description: 'Uber aeroporto', account: acc('Itaú') }),
      row({ description: 'Mercado', account: acc('Nubank') }),
    ];
    const filters = f({ text: { service: 'uber' }, options: { account: ['Nubank'] } });
    expect(names(applyFilters(more, filters))).toEqual(['Uber centro']);
    expect(activeColumns(filters).sort()).toEqual(['account', 'service']);
  });
});
