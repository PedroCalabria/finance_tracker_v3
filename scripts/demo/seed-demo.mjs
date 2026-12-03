/**
 * Popula uma conta de demonstração ("Marina Andrade") com dados realistas, via API.
 * Uso: npm run demo:seed  (ou node --env-file=.env scripts/demo/seed-demo.mjs [http://localhost:3000])
 * Cria um usuário e uma carteira próprios: não mexe nos dados de outras contas.
 * As datas são fixas em torno de novembro/2026 (mês em que as telas foram capturadas).
 * Pré-requisito: API rodando e o email da conta confirmado (o script confirma direto no banco
 * via DATABASE_URL, já que em desenvolvimento os emails só aparecem no terminal).
 */
import pg from 'pg';

const API = process.argv[2] ?? 'http://localhost:3000';
export const DEMO_EMAIL = 'marina.demo@financas.local';
export const DEMO_PASSWORD = 'demonstracao123';

let cookie = '';
async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: body === undefined ? { cookie } : { 'content-type': 'application/json', cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}
const R = (v) => Math.round(v * 100); // reais → centavos

async function main() {
  await call('POST', '/api/auth/register', { name: 'Marina Andrade', email: DEMO_EMAIL, password: DEMO_PASSWORD });
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('update users set email_verified_at = now() where email = $1', [DEMO_EMAIL]);
  await db.end();
  await call('POST', '/api/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD });
  const me = await call('GET', '/api/me');
  const W = (p) => `/api/wallets/${me.wallets[0].id}${p}`;
  if ((await call('GET', W('/accounts'))).length > 0) {
    console.log(`A conta de demonstração já tem dados: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
    return;
  }

  // ---- Categorias
  const cats = Object.fromEntries((await call('GET', W('/categories'))).map((c) => [`${c.type}:${c.name}`, c.id]));
  for (const [name, type] of [['Assinaturas', 'expense'], ['Pets', 'expense'], ['Mercado', 'expense'], ['Freelas', 'income'], ['Reembolsos', 'income']]) {
    cats[`${type}:${name}`] = (await call('POST', W('/categories'), { name, type })).id;
  }
  const E = (n) => cats[`expense:${n}`];
  const I = (n) => cats[`income:${n}`];

  // ---- Pessoas
  const rafael = (await call('POST', W('/people'), { name: 'Rafael' })).id;
  const lucia = (await call('POST', W('/people'), { name: 'Dona Lúcia' })).id;

  // ---- Contas e cartões
  const contaNu = (await call('POST', W('/accounts'), { name: 'Conta Nubank', bank: 'Nubank', kind: 'account' })).id;
  const contaItau = (await call('POST', W('/accounts'), { name: 'Conta Itaú', bank: 'Itaú', kind: 'account' })).id;
  const cartaoNu = (await call('POST', W('/accounts'), { name: 'Nubank Ultravioleta', bank: 'Nubank', kind: 'credit_card', closingDay: 3, dueDay: 10 })).id;
  const cartaoItau = (await call('POST', W('/accounts'), { name: 'Itaú Visa Platinum', bank: 'Itaú', kind: 'credit_card', closingDay: 25, dueDay: 5 })).id;

  const item = (b) => call('POST', W('/items'), { form: 'single', type: 'expense', ...b });

  // ---- Entradas
  await item({ type: 'income', form: 'recurring', description: 'Salário', categoryId: I('Salário'), method: 'transfer', accountId: contaNu, amountCents: R(8500), startMonth: '2026-06', day: 5, alreadyPaid: true });
  await item({ type: 'income', form: 'recurring', description: 'Salário Rafael', categoryId: I('Salário'), method: 'transfer', accountId: contaItau, amountCents: R(6200), startMonth: '2026-06', day: 20, personId: rafael, alreadyPaid: true });
  await item({ type: 'income', description: 'Identidade visual — Café Brasa', categoryId: I('Freelas'), method: 'pix', accountId: contaNu, amountCents: R(2400), date: '2026-11-03', alreadyPaid: true });
  await item({ type: 'income', description: 'Ilustrações livro infantil (50%)', categoryId: I('Freelas'), method: 'pix', accountId: contaNu, amountCents: R(1750), date: '2026-11-25' });

  // ---- Despesas recorrentes fora do cartão
  const rec = (b) => item({ form: 'recurring', startMonth: '2026-06', alreadyPaid: true, ...b });
  await rec({ description: 'Aluguel', categoryId: E('Casa'), method: 'boleto', amountCents: R(2800), day: 10 });
  await rec({ description: 'Condomínio', categoryId: E('Casa'), method: 'boleto', amountCents: R(650), day: 8 });
  await rec({ description: 'Plano de saúde', categoryId: E('Saúde'), method: 'boleto', amountCents: R(980), day: 1 });
  await rec({ description: 'Escola do Pedro', categoryId: E('Educação'), method: 'boleto', amountCents: R(1450), day: 5 });
  await rec({ description: 'Internet fibra', categoryId: E('Casa'), method: 'debit', accountId: contaNu, amountCents: R(119.9), day: 20 });
  const luz = await rec({ description: 'Energia (Neoenergia)', categoryId: E('Casa'), method: 'boleto', amountCents: R(240), day: 15, variableAmount: true });
  await rec({ description: 'Água (Compesa)', categoryId: E('Casa'), method: 'boleto', amountCents: R(95), day: 18, variableAmount: true });
  await rec({ description: 'Mesada da Dona Lúcia', categoryId: E('Família'), method: 'pix', accountId: contaNu, amountCents: R(500), day: 12, personId: lucia });

  // ---- Assinaturas no cartão
  const sub = (b) => item({ form: 'recurring', method: 'credit', startMonth: '2026-06', categoryId: E('Assinaturas'), ...b });
  await sub({ description: 'Netflix', accountId: cartaoNu, amountCents: R(55.9), day: 12 });
  await sub({ description: 'Spotify Família', accountId: cartaoNu, amountCents: R(34.9), day: 16 });
  await sub({ description: 'Adobe Creative Cloud', accountId: cartaoItau, amountCents: R(124), day: 8 });
  await sub({ description: 'Academia Smart Fit', categoryId: E('Saúde'), accountId: cartaoItau, amountCents: R(129.9), day: 2 });

  // ---- Parceladas
  await item({ form: 'installment', description: 'Geladeira Brastemp', categoryId: E('Casa'), method: 'credit', accountId: cartaoItau, amountCents: R(4200), installments: 10, date: '2026-08-14', pastInstallmentsPaid: true });
  await item({ form: 'installment', description: 'Notebook Dell', categoryId: E('Outros'), method: 'credit', accountId: cartaoNu, amountCents: R(6000), installments: 12, date: '2026-05-20', pastInstallmentsPaid: true });
  await item({ form: 'installment', description: 'Curso de inglês do Pedro', categoryId: E('Educação'), method: 'boleto', amountCents: R(1800), installments: 6, date: '2026-09-10', pastInstallmentsPaid: true });
  await item({ form: 'installment', description: 'Passagens Recife–SP (Natal)', categoryId: E('Lazer'), method: 'credit', accountId: cartaoNu, amountCents: R(1890), installments: 5, date: '2026-10-28' });

  // ---- Compras avulsas de novembro (e algumas de outubro)
  const nov = [
    ['Mercado Atacadão', 'Mercado', cartaoNu, 687.45, '2026-11-02'],
    ['Feira do Cordeiro', 'Alimentação', null, 92.0, '2026-11-08'],
    ['iFood — jantar sexta', 'Alimentação', cartaoNu, 118.7, '2026-11-07'],
    ['Uber para o aeroporto', 'Transporte', cartaoItau, 54.3, '2026-11-04'],
    ['Combustível', 'Transporte', cartaoItau, 260.0, '2026-11-06'],
    ['Cinema + pipoca', 'Lazer', cartaoNu, 96.0, '2026-11-09'],
    ['Mercado Pão de Açúcar', 'Mercado', cartaoItau, 412.18, '2026-10-29'],
    ['Restaurante aniversário Rafael', 'Lazer', cartaoItau, 342.5, '2026-10-18'],
  ];
  for (const [description, cat, card, v, date] of nov) {
    if (card) await item({ description, categoryId: E(cat), method: 'credit', accountId: card, amountCents: R(v), date });
    else await item({ description, categoryId: E(cat), method: 'pix', accountId: contaNu, amountCents: R(v), date, alreadyPaid: true });
  }
  await item({ description: 'Veterinário — vacina da Mel', categoryId: E('Pets'), method: 'pix', accountId: contaNu, amountCents: R(180), date: '2026-11-05', alreadyPaid: true });
  await item({ description: 'Ração e areia', categoryId: E('Pets'), method: 'debit', accountId: contaNu, amountCents: R(145.9), date: '2026-11-10', alreadyPaid: true });
  await item({ description: 'Farmácia da Dona Lúcia', categoryId: E('Saúde'), method: 'pix', accountId: contaNu, amountCents: R(236.4), date: '2026-11-06', alreadyPaid: true, personId: lucia, createReimbursement: true });
  await item({ description: 'Conserto da máquina de lavar', categoryId: E('Casa'), method: 'pix', amountCents: R(320), date: '2026-11-11', dueDate: '2026-11-14' });
  await item({ description: 'Presente de Natal da escola', categoryId: E('Educação'), method: 'pix', amountCents: R(80), date: '2026-11-12', dueDate: '2026-11-28' });
  await item({ description: 'IPVA 2027 (cota única)', categoryId: E('Transporte'), method: 'boleto', amountCents: R(1380), date: '2026-11-10', dueDate: '2027-01-15' });

  // ---- Ajustes de status para a tabela parecer viva
  const occ = async (m, type = 'expense') => call('GET', W(`/occurrences?month=${m}&type=${type}`));
  let rows = await occ('2026-11');
  const byDesc = (d, list = rows) => list.find((r) => r.description === d && !r.late) ?? list.find((r) => r.description === d);
  // Novembro: energia veio maior que o previsto e ainda não foi paga; condomínio pago com atraso; água em aberto.
  const unpay = async (d, list) => {
    const r = byDesc(d, list);
    if (r?.payments?.length) await call('DELETE', W(`/occurrences/${r.id}/payments`));
    return r;
  };
  for (const d of ['Aluguel', 'Energia (Neoenergia)', 'Água (Compesa)', 'Internet fibra', 'Mesada da Dona Lúcia']) await unpay(d, rows);
  rows = await occ('2026-11');
  const energia = byDesc('Energia (Neoenergia)');
  if (energia) await call('PATCH', W(`/occurrences/${energia.id}`), { expectedCents: R(287.65), version: energia.version });
  const aluguel = byDesc('Aluguel');
  if (aluguel) await call('POST', W(`/occurrences/${aluguel.id}/payments`), { paidAt: '2026-11-10', amountCents: aluguel.expectedCents });
  const mesada = byDesc('Mesada da Dona Lúcia');
  if (mesada) await call('POST', W(`/occurrences/${mesada.id}/payments`), { paidAt: '2026-11-11', amountCents: mesada.expectedCents });
  // Outubro: água ficou sem pagar (aparece como atrasada em novembro).
  await unpay('Água (Compesa)', await occ('2026-10'));
  // Curso de inglês: parcela de novembro paga parcialmente.
  const curso = byDesc('Curso de inglês do Pedro');
  if (curso && curso.remainingCents > 0) {
    await call('POST', W(`/occurrences/${curso.id}/payments`), { paidAt: '2026-11-10', amountCents: R(150), settlement: 'partial' });
  }
  // Salário do Rafael de novembro ainda a receber (dia 20).
  await unpay('Salário Rafael', await occ('2026-11', 'income'));

  // ---- Faturas: tudo que já venceu está pago (a de dezembro fica em aberto)
  const paid = new Set();
  for (const m of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
    for (const inv of await call('GET', W(`/invoices?month=${m}`))) {
      const open = inv.totalCents - (inv.paidCents ?? 0);
      if (paid.has(inv.id) || open <= 0 || inv.dueDate > '2026-11-12') continue;
      paid.add(inv.id);
      await call('POST', W(`/invoices/${inv.id}/payments`), { realAmountCents: inv.totalCents, amountCents: open, paidAt: inv.dueDate });
    }
  }

  // ---- Dívidas
  const debt = (b) => call('POST', W('/debts'), { acceptsExtra: true, ...b });
  const carro = await debt({ name: 'Financiamento do HB20', category: 'vehicle_financing', creditorName: 'Banco Itaú', structure: 'price', monthlyRatePpm: 14900, installmentCents: R(1182.4), remainingInstallments: 38, dueDay: 15, anchorDate: '2026-09-15', anchorBalanceCents: R(39800) });
  const pessoal = await debt({ name: 'Empréstimo pessoal', category: 'personal_loan', creditorName: 'Nubank', structure: 'price', monthlyRatePpm: 32000, installmentCents: R(640), remainingInstallments: 14, dueDay: 22, anchorDate: '2026-09-22', anchorBalanceCents: R(7150) });
  await debt({ name: 'Cheque especial', category: 'overdraft', creditorName: 'Itaú', structure: 'revolving', monthlyRatePpm: 79000, minPaymentKind: 'percent', minPaymentValue: 100000, anchorDate: '2026-11-01', anchorBalanceCents: R(1250) });
  const mae = await debt({ name: 'Empréstimo da Dona Lúcia', category: 'person', creditorPersonId: lucia, structure: 'interest_free', monthlyRatePpm: 0, installmentCents: R(250), anchorDate: '2026-08-01', anchorBalanceCents: R(2000) });
  for (const [d, list] of [
    [carro, [['2026-10-15', 1182.4], ['2026-11-11', 1182.4]]],
    [pessoal, [['2026-10-22', 640]]],
    [mae, [['2026-09-05', 250], ['2026-10-05', 250], ['2026-11-05', 250]]],
  ]) {
    for (const [date, v] of list) await call('POST', W(`/debts/${d.id}/payments`), { date, amountCents: R(v), kind: 'installment' });
  }
  await call('POST', W(`/debts/${carro.id}/payments`), { date: '2026-10-30', amountCents: R(1500), kind: 'extra', extraEffect: 'reduce_term' }).catch(() => {});
  await call('PUT', W('/debt-settings'), { strategy: 'avalanche' });
  for (const m of ['2026-11', '2026-12', '2027-01']) await call('PUT', W(`/debt-budgets/${m}`), { amountCents: R(2800) });

  // ---- Investimentos
  await call('PUT', W('/investment-settings'), { cdiAnnualPpm: 149000 });
  const inv = (b) => call('POST', W('/investments'), { taxMode: 'regressive', ...b });
  const reserva = await inv({ name: 'Reserva de emergência', icon: 'shield', kind: 'savings_box', yieldKind: 'cdi', cdiShareBp: 10000, initialCents: R(18000), initialDate: '2025-03-01', goalCents: R(30000), goalMonth: '2027-12', monthlyPlanCents: R(800) });
  const japao = await inv({ name: 'Viagem para o Japão', icon: 'plane', kind: 'savings_box', yieldKind: 'cdi', cdiShareBp: 10500, initialCents: R(3500), initialDate: '2026-02-10', goalCents: R(15000), goalMonth: '2027-10', monthlyPlanCents: R(700) });
  const casa = await inv({ name: 'Entrada do apartamento', icon: 'home', kind: 'lci_lca', yieldKind: 'cdi', cdiShareBp: 9500, taxMode: 'exempt', redeemableFrom: '2027-06-01', initialCents: R(25000), initialDate: '2025-06-01', goalCents: R(80000), goalMonth: '2029-06' });
  await inv({ name: 'Poupança do Pedro', icon: 'gift', kind: 'poupanca', yieldKind: 'fixed', fixedRatePpm: 5000, taxMode: 'exempt', initialCents: R(2400), initialDate: '2024-12-25' });
  const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
  for (const m of months) {
    await call('POST', W(`/investments/${reserva.id}/movements`), { date: `${m}-06`, kind: 'deposit', amountCents: R(800) });
    await call('POST', W(`/investments/${japao.id}/movements`), { date: `${m}-06`, kind: 'deposit', amountCents: R(m === '2026-09' ? 400 : 700) });
  }
  await call('POST', W(`/investments/${casa.id}/movements`), { date: '2026-03-15', kind: 'deposit', amountCents: R(5000) });
  await call('POST', W(`/investments/${reserva.id}/movements`), { date: '2026-08-20', kind: 'withdrawal', amountCents: R(1200), taxCents: R(38.5) });

  console.log(`Conta de demonstração pronta: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
