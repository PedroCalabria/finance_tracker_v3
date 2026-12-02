# divisao-de-despesa Specification

## Purpose
"Dividir gasto": as três opções de terceiros que se excluem, as partes (pessoa, valor, método), as validações e os reembolsos criados (ADR-0004).
## Requirements
### Requirement: Três opções que se excluem
O formulário de despesa, no cadastro e na edição, SHALL ter três checkboxes, nesta ordem:
- "Gasto de outra pessoa";
- "Dividir gasto";
- "Pagar a outra pessoa".

Marcar uma SHALL desabilitar as outras duas até ela ser desmarcada. Cada uma, marcada, mostra os seus campos. "Pagar a outra pessoa" SHALL ficar desabilitado com o método Crédito, com a dica "Não vale no crédito.". A entrada SHALL NOT mostrar as três opções.

A API SHALL recusar com 400 `validation` um cadastro ou uma edição que combine mais de uma opção:
- `createReimbursement` (gasto de outra pessoa);
- `shares` (divisão);
- `payeePersonId`.

#### Scenario: Marcar uma desabilita as outras
- **WHEN** a pessoa marca "Dividir gasto"
- **THEN** "Gasto de outra pessoa" e "Pagar a outra pessoa" ficam desabilitados e o bloco das partes aparece

#### Scenario: Pagar a no crédito
- **WHEN** o método é Crédito
- **THEN** "Pagar a outra pessoa" fica desabilitado com a dica "Não vale no crédito."
### Requirement: Partes da divisão
Com "Dividir gasto" marcado, o formulário SHALL mostrar uma lista de partes, começando com uma. Cada parte tem:
- pessoa, com o seletor de pessoas, sem "Eu" e com "+ Nova pessoa";
- valor;
- método, com os métodos de entrada e Pix como padrão.

O botão "+ Adicionar pessoa" acrescenta uma parte, e cada parte tem um botão de remover. O valor de cada parte é sugerido como o total ÷ (partes + 1), dividindo igualmente com você, enquanto a pessoa não editar nenhum valor. Abaixo da lista, o formulário SHALL mostrar "Sua parte: R$ X" (total − soma das partes).

O valor da parte está na mesma unidade do campo "Valor" da despesa: o total, na parcelada; o valor do mês, na recorrente.

Validações, no formulário e na API (400 `validation`, campo `shares`):
- cada parte com pessoa: "Escolha a pessoa.";
- valor maior que zero;
- a mesma pessoa não pode aparecer duas vezes: "Essa pessoa já tem uma parte.";
- a soma das partes não pode passar do valor da despesa: "As partes somam mais que o valor da despesa.".

A soma igual ao total SHALL ser aceita (sua parte = R$ 0,00).

#### Scenario: Dividir igualmente com duas pessoas
- **WHEN** a pessoa cadastra um jantar de R$ 90,00 no crédito, marca "Dividir gasto" e adiciona "Ana" e "João" sem mexer nos valores
- **THEN** as partes sugeridas são R$ 30,00 cada, e o formulário mostra "Sua parte: R$ 30,00"

#### Scenario: Soma acima do total
- **WHEN** as partes somam R$ 100,00 numa despesa de R$ 90,00
- **THEN** o formulário mostra "As partes somam mais que o valor da despesa." e nada é gravado
### Requirement: Reembolsos criados pela divisão
Ao gravar uma despesa com `shares`, o servidor SHALL criar, na mesma transação, uma entrada de reembolso por parte, vinculada à despesa (`reimburses_item_id`). Cada entrada segue as regras de "Entrada de reembolso criada no cadastro" e de "Datas do reembolso" (capability `reembolso-de-terceiros`), com estas diferenças:
- o valor é o da parte;
- o método é o da parte;
- o responsável é a pessoa da parte;
- na parcelada, o valor da parte é dividido nas mesmas N parcelas (`splitInstallments`, com a sobra na última);
- na recorrente, a entrada tem valor fixo (`variableAmount` falso), mesmo que a despesa varie. O valor de um mês SHALL poder ser mudado na própria entrada, como em qualquer recorrente.

A despesa dividida SHALL ter o responsável "Eu" (`personId` nulo). Se qualquer parte falhar, nada SHALL ser gravado.

#### Scenario: Parcelada dividida
- **WHEN** a pessoa cadastra uma compra de R$ 600,00 em 3 parcelas no crédito e divide com "Ana" (R$ 200,00) e "João" (R$ 100,00, método Transferência)
- **THEN** a despesa fica com responsável "Eu"; "Ana" ganha uma entrada de 3 parcelas de R$ 66,66, R$ 66,66 e R$ 66,68 no Pix, e "João" uma de 3 parcelas de R$ 33,33, R$ 33,33 e R$ 33,34 em Transferência, todas vinculadas à despesa

#### Scenario: Recorrente variável dividida
- **WHEN** a pessoa cadastra a conta de luz recorrente, com "o valor varia", e divide com "Ana" em R$ 50,00
- **THEN** a entrada de "Ana" é recorrente de R$ 50,00, com valor fixo
