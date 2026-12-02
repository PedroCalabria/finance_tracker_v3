## MODIFIED Requirements

### Requirement: Parcelas de meses anteriores entram pagas
No cadastro de parcelada **fora do crédito**, a pergunta "Já foi pago?" SHALL ser substituída por:
- na despesa: "As parcelas de meses anteriores já foram pagas?";
- na entrada: "As parcelas de meses anteriores já foram recebidas?".

Na parcelada **no crédito**, a pergunta SHALL NOT aparecer: as faturas de meses anteriores seguem a capability `faturas-passadas-pagas`. A exceção é a despesa marcada como "Gasto de outra pessoa", em que o formulário SHALL perguntar "As parcelas de meses anteriores já foram devolvidas?". Essa resposta vale só para a entrada de reembolso (capability `reembolso-de-terceiros`).

A pergunta tem "Sim" como padrão e SHALL aparecer só quando a 1ª parcela cai antes do mês atual. Na parcelada, a API SHALL receber `pastInstallmentsPaid` e ignorar `alreadyPaid`. Na despesa no crédito, `pastInstallmentsPaid` SHALL NOT mexer nas faturas.

Com `pastInstallmentsPaid: true` fora do crédito, cada parcela de competência anterior ao mês atual SHALL receber um pagamento do valor previsto, na sua data p/ pagamento, e ficar paga. A parcela do mês atual e as seguintes SHALL ficar em aberto, mesmo se já venceram.

Tudo SHALL acontecer na mesma transação do cadastro. A única e a recorrente SHALL continuar com "Já foi pago?" como hoje.

#### Scenario: Compra antiga no boleto
- **WHEN** em 2026-11-08 a pessoa cadastra uma despesa de R$ 500,00 em 5 parcelas no boleto, com a 1ª em 2026-08-10, e deixa "Sim"
- **THEN** as parcelas de agosto, setembro e outubro ficam pagas em 2026-08-10, 2026-09-10 e 2026-10-10; a de novembro e a de dezembro ficam em aberto

#### Scenario: Parcela do mês atual já vencida
- **WHEN** em 2026-11-08 a pessoa cadastra uma parcelada com a 1ª parcela em 2026-10-05, e deixa "Sim"
- **THEN** a parcela de outubro fica paga e a de novembro, que vence em 2026-11-05, fica em aberto e aparece como pendente

#### Scenario: Resposta "Não"
- **WHEN** a pessoa responde "Não" no mesmo cadastro
- **THEN** nenhuma parcela é paga e as de meses anteriores aparecem como atrasadas no mês atual

#### Scenario: Compra nova
- **WHEN** a 1ª parcela cai no mês atual ou depois
- **THEN** a pergunta não aparece e nenhuma parcela é paga no cadastro

#### Scenario: Compra antiga no crédito
- **WHEN** em 2026-11-08 a pessoa cadastra uma compra de 6 parcelas no crédito cuja 1ª parcela vai para a fatura de 2026-08, e as faturas de agosto a outubro desse cartão não têm outros itens
- **THEN** a pergunta não aparece, e as faturas de agosto, setembro e outubro ficam pagas automaticamente, cada uma na data de vencimento

#### Scenario: Compra antiga no crédito de outra pessoa
- **WHEN** a mesma compra é marcada como "Gasto de outra pessoa"
- **THEN** o formulário pergunta "As parcelas de meses anteriores já foram devolvidas?"; as faturas seguem o pagamento automático qualquer que seja a resposta
