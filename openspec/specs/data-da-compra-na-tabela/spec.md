# data-da-compra-na-tabela Specification

## Purpose
Data da transação de cada linha (`purchaseDate`) e a coluna "Data da compra" na tabela do mês, igual à do modal de itens da fatura (ADR-0004, ADR-0009).
## Requirements
### Requirement: Data da compra de cada linha
`OccurrenceRow` SHALL trazer `purchaseDate` (`YYYY-MM-DD` ou `null`), a data da transação:
- **Crédito, única e parcelada:** a data da compra (`entry_date`), igual em todas as parcelas, como na fatura do cartão.
- **Crédito, recorrente:** o dia da cobrança no mês da regra daquela ocorrência.
- **Fora do crédito, única:** a "Data" do cadastro (`entry_date`).
- **Fora do crédito, parcelada e recorrente:** a data p/ pagamento (ou do recebimento) daquela ocorrência; sem ela, `null`.
- **Itens de sistema da fatura:** `null`.

As projeções SHALL seguir as mesmas regras. A data da compra no crédito SHALL ser a mesma mostrada no modal "Itens da fatura", que continua ordenado por ela.

#### Scenario: Parcela no crédito
- **WHEN** a parcela 3/10 de uma compra no crédito de 2026-09-05 é listada em novembro
- **THEN** `purchaseDate` é 2026-09-05

#### Scenario: Recorrente no boleto
- **WHEN** a conta de luz recorrente com dia 10 é listada em novembro
- **THEN** `purchaseDate` é 2026-11-10

### Requirement: Coluna "Data da compra"
A tabela do mês SHALL ter a coluna "Data da compra" (nas entradas, "Data"), antes de "Serviço", visível em todas as larguras da tabela. Ela SHALL ser ordenável e ter o filtro de faixa (capability `filtros-da-tabela`). A ordenação padrão SHALL continuar: atrasados primeiro, depois a data p/ pagamento. Sem data, a célula mostra "—" e a linha vai para o fim na ordenação crescente. Na lista de cards (abaixo de 1024px), a data SHALL aparecer na linha de cima do card ("compra 05/09").

#### Scenario: Conferir com a fatura do cartão
- **WHEN** a pessoa clica no cabeçalho "Data da compra" em novembro
- **THEN** as linhas ficam ordenadas pela data da compra, e as compras no crédito ficam na mesma ordem do modal "Itens da fatura"
