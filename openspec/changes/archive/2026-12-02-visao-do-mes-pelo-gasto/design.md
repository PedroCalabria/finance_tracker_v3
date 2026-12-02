## Context

O mês do gasto (`charge_month`, ADR-0005) já põe as compras no crédito no mês do período de compras da fatura, mas três pontos da visão do mês ainda usam outro critério.

- **Bloco de faturas** (`listInvoices`): filtra por `reference_month`, o mês do vencimento, e no mês atual acrescenta as faturas abertas e vencidas de meses anteriores.
- **Tabela** (`listOccurrences`): no mês atual, também traz as ocorrências fora do crédito de meses anteriores, pendentes ou parciais.
- **Resumo** (`monthSummary`):
  - soma essas ocorrências em "a pagar" e em `lateCents`;
  - deixa de contar o que já foi pago delas (`if (!r.late)`);
  - põe no caixa os pagamentos das faturas que vencem no mês;
  - conta o "Ajuste da fatura" no mês da fatura, porque o `charge_month` dos itens de sistema é o `reference_month`.

O modal "Itens da fatura" já ordena pela data da compra (`listInvoiceItems`), e a tabela não tem essa data.

## Goals / Non-Goals

**Goals:**
- Um mês só por fatura na interface: o dos gastos, com tudo dela (itens, ajuste, pagamento) contando nesse mês.
- O mês atual sem nada de meses anteriores nos totais, e um aviso para não perder os atrasados nem a fatura do mês anterior que ainda vai vencer.
- A data da transação nas linhas, com a mesma regra do modal de itens.

**Non-Goals:**
- Mudar o `competence_month` no crédito, que continua sendo o mês da fatura (vencimento). Ele é usado no pagamento automático, nos lembretes, na importação, em "mover de fatura" e na exclusão de recorrente.
- Mudar o critério do pagamento automático de faturas passadas, que continua pelo vencimento. Pelo mês dos gastos, uma compra de 10/11 cadastrada em 03/12 pagaria sozinha uma fatura que ainda vai vencer em 05/12.
- Mudar os lembretes por email ou a tela Pessoas (vencido = competência até o mês atual).
- Mudar a regra de "Atrasado" dentro do próprio mês. Uma conta do mês atual com vencimento passado continua "Pendente" até o mês virar.

## Decisions

### 1. `invoices.charge_month` gravado
Nova coluna `charge_month` em `invoices`:
- `ensureInvoice` a preenche com `invoiceChargeMonth` ao criar a fatura;
- `syncChargeMonths` a recalcula junto com os itens quando o fechamento é ajustado. Hoje ele recalcula a fatura ajustada e a seguinte.

`listInvoices(month)` passa a filtrar `charge_month = month`. Para garantir que as faturas existem, ele chama `ensureInvoice` nos meses de referência `month+1` e `month+2` de cada cartão, porque o mês dos gastos fica sempre 1 ou 2 meses antes do vencimento.

*Alternativa:* calcular na hora com os overrides de cada cartão. Foi descartada porque o resumo, a listagem e o aviso precisam do mesmo valor, e uma coluna indexável evita repetir a regra em SQL.

### 2. Itens de sistema no mês do gasto da fatura
`createSystemItem` grava `chargeMonth = inv.chargeMonth`, e `syncChargeMonths` deixa de pular os itens de sistema. O "Saldo restante" fica no mês do gasto da fatura que o recebe. Ele continua fora dos gastos, porque não é gasto novo.

### 3. Migração `0009`
A migração:
1. adiciona `invoices.charge_month`, que pode ficar nulo durante a migração;
2. preenche a coluna com o mesmo cálculo SQL da `0006`: fechamento gravado da fatura anterior ou, sem ela, o padrão do cartão, e a metade do período;
3. copia esse valor para o `charge_month` das ocorrências de sistema;
4. torna a coluna obrigatória e cria um índice `(wallet_id, charge_month)`.

O teste de migração confere uma fatura com fechamento ajustado.

### 4. Resumo e caixa
`monthSummary` muda em três pontos:
- **Pago:** passa a contar o que foi pago de toda linha do mês, e some o `if (!r.late)`. Só existiam linhas atrasadas porque o mês atual as trazia de fora; agora, num mês passado, a linha atrasada é do próprio mês.
- **Caixa:** passa a somar os pagamentos das faturas com `charge_month = month`, e não mais com `reference_month = month`.
- **`overdue`:** só no mês atual, com consultas próprias (ocorrências de meses anteriores e faturas abertas de mês do gasto anterior), fora dos totais.

### 5. Tabela sem os atrasados de fora
Em `listOccurrences`, sai o `or(...)` do mês atual, e a condição passa a ser só `charge_month = month`. O cálculo de `late` (`competence_month < currentMonth`) e o selo "Atrasado (<mês>)" ficam como estão: agora só aparecem quando a pessoa abre o mês passado.

### 6. `purchaseDate` em `buildRows` e `projectedRow`
A regra é a da spec `data-da-compra-na-tabela`. A recorrente no crédito usa o mês da regra (`ruleMonthFor`, o mesmo do modal de itens). Para não fazer uma consulta por linha, `buildRows` calcula o mês da regra a partir do `chargeMonth` e do dia da cobrança. Isso funciona porque a cobrança cai no mês do gasto, ou no anterior quando o dia é depois do fechamento. A regra é extraída e reaproveitada por `listInvoiceItems`. Os dois saem da mesma função, e há um teste de integração comparando a tabela com o modal.

### 7. Interface
- **`InvoicesBlock`:** tira a marcação de "fatura de outro mês" (`referenceMonth !== month`) e as atrasadas. Cada fatura mostra "vence dd/mm" ao lado do período das compras. O título continua "Faturas do mês".
- **Aviso:** `Notice` acima da barra da tabela, com as partes de `summary.overdue` e o link "Ver <mês>" (`?mes=`). Ele aparece só no mês atual e nas duas abas.
- **Coluna "Data da compra":**
  - `SortKey` `purchase`;
  - filtro de faixa `purchase` em `table-filters.ts`;
  - no card, "compra dd/mm" no `ff-occ__kicker`.
- **`SummaryCards`:** não muda; o selo "em atraso" passa a aparecer só nos meses passados.

## Risks / Trade-offs

- [A pessoa não acha a fatura a pagar no começo do mês] → o aviso lista as faturas de meses anteriores a vencer, com o vencimento e o link para o mês delas.
- [Caixa de um mês passado mudar depois, quando a fatura dele é paga no mês seguinte] → é o comportamento escolhido ("tudo no mês dos gastos"); o card continua chamando "Na conta até agora", e o ADR-0005 registra.
- [Backfill em SQL divergir da regra em TypeScript] → é o mesmo SQL da `0006`, já validado, e o teste de migração compara com `invoiceChargeMonth`.
- [Cartão com fatura cujo mês dos gastos fica 2 meses antes do vencimento] → `listInvoices` garante as faturas de `month+1` e `month+2`.

## Migration Plan

1. Migração `0009`: coluna, backfill e itens de sistema. Ela roda ao subir a API, como as outras.
2. Para voltar atrás, basta reverter o código; a coluna pode ficar. O `charge_month` dos itens de sistema volta a ser recalculado pelo código antigo só quando cada fatura for tocada. Isso fica registrado no ADR.

## Open Questions

Nenhuma. As definições foram fechadas com o dono do projeto em 02/12/2026:
- fatura e tudo dela no mês dos gastos, inclusive o caixa;
- coluna nova "Data da compra" e ordenação padrão mantida;
- aviso de atrasados no mês atual.

Duas decisões foram tomadas na escrita e precisam do aval dele:
- o aviso também lista as faturas de meses anteriores que ainda vão vencer;
- o pagamento automático de faturas passadas continua pelo vencimento.
