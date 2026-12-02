## Why

A visão do mês mistura meses diferentes, o que dificulta o planejamento:
- **Fatura fora do mês dos gastos.** A tabela mostra as compras no mês do gasto, mas o bloco de faturas mostra a fatura no mês em que ela vence. Em novembro, as compras de novembro aparecem ao lado da fatura das compras de outubro.
- **Atrasados no mês seguinte.** A partir do dia 1, as despesas, entradas e faturas em aberto de meses anteriores entram na tabela e nos cards do mês atual. Elas passam a contar duas vezes: no mês delas, como "Atrasado", e no mês atual.
- **Sem a data da compra.** A tabela não mostra a data da transação, e por isso não dá para ordenar por ela nem conferir com a fatura do cartão.

## What Changes

- **BREAKING (regra) — Fatura no mês dos gastos.** O bloco de faturas do mês M passa a mostrar as faturas cujo mês dos gastos (o período de compras, `invoiceChargeMonth`) é M, e não as que vencem em M. Tudo da fatura conta em M:
  - o "Ajuste da fatura" e o "Saldo restante da fatura" passam a ter o mês do gasto da fatura (migração das linhas existentes);
  - o pagamento da fatura entra no caixa ("Na conta até agora") de M, mesmo quando é feito no mês seguinte.

  A fatura continua sendo identificada pelo mês do vencimento ("Fatura · dez", "vence 05/12"). O pagamento automático de faturas passadas continua pelo vencimento.
- **BREAKING (regra) — Atrasados ficam no mês deles.** O mês atual deixa de trazer para a tabela, para os cards e para o bloco de faturas o que está em aberto de meses anteriores. Esses itens continuam no mês deles, com o selo "Atrasado". No mês atual aparece um **aviso**, que não soma nos cards:
  - as despesas atrasadas;
  - as entradas a receber atrasadas;
  - as faturas atrasadas;
  - as faturas de meses anteriores que ainda vão vencer.

  O aviso traz a quantidade, o valor e um link para o mês. Os lembretes por email não mudam.
- **Coluna "Data da compra" na tabela** (nas entradas, "Data"): ordenável e com filtro de faixa. A ordenação padrão continua a mesma.
  - No crédito: a data da compra; na recorrente, o dia da cobrança.
  - Fora do crédito: a "Data" do cadastro na única; na parcelada e na recorrente, a data p/ pagamento daquele mês.

  Os itens da fatura (modal) já estão ordenados pela data da transação. Isso foi conferido e não muda.

## Capabilities

### New Capabilities
- `aviso-de-atrasados`: o aviso no mês atual com o que está atrasado ou a vencer de meses anteriores, fora dos cards.
- `data-da-compra-na-tabela`: a data da transação em cada linha, a coluna, a ordenação e os cards do celular.

### Modified Capabilities
- `mes-do-gasto`:
  - o mês do gasto do Ajuste e do Saldo restante;
  - a tabela sem os atrasados de meses anteriores;
  - o bloco de faturas pelo mês dos gastos.
- `resumo-do-mes`:
  - os cards sem os atrasados de meses anteriores;
  - o Ajuste no mês dos gastos;
  - o caixa com os pagamentos das faturas do mês dos gastos;
  - os cenários de leitura dos cards.
- `exclusao-de-recorrente`: o cenário de cancelar um mês atrasado deixa de citar o mês atual.
- `filtros-da-tabela`: o filtro de faixa da coluna "Data da compra".

## Impact

- **Banco:** a coluna `invoices.charge_month` e a migração `0009`. A migração preenche essa coluna com a mesma regra da `0006` e corrige o `charge_month` dos itens de sistema.
- **Compartilhado:**
  - `api-types.ts`: `OccurrenceRow.purchaseDate`, `InvoiceRow.chargeMonth` e `Summary.overdue`;
  - `table-filters.ts`: a faixa `purchase`.
- **Servidor:**
  - `domain/invoices.ts`: `listInvoices` pelo mês dos gastos, sem as atrasadas;
  - `domain/invoice-core.ts`: o mês do gasto da fatura e dos itens de sistema;
  - `domain/occurrences.ts`: o mês atual sem os atrasados e `purchaseDate`;
  - `domain/summary.ts`: os cards, o caixa e o aviso.
- **Interface:**
  - `month/MonthPage.tsx`: o aviso;
  - `month/InvoicesBlock.tsx`;
  - `month/OccurrenceTable.tsx`: a coluna e os cards;
  - `month/TableFilters.tsx`;
  - `month/SummaryCards.tsx`.
- **Docs:** ADR-0004, ADR-0005, ADR-0009 e `docs/PROGRESS.md`.
