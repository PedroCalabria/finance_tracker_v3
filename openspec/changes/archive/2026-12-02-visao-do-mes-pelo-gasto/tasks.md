## 1. Banco e contratos

- [x] 1.1 `schema.ts`: `invoices.charge_month` e o índice `(wallet_id, charge_month)`. Gerar a migração `0009_fatura_no_mes_dos_gastos` e completar o SQL com:
  - o backfill da `0006`;
  - a cópia para as ocorrências de sistema;
  - o `NOT NULL`.
- [x] 1.2 `api-types.ts`:
  - `OccurrenceRow.purchaseDate`;
  - `InvoiceRow.chargeMonth`;
  - `Summary.overdue` (`expense`, `income`, `lateInvoices`, `upcomingInvoices`, `oldestMonth`).
- [x] 1.3 `table-filters.ts`: a faixa `purchase`, com testes unitários.

## 2. Fatura no mês dos gastos (servidor)

- [x] 2.1 `invoice-core.ts`:
  - `ensureInvoice` grava `charge_month`;
  - `syncChargeMonths` recalcula a fatura e os itens de sistema;
  - `createSystemItem` usa o `chargeMonth` da fatura.
- [x] 2.2 `invoices.ts`:
  - `listInvoices` por `charge_month`, garantindo as faturas de `month+1` e `month+2` e sem as atrasadas de meses anteriores;
  - `toInvoiceRow` devolve `chargeMonth`;
  - as projeções de recorrentes no mês futuro continuam pelas faturas listadas.

## 3. Mês atual sem os atrasados (servidor)

- [x] 3.1 `occurrences.ts`: `listOccurrences` só por `charge_month = month`, também no mês atual.
- [x] 3.2 `summary.ts`:
  - o pago de toda linha do mês;
  - o caixa pelas faturas com `charge_month = month`;
  - `overdue` no mês atual (consultas próprias, fora dos totais).

## 4. Data da compra (servidor)

- [x] 4.1 `purchaseDate` em `buildRows` e `projectedRow`, com a regra extraída e compartilhada com `listInvoiceItems`.

## 5. Interface

- [x] 5.1 `InvoicesBlock.tsx`: "vence dd/mm", e sem a marcação de mês diferente nem as atrasadas.
- [x] 5.2 `MonthPage.tsx`: o aviso de atrasados no mês atual, com as partes e o link "Ver <mês>".
- [x] 5.3 `OccurrenceTable.tsx`:
  - a coluna "Data da compra" / "Data" antes de Serviço (ordenável, com filtro);
  - nos cards, "compra dd/mm";
  - o `colSpan` da subgrade.
- [x] 5.4 `TableFilters.tsx`: a coluna `purchase` no popover e no painel.

## 6. Testes

- [x] 6.1 Integração, faturas:
  - o bloco de novembro mostra a fatura de dez (cartão que fecha no dia 25) e a de nov num cartão que fecha no dia 3 vai para outubro;
  - o ajuste e o saldo restante no mês do gasto;
  - ajustar o fechamento recalcula o `charge_month` da fatura;
  - a migração preenche as faturas e os itens de sistema existentes.
- [x] 6.2 Integração, resumo:
  - o atrasado de outubro não entra em novembro (mês atual) e entra em outubro, com o pago contando;
  - a fatura paga no mês seguinte entra no caixa do mês dos gastos;
  - `overdue`: despesas, entradas, faturas atrasadas e a vencer, `oldestMonth`, nulo fora do mês atual, cancelado não conta.
- [x] 6.3 Integração: `purchaseDate` por forma e método, igual ao do modal "Itens da fatura".
- [x] 6.4 Ajustar os testes que esperavam o comportamento antigo:
  - o atrasado no mês atual;
  - o caixa pela fatura que vence no mês;
  - o ajuste no mês da fatura.

  Rodar `npm test` e `npm run typecheck`.
- [x] 6.5 Roteiro no navegador em 1920px, 1440px, 900px e 390px, claro e escuro:
  - o bloco de faturas;
  - o aviso;
  - a coluna e a ordenação por data da compra;
  - os cards;
  - sem rolagem horizontal e sem erros no console.

## 7. Documentação

- [x] 7.1 ADR-0005:
  - a fatura no mês dos gastos (`charge_month` da fatura);
  - o ajuste e o saldo restante;
  - o caixa pelo mês dos gastos;
  - a migração `0009`.
- [x] 7.2 ADR-0004: os atrasados ficam no mês deles e o aviso no mês atual.
- [x] 7.3 ADR-0009: a coluna "Data da compra", o aviso de atrasados e o bloco de faturas.
- [x] 7.4 `docs/PROGRESS.md`: registrar a entrega.
