## MODIFIED Requirements

### Requirement: Responsável do lançamento
Todo lançamento SHALL ter um responsável: uma pessoa da carteira ou "Eu" (`personId` nulo, o padrão). O responsável SHALL valer para todas as parcelas e meses do lançamento. `OccurrenceRow` e `ItemDetail` SHALL trazer `person: { id, name } | null`.

- **Entrada:** trocar o responsável na edição (`PUT /items/:id` com `personId`) SHALL ser uma mudança simples, que não recria meses e não altera pagamentos.
- **Despesa:** o responsável vem das opções do formulário e muda junto com os reembolsos (capability `responsabilidade-na-edicao`).

Uma edição estrutural SHALL manter o responsável. Um `personId` de outra carteira, ou de uma pessoa arquivada que não é o responsável atual, SHALL ser recusado com 400 `validation` no campo `personId`.

#### Scenario: Cadastro sem responsável
- **WHEN** a pessoa cadastra uma entrada sem escolher responsável
- **THEN** o lançamento é gravado com `person` nulo e aparece como "Eu"

#### Scenario: Trocar o responsável de uma entrada parcelada recebida em parte
- **WHEN** uma entrada parcelada de 3 parcelas tem a 1ª recebida e a pessoa troca o responsável de "Eu" para "Maria"
- **THEN** as três parcelas passam a ter "Maria" como responsável, a 1ª continua recebida com o mesmo pagamento e nenhum mês é recriado

#### Scenario: Edição estrutural mantém o responsável
- **WHEN** uma despesa única com responsável "João" é transformada em recorrente
- **THEN** os meses recriados continuam com "João" como responsável

### Requirement: Seletor de responsável nos formulários
O seletor de pessoas SHALL oferecer:
- "Eu", quando o campo permite;
- as pessoas ativas, em ordem alfabética;
- "+ Nova pessoa", no fim.

"+ Nova pessoa" SHALL trocar a lista por um campo de nome. A pessoa SHALL ser criada ao salvar, antes do lançamento, e continuar escolhida se o lançamento falhar. Na edição, a pessoa atual SHALL continuar na lista mesmo arquivada.

O seletor aparece assim:
- **Entrada (cadastro e edição):** o seletor "Responsável", sempre, com "Eu" como padrão.
- **Despesa (cadastro e edição):** não há seletor "Responsável" solto. As pessoas aparecem nas opções "Gasto de outra pessoa", "Dividir gasto" (uma por parte) e "Pagar a outra pessoa" (capabilities `reembolso-de-terceiros`, `divisao-de-despesa` e `pagar-a-outra-pessoa`), sempre sem "Eu".

#### Scenario: Entrada de outra pessoa
- **WHEN** a pessoa cadastra uma entrada e escolhe "Maria" em "Responsável"
- **THEN** a entrada é gravada com "Maria" como responsável e nenhum outro lançamento é criado

#### Scenario: Nova pessoa no cadastro
- **WHEN** a pessoa escolhe "+ Nova pessoa", digita "Ana" e salva a entrada
- **THEN** "Ana" é criada na carteira e a entrada é gravada com "Ana" como responsável

#### Scenario: Despesa sem nenhuma opção
- **WHEN** a pessoa abre "Adicionar despesa" e não marca nenhuma das três opções
- **THEN** nenhum seletor de pessoa aparece e a despesa é gravada como "Eu"
