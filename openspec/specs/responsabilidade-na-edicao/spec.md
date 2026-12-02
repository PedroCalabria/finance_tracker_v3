# responsabilidade-na-edicao Specification

## Purpose
Reembolsos na edição da despesa: estado das opções, sincronização das partes, estrutura repassada, "Isso é meu" e vincular entrada existente (ADR-0004).
## Requirements
### Requirement: Estado das opções na edição
Ao abrir a edição de uma despesa, as três opções SHALL vir assim:
- "Gasto de outra pessoa" marcado, com a pessoa, quando o responsável é uma pessoa: com ou sem reembolso vinculado;
- "Dividir gasto" marcado, com uma parte por reembolso vinculado (pessoa, valor da regra e método), quando o responsável é "Eu" e há reembolsos;
- "Pagar a outra pessoa" marcado, com a pessoa, quando há `payee`;
- nenhuma marcada nos outros casos.

`ItemDetail.reimbursements` SHALL listar os reembolsos vinculados que não foram excluídos. Cada um traz `{ id, description, person, method, amountCents, receivedCents, hasReceipts }`, em que `amountCents` é o total (parcelada) ou o valor da regra.

#### Scenario: Despesa dividida
- **WHEN** a pessoa abre a edição do jantar dividido com "Ana" e "João"
- **THEN** "Dividir gasto" vem marcado com as partes de "Ana" e "João", e "Sua parte" é recalculada
### Requirement: Sincronização dos reembolsos ao salvar
A interface SHALL enviar `shares` (e `createReimbursement`/`personId`) no `PUT /items/:id` **só quando a pessoa mexeu nas opções ou nas partes**. Sem esse envio, os reembolsos não mudam. Com o envio, o servidor SHALL deixar os reembolsos iguais ao pedido, na mesma transação da edição:
- **parte sem reembolso** (nova): o reembolso é criado como no cadastro, a receber, com as datas da despesa já editada;
- **reembolso que não está mais no pedido:** é excluído (exclusão lógica). Se ele tem recebimento, a edição inteira SHALL ser recusada com 409 `reimbursement_received` e a mensagem "O reembolso de <pessoa> já tem recebimento. Desfaça o recebimento antes de remover.";
- **reembolso com outra pessoa, valor ou método:** é atualizado. Mudar o valor segue as regras da edição de uma entrada (capability `edicao-estrutural`) e pode ser recusado com `payments_not_movable`; a mensagem SHALL começar com "No reembolso de <pessoa>: ".

O responsável da despesa SHALL acompanhar a opção:
- "Gasto de outra pessoa": a pessoa;
- "Dividir gasto", "Pagar a outra pessoa" ou nenhuma: "Eu".

Isso cobre trocar entre "Eu" e um terceiro:
- marcar "Gasto de outra pessoa" cria o reembolso pelo total;
- desmarcar exclui o reembolso;
- trocar a pessoa atualiza o reembolso.

#### Scenario: Passar um gasto meu para um terceiro
- **WHEN** a pessoa edita uma despesa de R$ 80,00 que era dela, marca "Gasto de outra pessoa", escolhe "Maria" e salva
- **THEN** a despesa passa a ter o responsável "Maria" e é criada a entrada de reembolso de R$ 80,00 vinculada

#### Scenario: Passar um gasto de terceiro para mim
- **WHEN** a pessoa desmarca "Gasto de outra pessoa" numa despesa de "Maria" cujo reembolso ainda não foi recebido
- **THEN** o reembolso é excluído e a despesa fica com o responsável "Eu"

#### Scenario: Reembolso já recebido
- **WHEN** a pessoa desmarca "Gasto de outra pessoa" e o reembolso tem uma parcela recebida
- **THEN** o servidor responde 409 `reimbursement_received` com "O reembolso de Maria já tem recebimento. Desfaça o recebimento antes de remover." e nada muda

#### Scenario: Editar só a descrição
- **WHEN** a pessoa muda só a descrição de uma despesa de outra pessoa que não tem reembolso vinculado
- **THEN** nenhum reembolso é criado
### Requirement: Estrutura da despesa repassada aos reembolsos
Quando uma edição da despesa é estrutural (capability `edicao-estrutural`), o servidor SHALL repassar a nova estrutura a cada reembolso vinculado, na mesma transação. Isso inclui forma, nº de parcelas, datas, mês de início, dia, entrar ou sair do crédito e trocar o cartão. As datas seguem "Datas do reembolso", e cada reembolso é recriado com a regra de preservar os recebimentos.

O valor de cada reembolso SHALL ser mantido, com uma exceção: em "Gasto de outra pessoa", o reembolso SHALL acompanhar o valor da despesa (total, valor do mês daqui em diante na recorrente, ou da única). Na mudança simples, a descrição do reembolso SHALL acompanhar a da despesa quando as duas eram iguais.

Se o repasse for recusado num reembolso, a edição inteira SHALL ser recusada, com a mensagem começando com "No reembolso de <pessoa>: ". Na divisão, se o valor novo da despesa ficar menor que a soma das partes, a edição SHALL ser recusada com 400 "As partes somam mais que o valor da despesa.".

#### Scenario: Mudar o nº de parcelas
- **WHEN** uma compra de R$ 600,00 em 3 parcelas dividida com "Ana" (R$ 200,00) passa para 4 parcelas
- **THEN** o reembolso de "Ana" passa para 4 parcelas de R$ 50,00 nas datas novas

#### Scenario: Gasto de outra pessoa com valor corrigido
- **WHEN** uma despesa de "Maria" de R$ 80,00 é corrigida para R$ 90,00
- **THEN** o reembolso de "Maria" passa para R$ 90,00

#### Scenario: Valor abaixo das partes
- **WHEN** uma despesa de R$ 90,00 dividida em partes de R$ 30,00 e R$ 30,00 é editada para R$ 50,00
- **THEN** o servidor responde 400 com "As partes somam mais que o valor da despesa." e nada muda
### Requirement: "Isso é meu" na entrada de reembolso
A edição de uma entrada vinculada a uma despesa SHALL ter o botão "Isso é meu". Ele chama `POST /items/:id/mine`, que, na mesma transação:
- exclui a entrada (exclusão lógica);
- deixa a despesa com o responsável "Eu", se o responsável era a pessoa da entrada e não sobrou outro reembolso.

A ação SHALL ser recusada com 409 `reimbursement_received` se a entrada tiver recebimento, e com 400 `validation` se a entrada não for reembolso. A confirmação SHALL dizer "A entrada de reembolso será excluída e o gasto passa a ser seu.".

#### Scenario: Reembolso que não vai acontecer
- **WHEN** a pessoa abre a entrada "Reembolso de Cinema", de "João", ainda não recebida, e confirma "Isso é meu"
- **THEN** a entrada é excluída e a despesa "Cinema" fica com o responsável "Eu"

#### Scenario: Uma das partes da divisão
- **WHEN** a pessoa usa "Isso é meu" no reembolso de "João" num jantar dividido também com "Ana"
- **THEN** só o reembolso de "João" é excluído; a despesa continua dividida com "Ana"
### Requirement: Vincular uma entrada existente
Numa parte de "Gasto de outra pessoa" ou de "Dividir gasto", o formulário SHALL oferecer "Vincular entrada existente" no lugar de criar o reembolso. A opção lista as entradas da mesma pessoa sem vínculo, não excluídas, com descrição, forma e valor. A API SHALL receber `linkIncomeId` na parte e gravar `reimburses_item_id` nessa entrada, sem mudar valor, datas nem pagamentos dela. Ela SHALL recusar com 400 `validation`:
- uma entrada de outra pessoa ou de outra carteira;
- uma entrada que já é reembolso de outra despesa;
- uma despesa no lugar de uma entrada.

O valor da parte vinculada é o da entrada. A soma das partes continua valendo.

#### Scenario: Lançamento antigo feito à mão
- **WHEN** a pessoa tem a despesa "Mercado" de "Maria" e uma entrada "Maria – mercado" sem vínculo, abre a despesa e vincula essa entrada
- **THEN** a entrada passa a ser o reembolso de "Mercado", sem mudar valor nem recebimentos, e a tabela deixa de mostrar "Sem reembolso"
