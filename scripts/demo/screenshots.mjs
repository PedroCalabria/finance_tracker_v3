/**
 * Captura as telas da aplicação (com a conta de demonstração) e monta um PDF para revisão de design.
 *
 * Uso (com `npm run dev` rodando e a conta criada por `npm run demo:seed`):
 *   npm run demo:screens                       → demo-screens/telas-financas-da-familia.pdf
 *   WEB_URL=http://localhost:5173 npm run demo:screens
 *   PLAYWRIGHT_CHROMIUM_PATH=/caminho/chrome npm run demo:screens   (usar outro Chromium)
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const OUT = resolve(ROOT, process.env.OUT_DIR ?? 'demo-screens');
const WEB = process.env.WEB_URL ?? 'http://localhost:5173';
const EMAIL = 'marina.demo@financas.local';
const PASSWORD = 'demonstracao123';
const SCALE = Number(process.env.SCALE ?? 2);
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

/** Cada tela: seção, título, nota para a designer, rota e ação opcional (abrir modal, preencher etc.). */
const SHOTS = [
  // ---- Acesso
  { section: 'Acesso', title: 'Entrar', note: 'Tela de login.', path: '/entrar', auth: false },
  { section: 'Acesso', title: 'Criar conta', note: 'Cadastro com nome, email e senha.', path: '/cadastro', auth: false },
  { section: 'Acesso', title: 'Esqueci minha senha', note: 'Pedido de link de redefinição.', path: '/esqueci-senha', auth: false },

  // ---- Visão do mês
  { section: 'Visão do mês', title: 'Despesas do mês (novembro/2026)', note: 'Tela principal: resumo, faturas dos cartões e tabela de despesas com status (pago, pendente, parcial, atrasado, fatura em aberto).', path: '/', full: true },
  { section: 'Visão do mês', title: 'Entradas do mês', note: 'Aba de entradas: salários, freelas e o reembolso gerado automaticamente.', path: '/?aba=entradas', full: true },
  {
    section: 'Visão do mês',
    title: 'Linha expandida (meses de uma recorrente)',
    note: 'Clique na seta da linha: mostra os outros meses/parcelas do lançamento.',
    path: '/',
    full: true,
    run: async (p) => {
      await p.getByRole('button', { name: /de Curso de inglês do Pedro/ }).first().click();
      await p.waitForTimeout(400);
    },
  },
  { section: 'Visão do mês', title: 'Filtro "Só a pagar"', note: 'Chip de filtro ativo.', path: '/', full: true, run: async (p) => p.getByRole('button', { name: 'Só a pagar' }).click() },
  { section: 'Visão do mês', title: 'Mês futuro (dezembro/2026)', note: 'Mês à frente: aviso de previsão e projeções de recorrentes e parcelas.', path: '/?mes=2026-12', full: true },
  { section: 'Visão do mês', title: 'Modal: adicionar despesa', note: 'Formulário de novo lançamento.', path: '/', dialog: true, run: async (p) => p.getByRole('button', { name: 'Adicionar despesa' }).first().click() },
  {
    section: 'Visão do mês',
    title: 'Modal: adicionar despesa parcelada no cartão',
    note: 'Mesmo formulário preenchido: parcelada, crédito, com prévia da fatura.',
    path: '/',
    dialog: true,
    run: async (p) => {
      await p.getByRole('button', { name: 'Adicionar despesa' }).first().click();
      const d = p.getByRole('dialog');
      await fillIfExists(d.getByLabel(/Serviço|Descrição/i), 'Sofá retrátil');
      await clickIfExists(d.getByRole('radio', { name: /Parcelada/i }), d.getByRole('button', { name: /Parcelada/i }));
      await fillIfExists(d.getByLabel('Valor total'), '2.490,00');
      await fillIfExists(d.getByLabel('Número de parcelas'), '10');
      const card = d.getByLabel('Cartão');
      if (await card.count()) await card.selectOption({ label: 'Nubank Ultravioleta' }).catch(() => card.selectOption({ index: 1 }));
      const cat = d.getByLabel(/Categoria/);
      if (await cat.count()) await cat.selectOption({ label: 'Casa' }).catch(() => {});
      await p.waitForTimeout(500);
    },
  },
  { section: 'Visão do mês', title: 'Modal: marcar como pago', note: 'Registro de pagamento com data, valor e comprovante.', path: '/', dialog: true, run: async (p) => rowButton(p, 'Conserto da máquina de lavar', 'Marcar como pago') },
  { section: 'Visão do mês', title: 'Modal: detalhes / edição do lançamento', note: 'Abre ao clicar no nome do serviço.', path: '/', dialog: true, run: async (p) => p.getByRole('button', { name: 'Energia (Neoenergia)', exact: true }).first().click() },
  { section: 'Visão do mês', title: 'Modal: pagar fatura', note: 'Pagamento da fatura do cartão (dezembro, Itaú).', path: '/?mes=2026-12', dialog: true, run: async (p) => p.getByRole('button', { name: 'Pagar fatura' }).first().click() },

  // ---- Importar
  { section: 'Importar', title: 'Importar extrato ou fatura', note: 'Estado inicial: área para arrastar o arquivo.', path: '/importar' },
  {
    section: 'Importar',
    title: 'Conciliação do extrato',
    note: 'Depois de enviar um OFX da Conta Nubank: cada linha vem com sugestão (casar com lançamento, criar, pagamento de fatura, ignorar).',
    path: '/importar',
    full: true,
    run: async (p) => {
      await p.locator('input[type=file]').setInputFiles(join(HERE, 'extrato-demo.ofx'));
      await p.locator('#imp-dest').waitFor();
      const opt = await p.locator('#imp-dest option', { hasText: 'Conta Nubank' }).first().getAttribute('value');
      await p.locator('#imp-dest').selectOption(opt);
      await p.getByText('A importar').first().waitFor({ timeout: 15000 });
      await p.waitForTimeout(600);
    },
  },

  // ---- Dívidas
  { section: 'Dívidas', title: 'Dívidas', note: 'Resumo, lista na ordem da estratégia, linha do tempo, comparação de estratégias e orçamento.', path: '/dividas', full: true },
  { section: 'Dívidas', title: 'Modal: nova dívida', note: 'Cadastro de dívida.', path: '/dividas', dialog: true, run: async (p) => p.getByRole('button', { name: 'Nova dívida' }).click() },
  { section: 'Dívidas', title: 'Modal: registrar pagamento', note: 'Pagamento de parcela ou amortização extra.', path: '/dividas', dialog: true, run: async (p) => p.getByRole('button', { name: 'Registrar pagamento' }).nth(2).click() },
  { section: 'Dívidas', title: 'Modal: simular amortização', note: 'Simulação de pagamento extra.', path: '/dividas', dialog: true, run: async (p) => p.getByRole('button', { name: 'Simular amortização' }).nth(2).click() },
  { section: 'Dívidas', title: 'Modal: alterar orçamento', note: 'Orçamento mensal para dívidas.', path: '/dividas', dialog: true, run: async (p) => p.getByRole('button', { name: 'Alterar orçamento' }).click() },

  // ---- Investimentos
  { section: 'Investimentos', title: 'Investimentos (caixinhas)', note: 'Resumo, gráfico de evolução e caixinhas com metas.', path: '/investimentos', full: true },
  { section: 'Investimentos', title: 'Gráfico: projeção 2 anos', note: 'Mesmo gráfico com a aba de projeção.', path: '/investimentos', full: true, run: async (p) => p.getByRole('button', { name: /Projeção 2 anos/ }).click().catch(() => p.getByRole('radio', { name: /Projeção 2 anos/ }).click()) },
  { section: 'Investimentos', title: 'Modal: detalhes da caixinha', note: 'Extrato de movimentações e rendimento.', path: '/investimentos', dialog: true, run: async (p) => p.getByRole('button', { name: 'Reserva de emergência', exact: true }).first().click() },
  { section: 'Investimentos', title: 'Modal: guardar (aporte)', note: 'Aporte numa caixinha.', path: '/investimentos', dialog: true, run: async (p) => p.locator('button', { hasText: /^\s*Guardar\s*$/ }).first().click() },
  { section: 'Investimentos', title: 'Modal: nova caixinha', note: 'Cadastro de investimento.', path: '/investimentos', dialog: true, run: async (p) => p.getByRole('button', { name: 'Nova caixinha' }).click() },
  { section: 'Investimentos', title: 'Menu de ações da caixinha', note: 'Menu "…" do card.', path: '/investimentos', full: true, run: async (p) => p.getByLabel('Mais ações de Viagem para o Japão').click() },

  // ---- Cadastros
  { section: 'Cadastros', title: 'Categorias', note: 'Categorias de despesas e entradas.', path: '/categorias', full: true },
  { section: 'Cadastros', title: 'Contas e cartões', note: 'Contas correntes e cartões de crédito com fechamento e vencimento.', path: '/contas', full: true },
  { section: 'Cadastros', title: 'Configurações', note: 'Perfil, resumo diário por email e sessões.', path: '/configuracoes', full: true },

  // ---- Celular
  { section: 'Celular', title: 'Visão do mês (celular)', note: 'Abaixo de 1024px a tabela vira lista de cards.', path: '/', mobile: true, full: true },
  { section: 'Celular', title: 'Menu (celular)', note: 'Menu lateral aberto pelo botão do cabeçalho.', path: '/', mobile: true, run: async (p) => p.getByRole('button', { name: 'Abrir menu' }).click() },
  { section: 'Celular', title: 'Adicionar despesa (celular)', note: 'Botão flutuante abre o formulário.', path: '/', mobile: true, dialog: true, run: async (p) => p.getByRole('button', { name: 'Adicionar despesa' }).last().click() },
  { section: 'Celular', title: 'Dívidas (celular)', note: '', path: '/dividas', mobile: true, full: true },
  { section: 'Celular', title: 'Investimentos (celular)', note: '', path: '/investimentos', mobile: true, full: true },
];

async function fillIfExists(locator, value) {
  if (await locator.count()) await locator.first().fill(value);
}
async function clickIfExists(...locators) {
  for (const l of locators) if (await l.count()) return l.first().click();
}
async function rowButton(p, description, name) {
  const row = p.locator('tr', { hasText: description }).first();
  await row.getByRole('button', { name }).click();
}

async function login(context) {
  const p = await context.newPage();
  await p.goto(`${WEB}/entrar`);
  await p.getByLabel('Email').fill(EMAIL);
  await p.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await p.getByRole('button', { name: /^Entrar$/ }).click();
  await p.waitForURL(`${WEB}/`);
  await p.close();
}

async function capture(context, shot, viewport, file) {
  const p = await context.newPage();
  await p.goto(WEB + shot.path);
  await p.waitForLoadState('networkidle');
  await p.waitForTimeout(500);
  if (shot.run) {
    await shot.run(p);
    if (shot.dialog) await p.getByRole('dialog').first().waitFor({ timeout: 5000 });
    await p.waitForLoadState('networkidle');
    await p.waitForTimeout(400);
  }
  if (shot.dialog) {
    // Modal mais alto que a tela: aumenta a janela até ele caber inteiro.
    const extra = await p.getByRole('dialog').first().evaluate((el) => {
      const inner = [el, ...el.querySelectorAll('*')].find((n) => n.scrollHeight > n.clientHeight + 2 && getComputedStyle(n).overflowY !== 'visible');
      return inner ? inner.scrollHeight - inner.clientHeight : 0;
    });
    if (extra > 0) {
      await p.setViewportSize({ width: viewport.width, height: viewport.height + extra + 40 });
      await p.waitForTimeout(300);
    }
  }
  if (shot.full) {
    // Página inteira com a barra lateral acompanhando a altura (ela usa 100vh).
    const h = await p.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    await p.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, h) });
    await p.waitForTimeout(300);
  }
  await p.screenshot({ path: file, animations: 'disabled' });
  const size = p.viewportSize();
  await p.close();
  return size;
}

function pdfHtml(items) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const HEAD = 150;
  const PAD = 48;
  const pages = items.map((it, i) => {
    const w = it.size.width + PAD * 2;
    const h = it.size.height + HEAD + PAD;
    return { ...it, i, w, h };
  });
  const sections = [...new Set(pages.map((p) => p.section))];
  const today = new Date().toLocaleDateString('pt-BR');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; }
    body { font-family: Inter, 'Segoe UI', system-ui, sans-serif; color: #12302c; background: #fff; }
    @page cover { size: 1536px 1000px; margin: 0; }
    .cover { page: cover; width: 1536px; height: 1000px; padding: 96px; background: #1f6f6a; color: #fff; display: flex; flex-direction: column; justify-content: space-between; break-after: page; }
    .cover h1 { font-size: 64px; letter-spacing: -1px; } .cover p { font-size: 22px; opacity: .85; margin-top: 16px; max-width: 900px; line-height: 1.5; }
    .toc { columns: 2; font-size: 18px; line-height: 1.7; } .toc b { display: block; margin-top: 10px; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; opacity: .7; }
    .shot { break-after: page; padding: 0 ${PAD}px ${PAD}px; background: #eef2f1; }
    .shot header { height: ${HEAD}px; display: flex; flex-direction: column; justify-content: center; }
    .shot .sec { font-size: 15px; text-transform: uppercase; letter-spacing: 1.5px; color: #1f6f6a; font-weight: 600; }
    .shot h2 { font-size: 34px; margin-top: 6px; } .shot .note { font-size: 17px; color: #4a615d; margin-top: 8px; }
    .shot .num { float: right; font-size: 15px; color: #7a8d89; }
    .shot img { display: block; border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,.12); }
    ${pages.map((p) => `@page s${p.i} { size: ${p.w}px ${p.h}px; margin: 0; } .s${p.i} { page: s${p.i}; width: ${p.w}px; height: ${p.h}px; }`).join('\n')}
  </style></head><body>
  <section class="cover"><div><h1>Finanças da Família</h1><p>Telas da aplicação com dados de demonstração (família fictícia "Andrade", mês de referência novembro/2026) para revisão de design. Capturadas em ${today}, ${DESKTOP.width}px no computador e ${MOBILE.width}px no celular.</p></div>
  <div class="toc">${sections.map((s) => `<b>${esc(s)}</b>${pages.filter((p) => p.section === s).map((p) => `${p.i + 1}. ${esc(p.title)}`).join('<br>')}`).join('')}</div></section>
  ${pages
    .map(
      (p) => `<section class="shot s${p.i}"><header><div class="sec">${esc(p.section)}<span class="num">${p.i + 1} / ${pages.length}</span></div><h2>${esc(p.title)}</h2>${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}</header>
      <img src="data:image/png;base64,${p.b64}" width="${p.size.width}" height="${p.size.height}"></section>`,
    )
    .join('\n')}
  </body></html>`;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--lang=pt-BR'],
    env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' },
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
  });
  const contexts = {};
  const ctxFor = async (mobile, auth) => {
    const key = `${mobile}-${auth}`;
    if (!contexts[key]) {
      const vp = mobile ? MOBILE : DESKTOP;
      contexts[key] = await browser.newContext({ viewport: vp, deviceScaleFactor: SCALE, isMobile: mobile, hasTouch: mobile, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
      if (auth) await login(contexts[key]);
    }
    return contexts[key];
  };

  const done = [];
  for (const [i, shot] of SHOTS.entries()) {
    const viewport = shot.mobile ? MOBILE : DESKTOP;
    const file = join(OUT, `${String(i + 1).padStart(2, '0')}-${shot.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/-+$/, '').toLowerCase()}.png`);
    try {
      const size = await capture(await ctxFor(!!shot.mobile, shot.auth !== false), shot, viewport, file);
      done.push({ ...shot, file, size });
      console.log(`✓ ${shot.section} · ${shot.title}`);
    } catch (e) {
      console.warn(`✗ ${shot.section} · ${shot.title}: ${e.message.split('\n')[0]}`);
    }
  }

  // PDF: capa com índice + uma página do tamanho de cada tela.
  const items = [];
  for (const d of done) items.push({ ...d, b64: (await readFile(d.file)).toString('base64') });
  const html = pdfHtml(items);
  const htmlFile = join(OUT, 'telas.html');
  await writeFile(htmlFile, html);
  const page = await (await browser.newContext()).newPage();
  await page.goto(`file://${htmlFile}`);
  await page.waitForLoadState('load');
  const pdf = join(OUT, 'telas-financas-da-familia.pdf');
  await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
  await browser.close();
  console.log(`\nPDF: ${pdf} (${done.length}/${SHOTS.length} telas)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
