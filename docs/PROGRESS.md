# Progresso da implementação

Atualizado em 16/11/2026. Fase 1 da especificação implementada; o que falta para colocar no ar depende de contas e chaves que só o dono do projeto pode criar.

## Etapas da fase 1
| # | Etapa | Estado | Onde |
| --- | --- | --- | --- |
| 1 | Base: monorepo, Docker Compose, Postgres, autenticação, carteira pessoal | Pronta | `apps/server/src/{auth,db,http}`, ADR-0001–0003 |
| 2 | Cadastros: categorias, contas e cartões | Pronta | `domain/catalog.ts`, `pages/CategoriesPage`, `pages/AccountsPage` |
| 3 | Itens e ocorrências, projeções, tabela, filtros, ordenação, cards | Pronta | `domain/{items,occurrences,projections,summary}.ts`, `month/` |
| 4 | Pagamentos e comprovantes (parcial, desconto, várias parcelas, R2 cifrado) | Pronta | `domain/{payments,attachments}.ts`, `month/PayModal` |
| 5 | Faturas: compra × fechamento, pagar, ajuste, saldo transferido, mover | Pronta | `domain/invoices.ts`, `month/InvoicesBlock` |
| 6 | Meses e atrasos, layout de celular | Pronta | `month/MonthPage`, `styles/app.css` |
| 7 | Notificações: worker horário, resumo diário, calendário bancário | Pronta | `jobs/daily-summary.ts`, `main-worker.ts` |
| 8 | Operação: imagem, Compose, backup cifrado, alerta, restauração | Pronta (scripts) | `Dockerfile`, `docker-compose.yml`, `scripts/`, `docs/operacao.md` |

## Fase 2
| Etapa | Estado | Onde |
| --- | --- | --- |
| Importação de extrato e fatura com conciliação: extrato e fatura Ourocard do BB em PDF, OFX de conta | Pronta | `packages/shared/src/imports/`, `apps/server/src/{imports,domain/imports}/`, `pages/ImportPage`, ADR-0010 |
| Gestão de dívidas: cadastro, saldo por âncora, pagamentos e amortização, orçamento, estratégias e plano de quitação | Pronta | `packages/shared/src/debts/`, `domain/debts.ts`, `pages/DebtsPage`, `debts/`, ADR-0011 |
| Investimentos em caixinhas: cadastro, CDI, aportes e resgates, IR/IOF, projeção e meta; balanço do mês com o que tem destino | Pronta | `packages/shared/src/investments/`, `domain/investments.ts`, `pages/InvestmentsPage`, `investments/`, ADR-0012 |

## Verificação
- 159 testes unitários (`packages/shared`) + 171 de integração (`apps/server/test`): caixinhas (taxa efetiva e CDI, caminhada com lotes e âncoras, IR/IOF por lote, resgate parcial, projeção e plano mínimo, cadastro, recusas, encerrar e reabrir, resumo do mês com caixinhas e amortização extra), dívidas (taxas, Price/SAC, saldo estimado, amortização, ordem, simulação, comparação, "e se", cadastro, âncoras, pagamentos, quitação, orçamento, estratégia), mês do gasto (inclusive o backfill da migração), pessoas e reembolso de gasto de terceiros, parcelas de meses anteriores (inclusive faturas passadas), migrações simultâneas (API e worker), leitores de importação (fixtures anonimizadas), autenticação (inclusive renovação sem o cookie de acesso e corrida entre abas), cadastros, edição de lançamentos (inclusive estrutural com meses pagos), parcelas, recorrentes e projeções, exclusão de recorrente por alcance, importação e conciliação (extrato, fatura, senha, reimportação), pagamentos, faturas, resumo, concorrência, comprovantes (EXIF, cifragem, tipos), avisos (horário, fuso, dia útil, feriado, idempotência).
- Roteiro completo no navegador em 1440px, 1920px, 900px e celular, claro e escuro.
- Passos do Dockerfile reproduzidos numa cópia limpa (o ambiente de desenvolvimento não tinha Docker).

## Para colocar no ar (com o dono do projeto)
- [ ] Registrar o domínio e configurar DNS na Cloudflare (`docs/operacao.md` §1)
- [ ] Criar conta no Resend e validar `avisos.<domínio>` (SPF, DKIM, DMARC)
- [ ] Criar os buckets R2 e as chaves
- [ ] Gerar `JWT_SECRET`, `ATTACHMENTS_KEY` e a chave do age; guardar no gerenciador de senhas
- [ ] Primeiro `docker compose build` na VPS (validação final da imagem) e site no CloudPanel
- [ ] Agendar o backup no cron e fazer o primeiro teste de restauração
- [ ] Sincronizar `content-max = 1440px` de volta no artifact Design System (ADR-0009)

## Fora da fase 1 (decidido na especificação)
- Fase 2: importação de extrato com conciliação — **entregue** para BB (PDF) e OFX (ADR-0010); CSV fica para depois.
- Futuro: carteira familiar compartilhada (modelo pronto: `wallet_members`, `paid_by`, `version`), histórico de alterações, 2FA, WhatsApp.

## Ajustes depois da fase 1 (04/11/2026)
- Edição completa de lançamentos (`PUT /items/:id`, ADR-0004) com o formulário do cadastro.
- "+ Nova conta"/"+ Novo cartão" no seletor do lançamento; entradas sem "Data p/ pagamento" (a Data é a do recebimento); "Voltar para o mês atual" à esquerda do seletor (ADR-0009).
- **Sessão caindo depois de ~15 min (corrigido):** o cookie `ff_access` vence com o JWT, então a API respondia `unauthorized` e o cliente, que só renovava em `token_expired`, mandava para o login. Agora o cliente renova em qualquer 401 fora de `/api/auth`, repete uma vez mesmo se a renovação falhar e serializa a renovação entre abas (Web Locks); o servidor responde `refresh_superseded` na corrida entre abas **sem apagar os cookies** da aba vencedora (ADR-0003, ADR-0009).
- **Recorrente com "Mês de início" + dia:** "Dia para o pagamento" (opcional), "Dia do recebimento" ou "Dia da cobrança"; a API recebe `startMonth`/`day` e confere no servidor. Mudar o dia fora do crédito vale do mês aberto em diante; mudar o mês de início ou o dia da cobrança recria os meses. Seletor de mês próprio (`MonthInput`), porque `<input type="month">` falha no Safari (ADR-0004, ADR-0009).
- **Parcelada fora do crédito com uma só data**, a da 1ª parcela (também a `entry_date`); na edição, mudar a data de uma parcela recalcula todas (ADR-0004).
- **Excluir recorrente pergunta o alcance:** só este mês (`POST /occurrences/:id/cancel`, inclusive nos meses previstos), este e os próximos (`POST /items/:id/end` com `occurrenceId`, substitui "Encerrar a partir deste mês") e toda a recorrência; recusas com `month_has_payment`, `month_in_paid_invoice`, `later_months_paid` e `not_recurring` (ADR-0004, ADR-0009).
- ~~Observado nos testes, não corrigido: pagar uma fatura não grava as cobranças recorrentes **previstas** dela.~~ Corrigido em 16/11/2026: o pagamento grava as previstas antes do ajuste (antes, elas contavam duas vezes no total).
- O teste `a limpeza apaga órfãos com mais de 24 h` depende da data real (cria o comprovante com o relógio do sistema e simula 05/11 15h): falha a partir de 04/11/2026. Precisa usar o relógio do teste também na gravação.

## Ajustes de 06/11/2026
- **Edição estrutural preserva os meses pagos:** transformar uma única paga (por exemplo, importada do extrato) em recorrente ou parcelada, mudar o mês de início, a data de uma parcela ou o nº de parcelas não é mais recusado só por ter pagamento. A ocorrência paga fica, com pagamentos, comprovantes e vínculo do extrato, e vai para o lugar equivalente da sequência nova. A recusa (`payments_not_movable`) só vale quando não há lugar, com a mensagem dizendo o porquê. O formulário avisa antes de salvar com a mesma regra (`paidTargets`, ADR-0004).

## Ajustes de 08/11/2026
- **Pessoas e responsável:** cadastro de pessoas por carteira (aba "Pessoas" em Categorias); cada lançamento tem um responsável ("Eu" por padrão), com coluna "Responsável" na tabela (ADR-0004, ADR-0009).
- **Gasto de outra pessoa:** no cadastro de despesa, o checkbox cria na mesma transação a entrada de reembolso ("Gasto de terceiros"), com as datas de quando a despesa é paga (no crédito, os vencimentos das faturas). Vinculada só para exibir e excluir junto (ADR-0004).
- **Compra parcelada antiga:** "As parcelas de meses anteriores já foram pagas?" (padrão Sim) quita as parcelas de competência anterior ao mês atual; no crédito, paga as faturas passadas que só têm essa compra (ADR-0004, ADR-0005).
- **Formulário:** parcelada abre no Crédito; número de parcelas com setas (`StepperInput`).
- **Cards do mês:** o previsto em destaque e o realizado embaixo (`forecastCents` no resumo).

## Ajustes de 09/11/2026
- **Gastos no mês da compra:** compras no crédito passam a aparecer e contar no mês em que foram feitas (mês do gasto, `charge_month`), não no mês da fatura; a fatura continua pelo vencimento e o bloco mostra o período das compras. Recorrentes no crédito são gravadas quando a cobrança chega. Cards: gastos = consumo do mês; "Na conta até agora" = caixa (inclui faturas pagas). Reembolso de terceiros no mesmo mês do gasto. Backfill dos lançamentos existentes na migração `0003` (ADR-0004, ADR-0005, ADR-0009).

## Ajustes de 12/11/2026
- **Mês do gasto pela fatura:** no crédito, o mês do gasto deixa de ser o mês da compra e passa a ser o do período de compras da fatura (o mês com a maior parte dele). Num cartão que fecha dia 28, a compra de 30/10 conta como novembro, junto com o resto da fatura de dez. Mover de fatura e ajustar o fechamento recalculam o mês; o reembolso de terceiros acompanha. Backfill na migração `0006` (ADR-0004, ADR-0005, ADR-0009).

## Ajustes de 16/11/2026: faturas pagas editáveis (change `faturas-pagas-editaveis`)
- **Fatura paga não trava mais a edição:**
  - edição estrutural, excluir, "Só este mês", "Este e os próximos", cancelar parcelas, mover de fatura e cadastrar compra numa fatura paga ou encerrada passam a ser aceitos;
  - o "Ajuste da fatura" é recalculado para o total continuar igual ao valor real (`reconcileInvoices`, `domain/invoice-core.ts`);
  - o formulário e os diálogos avisam quais faturas pagas mudam;
  - saíram `month_in_paid_invoice` e os 409 de "fatura já paga" (ADR-0004, ADR-0005).
- **Inconsistência corrigida:** cadastrar uma compra ou mudar o valor de uma parcela numa fatura paga passava sem recálculo e deixava a fatura "Paga" com total diferente do pago.
- **Faturas passadas pagas automaticamente:** no cadastro ou na edição estrutural no crédito, a fatura de mês anterior ao atual, aberta, sem pagamento e só com itens daquele lançamento, é paga automaticamente (`invoice_payments.automatic`, migração `0007`).
  - O pagamento acompanha a soma dos itens até alguém desfazer ou pagar de verdade.
  - Na importação, a fatura conta como aberta (ADR-0010).
  - No crédito, a pergunta das parcelas anteriores saiu; com reembolso, vira "já foram devolvidas?".
- **Itens da fatura:** o nome do cartão no bloco de faturas abre o modal somente leitura (`GET /invoices/:id/items`).
- **Edição estrutural no crédito** atualiza as ocorrências de mesma posição no lugar: mantém id, vínculos de importação e observações.
- **Verificação:**
  - 21 testes de integração novos (`test/paid-invoices.test.ts`) e testes antigos ajustados às regras novas;
  - suíte inteira verde, exceto o teste de limpeza de comprovantes que depende da data real (já conhecido);
  - roteiro no navegador (Edge, conta de demonstração) em 1440px, 900px e 390px, claro e escuro, sem rolagem horizontal e sem erros no console. Achado e corrigido no roteiro: o bloco de faturas apertava as datas em 900px.

## Ajustes de 16/11/2026: divisão e terceiros (change `divisao-e-terceiros`)
- **Três opções na despesa** (cadastro e edição): "Gasto de outra pessoa", "Dividir gasto" e "Pagar a outra pessoa", que se excluem (ADR-0004, ADR-0009).
  - **Dividir gasto:** várias partes (pessoa, valor, método), cada uma vira uma entrada de reembolso vinculada; parcelada dividida nas mesmas parcelas; recorrente com parte fixa.
  - **Pagar a outra pessoa:** `items.payee_person_id` (migração `0008`), só fora do crédito, sem lançamento vinculado.
- **A edição sincroniza os reembolsos** (`domain/shares.ts`): cria, exclui (recusado se já recebido), atualiza e repassa a estrutura da despesa; "Gasto de outra pessoa" acompanha o valor. **Regra mudada de propósito:** antes, editar a despesa não mexia no reembolso.
- **"Isso é meu"** (`POST /items/:id/mine`) e **"Vincular entrada existente"** (`linkIncomeId`, `GET /people/:id/unlinked-incomes`).
- **Vínculos na tabela:** selos de reembolso do mês (com o modal das partes), "Reembolso de …", "Sem reembolso" e "Pagar a …".
- **Tela Pessoas** (`/pessoas`, `GET /people/balances`): o que cada pessoa te deve e o que você deve a ela.
- **Verificação:**
  - 11 testes unitários (`packages/shared/src/shares.test.ts`) e 21 de integração (`test/shares.test.ts`); os testes de reembolso antigos foram ajustados (`reimbursements[]`, o valor acompanha);
  - suíte inteira verde, exceto o teste de limpeza de comprovantes que depende da data real;
  - roteiro no navegador (Edge, conta de demonstração) em 1920px, 1440px, 900px e 390px, claro e escuro, sem rolagem horizontal e sem erros no console.
- **Para decidir com o dono do projeto:**
  - despesas antigas com responsável e sem reembolso (por exemplo, uma mesada) passam a mostrar "Sem reembolso";
  - "Te deve" conta todas as entradas da pessoa a receber, não só os reembolsos (um salário com responsável aparece ali).

## Ajustes de 17/11/2026: filtros nas colunas (change `filtros-nas-colunas`)
- **Filtro em cada coluna da tabela do mês** (despesas e entradas): texto sem acento, opções com várias marcáveis e faixas de valor e datas; combinam entre si e com os chips; "Limpar filtros" na barra (ADR-0009).
- **Abaixo de 1280px**, os filtros das colunas recolhidas vão para a coluna onde a informação aparece; **abaixo de 1024px**, o chip "Filtros (N)" abre um painel.
- **Ciclo de vida:** os filtros continuam ao trocar de mês e são limpos ao trocar de aba. Tudo no navegador; a API não mudou.
- **Verificação:**
  - 9 testes unitários (`packages/shared/src/table-filters.test.ts`); o teste corrigiu um exemplo da spec ("mercado" não encontra "Mercadão", porque sem acento vira "mercadao");
  - suíte inteira verde, exceto o teste de limpeza de comprovantes que depende da data real;
  - roteiro no navegador (Edge, conta de demonstração) em 1920px, 1440px, 900px e 390px, claro e escuro: cada tipo de filtro, combinação, mês e aba, colunas recolhidas e o painel; sem rolagem horizontal e sem erros no console.

## Ajustes de 02/12/2026: visão do mês pelo mês dos gastos (change `visao-do-mes-pelo-gasto`)
- **Fatura no mês dos gastos:** o bloco de faturas mostra a fatura com as compras do mês (a que vence no mês seguinte), e o ajuste, o saldo restante e o pagamento (no caixa) contam nesse mês. Migração `0009` (`invoices.charge_month`) (ADR-0005).
- **Atrasados ficam no mês deles:** o mês atual não traz para a tabela, os cards e o bloco de faturas o que é de meses anteriores; mostra um aviso com as despesas, as entradas e as faturas atrasadas e as faturas a vencer, sem somar (ADR-0004).
- **Coluna "Data da compra"** na tabela, ordenável e com filtro; a mesma data do modal "Itens da fatura", que já era ordenado por ela (ADR-0009).
- **Tabela sem rolagem interna a partir de 1280px:** os filtros por coluna tinham deixado a tabela mais larga que o contêiner até em 1920px; agora cabeçalhos e selos quebram linha e as colunas recolhem por largura.
- **Correção:** ajustar o fechamento de uma fatura devolvia a fatura com o mês do gasto antigo.
- **Verificação:**
  - 5 testes de integração novos (`test/month-view.test.ts`), 1 unitário de filtro, e os testes antigos ajustados às regras novas (com o helper `invoiceByRef`, porque a listagem de faturas é pelo mês dos gastos);
  - suíte inteira verde, exceto o teste de limpeza de comprovantes que depende da data real;
  - roteiro no navegador (Edge, conta de demonstração) em 1920px, 1440px, 900px e 390px, claro e escuro, sem rolagem horizontal e sem erros no console; a largura da tabela medida em 1024px a 1920px.

## Ajustes de 02/12/2026: tela Pessoas
- **Cards da mesma altura** em todas as linhas da grade, com as ações no pé do card (ADR-0009).
- **Lançamentos num modal** no lugar de expandir o card (acabou o layout shift): "Tudo em aberto" agrupado por mês, com o saldo de cada mês; altura fixa para não pular ao trocar de aba ou de mês (ADR-0009).
- **"Por mês"**: os itens de um mês do gasto com a pessoa, dos dois lados, inclusive os acertados e as recorrentes previstas, com "Te deve", "Você deve" e o **saldo do mês compensado** (`GET /people/:id/month`, `PersonMonth`) (ADR-0004, ADR-0009).
- **Verificação:**
  - 1 teste de integração novo em `test/shares.test.ts` (acertados, previstos, compensação, mês vazio, outra carteira, mês inválido);
  - roteiro no navegador (Edge, conta de demonstração, com um "Pagar a" temporário) em 1440px claro e escuro, 900px e 390px: cards com a mesma altura, as duas visões do modal, sem rolagem horizontal e sem erros no console.

## Observações para as próximas etapas
- **Carteira familiar:** criar `POST /wallets`, convites (`/wallets/:id/invites`, `/invites/:token/accept`) e um seletor de carteira na interface; as rotas financeiras já são por carteira. O resumo diário já percorre todas as carteiras da pessoa.
- **Importação (ADR-0010):** banco novo = leitor novo em `packages/shared/src/imports/readers/` + entrada em `READERS` + fixture anonimizada (`npx tsx scripts/anonymize-import-fixture.ts <pdf> <saida.json>`, que só sabe anonimizar BB; para outro banco, adaptar). PDFs reais ficam em `docs/bank-docs-examples/` (fora do git e da imagem). Pendente: CSV, outros bancos, OFX de cartão, desfazer um lote, tela de histórico das importações e mostrar a numeração original das parcelas importadas.
- **Telas não feitas por não estarem no escopo:** troca de email/senha logada, exclusão de conta.

## Gestão de dívidas (09/11/2026)
- **Tela "Dívidas"** (`/dividas`, no menu principal), isolada da tabela do mês (ADR-0011):
  - cadastro por categoria e estrutura (Price, SAC, Rotativo, Sem juros);
  - taxa ao mês ou ao ano (guardada em milionésimos);
  - saldo informado com data (âncora, com histórico) e saldo estimado mês a mês;
  - pagamentos de parcela e amortização extra (reduzir prazo ou parcela, contrato recalculado e editável);
  - quitar e reabrir.
- **Orçamento mensal** com vigências e planejado × destinado (soma dos pagamentos do mês).
- **Estratégias:** avalanche (padrão), bola de neve e minha ordem (↑↓). Simulação com bola de neve, timeline, comparação com "só o mínimo" e "E se eu amortizar R$ X?".
- **Achado no roteiro do navegador:** o mínimo percentual do rotativo travava nos últimos centavos ("Só o mínimo" nunca quitava). Agora é arredondado para cima, e um saldo de até R$ 1,00 é pago inteiro (`revolvingMinimum`).
- **Roteiro no navegador:** 1440px (claro e escuro), 900px e 390px, sem rolagem horizontal e sem erros no console.
- **Pendências:**
  - vínculo com a tabela do mês (`debts.item_id`, `debt_payments.occurrence_id`, e a operação "cancelar as N últimas parcelas");
  - aportes pontuais (13º);
  - indexadores reais (TR/IPCA);
  - multa e mora;
  - lembretes por email;
  - arrastar para reordenar;
  - sincronizar `app-progress`, `app-timeline` e `.ff-table tbody th` com o artifact do Design System (ADR-0009).

## Investimentos em caixinhas (10/11/2026)
- **Tela "Investimentos"** (`/investimentos`, no menu principal), isolada da tabela do mês (ADR-0012):
  - caixinhas com nome, ícone, tipo (Caixinha/CDB/RDB, Tesouro, LCI/LCA, Poupança, Outro), rendimento (% do CDI, taxa fixa ao mês ou ao ano, não rende), trava de resgate, imposto, meta e "guardar por mês";
  - CDI anual da carteira, digitado pela pessoa;
  - valor inicial ("quanto já tem e desde quando"), aportes e resgates com impostos retidos, saldo informado (âncora);
  - IR regressivo por aporte e IOF nos primeiros 30 dias; líquido hoje e na data de resgate;
  - projeção da meta ("chega em mmm/aaaa" ou "não chega; guardando R$ X chega");
  - gráfico de evolução (12 meses e projeção de 24) em SVG próprio;
  - encerrar e reabrir; exclusão lógica.
- **Balanço do mês com destino:** o resumo ganhou `investments` e `debtExtra`. O balanço previsto desconta "guardar em caixinhas" e "amortizar dívidas" (só a amortização extra) e soma o resgatado; o caixa usa só o realizado. O card mostra a conta em linhas, com ⓘ.
  - **Muda o número do balanço** para quem tem caixinhas com plano, resgates ou orçamento de dívidas. Sem nada disso, o card e os números ficam iguais.
  - A amortização extra não deve ser lançada também na tabela do mês.
- **Dívidas:** `simulatePlan` devolve `extraByMonth` (campo novo; o resto não mudou).
- **Tabela de IR/IOF** conferida em 10/11/2026 (`investments/taxes.ts`).
- **Roteiro no navegador:** 1440px (claro e escuro), 900px e 390px, sem rolagem horizontal e sem erros no console. Achados corrigidos no roteiro:
  - o card do Balanço com a conta ficava estreito em 900px (linhas sobrepostas): agora ocupa a linha inteira abaixo de 1280px;
  - abas do gráfico e o sufixo "% do CDI" quebravam no celular.
- **Pendências:**
  - ações, FII e cripto com cotação; IPCA+; busca automática do CDI;
  - vínculo das linhas "APLICACAO/RESGATE" do extrato com movimentações;
  - juros por dia útil; come-cotas e custódia;
  - sincronizar os ícones novos, `app-menu`, `app-iconpick`, `app-invchart` e `app-balance` com o artifact do Design System (ADR-0009).
