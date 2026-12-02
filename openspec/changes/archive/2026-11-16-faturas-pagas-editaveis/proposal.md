## Why

Corrigir um campo errado de uma compra no crédito que já está numa fatura paga hoje exige desfazer o pagamento de cada fatura, editar e pagar de novo. É o maior gargalo de uso do app. Ao mesmo tempo, cadastrar compras antigas no crédito (únicas, recorrentes ou parceladas com outras compras na mesma fatura) deixa faturas passadas em aberto e "Atrasadas", embora já tenham sido pagas no banco. E não há como ver quais lançamentos formam uma fatura.

Há também uma inconsistência que já existe: uma compra cadastrada à mão (ou o valor de uma parcela editado) numa fatura paga é aceita em silêncio, e a fatura fica "Paga" com total diferente do que foi pago.

## What Changes

- **Fatura fechada aceita mudanças nos itens.** Em fatura paga ou parcialmente paga (encerrada), passam a ser permitidos: a edição estrutural, excluir, "Só este mês", "Este e os próximos", cancelar parcelas, mover de fatura e cadastrar compra nova. O valor real informado no pagamento não muda. O **"Ajuste da fatura" é recalculado** (valor real − soma dos itens), então o total continua batendo com o banco. Corrigir um valor errado faz o ajuste diminuir ou sumir. O saldo levado para a fatura seguinte não muda.
  - **BREAKING (API):** deixam de existir as recusas `month_in_paid_invoice`, o `later_months_paid` causado só por fatura fechada, e os 409 de "parte numa fatura já paga" na edição, na exclusão e em mover de fatura.
- **Aviso antes de salvar.** O formulário lista as faturas já pagas que a mudança afeta e diz que a diferença vai para o Ajuste de cada uma.
- **Faturas passadas pagas automaticamente.** Ao cadastrar ou editar um lançamento no crédito, cada fatura de mês anterior ao atual que recebe parte dele é paga automaticamente se estiver aberta, sem pagamento e sem itens de outros lançamentos. Também é paga se ela já tiver sido paga automaticamente antes.
  - O pagamento automático **acompanha a soma dos itens**: valor real = valor pago = soma, na data do vencimento.
  - Um pagamento manual ou a importação substitui o automático, e "Desfazer pagamento" reabre a fatura.
  - O selo diz "Paga automaticamente".
  - A virada do mês não paga nada sozinha. As faturas passadas que já estão abertas hoje continuam como estão.
- **Pergunta sobre parcelas anteriores sai do crédito.** "As parcelas de meses anteriores já foram pagas?" deixa de aparecer na parcelada no crédito, porque as faturas passadas seguem a regra acima. Com "Gasto de outra pessoa", aparece "As parcelas de meses anteriores já foram devolvidas?", que vale só para o reembolso.
- **Itens da fatura.** Clicar numa fatura do bloco "Faturas do mês" abre um modal somente leitura com os lançamentos dela (serviço, parcela, data da compra, responsável e valor), o ajuste e o saldo transferido, e as recorrentes previstas nas faturas futuras. A API ganha `GET /invoices/:id/items`.

## Capabilities

### New Capabilities
- `fatura-fechada-editavel`: lançamentos em fatura paga ou encerrada podem ser cadastrados, editados, excluídos, cancelados e movidos; o "Ajuste da fatura" é recalculado; aviso no formulário.
- `faturas-passadas-pagas`: pagamento automático das faturas de meses anteriores no cadastro e na edição; acompanha os itens; substituição pelo pagamento manual ou pela importação.
- `itens-da-fatura`: modal somente leitura com os lançamentos de uma fatura.

### Modified Capabilities
- `cadastro-de-parcelada`: no crédito, a pergunta das parcelas anteriores sai (com reembolso, vira "já foram devolvidas?"), e as faturas passadas seguem `faturas-passadas-pagas`.
- `reembolso-de-terceiros`: na parcelada no crédito, as parcelas anteriores do reembolso seguem a resposta "já foram devolvidas?".
- `edicao-estrutural`: sai a recusa por parte numa fatura já paga.
- `exclusao-de-recorrente`: "Só este mês", "Este e os próximos" e "Toda a recorrência" deixam de ser recusados por fatura fechada.
- `cadastro-de-recorrente`: mudar o dia da cobrança ou o mês de início deixa de ser recusado por fatura paga.
- `conciliacao-de-fatura`: uma fatura paga automaticamente é tratada como aberta pela importação.

## Impact

- **Banco:** coluna `invoice_payments.automatic` (boolean, padrão falso). Migração gerada em `apps/server/drizzle/`.
- **Compartilhado:**
  - `api-types.ts`: `InvoiceRow.automatic`, novo `InvoiceItemRow`;
  - `schemas.ts`: `pastInstallmentsPaid` ignorado na despesa no crédito; vale para o reembolso.
- **Servidor:**
  - `domain/invoices.ts`: recalcular faturas tocadas, pagamento automático, itens da fatura, `moveToInvoice` sem trava;
  - `domain/items.ts`: cadastro, `rebuild`, exclusão, cancelamentos e `endRecurringFrom` sem trava, chamando a recomposição;
  - `domain/occurrences.ts`: "Só este mês" e `patchOccurrence`;
  - `domain/projections.ts`: materialização numa fatura fechada;
  - `domain/imports/confirm.ts`: fatura paga automaticamente;
  - `http/routes/wallet.ts`.
- **Interface:**
  - `month/InvoicesBlock.tsx`: clique e modal de itens, selo "Paga automaticamente";
  - `month/ItemFormModal.tsx`: aviso de faturas pagas, pergunta das parcelas anteriores;
  - `month/EditOccurrenceModal.tsx` e `month/DeleteRecurringDialog.tsx`: mensagens;
  - `lib/queries.ts`.
- **Docs:** ADR-0004, ADR-0005, ADR-0010 e `docs/PROGRESS.md`.
