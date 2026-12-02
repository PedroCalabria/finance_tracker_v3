## MODIFIED Requirements

### Requirement: Só este mês
"Só este mês" (`POST /occurrences/:id/cancel`) SHALL marcar a ocorrência com status `canceled`. Se o id for de uma projeção, o servidor SHALL gravá-la antes por `materializeProjection`. O mês cancelado SHALL sair dos cards, dos totais da fatura, dos atrasados e dos lembretes. Ele SHALL continuar visível no mês com o selo "Cancelado", e `ensureMaterialized` e as projeções SHALL NOT recriá-lo. Num mês que está numa fatura paga ou encerrada, o ajuste da fatura SHALL ser recalculado (capability `fatura-fechada-editavel`). A ação SHALL ser recusada:
- com 409 `month_has_payment`, se o mês tiver pagamento, e a mensagem SHALL orientar a desfazer o pagamento antes;
- com 400 `not_recurring`, se o lançamento não for recorrente.

Cancelar um mês já cancelado SHALL ser idempotente.

#### Scenario: Mês do passado sem pagamento
- **WHEN** a pessoa cancela outubro de uma recorrente fora do crédito que está atrasada
- **THEN** outubro fica "Cancelado", sai de "a pagar" e "em atraso" de outubro e deixa de contar no aviso de atrasados do mês atual

#### Scenario: Mês previsto
- **WHEN** a pessoa cancela `p_<itemId>_2027-02`
- **THEN** a ocorrência de 2027-02 é gravada com status `canceled`, e consultar fevereiro de novo não mostra uma projeção desse item

#### Scenario: Mês com pagamento
- **WHEN** o mês tem um pagamento parcial e a pessoa escolhe "Só este mês"
- **THEN** o servidor responde 409 `month_has_payment` com "Este mês já tem pagamento. Desfaça o pagamento antes de excluir o mês." e nada muda

#### Scenario: Mês numa fatura paga
- **WHEN** a assinatura de R$ 30,00 no crédito de outubro está numa fatura paga com valor real igual à soma, e a pessoa escolhe "Só este mês"
- **THEN** o mês fica "Cancelado", a fatura continua paga e ganha um "Ajuste da fatura" de R$ 30,00

#### Scenario: Mês no crédito com fatura aberta
- **WHEN** a pessoa cancela o mês de uma assinatura no crédito cuja fatura está aberta
- **THEN** a ocorrência fica cancelada e o total da fatura diminui o valor dela
