# faturas-passadas-pagas Specification

## Purpose
Fatura de mês anterior ao atual paga automaticamente no cadastro quando só tem o lançamento: valor que acompanha os itens, selo e substituição por pagamento manual ou importado (ADR-0005).
## Requirements
### Requirement: Fatura passada paga automaticamente
Ao cadastrar ou editar um lançamento no crédito, o servidor SHALL pagar automaticamente, na mesma transação, cada fatura que recebeu parte dele e que cumpre as três condições:
- tem mês de referência anterior ao mês atual;
- está aberta;
- não tem pagamento e não tem itens (não cancelados, de lançamentos não excluídos) de outros lançamentos, ou já foi paga automaticamente antes.

Vale para compra única, parcelada e recorrente, inclusive as cobranças passadas gravadas no cadastro de uma recorrente com início no passado. O pagamento automático SHALL ser gravado como um pagamento de fatura marcado como automático (`automatic`), com:
- valor real = o valor real já gravado na fatura (importado) ou, sem ele, a soma dos itens;
- valor pago = valor real;
- data = vencimento da fatura.

Se houver diferença entre o valor real e a soma, ela vai para o "Ajuste da fatura".

A virada do mês SHALL NOT pagar nenhuma fatura. Faturas passadas que estavam abertas antes desta mudança, ou que têm itens de outros lançamentos em aberto, SHALL continuar como estão.

#### Scenario: Compra única antiga
- **WHEN** em 2026-11-16 a pessoa cadastra uma compra de R$ 120,00 no crédito em 2026-09-15, num cartão que fecha no dia 3 e vence no dia 10, e a fatura de out/2026 não tem outros itens
- **THEN** a fatura de out/2026 fica paga automaticamente, com valor real e pago de R$ 120,00 em 2026-10-10, e não aparece como atrasada

#### Scenario: Segunda compra na mesma fatura
- **WHEN** depois disso a pessoa cadastra outra compra de R$ 80,00 em 2026-09-20 no mesmo cartão
- **THEN** a fatura de out/2026 continua paga automaticamente, agora com R$ 200,00

#### Scenario: Recorrente com início no passado
- **WHEN** em 2026-11-16 a pessoa cadastra uma assinatura de R$ 30,00 no crédito com início em 2026-08, e as faturas passadas do cartão não têm outros itens
- **THEN** cada fatura de mês anterior a novembro que recebeu uma cobrança fica paga automaticamente

#### Scenario: Fatura passada com outra compra em aberto
- **WHEN** a fatura de out/2026 já tem outra compra e está aberta, sem pagamento, e a pessoa cadastra uma compra antiga que cai nela
- **THEN** a fatura continua aberta e atrasada, com as duas compras

#### Scenario: Virada do mês
- **WHEN** a fatura de nov/2026 está aberta com compras e o mês vira para dezembro
- **THEN** ela continua aberta e aparece como atrasada depois do vencimento

#### Scenario: Fatura do mês atual
- **WHEN** a pessoa cadastra uma compra que cai na fatura de nov/2026, sendo novembro o mês atual, e essa fatura já venceu
- **THEN** a fatura não é paga automaticamente
### Requirement: Pagamento automático acompanha os itens
Enquanto o único pagamento da fatura for o automático, toda mudança na soma dos itens dela SHALL refazer o pagamento automático, com a mesma regra de valores. Isso vale para as mesmas operações da capability `fatura-fechada-editavel`. Se a fatura ficar sem itens, o pagamento automático SHALL ser removido e a fatura volta a ficar aberta e vazia.

#### Scenario: Corrigir o valor
- **WHEN** a fatura de out/2026 foi paga automaticamente com R$ 200,00 e a pessoa muda uma compra dela de R$ 80,00 para R$ 90,00
- **THEN** a fatura continua paga automaticamente, com R$ 210,00, e sem ajuste

#### Scenario: Única compra sai da fatura
- **WHEN** a única compra de uma fatura paga automaticamente é excluída
- **THEN** o pagamento automático é removido, e a fatura fica aberta, vazia e fora do bloco de faturas
### Requirement: Pagamento automático na interface
No bloco "Faturas do mês", a fatura paga automaticamente SHALL mostrar o selo "Paga automaticamente" e o botão "Desfazer pagamento". `InvoiceRow` SHALL trazer `automatic: true` nesse caso. "Desfazer pagamento" SHALL remover o pagamento automático e reabrir a fatura, como num pagamento manual. Depois disso, a fatura SHALL ficar aberta até a pessoa pagá-la à mão, e o cadastro de outro lançamento SHALL NOT pagá-la de novo, porque ela já tem itens.

#### Scenario: Ajustar uma fatura paga automaticamente
- **WHEN** a pessoa desfaz o pagamento automático da fatura de out/2026 e paga de novo com valor real R$ 215,00 em 2026-10-08
- **THEN** a fatura fica paga (não automática) em 2026-10-08, com o "Ajuste da fatura" da diferença
### Requirement: Pagamento manual e importação substituem o automático
Uma fatura paga automaticamente SHALL ser tratada como aberta pela importação (capability `conciliacao-de-fatura`). No início da confirmação, o pagamento automático é removido. Ao fim, se a fatura continuar sem pagamento, ela volta a cumprir as condições e SHALL ser paga automaticamente de novo, com o valor real importado, quando houver. Uma linha de pagamento da fatura na importação SHALL gravar um pagamento comum (não automático).

#### Scenario: Importar a fatura de um mês pago automaticamente
- **WHEN** a fatura de out/2026 está paga automaticamente com R$ 200,00 e a pessoa importa o PDF dessa fatura, com total R$ 215,00 e sem linha de pagamento
- **THEN** a importação concilia normalmente, e a fatura fica paga automaticamente com valor real R$ 215,00 e o ajuste da diferença em relação aos itens

#### Scenario: Extrato com o pagamento da fatura
- **WHEN** o extrato importado traz o pagamento de R$ 215,00 da fatura de out/2026, que está paga automaticamente
- **THEN** o pagamento automático é trocado pelo pagamento do extrato, e a fatura fica paga (não automática)
