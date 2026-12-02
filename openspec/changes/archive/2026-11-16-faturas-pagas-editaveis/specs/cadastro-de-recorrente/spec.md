## MODIFIED Requirements

### Requirement: Edição do dia vale daqui em diante
Na edição de uma recorrente fora do crédito, mudar o dia SHALL ser uma mudança simples. A regra (`due_day`) passa a valer, e o mês aberto e os meses seguintes já gravados, pendentes e sem pagamento SHALL receber a data p/ pagamento no dia novo. Os meses anteriores ao aberto SHALL ficar como estão. Tirar o dia SHALL deixar esses meses sem data p/ pagamento. No crédito, mudar o "Dia da cobrança" SHALL continuar estrutural, porque muda a fatura de cada mês. Uma parte numa fatura já paga SHALL NOT impedir a mudança (capability `fatura-fechada-editavel`).

#### Scenario: Mudar o dia a partir de dezembro
- **WHEN** uma recorrente de dia 10 tem novembro pago e dezembro gravado pendente, e a pessoa abre dezembro e muda o dia para 15
- **THEN** dezembro e os meses previstos seguintes passam a vencer no dia 15, novembro continua no dia 10 e o pagamento de novembro é preservado

#### Scenario: Mudar o dia da cobrança no crédito com mês pago
- **WHEN** a pessoa muda o dia da cobrança de uma recorrente no crédito que tem parte numa fatura já paga
- **THEN** a interface avisa antes de salvar quais faturas já pagas mudam, e, ao confirmar, os meses são recriados e o ajuste dessas faturas é recalculado

### Requirement: Mudar o mês de início é estrutural
Mudar o "Mês de início" na edição SHALL recriar os meses como num cadastro novo (mesmo id), seguindo a regra estrutural do ADR-0004 e a capability `edicao-estrutural`. Os meses pagos SHALL ser preservados com seus pagamentos. A mudança SHALL ser recusada com 409 `payments_not_movable` se um mês pago ficar antes do novo mês de início. Uma parte numa fatura já paga SHALL NOT impedir a mudança (capability `fatura-fechada-editavel`). Meses marcados como "Só este mês" (cancelados) SHALL continuar cancelados depois da recriação, quando o mês ainda existir na sequência nova.

#### Scenario: Antecipar o início sem pagamentos
- **WHEN** uma recorrente começa em 2026-11, não tem pagamentos, e a pessoa muda o mês de início para 2026-09
- **THEN** os meses de 2026-09 até o mês atual são gravados e o item continua com o mesmo id

#### Scenario: Antecipar o início com mês pago
- **WHEN** a recorrente começa em 2026-10, tem outubro pago, e a pessoa muda o mês de início para 2026-09
- **THEN** setembro é criado pendente e outubro continua pago, com o mesmo pagamento

#### Scenario: Mudar o início com mês pago
- **WHEN** a recorrente tem outubro de 2026 pago e a pessoa muda o mês de início para 2026-11
- **THEN** a interface avisa antes de salvar e o servidor responde 409 `payments_not_movable` com "O mês pago de out/2026 ficaria antes do novo mês de início. Comece até out/2026 ou desfaça o pagamento."

#### Scenario: Antecipar o início no crédito
- **WHEN** uma assinatura no crédito começa em 2026-11 e a pessoa muda o mês de início para 2026-08, e as faturas de ago a out do cartão não têm outros itens
- **THEN** as cobranças passadas são gravadas e essas faturas ficam pagas automaticamente (capability `faturas-passadas-pagas`)
