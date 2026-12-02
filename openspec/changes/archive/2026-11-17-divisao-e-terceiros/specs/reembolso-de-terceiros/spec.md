## MODIFIED Requirements

### Requirement: Despesa marcada como gasto de outra pessoa
O formulário de despesa, no cadastro e na edição, SHALL ter o checkbox "Gasto de outra pessoa", desmarcado por padrão no cadastro. Ele é uma das três opções que se excluem (capability `divisao-de-despesa`). Marcado, o formulário SHALL mostrar o seletor de pessoa:
- sem a opção "Eu";
- obrigatório, com o erro "Escolha a pessoa." quando vazio.

A API SHALL receber `createReimbursement: true` com `personId`. O servidor SHALL recusar com 400 `validation`:
- `createReimbursement` numa entrada;
- `createReimbursement` sem `personId`;
- `createReimbursement` junto com `shares` ou `payeePersonId`;
- numa despesa recorrente fora do crédito, `createReimbursement` sem `day`, com a mensagem "Informe o dia: o reembolso usa o mesmo dia.".

Na edição, o checkbox segue a capability `responsabilidade-na-edicao`.

#### Scenario: Pessoa obrigatória
- **WHEN** a pessoa marca "Gasto de outra pessoa" e salva sem escolher ninguém
- **THEN** o formulário mostra "Escolha a pessoa." e nada é gravado

#### Scenario: Recorrente sem dia
- **WHEN** a pessoa cadastra uma despesa recorrente no Pix, sem "Dia para o pagamento", marcada como gasto de outra pessoa
- **THEN** o servidor responde 400 `validation` no campo `day` com "Informe o dia: o reembolso usa o mesmo dia."

#### Scenario: Na edição
- **WHEN** a pessoa abre a edição de uma despesa de "Maria"
- **THEN** "Gasto de outra pessoa" vem marcado, com "Maria", e "Dividir gasto" e "Pagar a outra pessoa" ficam desabilitados

### Requirement: Vínculo entre despesa e reembolso
A entrada de reembolso SHALL guardar o id da despesa (`reimburses_item_id`). Uma despesa SHALL poder ter vários reembolsos, um por pessoa. `ItemDetail` SHALL trazer:
- na despesa, `reimbursements`: a lista dos reembolsos não excluídos (capability `responsabilidade-na-edicao`);
- na entrada, `reimburses: { id, description }` enquanto a despesa não for excluída.

O formulário de edição SHALL mostrar o vínculo: as partes nas opções da despesa e "Reembolso de <descrição>" na entrada. Editar a despesa SHALL repassar a estrutura aos reembolsos e, em "Gasto de outra pessoa", também o valor (capability `responsabilidade-na-edicao`). A entrada SHALL poder ser editada e excluída como qualquer lançamento.

#### Scenario: Editar o valor de uma despesa dividida
- **WHEN** a pessoa muda o valor de uma despesa dividida, com a parte de "Ana" de R$ 30,00, de R$ 90,00 para R$ 100,00
- **THEN** a despesa passa a R$ 100,00, o reembolso de "Ana" continua com R$ 30,00 e "Sua parte" passa a R$ 40,00 (com a outra parte de R$ 30,00)

#### Scenario: Excluir só o reembolso
- **WHEN** a pessoa exclui a entrada de reembolso
- **THEN** a despesa continua como estava e o reembolso sai da lista dela

### Requirement: Excluir a despesa com o reembolso
Ao excluir uma despesa inteira que tem reembolsos, a confirmação SHALL oferecer o checkbox "Excluir também os reembolsos", marcado por padrão ("Excluir também o reembolso", com um só). Isso vale para "Excluir", e para "Toda a recorrência" na recorrente. Marcado, a interface SHALL chamar `DELETE /items/:id?withReimbursement=1`, e o servidor SHALL fazer a exclusão lógica da despesa e de todos os reembolsos vinculados na mesma transação. Se a exclusão da despesa for recusada, os reembolsos SHALL continuar. Desmarcado, só a despesa SHALL ser excluída. Os demais alcances SHALL NOT mexer nos reembolsos: "Só este mês", "Este e os próximos" e cancelar as parcelas futuras.

#### Scenario: Excluir com os reembolsos
- **WHEN** a pessoa exclui uma despesa dividida com "Ana" e "João", com "Excluir também os reembolsos" marcado
- **THEN** a despesa e as duas entradas de reembolso somem das telas e dos cards

#### Scenario: Excluir sem o reembolso
- **WHEN** a pessoa desmarca "Excluir também o reembolso" e confirma
- **THEN** só a despesa é excluída; a entrada continua e deixa de mostrar "Reembolso de …"

#### Scenario: Cancelar parcelas não mexe no reembolso
- **WHEN** a pessoa cancela as parcelas futuras de uma despesa parcelada que tem reembolso
- **THEN** as parcelas futuras da despesa são canceladas e as parcelas do reembolso continuam como estavam
