## MODIFIED Requirements

### Requirement: Entrada de reembolso criada no cadastro
Ao cadastrar uma despesa com `createReimbursement`, o servidor SHALL criar, na mesma transação, uma entrada com:
- a mesma descrição, o mesmo valor (ou total) e a mesma forma;
- o mesmo nº de parcelas, na parcelada;
- o mesmo "valor varia", na recorrente;
- a mesma pessoa como responsável;
- método Pix;
- a conta da despesa, se ela for fora do crédito (no crédito, sem conta);
- a categoria de entrada "Gasto de terceiros".

A categoria SHALL ser a categoria de entrada ativa com esse nome, sem diferenciar maiúsculas, ou, se não existir, uma nova criada na mesma transação. Se qualquer parte falhar, nem a despesa nem a entrada SHALL ser gravadas.

Na parcelada, as parcelas de meses anteriores da entrada SHALL seguir `pastInstallmentsPaid` (capability `cadastro-de-parcelada`):
- fora do crédito, é a mesma resposta da despesa ("já foram pagas?");
- no crédito, é a resposta de "As parcelas de meses anteriores já foram devolvidas?", que só vale para a entrada.

O "Já foi pago?" da única e da recorrente SHALL NOT passar para a entrada: ela nasce a receber, porque pagar a despesa não quer dizer que a pessoa já devolveu. O cálculo dos campos da entrada SHALL ser uma regra pura em `packages/shared`.

#### Scenario: Única no Pix
- **WHEN** a pessoa cadastra uma despesa única de R$ 80,00 no Pix, com data 2026-11-03, conta "Nubank", marcada como gasto de "Maria"
- **THEN** são gravadas a despesa e uma entrada única de R$ 80,00 no Pix, conta "Nubank", data e data do recebimento 2026-11-03, categoria "Gasto de terceiros" e responsável "Maria"

#### Scenario: Despesa paga, reembolso a receber
- **WHEN** a pessoa cadastra uma despesa única no Pix, de hoje, com "Já foi pago?" = Sim, marcada como gasto de "Maria"
- **THEN** a despesa nasce paga e a entrada de reembolso nasce a receber

#### Scenario: Categoria criada na primeira vez
- **WHEN** a carteira não tem a categoria de entrada "Gasto de terceiros" e a pessoa cadastra o primeiro gasto de outra pessoa
- **THEN** a categoria de entrada "Gasto de terceiros" é criada e usada no reembolso; no segundo cadastro, a mesma categoria é reaproveitada

#### Scenario: Falha no cadastro
- **WHEN** o cadastro de uma despesa de terceiro é recusado (por exemplo, cartão de outra carteira)
- **THEN** nenhuma despesa, entrada ou categoria é gravada

#### Scenario: Parcelada antiga no crédito ainda não devolvida
- **WHEN** em 2026-11-16 a pessoa cadastra uma compra de 6 parcelas no crédito, com a 1ª no mês do gasto 2026-08, marcada como gasto de "João", e responde "Não" em "já foram devolvidas?"
- **THEN** as faturas passadas seguem o pagamento automático, e as parcelas de agosto a outubro do reembolso ficam a receber
