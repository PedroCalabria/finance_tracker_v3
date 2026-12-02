## 1. Banco e contratos

- [x] 1.1 `schema.ts`: `invoice_payments.automatic` (boolean, not null, padrão `false`). Rodar `npm run db:generate` e nomear a migração `0007_pagamento_automatico_de_fatura`.
- [x] 1.2 `api-types.ts`: `InvoiceRow.automatic` e o tipo novo `InvoiceItemRow` (`id`, `itemId`, `description`, `installmentLabel`, `purchaseDate`, `person`, `amountCents`, `systemKind`, `projected`), exportados em `index.ts`.

## 2. Recomposição das faturas (servidor)

- [x] 2.1 `domain/invoices.ts`: `reconcileInvoices(tx, invoiceIds, clock, userId, { autoPayFor? })` com os quatro casos do design (paga automaticamente, fechada comum, candidata a pagamento automático, nada). Também um helper `invoiceIdsOf(tx, itemId)` para coletar os ids antes e depois.
- [x] 2.2 Pagamento automático:
  - criar e refazer com valor real = `real_amount_cents` ou a soma, pago = real, data = vencimento, `automatic = true`;
  - não gravar `real_amount_cents` quando o valor vem da soma;
  - remover o pagamento quando a fatura fica sem itens;
  - `toInvoiceRow` devolve `automatic`.
- [x] 2.3 `payInvoiceTx` grava `automatic = false`. `deleteInvoicePayment` funciona igual para o automático.

## 3. Travas removidas e chamadas da recomposição

- [x] 3.1 `createItemTx`: coletar as faturas depois de `writeOccurrences` e chamar `reconcileInvoices` com `autoPayFor: item.id`. `payPastInstallments` deixa de pagar faturas no crédito.
- [x] 3.2 `editItem`:
  - na mudança simples, recompor as faturas quando o valor de uma ocorrência no crédito muda;
  - em `rebuild`, remover a trava de fatura fechada, coletar os ids antes e depois e recompor com `autoPayFor`.
- [x] 3.3 `rebuild` no crédito: reaproveitar a ocorrência de mesma parcela (parcelada) ou mesmo mês da regra (recorrente), atualizando no lugar, para manter os vínculos de importação e as observações (design, decisão 4).
- [x] 3.4 Remover as travas de fatura fechada e recompor em:
  - `softDelete`, incluindo `withReimbursement`;
  - `cancelRecurringMonth`, que deixa de usar `month_in_paid_invoice`;
  - `endRecurringFrom`, onde `later_months_paid` passa a valer só para pagamento;
  - `cancelInstallments`, que passa a cancelar também as pendentes em fatura fechada.
- [x] 3.5 `moveToInvoice`: aceitar origem e destino fechados e recompor os dois. `updateOccurrence`/`patchOccurrence`: recompor quando o valor muda no crédito.
- [x] 3.6 `ensureMaterialized`: recompor as faturas que receberam uma cobrança gravada (sem `autoPayFor`).
- [x] 3.7 Importação (`domain/imports/confirm.ts`):
  - a prévia e a confirmação tratam a fatura paga automaticamente como aberta, removendo o pagamento automático no início;
  - no fim, reaplicar a regra com o valor real importado;
  - a linha de pagamento do extrato substitui o automático.

## 4. Itens da fatura (servidor)

- [x] 4.1 `listInvoiceItems(db, walletId, invoiceId, clock)`:
  - ocorrências não canceladas de itens não excluídos, mais os itens de sistema;
  - as recorrentes previstas (`projectedCreditCharges`) quando o mês é futuro;
  - `purchaseDate` conforme o design;
  - ordem pela data, com os itens de sistema no fim.
- [x] 4.2 Rota `GET /api/wallets/:walletId/invoices/:id/items` em `http/routes/wallet.ts`, com 404 para fatura de outra carteira.

## 5. Interface

- [x] 5.1 `InvoicesBlock.tsx`:
  - o nome do cartão vira um botão que abre `InvoiceItemsModal` (somente leitura, tabela no computador e lista no celular);
  - rodapé com a soma e, se paga, o valor real e a data;
  - mensagem quando a fatura está vazia.
- [x] 5.2 `InvoicesBlock.tsx`: selo "Paga automaticamente" quando `automatic`. `lib/queries.ts`: hook `useInvoiceItems`.
- [x] 5.3 `ItemFormModal.tsx`:
  - calcular as faturas fechadas afetadas a partir de `item.occurrences` quando a mudança mexe em valor, fatura ou ocorrências;
  - pedir confirmação com "Isso muda as faturas já pagas de …. A diferença vai para o Ajuste de cada uma.";
  - sem aviso para descrição, categoria, responsável e observação.
- [x] 5.4 `ItemFormModal.tsx`:
  - no crédito, esconder a pergunta das parcelas anteriores;
  - com "Gasto de outra pessoa", mostrar "As parcelas de meses anteriores já foram devolvidas?" e enviar `pastInstallmentsPaid`.
- [x] 5.5 `EditOccurrenceModal.tsx` e `DeleteRecurringDialog.tsx`:
  - remover as orientações de "desfazer o pagamento da fatura";
  - mostrar o aviso das faturas fechadas afetadas em excluir, "Só este mês", "Este e os próximos" e cancelar parcelas.

## 6. Testes

- [x] 6.1 Integração, fatura fechada:
  - corrigir um valor (o ajuste some);
  - compra esquecida;
  - excluir;
  - fatura encerrada (o saldo transferido não muda);
  - nº de parcelas com faturas pagas;
  - trocar o cartão;
  - mudar a data da compra;
  - "Só este mês", "Este e os próximos" e cancelar parcelas em fatura paga;
  - mover para uma fatura fechada;
  - materialização numa fatura fechada;
  - recorrente no Pix com mês pago continua com `month_has_payment`.
- [x] 6.2 Integração, pagamento automático:
  - compra única antiga;
  - segunda compra na mesma fatura;
  - recorrente com início no passado;
  - fatura com outra compra em aberto não é paga;
  - fatura do mês atual não é paga;
  - corrigir o valor (acompanha);
  - a única compra sai (o pagamento é removido);
  - desfazer e pagar à mão;
  - parcelada antiga no crédito, com e sem reembolso devolvido.
- [x] 6.3 Integração, importação:
  - fatura paga automaticamente sem linha de pagamento (volta automática com o real importado);
  - extrato com o pagamento substitui o automático;
  - fatura paga à mão continua recusando criar itens.
- [x] 6.4 Integração, itens da fatura: ordem, ajuste, previstas em fatura futura, 404 de outra carteira.
- [x] 6.5 Ajustar os testes que esperavam as recusas antigas (`month_in_paid_invoice`, os 409 de fatura paga na edição, na exclusão e em mover). Rodar `npm test` e `npm run typecheck`.
- [x] 6.6 Roteiro no navegador em 1440px, 900px e no celular, claro e escuro: o modal de itens, o selo automático, o aviso na edição e a exclusão em fatura paga.

## 7. Documentação

- [x] 7.1 ADR-0004:
  - "Editar um lançamento", "Excluir item", "Cancelar compra", "Excluir recorrente" e "Parcelas de meses anteriores" sem as travas de fatura;
  - remover a frase "Continua recusado (409) se houver parte numa fatura já paga".
- [x] 7.2 ADR-0005: recomposição do ajuste em fatura fechada, pagamento automático (regras, coluna, selo, importação) e itens da fatura.
- [x] 7.3 ADR-0010: fatura paga automaticamente tratada como aberta.
- [x] 7.4 `docs/PROGRESS.md`: registrar a entrega e a correção da inconsistência (compra ou valor numa fatura paga sem recálculo).
