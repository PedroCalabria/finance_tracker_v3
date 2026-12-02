# pagar-a-outra-pessoa Specification

## Purpose
"Pagar a outra pessoa": despesa fora do crédito com a pessoa a quem o valor deve ser passado, sem lançamento vinculado (ADR-0004).
## Requirements
### Requirement: Despesa a pagar a outra pessoa
Com "Pagar a outra pessoa" marcado, o formulário de despesa SHALL mostrar o seletor "Pagar a", que é obrigatório ("Escolha a pessoa."). Ele tem as pessoas ativas e "+ Nova pessoa", sem "Eu". A API SHALL receber `payeePersonId` e gravá-lo em `items.payee_person_id`.

A despesa SHALL continuar com o responsável "Eu", e nenhum lançamento vinculado SHALL ser criado. A API SHALL recusar com 400 `validation`:
- `payeePersonId` numa entrada;
- `payeePersonId` com o método Crédito: "Pagar a outra pessoa não vale no crédito.";
- `payeePersonId` de outra carteira, ou de uma pessoa arquivada que não é a atual.

Na edição, mudar o método para Crédito com `payeePersonId` SHALL ser recusado com a mesma mensagem. Desmarcar a opção grava `payeePersonId` nulo. `OccurrenceRow` e `ItemDetail` SHALL trazer `payee: { id, name } | null`.

#### Scenario: Compra no cartão de outra pessoa
- **WHEN** a pessoa cadastra uma despesa única de R$ 150,00 no Pix, marca "Pagar a outra pessoa" e escolhe "Carla"
- **THEN** a despesa é gravada com responsável "Eu" e `payee` "Carla", e nenhuma entrada é criada

#### Scenario: Parte de uma compra paga por outra pessoa
- **WHEN** "Carla" pagou um jantar de R$ 120,00 e a parte da pessoa é R$ 40,00
- **THEN** a pessoa cadastra uma despesa de R$ 40,00 com "Pagar a" "Carla"; o app não pede o total

#### Scenario: Crédito
- **WHEN** a API recebe `payeePersonId` com o método Crédito
- **THEN** responde 400 `validation` com "Pagar a outra pessoa não vale no crédito."
