## Context

O reembolso de terceiros (ADR-0004) é 1:1, existe só no cadastro e não acompanha a despesa:
- `createReimbursement` cria uma entrada a partir de `reimbursementInput`;
- `getItemDetail` devolve `reimbursement` com `findFirst`;
- `softDelete(?withReimbursement)` apaga um só.

A coluna `items.reimburses_item_id` já permite N entradas por despesa, e `items.person_id` é o responsável. Na edição de despesa, hoje, o responsável é um seletor solto que não mexe no reembolso. O bloco A (`faturas-pagas-editaveis`) muda `createItemTx`, `editItem` e `rebuild`. Este bloco parte do código já com o bloco A.

## Goals / Non-Goals

**Goals:**
- Um modelo só para "gasto de outra pessoa" e "dividir": N reembolsos vinculados.
- Uma edição de despesa que deixa os reembolsos consistentes (sincronização e repasse da estrutura) numa transação.
- Ver os vínculos sem trocar de aba e ter os saldos por pessoa.

**Non-Goals:**
- Divisão por porcentagem, ou parte que acompanha o valor variável.
- "Pagar a" como dívida na tela de Dívidas, ou com lançamento vinculado.
- Carteira compartilhada entre as pessoas (elas continuam sendo terceiros, não usuários).
- Acerto, ou compensação, entre "te deve" e "você deve".

## Decisions

### 1. O modo da despesa é derivado, sem coluna nova
- "Gasto de outra pessoa" = `person_id` preenchido.
- "Dividir gasto" = `person_id` nulo e reembolsos vinculados.
- "Pagar a" = `payee_person_id` preenchido.

Só `payee_person_id` é novo. *Alternativa:* uma coluna `share_mode`. Foi descartada porque duplicaria o que `person_id` e os vínculos já dizem e poderia divergir. Fica uma ambiguidade aceita: uma despesa antiga com `person_id` e sem reembolso aparece como "Gasto de outra pessoa" sem entrada, com o selo "Sem reembolso" e a opção de vincular ou criar.

### 2. Contrato `shares` único para as duas opções de terceiros
- `createReimbursement` + `personId` continua aceito no cadastro, por compatibilidade com a importação e com os testes.
- A interface passa a enviar sempre `shares: [{ reimbursementId?, linkIncomeId?, personId, amountCents, method }]` e `mode: 'third_party' | 'split'`.
- Em `third_party`, há exatamente uma parte, com `amountCents` = valor da despesa.

O servidor normaliza `createReimbursement` para `mode: 'third_party'`. A regra pura `shareInput(expense, share)` em `packages/shared/src/reimbursement.ts` generaliza `reimbursementInput`: valor, método, pessoa e `variableAmount` (falso no `split`; igual ao da despesa no `third_party`).

### 3. A sincronização é uma função de domínio que reusa `editItem`
`syncShares(tx, expense, mode, shares, clock)` roda depois da edição da despesa (simples ou `rebuild`) e:
1. confere a soma ≤ valor da despesa (regra da despesa já editada);
2. para cada reembolso existente fora do pedido, recusa (`reimbursement_received`) se houver pagamento e senão faz a exclusão lógica;
3. para cada parte com `linkIncomeId`, valida e grava o vínculo;
4. para cada parte nova, `createItemTx` com `shareInput`;
5. para cada parte existente, monta um `ItemEditInput` com a estrutura da despesa (`propagateToShare`) e o valor da parte, e chama a mesma lógica de `editItem`. A recusa `payments_not_movable` é reembrulhada com o prefixo "No reembolso de <pessoa>: ".

A ordem é sequencial, porque a transação usa uma conexão só. *Alternativa:* recriar todos os reembolsos a cada edição. Foi descartada porque perde os recebimentos e os vínculos de importação.

### 4. O repasse acontece mesmo sem `shares`
Quando a edição da despesa é estrutural (`structural === true`) e o pedido não traz `shares`, o servidor repassa a estrutura aos reembolsos com os valores atuais. Em `third_party`, o valor vem da despesa. Na mudança simples sem `shares`:
- a descrição acompanha só se era igual;
- em `third_party`, o valor acompanha (recorrente: `patchOccurrence` com a mesma regra "daqui em diante", pelo mês do gasto correspondente).

### 5. Mapeamento ocorrência da despesa ↔ ocorrência do reembolso
É usado nos selos e no repasse do valor do mês:
- parcelada: mesmo `installment_number`;
- recorrente: mesmo `charge_month`;
- única: a única.

Funciona porque as datas do reembolso caem no mês do gasto da despesa (regra que já existe). Para `reimbursementStatus`, `buildRows` faz uma consulta a mais pelos reembolsos dos itens listados e as ocorrências deles nos meses do gasto da página. As projeções usam `projectionsFor` dos reembolsos.

### 6. Tela Pessoas com consulta própria
`domain/people-balances.ts` agrega as ocorrências gravadas não canceladas, de itens não excluídos, com restante > 0:
- entradas pelo `person_id`;
- despesas pelo `payee_person_id`.

O resultado é separado por competência ≤ mês atual. As recorrentes entram como soma mensal das regras ativas (sem projetar meses). Chama `ensureMaterialized` antes, como a listagem do mês.

*Alternativa:* incluir as projeções futuras. Foi descartada porque não há horizonte natural (recorrentes não têm fim), e a soma mensal comunica melhor.

### 7. Interface
- O bloco das partes é um componente novo, `ShareList`, em `month/`, que reaproveita `PersonSelect`, `MoneyInput` e `Segmented` (métodos de entrada).
- As três opções usam `app-checkbox` com `disabled`.
- Os selos usam `StatusBadge`/`ff-chip`.
- O modal "Reembolsos" e a tela Pessoas usam `ff-card`, `ff-table` e `ff-list`.
- A tela Pessoas entra no menu de `AppShell` com o ícone `user`. Se o ícone não existir em `Icon.tsx`, ele é criado e registrado para sincronizar com o Design System (ADR-0009).

## Risks / Trade-offs

- [O repasse da estrutura recusar por causa de um reembolso recebido, travando a edição da despesa] → a mensagem diz qual reembolso e o porquê, e a pessoa pode desfazer o recebimento ou usar "Isso é meu" antes. O bloco A já reduz as travas do lado da despesa.
- [Soma das partes > total depois de baixar o valor da recorrente] → recusa explícita (400), com a mesma mensagem do formulário.
- [Custo extra em `buildRows`] → uma consulta a mais por página (reembolsos e ocorrências pelo mês do gasto), indexada por `items_reimburses_idx`.
- [`person_id` como modo pode surpreender: uma despesa antiga com responsável e sem reembolso] → o selo "Sem reembolso" e "Vincular entrada existente" resolvem caso a caso.
- [O ADR-0004 dizia "Editar a despesa não altera o reembolso"] → a regra muda de propósito. O ADR e a spec são atualizados no mesmo commit.

## Migration Plan

1. Migração `0008`: `ALTER TABLE items ADD COLUMN payee_person_id uuid REFERENCES people(id) ON DELETE SET NULL` e um índice. Não há backfill.
2. Remover uma pessoa em uso (arquivar) passa a considerar também `payee_person_id` como "em uso".
3. Para voltar atrás, basta reverter o código. A coluna pode ficar.

## Open Questions

Nenhuma. As definições foram fechadas com o dono do projeto em 16/11/2026. Algumas decisões foram tomadas durante a escrita e precisam do aval dele:
- a despesa dividida fica sempre como "Eu", mesmo com a sua parte = 0;
- as partes novas criadas na edição nascem a receber;
- a descrição só acompanha quando era igual.
