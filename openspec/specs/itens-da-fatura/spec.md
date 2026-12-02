# itens-da-fatura Specification

## Purpose
Lista somente leitura dos itens de uma fatura: rota da API e modal aberto pelo nome do cartão (ADR-0005).
## Requirements
### Requirement: Lista de itens de uma fatura na API
`GET /api/wallets/:walletId/invoices/:id/items` SHALL devolver os lançamentos da fatura como `InvoiceItemRow[]`, autorizando por membro da carteira. Cada linha traz:
- `id`, `itemId` e `description`;
- `installmentLabel` ("3/10", "Única", "Recorrente");
- `purchaseDate`: a data da compra (na recorrente, a data da cobrança; nos itens de sistema, nulo);
- `person` (`{ id, name } | null`);
- `amountCents`;
- `systemKind`;
- `projected`.

A lista SHALL incluir:
- as ocorrências não canceladas de lançamentos não excluídos;
- o "Ajuste da fatura" e o "Saldo restante";
- numa fatura de mês futuro, as cobranças recorrentes previstas, com `projected: true`.

A ordem SHALL ser pela data da compra, com os itens de sistema no fim. Uma fatura de outra carteira SHALL responder 404.

#### Scenario: Fatura com parcela e ajuste
- **WHEN** a fatura de out/2026 tem "Notebook 3/10" de R$ 300,00, comprado em 2026-07-12 e de "Eu", e um "Ajuste da fatura" de R$ 10,00
- **THEN** a API devolve "Notebook", "3/10", 2026-07-12, `person` nulo, R$ 300,00, e depois "Ajuste da fatura", com `purchaseDate` nulo e R$ 10,00

#### Scenario: Recorrente prevista
- **WHEN** a fatura de jan/2027 receberá a cobrança prevista de uma assinatura
- **THEN** a assinatura aparece com `projected: true` e a data prevista da cobrança
### Requirement: Modal de itens da fatura
No bloco "Faturas do mês", o nome do cartão de cada fatura SHALL ser um botão que abre o modal "Itens da fatura". O modal SHALL ter:
- **subtítulo:** o cartão, o mês da fatura e "Compras de <dd/mm> a <dd/mm>";
- **lista:** serviço, parcela, data da compra, responsável ("Eu" quando nulo) e valor; as previstas com o selo "Previsto" e os itens de sistema sem data;
- **rodapé:** "Soma dos lançamentos" e, na fatura paga ou encerrada, o valor real e a data do pagamento.

O modal SHALL ser somente leitura: as linhas não têm ações nem abrem a edição. Sem itens, SHALL mostrar "Nenhum lançamento nesta fatura.". No celular, a lista SHALL caber sem rolagem horizontal.

#### Scenario: Ver os itens
- **WHEN** a pessoa clica em "Nubank Crédito" no bloco de faturas de novembro
- **THEN** abre o modal com os lançamentos da fatura, a soma e, se ela estiver paga, o valor real e a data do pagamento

#### Scenario: Somente leitura
- **WHEN** a pessoa clica numa linha do modal
- **THEN** nada acontece; para editar, ela usa a tabela do mês
