## 1. Banco, contratos e regra pura

- [x] 1.1 `schema.ts`: `items.payee_person_id` (FK `people`, `on delete set null`) e um índice. Rodar `npm run db:generate` e nomear a migração `0008_pagar_a_outra_pessoa`.
- [x] 1.2 `schemas.ts`:
  - `shares[]` (`reimbursementId?`, `linkIncomeId?`, `personId`, `amountCents`, `method`), `mode` e `payeePersonId` no cadastro e na edição;
  - as validações de exclusão mútua, pessoa repetida, valor > 0, soma ≤ valor e "Pagar a" fora do crédito.
- [x] 1.3 `reimbursement.ts`: `shareInput(expense, share)` e `propagateToShare(expense, share)`, com testes unitários para única, parcelada (sobra na última), recorrente fixa e variável, crédito e fora do crédito.
- [x] 1.4 `api-types.ts`:
  - `ItemDetail.reimbursements[]` (no lugar de `reimbursement`) e `ItemDetail.payee`;
  - em `OccurrenceRow`: `reimbursementStatus`, `reimburses`, `payee` e `missingReimbursement`;
  - os tipos de `PeopleBalance`.

## 2. Cadastro e "Pagar a" (servidor)

- [x] 2.1 `createItemTx`: normalizar `createReimbursement` para `mode: 'third_party'` e criar uma entrada por parte com `shareInput`. Na divisão, `personId` nulo.
- [x] 2.2 `payeePersonId`:
  - validar a pessoa (carteira, arquivada só se for a atual), o tipo despesa e o método diferente de Crédito;
  - gravar no cadastro e na edição;
  - recusar a troca para Crédito com `payee`.
- [x] 2.3 `catalog.ts`: considerar `payee_person_id` em "pessoa em uso" ao remover.

## 3. Edição e sincronização (servidor)

- [x] 3.1 `syncShares(tx, expense, mode, shares, clock)`:
  - criar, vincular (`linkIncomeId`), atualizar e excluir;
  - `reimbursement_received` quando há recebimento;
  - prefixo "No reembolso de <pessoa>: " nas recusas.
- [x] 3.2 `editItem`:
  - aplicar o responsável conforme o modo;
  - com `shares`, chamar `syncShares`;
  - sem `shares`, repassar a estrutura (`rebuild`) e, em `third_party`, o valor;
  - a descrição acompanha quando era igual.
- [x] 3.3 `POST /items/:id/mine`: excluir a entrada de reembolso (recusada com recebimento ou quando não é reembolso) e deixar a despesa como "Eu" quando não sobra outro reembolso da pessoa.
- [x] 3.4 `softDelete` com `withReimbursement`: excluir todos os reembolsos vinculados.
- [x] 3.5 `getItemDetail`: `reimbursements[]` com `receivedCents` e `hasReceipts`, mais `payee`.

## 4. Linhas e saldos (servidor)

- [x] 4.1 `buildRows` e `projectedRow`: `reimbursementStatus` (mapeamento por parcela, mês do gasto ou única), `reimburses`, `payee` e `missingReimbursement`, com uma consulta a mais por página.
- [x] 4.2 `domain/people-balances.ts` e a rota `GET /people/balances`: `owesMe`, `iOwe`, `recurring` e `lines`, chamando `ensureMaterialized` antes.
- [x] 4.3 `GET /people/:id/unlinked-incomes`: as entradas da pessoa sem vínculo, para "Vincular entrada existente".

## 5. Interface

- [x] 5.1 `ItemFormModal.tsx`:
  - as três opções que se excluem ("Pagar a" desabilitado no crédito, com a dica);
  - o estado inicial na edição;
  - o envio de `shares` só quando o bloco é alterado;
  - o seletor solto "Responsável" sai da despesa.
- [x] 5.2 Componente `ShareList`:
  - partes com pessoa, valor e método (Pix);
  - "+ Adicionar pessoa", remover e a sugestão "dividir igualmente com você";
  - "Sua parte" e as mensagens de validação;
  - "Vincular entrada existente".
- [x] 5.3 `EditOccurrenceModal.tsx`:
  - "Isso é meu" na entrada de reembolso, com a confirmação;
  - "Excluir também os reembolsos" (plural quando há mais de um).
- [x] 5.4 `OccurrenceTable.tsx` (tabela e cards):
  - os selos de reembolso, "Reembolso de …", "Sem reembolso" e "Pagar a …";
  - o modal "Reembolsos" com "Abrir".
- [x] 5.5 `pages/PeoplePage.tsx` (`/pessoas`):
  - cards por pessoa e o detalhe que abre;
  - o link para o mês e o estado vazio;
  - a rota em `App.tsx`, o item no menu de `AppShell` e o ícone, se faltar.
- [x] 5.6 `lib/queries.ts`: hooks de saldos e de entradas sem vínculo, e invalidar os saldos em `invalidateFinance`.

## 6. Testes

- [x] 6.1 Integração, cadastro:
  - divisão com 2 partes (parcelada e recorrente variável);
  - soma acima do total;
  - pessoa repetida;
  - opções combinadas recusadas;
  - "Pagar a" no Pix e recusado no crédito;
  - `createReimbursement` antigo continua funcionando.
- [x] 6.2 Integração, edição:
  - Eu → terceiro (cria);
  - terceiro → Eu (exclui);
  - recebido recusa;
  - trocar a pessoa;
  - mudar o valor de uma parte;
  - nº de parcelas repassado;
  - `third_party` acompanha o valor;
  - valor abaixo das partes recusado;
  - editar só a descrição não cria reembolso;
  - vincular uma entrada existente (e as recusas).
- [x] 6.3 Integração, "Isso é meu":
  - só uma parte;
  - a última parte (a despesa fica "Eu");
  - recebido recusa.
- [x] 6.4 Integração, linhas e saldos:
  - `reimbursementStatus` por parcela e por mês;
  - `missingReimbursement`;
  - `payee`;
  - saldos vencido/previsto e recorrência mensal;
  - outra carteira.
- [x] 6.5 Rodar `npm test` e `npm run typecheck`. Roteiro no navegador em 1920px, 1440px, 900px e no celular, claro e escuro: o formulário com as três opções, os selos, o modal de reembolsos e a tela Pessoas.

## 7. Documentação

- [x] 7.1 ADR-0004:
  - "Responsável" e "Gasto de outra pessoa" reescritos (divisão, sincronização, repasse, "isso é meu", vincular);
  - "Pagar a outra pessoa" e `payee_person_id` no modelo.
- [x] 7.2 ADR-0009: as três opções, `ShareList`, os selos de vínculo, a tela Pessoas e o menu. Registrar os componentes novos para sincronizar com o artifact do Design System.
- [x] 7.3 `docs/PROGRESS.md`: registrar a entrega.
