## MODIFIED Requirements

### Requirement: Recusa quando o pagamento não tem para onde ir
A edição estrutural SHALL ser recusada com 409 `payments_not_movable`, sem mudar nada, quando houver pagamento e:
- o tipo mudar entre despesa e entrada: "Este lançamento já tem pagamento. Para trocar entre despesa e entrada, desfaça o pagamento antes ou cadastre de novo.";
- o lançamento passar para o crédito: "Este lançamento já tem pagamento, e no crédito tudo passa pela fatura. Desfaça o pagamento antes ou cadastre de novo.";
- for para compra única com mais de uma ocorrência paga: "Este lançamento tem mais de um mês pago e não cabe numa compra única. Desfaça os pagamentos antes ou cadastre de novo.";
- um mês pago ficar antes do novo mês de início da recorrente: "O mês pago de <mês/ano> ficaria antes do novo mês de início. Comece até <mês/ano> ou desfaça o pagamento.";
- um mês pago ficar depois do fim da recorrência: "O mês pago de <mês/ano> ficaria depois do fim da recorrência. Desfaça o pagamento antes ou cadastre de novo.";
- uma parcela paga deixar de existir: "A parcela <n> já foi paga e deixaria de existir. Mantenha pelo menos <n> parcelas ou desfaça o pagamento.";
- um mês pago ficar sem parcela que vença no mesmo mês: "O pagamento de <mês/ano> não teria parcela no mesmo mês. Ajuste a data da 1ª parcela ou desfaça o pagamento.";
- duas ocorrências pagas caírem no mesmo lugar: "Dois pagamentos cairiam no mesmo mês. Desfaça um deles antes ou cadastre de novo.".

"Pagamento" aqui é o pagamento de uma ocorrência fora do crédito. Uma parte numa fatura paga ou encerrada SHALL NOT impedir a edição estrutural. As faturas fechadas envolvidas, de onde a ocorrência sai e para onde vai, têm o ajuste recalculado (capability `fatura-fechada-editavel`).

#### Scenario: Início depois do mês pago
- **WHEN** uma única paga em outubro de 2026 vira recorrente com mês de início novembro de 2026
- **THEN** o servidor responde 409 `payments_not_movable` com "O mês pago de out/2026 ficaria antes do novo mês de início. Comece até out/2026 ou desfaça o pagamento." e nada muda

#### Scenario: Menos parcelas que a parcela paga
- **WHEN** uma parcelada de 5 parcelas tem a 4ª paga e a pessoa muda para 3 parcelas
- **THEN** o servidor responde 409 `payments_not_movable` com "A parcela 4 já foi paga e deixaria de existir. Mantenha pelo menos 4 parcelas ou desfaça o pagamento."

#### Scenario: Paga e passando para o crédito
- **WHEN** uma despesa única paga no pix é editada para o método Crédito
- **THEN** o servidor responde 409 `payments_not_movable` e nada muda

#### Scenario: Despesa paga vira entrada
- **WHEN** uma despesa única paga é editada para entrada
- **THEN** o servidor responde 409 `payments_not_movable` e nada muda

#### Scenario: Data da compra numa fatura paga
- **WHEN** uma compra no crédito de 2026-09-15 está numa fatura paga e a pessoa corrige a data para 2026-09-05, o que a leva para outra fatura
- **THEN** a edição é gravada, a compra vai para a fatura certa, e as duas faturas, se fechadas, têm o ajuste recalculado
