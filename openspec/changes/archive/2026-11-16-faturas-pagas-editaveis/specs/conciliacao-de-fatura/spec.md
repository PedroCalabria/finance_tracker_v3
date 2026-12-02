## MODIFIED Requirements

### Requirement: Identificação da fatura
Uma fatura importada SHALL ser associada ao cartão de destino escolhido (só cartões de crédito) e à fatura desse cartão com `reference_month` igual ao mês do vencimento lido no documento. Se a fatura ainda não existir, ela SHALL ser criada (`ensureInvoice`). O destino SHALL ser pré-selecionado pelo final do cartão já usado antes (guardado em hash) ou, sem ele, pelo único cartão do banco detectado.

Uma fatura **paga automaticamente** (capability `faturas-passadas-pagas`) SHALL ser tratada como aberta: a prévia não mostra o aviso de fatura paga, e a confirmação remove o pagamento automático antes de conciliar. Ao fim, se a fatura continuar sem pagamento, a regra de pagamento automático é aplicada de novo, com o valor real importado.

#### Scenario: Fatura de dezembro
- **WHEN** o PDF da fatura do Ourocard traz vencimento 10/12/2026
- **THEN** a conciliação é feita contra a fatura de dezembro de 2026 do cartão escolhido

#### Scenario: Fatura já paga
- **WHEN** a fatura de destino foi paga ou encerrada à mão
- **THEN** a prévia avisa "Esta fatura já foi paga no app"; só vincular é permitido, e criar itens nela é recusado com 409 `invoice_closed`

#### Scenario: Fatura paga automaticamente
- **WHEN** a fatura de destino foi paga automaticamente no cadastro de uma compra antiga
- **THEN** a prévia não mostra o aviso, criar itens é permitido, e no fim a fatura fica paga automaticamente com o valor real importado
