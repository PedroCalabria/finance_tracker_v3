## Context

Hoje a fatura paga é uma "trava". `rebuild`, `softDelete`, `cancelRecurringMonth`, `endRecurringFrom`, `cancelInstallments` e `moveToInvoice` recusam qualquer parte numa fatura com status diferente de `open`. Ao mesmo tempo, três caminhos mudam a soma de uma fatura fechada sem trava e sem recálculo, e deixam o total diferente do valor real:
- o cadastro (`writeOccurrences` chama `ensureInvoice` sem olhar o status);
- a edição simples do valor de uma parcela (`patchOccurrence`);
- a materialização de recorrentes (`ensureMaterialized`).

O "Ajuste da fatura" nasce só em `payInvoiceTx` (`syncAdjustment`) e é removido ao desfazer o pagamento.

As faturas passadas só são pagas no cadastro de parcelada com `pastInstallmentsPaid` (`payPastInstallments`), e só quando a fatura não tem outros itens.

## Goals / Non-Goals

**Goals:**
- Um único ponto que deixa toda fatura tocada consistente depois de qualquer escrita em ocorrências no crédito.
- Liberar as operações bloqueadas sem perder o valor real informado pela pessoa.
- Pagamento automático das faturas passadas, reversível e distinguível do pagamento real.
- Lista somente leitura dos itens de uma fatura.

**Non-Goals:**
- Corrigir o "pagar fatura não grava as cobranças recorrentes previstas" (`docs/PROGRESS.md`). A recomposição cobre a materialização posterior, mas o pagamento continua sem gravá-las.
- Mudar a importação de faturas pagas à mão (continua `invoice_closed` para criar itens).
- Pagamento automático na virada do mês ou retroativo às faturas que já existem.

## Decisions

### 1. `reconcileInvoices(tx, invoiceIds, clock, userId)` no fim de cada escrita
Uma função nova em `domain/invoices.ts` recebe os ids das faturas tocadas (antes e depois da mudança) e, para cada uma:
1. **Paga automaticamente** (único pagamento com `automatic = true`):
   - sem itens: remove o pagamento e o ajuste, e a fatura fica `open`;
   - com itens: refaz o pagamento automático (decisão 3).
2. **`paid`/`carried`** (pagamento comum): `syncAdjustment` com o valor real gravado em `real_amount_cents`. Status, pagamentos e saldo transferido não mudam.
3. **`open`, mês anterior ao atual, sem pagamento e só com itens do lançamento que está sendo gravado** (quando a chamada vem do cadastro ou da edição): paga automaticamente.
4. Nos outros casos, nada.

Quem chama coleta os ids: `createItemTx`, `editItem` (simples e `rebuild`), `softDelete`, `cancelRecurringMonth`, `endRecurringFrom`, `cancelInstallments`, `moveToInvoice`, `updateOccurrence`/`patchOccurrence` e `ensureMaterialized`. Para coletar, basta ler `invoice_id` das ocorrências do item antes e depois da escrita.

*Alternativa considerada:* um trigger no Postgres. Foi descartada porque a regra precisa de `clock` (mês atual), cria itens de sistema com `created_by` e precisa de testes de domínio. *Alternativa:* recalcular na leitura (`toInvoiceRow`). Foi descartada porque o ajuste é um item gravado, que conta no resumo e na importação.

A condição 3 só vale quando há um "lançamento em gravação" (`autoPayFor: itemId`). Assim, `softDelete` e a materialização nunca pagam uma fatura que estava aberta.

### 2. `invoice_payments.automatic`
É uma coluna boolean com padrão `false`. Uma fatura "paga automaticamente" tem exatamente um pagamento, e ele é automático. `InvoiceRow.automatic` vem daí. Pagar à mão uma fatura aberta grava `automatic = false`. Desfazer remove o pagamento como hoje.

*Alternativa:* um status novo `auto_paid` em `invoices`. Foi descartada porque todo código que confere `status === 'paid'` (resumo, avisos, `displayStatus`) precisaria mudar. Com a coluna no pagamento, a fatura continua `paid` para todo o resto.

### 3. Valores do pagamento automático
- valor real = `invoices.real_amount_cents`, se gravado (importação); senão, a soma dos itens;
- valor pago = valor real;
- data = vencimento.

O pagamento automático **não grava** `real_amount_cents` quando ele vem da soma, para não "congelar" o valor: a próxima recomposição volta a usar a soma. A diferença em relação ao real importado vai para o ajuste (`syncAdjustment`). Para refazer, atualiza-se `amount_cents` e `paid_at` do mesmo pagamento, sem apagar e recriar, o que preserva o id.

### 4. Edição estrutural no crédito reaproveita as ocorrências
Hoje `rebuild` apaga as ocorrências sem pagamento e insere de novo. No crédito, nenhuma tem pagamento próprio, então os vínculos de importação (`import_lines.occurrence_id`, `on delete set null`) e as observações se perdem. Isso pesa agora que a edição de faturas pagas, que costumam estar conciliadas, fica liberada.

**Decisão:** no crédito, a ocorrência antiga com o mesmo número de parcela (parcelada) ou o mesmo mês da regra (recorrente) é **atualizada no lugar** (fatura, mês, mês do gasto, valor, vencimento). Só as que não têm equivalente são apagadas. Isso usa o mesmo mecanismo `reuse` de `writeOccurrences`, hoje usado só pelas ocorrências pagas fora do crédito.

### 5. Travas removidas, travas mantidas
- Saem os `findFirst(... ne(status,'open'))` de `rebuild`, `softDelete`, `endRecurringFrom` e `cancelInstallments`, o `month_in_paid_invoice` e as recusas de `moveToInvoice`.
- Ficam as recusas por pagamento de ocorrência (`payments_not_movable`, `month_has_payment`, o `later_months_paid` por pagamento) e a trava de desfazer quando a fatura seguinte já foi paga.
- `moveToInvoice` passa a aceitar destino fechado. O choque de recorrente na mesma fatura continua.

### 6. Pergunta das parcelas anteriores
- **Despesa no crédito:** `payPastInstallments` deixa de pagar faturas. Isso agora é a condição 3 de `reconcileInvoices`, que vale para todas as formas.
- **`pastInstallmentsPaid` na despesa no crédito:** continua sendo aceito, mas só é repassado ao reembolso.
- **Interface:** no crédito, a pergunta só aparece com "Gasto de outra pessoa", com o texto "já foram devolvidas?".

### 7. Itens da fatura
- **API:** `GET /invoices/:id/items` monta `InvoiceItemRow` a partir das ocorrências da fatura e de `projectedCreditCharges` (meses futuros).
- **`purchaseDate`:**
  - única e parcelada: `items.entry_date`;
  - recorrente: o dia da `entry_date` no mês da regra da cobrança;
  - sistema: nulo.
- **Interface:** o nome do cartão vira `button.app-linklike`, e o modal usa `Modal` e uma tabela simples `ff-table` (lista no celular). O rodapé usa `app-kv`.

## Risks / Trade-offs

- [Esquecer um caminho de escrita e deixar uma fatura inconsistente] → um teste de integração por operação da lista da decisão 1, sempre conferindo "total da fatura fechada = valor real". `reconcileInvoices` é idempotente e barata (uma soma por fatura).
- [A pessoa não perceber que o ajuste mudou numa fatura paga] → aviso no formulário e nos diálogos com os meses afetados. O ajuste aparece na tabela e no modal de itens.
- [Pagamento automático esconder uma fatura passada que não foi paga de verdade] → só faturas sem itens de outros lançamentos, só no cadastro e na edição, selo "Paga automaticamente" e "Desfazer pagamento".
- [Muitas faturas na mesma transação (recorrente antiga com 24 meses)] → a recomposição é sequencial por fatura (uma conexão por transação). O volume é pequeno.
- [O caixa ("Na conta até agora") de meses passados muda com o pagamento automático] → é o resultado esperado: a fatura foi paga no banco.

## Migration Plan

1. Migração `0007`: `ALTER TABLE invoice_payments ADD COLUMN automatic boolean NOT NULL DEFAULT false`. Não há backfill: as faturas passadas que existem continuam como estão (decisão "daqui em diante").
2. O deploy é o de sempre. Para voltar atrás, basta reverter o código. A coluna pode ficar, porque os pagamentos automáticos gravados são pagamentos válidos.

## Open Questions

Nenhuma. As definições foram fechadas com o dono do projeto em 16/11/2026.
