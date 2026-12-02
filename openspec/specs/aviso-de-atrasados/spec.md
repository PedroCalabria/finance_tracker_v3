# aviso-de-atrasados Specification

## Purpose
Atrasados de meses anteriores ficam no mês deles; o mês atual resume o que está em aberto (`summary.overdue`) e mostra um aviso, fora dos cards (ADR-0004).
## Requirements
### Requirement: Atrasados de meses anteriores no resumo
O resumo do mês atual (`GET /summary` com `month` = mês atual) SHALL trazer `overdue`; nos outros meses, `overdue` SHALL ser `null`. `overdue` resume o que está em aberto de meses anteriores e que **não** entra nos totais do mês atual:
- `expense`: `{ count, cents }` das despesas fora do crédito com mês anterior ao atual, em aberto ou parciais, não canceladas, de itens não excluídos; `cents` é a soma do restante;
- `income`: o mesmo para as entradas;
- `lateInvoices`: `{ count, cents }` das faturas abertas com vencimento antes de hoje e mês do gasto anterior ao atual; `cents` é o total menos o pago;
- `upcomingInvoices`: `{ count, cents, nextDueDate }` das faturas abertas de mês do gasto anterior ao atual que ainda vão vencer (vencimento hoje ou depois);
- `oldestMonth`: o mês mais antigo entre as despesas, as entradas e as faturas atrasadas (nas faturas, o mês do gasto), ou `null`.

Nada disso SHALL entrar em `income`, `expense` ou `balance` do mês atual.

#### Scenario: Conta de outubro e fatura de novembro
- **WHEN** em 2026-12-03 há uma conta de R$ 200,00 de outubro no boleto em aberto e a fatura de dez/2026 (compras de novembro) de R$ 1.200,00, aberta, vence em 2026-12-05
- **THEN** o resumo de dezembro traz `overdue.expense` = { 1, 20000 }, `overdue.upcomingInvoices` = { 1, 120000, 2026-12-05 }, `overdue.lateInvoices` = { 0, 0 } e `oldestMonth` = 2026-10; os cards de dezembro não incluem esses valores

#### Scenario: Fatura venceu sem pagamento
- **WHEN** em 2026-12-06 essa fatura continua aberta
- **THEN** ela passa para `overdue.lateInvoices` = { 1, 120000 } e sai de `upcomingInvoices`

### Requirement: Aviso no mês atual
Na visão do mês atual, quando `overdue` tiver algo, a interface SHALL mostrar um aviso acima da tabela, que não muda os cards. O aviso SHALL listar só as partes que existem:
- "N despesa(s) atrasada(s) (R$ X)";
- "N entrada(s) a receber atrasada(s) (R$ Y)";
- "N fatura(s) atrasada(s) (R$ Z)";
- "N fatura(s) de meses anteriores a vencer (R$ W, vence dd/mm)".

O link "Ver <mês>" SHALL abrir o mês mais antigo com atrasado (`oldestMonth`) ou, havendo só faturas a vencer, o mês anterior ao atual, na aba Despesas. Nos meses passados e futuros, o aviso SHALL NOT aparecer.

#### Scenario: Começo do mês com a fatura anterior a pagar
- **WHEN** a pessoa abre dezembro (mês atual) em 2026-12-03, com a fatura de dez/2026 de R$ 1.200,00 (compras de novembro) aberta e vencendo em 05/12
- **THEN** aparece o aviso "1 fatura de meses anteriores a vencer (R$ 1.200,00, vence 05/12)" com "Ver nov/2026", e os cards de dezembro não incluem a fatura

#### Scenario: Sem atrasados
- **WHEN** não há nada em aberto de meses anteriores
- **THEN** o aviso não aparece
