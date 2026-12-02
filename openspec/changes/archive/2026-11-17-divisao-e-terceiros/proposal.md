## Why

Despesas que envolvem outras pessoas dão trabalho e não são fáceis de conferir.

- **Dividir uma conta.** Hoje a pessoa lança o total e cria à mão uma entrada para cada um que vai devolver a parte.
- **Mudar quem é o responsável.** Exige excluir ou criar o reembolso à mão.
- **Dever a alguém.** Uma compra feita no cartão de outra pessoa não tem como dizer "isso eu tenho que passar para ela".
- **Conferir os vínculos.** É preciso ir e voltar entre as abas de despesas e entradas para saber se um gasto de terceiro tem a entrada correspondente.

## What Changes

- **Três opções que se excluem**, no cadastro e na edição de despesa:
  - **"Gasto de outra pessoa"** (já existe): uma pessoa, valor total. Agora também aparece na edição.
  - **"Dividir gasto"** (nova): uma ou mais partes, cada uma com pessoa, valor (padrão: dividir igualmente com você) e método (Pix por padrão). Cada parte cria uma entrada de reembolso vinculada. A sua parte é o que sobra. A soma das partes não pode passar do total. Na parcelada, cada parte é dividida nas mesmas parcelas. Na recorrente, a parte é fixa e pode ser ajustada mês a mês na própria entrada.
  - **"Pagar a outra pessoa"** (nova): só fora do crédito. Indica a pessoa a quem o valor deve ser passado. O responsável continua "Eu" e nenhum lançamento vinculado é criado.

  Marcar uma das três desabilita as outras duas.
- **A edição sincroniza os reembolsos.** Salvar o formulário com o bloco alterado:
  - pessoa removida: o reembolso é excluído;
  - pessoa nova: o reembolso é criado;
  - valor, pessoa ou método alterado: o reembolso é atualizado.

  Trocar entre "Eu" e um terceiro fica sendo marcar ou desmarcar "Gasto de outra pessoa". Remover um reembolso que já tem recebimento é recusado.
  - **BREAKING (regra):** editar a estrutura da despesa (forma, nº de parcelas, datas, cartão, crédito) passa a ser repassado aos reembolsos, mantendo o valor de cada parte. Em "Gasto de outra pessoa", o valor também acompanha.
- **"Isso é meu"** na entrada de reembolso: exclui a entrada (recusado se já houve recebimento), e a despesa fica "Eu" se não houver outras partes.
- **Vincular entrada existente:** numa parte, em vez de criar o reembolso, escolher uma entrada já cadastrada da mesma pessoa, sem vínculo. Serve para os lançamentos antigos feitos à mão.
- **Vínculos visíveis na tabela:**
  - na despesa, um selo do reembolso do mês ("A receber R$ 40,00", "Recebido", "Recebido R$ 40,00 de R$ 80,00") que abre a lista das partes;
  - na entrada, "Reembolso de <despesa>", que abre a despesa;
  - "Sem reembolso" na despesa de outra pessoa sem entrada vinculada;
  - "Pagar a <pessoa>" na despesa com essa opção.
- **Tela "Pessoas"** (`/pessoas`, no menu): por pessoa, o que ela te deve (reembolsos a receber) e o que você deve a ela ("Pagar a"), separando o que já venceu do que está previsto, com o detalhe de cada lançamento.
- **API:**
  - `shares` e `payeePersonId` no cadastro e na edição;
  - `POST /items/:id/mine` ("isso é meu");
  - `GET /people/balances`;
  - `ItemDetail.reimbursements` (lista) no lugar de `reimbursement`;
  - `OccurrenceRow` ganha `reimbursementStatus`, `reimburses`, `payee` e `missingReimbursement`.

## Capabilities

### New Capabilities
- `divisao-de-despesa`: "Dividir gasto" com várias partes, valores, métodos, validação e criação dos reembolsos.
- `pagar-a-outra-pessoa`: despesa com a pessoa a quem o valor deve ser passado.
- `responsabilidade-na-edicao`: sincronizar os reembolsos na edição, repassar a estrutura, "isso é meu" e vincular entrada existente.
- `vinculos-na-tabela`: selos de reembolso, de origem, de "sem reembolso" e de "pagar a" nas linhas do mês.
- `tela-de-pessoas`: saldos por pessoa (te deve / você deve) com o detalhe.

### Modified Capabilities
- `reembolso-de-terceiros`: o checkbox aparece também na edição e exclui as outras opções; o vínculo vira lista; a edição da despesa passa a repassar a estrutura; excluir oferece excluir todos os reembolsos.
- `pessoas`: na edição de despesa, o responsável vem das opções (não há mais o seletor solto); trocar o responsável passa a mexer nos reembolsos.

## Impact

- **Banco:** coluna `items.payee_person_id` (FK `people`, `on delete set null`). A migração é gerada em `apps/server/drizzle/`. `reimburses_item_id` já permite vários reembolsos por despesa.
- **Compartilhado:**
  - `schemas.ts`: `shares[]` e `payeePersonId` no cadastro e na edição, com as validações de exclusão mútua e soma;
  - `reimbursement.ts`: `shareInput` (o valor de uma parte) e `propagateToShare` (a estrutura), com testes;
  - `api-types.ts`.
- **Servidor:**
  - `domain/items.ts`: criar partes, sincronizar na edição, repassar a estrutura, "isso é meu", vincular, exclusão de todos os reembolsos;
  - `domain/occurrences.ts`: os campos novos da linha;
  - `domain/people-balances.ts` (novo);
  - `http/routes/wallet.ts`.
- **Interface:**
  - `month/ItemFormModal.tsx`: as três opções, o bloco de partes, vincular;
  - `month/OccurrenceTable.tsx`: os selos e o modal das partes;
  - `month/EditOccurrenceModal.tsx`: "Isso é meu", excluir todos os reembolsos;
  - `pages/PeoplePage.tsx` (nova), `App.tsx`, `layout/AppShell.tsx`, `lib/queries.ts`, `styles/app.css`.
- **Docs:** ADR-0004, ADR-0009 e `docs/PROGRESS.md`.
- **Depende do bloco A** (`faturas-pagas-editaveis`), que já mexe em `reembolso-de-terceiros` ("Entrada de reembolso criada no cadastro"). Este bloco não altera esse requisito.
