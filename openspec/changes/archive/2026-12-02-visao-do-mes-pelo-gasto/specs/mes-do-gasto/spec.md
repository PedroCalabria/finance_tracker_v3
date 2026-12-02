## MODIFIED Requirements

### Requirement: Mês do gasto de cada ocorrência
Toda ocorrência SHALL ter um mês do gasto (`charge_month`). `OccurrenceRow` SHALL trazer `chargeMonth`.
- **Fora do crédito:** igual ao mês da ocorrência (`competence_month`), inclusive quando esse mês muda numa edição.
- **Crédito (única, parcela, recorrente e "PARC n/m" importada):** o mês do período de compras da fatura da ocorrência, ou seja, o mês em que cai a maior parte do período que vai do fechamento da fatura anterior até a véspera do fechamento dela. Em caso de empate, vale o primeiro mês. São consideradas as datas ajustadas das faturas.
- **"Ajuste da fatura" e "Saldo restante da fatura":** o mês do gasto da fatura em que estão, o mesmo das compras dela.

Cada fatura SHALL guardar o seu mês do gasto (`invoices.charge_month`), calculado ao criar a fatura e recalculado quando o fechamento dela ou o da anterior é ajustado. `InvoiceRow` SHALL trazer `chargeMonth`.

No crédito, o `competence_month` SHALL continuar sendo o mês da fatura (o do vencimento). Pagamento automático, lembretes, importação, "mover de fatura", exclusão de recorrente e edição estrutural SHALL continuar usando o `competence_month`. "Mover de fatura" SHALL levar o mês do gasto da fatura de destino. Ajustar o fechamento de uma fatura SHALL recalcular o mês do gasto dela, dos itens dela e da seguinte. O cálculo SHALL ser uma regra pura em `packages/shared` (`invoiceChargeMonth`). A prévia da fatura no cadastro (`/invoice-preview`) SHALL trazer o `chargeMonth`.

#### Scenario: Compra no cartão que vence no começo do mês
- **WHEN** a pessoa compra R$ 300,00 no crédito em 2026-11-10, num cartão que fecha no dia 25 e vence no dia 1
- **THEN** a ocorrência tem mês do gasto 2026-11 e fica na fatura de dez/2026 (`competence_month` 2026-12), que tem as compras de 25/10 a 24/11

#### Scenario: Compra depois do fechamento
- **WHEN** a compra no mesmo cartão é em 2026-11-27
- **THEN** a fatura é a de jan/2027 (compras de 25/11 a 24/12) e o mês do gasto é 2026-12

#### Scenario: Cartão que fecha no fim do mês
- **WHEN** a pessoa compra no crédito em 2026-10-30, num cartão que fecha no dia 28 e vence no dia 5
- **THEN** a compra fica na fatura de dez/2026 (compras de 28/10 a 27/11) e o mês do gasto é 2026-11

#### Scenario: Cartão que fecha no começo do mês
- **WHEN** a pessoa compra no crédito em 2026-11-01, num cartão que fecha no dia 3 e vence no dia 10
- **THEN** a compra fica na fatura de nov/2026 (compras de 03/10 a 02/11) e o mês do gasto é 2026-10

#### Scenario: Parcelada no crédito
- **WHEN** a pessoa compra R$ 300,00 em 3 parcelas no crédito em 2026-11-10, num cartão que fecha no dia 25 e vence no dia 1
- **THEN** as parcelas têm mês do gasto 2026-11, 2026-12 e 2027-01, e ficam nas faturas de dez/2026, jan/2027 e fev/2027

#### Scenario: Parcela antiga importada da fatura
- **WHEN** a importação da fatura de dez/2026 do mesmo cartão cria "PARC 05/10" de uma compra de 2026-07-15
- **THEN** a 1ª parcela importada tem mês do gasto 2026-11 (o da fatura de dez), e as seguintes 2026-12, 2027-01 e assim por diante

#### Scenario: Mover de fatura
- **WHEN** a pessoa move uma compra de 2026-11-10 da fatura de dez/2026 para a de jan/2027, no mesmo cartão
- **THEN** a ocorrência passa para a fatura de jan/2027 e para o mês do gasto 2026-12

#### Scenario: Ajuste da fatura
- **WHEN** a fatura de dez/2026 (compras de 25/10 a 24/11) é paga com valor real R$ 20,00 acima da soma dos itens
- **THEN** o "Ajuste da fatura" de R$ 20,00 tem mês do gasto 2026-11 e aparece na tabela de novembro, junto com as compras da fatura

### Requirement: Tabela e navegação pelo mês do gasto
A tabela do mês SHALL listar só as ocorrências cujo mês do gasto é o mês exibido, também no mês atual. As ocorrências em aberto de meses anteriores SHALL ficar no mês delas, com o selo "Atrasado (<mês>)", e SHALL NOT entrar na tabela do mês atual (capability `aviso-de-atrasados`). Na linha no crédito, o selo da fatura ("Fatura em aberto · dez") e a data de vencimento da fatura SHALL continuar. A navegação SHALL ir do primeiro ao último mês com dados, considerando o mês do gasto e o mês da fatura, até pelo menos 6 meses à frente.

#### Scenario: Compra aparece no mês em que foi feita
- **WHEN** a pessoa abre novembro de 2026 depois de comprar R$ 300,00 no crédito em 2026-11-10, num cartão que fecha no dia 25 e vence no dia 1
- **THEN** a compra aparece na tabela de novembro, com o selo "Fatura em aberto · dez" e a data 01/12/2026, e não aparece na tabela de dezembro

#### Scenario: Atrasado fora do crédito
- **WHEN** uma conta no boleto de outubro está em aberto e a pessoa abre novembro (mês atual)
- **THEN** a conta não aparece na tabela de novembro; ela continua em outubro como "Atrasado (out)", e novembro mostra o aviso de atrasados

### Requirement: Período das compras no bloco de faturas
O bloco "Faturas do mês" SHALL mostrar as faturas cujo mês do gasto (`charge_month`) é o mês exibido, ou seja, as que têm as compras daquele mês, e não as que vencem nele. As faturas atrasadas de meses anteriores SHALL NOT entrar no bloco do mês atual (capability `aviso-de-atrasados`). Cada fatura SHALL mostrar o período das compras dela, do fechamento da fatura anterior até a véspera do seu fechamento, e a data de vencimento. Pagar, desfazer, ajustar datas e ver os itens SHALL funcionar como antes, no mês em que a fatura aparece. `InvoiceRow` SHALL trazer `purchasesFrom` e `purchasesTo`.

#### Scenario: Fatura das compras de novembro
- **WHEN** a pessoa abre novembro de 2026 com um cartão que fecha no dia 25 e vence no dia 5
- **THEN** o bloco mostra a fatura de dez/2026, com "compras de 25/10 a 24/11" e "vence 05/12", e não mostra a fatura de nov/2026

#### Scenario: Cartão que fecha no começo do mês
- **WHEN** a pessoa abre outubro de 2026 com um cartão que fecha no dia 3 e vence no dia 10
- **THEN** o bloco mostra a fatura de nov/2026, com "compras de 03/10 a 02/11" e "vence 10/11"
