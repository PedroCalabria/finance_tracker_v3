# fatura-fechada-editavel Specification

## Purpose
Mudanças em faturas pagas ou encerradas: operações liberadas, "Ajuste da fatura" recalculado para manter o valor pago e aviso antes de salvar (ADR-0005).
## Requirements
### Requirement: Ajuste recalculado em fatura fechada
Uma fatura paga (`paid`) ou parcialmente paga e encerrada (`carried`) SHALL aceitar mudanças nos seus itens. Sempre que a soma dos itens de uma fatura fechada mudar, o servidor SHALL recalcular o "Ajuste da fatura" na mesma transação, como valor real − soma dos itens que não são o ajuste:
- diferença diferente de zero: o ajuste SHALL existir com esse valor (pode ser negativo);
- diferença zero: o ajuste SHALL deixar de existir.

O valor real, os pagamentos, o status da fatura e o "Saldo restante" levado para a fatura seguinte SHALL NOT mudar. Assim, o total da fatura continua igual ao valor real informado. Isso vale para toda operação que muda a soma:
- cadastrar uma compra que cai na fatura;
- editar o valor de uma parcela ou de um mês;
- a edição estrutural;
- excluir o lançamento;
- "Só este mês" e "Este e os próximos";
- cancelar parcelas;
- mover de fatura (a de origem e a de destino);
- gravar uma cobrança recorrente prevista.

A fatura paga automaticamente segue a capability `faturas-passadas-pagas`, não esta regra.

#### Scenario: Corrigir um valor errado
- **WHEN** a fatura de out/2026 foi paga com valor real R$ 1.000,00, os itens somavam R$ 990,00 (ajuste de R$ 10,00) e a pessoa corrige uma compra de R$ 50,00 para R$ 60,00
- **THEN** a compra passa a R$ 60,00, o "Ajuste da fatura" deixa de existir, e a fatura continua paga com total R$ 1.000,00

#### Scenario: Compra esquecida
- **WHEN** a fatura de out/2026 foi paga com valor real R$ 1.000,00, os itens somavam R$ 970,00 (ajuste de R$ 30,00) e a pessoa cadastra uma compra de R$ 30,00 que cai nessa fatura
- **THEN** a compra entra na fatura, o ajuste deixa de existir e a fatura continua paga

#### Scenario: Excluir uma compra de fatura paga
- **WHEN** a fatura paga tem valor real R$ 500,00, itens somando R$ 500,00, e a pessoa exclui uma compra de R$ 80,00
- **THEN** a compra some, surge o "Ajuste da fatura" de R$ 80,00 e o total da fatura continua R$ 500,00

#### Scenario: Fatura parcialmente paga
- **WHEN** a fatura de out/2026 tem valor real R$ 1.000,00, foram pagos R$ 600,00 e R$ 400,00 foram para a fatura de nov/2026, e a pessoa muda o valor de uma compra de outubro
- **THEN** o ajuste de outubro é recalculado, outubro continua encerrada e o "Saldo restante" em novembro continua R$ 400,00
### Requirement: Operações liberadas em fatura fechada
Uma parte do lançamento numa fatura paga ou encerrada SHALL NOT impedir:
- a edição simples e a edição estrutural (`PUT /items/:id`), inclusive trocar o cartão, mudar a data da compra, o dia da cobrança, o nº de parcelas, o valor total, a forma e sair do crédito;
- excluir o lançamento (`DELETE /items/:id`);
- "Só este mês" e "Este e os próximos";
- cancelar as parcelas futuras: as pendentes de competência a partir do mês atual são canceladas mesmo numa fatura fechada;
- mover de fatura, de ou para uma fatura fechada do mesmo cartão;
- cadastrar uma compra que cai numa fatura fechada.

Quando a mudança tira uma ocorrência de uma fatura e a põe em outra (cartão, data, dia da cobrança, parcelas), o servidor SHALL recalcular todas as faturas fechadas envolvidas, a de origem e a de destino. Deixam de existir as recusas por fatura fechada:
- `month_in_paid_invoice`;
- o `later_months_paid` causado só por fatura fechada;
- os 409 de "parte numa fatura já paga" na edição, na exclusão, no cancelamento de parcelas e em mover de fatura.

As recusas por **pagamento de ocorrência** fora do crédito continuam: `payments_not_movable`, `month_has_payment` e o `later_months_paid` por pagamento. Itens de sistema ("Ajuste da fatura", "Saldo restante") SHALL continuar sem edição e sem exclusão direta. "Desfazer pagamento" SHALL continuar recusado quando a fatura seguinte, que contém o saldo, já foi paga.

#### Scenario: Mudar o nº de parcelas com faturas pagas
- **WHEN** uma compra de R$ 1.000,00 em 10 parcelas tem as faturas de set/2026 e out/2026 pagas, cada uma com valor real igual à soma dos itens, e a pessoa muda para 8 parcelas
- **THEN** a edição é gravada, as parcelas passam a R$ 125,00, e as faturas de set e out ganham um "Ajuste da fatura" de −R$ 25,00 cada e continuam pagas

#### Scenario: Trocar o cartão
- **WHEN** uma compra única de R$ 200,00 está na fatura paga de out/2026 do cartão A e a pessoa troca para o cartão B, cuja fatura correspondente está aberta
- **THEN** a compra vai para a fatura do cartão B, a fatura de out do cartão A ganha um ajuste de R$ 200,00 e continua paga

#### Scenario: Só este mês numa fatura paga
- **WHEN** a assinatura no crédito de outubro está numa fatura paga e a pessoa escolhe "Só este mês"
- **THEN** o mês fica "Cancelado" e o ajuste da fatura é recalculado

#### Scenario: Pagamento fora do crédito continua protegido
- **WHEN** uma recorrente no Pix tem outubro pago e a pessoa escolhe "Só este mês" em outubro
- **THEN** o servidor responde 409 `month_has_payment`, como antes
### Requirement: Aviso antes de mudar fatura fechada
Antes de salvar uma edição que muda o valor, a fatura ou a existência de ocorrências numa fatura paga ou encerrada, o formulário SHALL mostrar o aviso "Isso muda as faturas já pagas de <mmm/aaaa>[, <mmm/aaaa>…]. A diferença vai para o Ajuste de cada uma.", e a pessoa SHALL confirmar. A confirmação de excluir, de "Só este mês", de "Este e os próximos" e de cancelar parcelas SHALL mostrar o mesmo aviso quando houver uma parte afetada numa fatura fechada. Mudanças que não mexem na soma (descrição, categoria, responsável, observação) SHALL NOT mostrar o aviso.

#### Scenario: Aviso na edição
- **WHEN** a pessoa muda o nº de parcelas de uma compra com as faturas de set/2026 e out/2026 pagas e clica em Salvar
- **THEN** o formulário mostra "Isso muda as faturas já pagas de set/2026, out/2026. A diferença vai para o Ajuste de cada uma." e só grava depois da confirmação

#### Scenario: Só a descrição
- **WHEN** a pessoa muda apenas a descrição da mesma compra
- **THEN** a edição é gravada sem aviso
