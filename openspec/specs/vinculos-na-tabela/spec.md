# vinculos-na-tabela Specification

## Purpose
Campos de vínculo com terceiros nas linhas do mês e os selos na tabela e nos cards (ADR-0004, ADR-0009).
## Requirements
### Requirement: Campos de vínculo na linha
`OccurrenceRow` SHALL trazer:
- **`reimbursementStatus`**: `{ expectedCents, receivedCents, parts }` ou nulo. Só na despesa com reembolsos vinculados. Soma as ocorrências dos reembolsos que correspondem a esta ocorrência:
  - na parcelada, a mesma parcela;
  - na recorrente, o mesmo mês do gasto;
  - na única, a única.
- **`reimburses`**: `{ itemId, description }` ou nulo, na entrada de reembolso.
- **`payee`**: `{ id, name }` ou nulo.
- **`missingReimbursement`**: verdadeiro na despesa com responsável diferente de "Eu" e sem reembolso vinculado.

As projeções SHALL trazer os mesmos campos, calculados pelas projeções dos reembolsos.

#### Scenario: Parcela 2 de uma compra dividida
- **WHEN** a parcela 2/3 de uma compra dividida com "Ana" (parcela de R$ 66,66, recebida) e "João" (R$ 33,33, a receber) é listada
- **THEN** `reimbursementStatus` é `{ expectedCents: 9999, receivedCents: 6666, parts: 2 }`
### Requirement: Selos de vínculo na tabela
Na tabela do mês, ao lado do nome do serviço:
- **despesa com `reimbursementStatus`:** um selo clicável com:
  - "A receber R$ X", quando nada foi recebido;
  - "Recebido", quando tudo foi recebido;
  - "Recebido R$ Y de R$ X", quando foi recebido em parte.

  Clicar abre o modal "Reembolsos", com cada parte do mês (pessoa, valor, status) e o botão "Abrir", que abre a edição daquela ocorrência.
- **entrada com `reimburses`:** o selo "Reembolso de <descrição>", que abre a edição da despesa no mesmo mês.
- **despesa com `missingReimbursement`:** o selo de alerta "Sem reembolso", que abre a edição da despesa.
- **despesa com `payee`:** o selo "Pagar a <nome>".

Na lista de cards (abaixo de 1024px), os selos SHALL aparecer no rodapé do card. Os selos SHALL usar só os componentes e tokens do design system.

#### Scenario: Conferir sem trocar de aba
- **WHEN** a pessoa abre as despesas de novembro e o jantar dividido tem a parte de "Ana" recebida e a de "João" a receber
- **THEN** a linha do jantar mostra "Recebido R$ 30,00 de R$ 60,00", e clicar mostra "Ana · R$ 30,00 · Recebido" e "João · R$ 30,00 · A receber"

#### Scenario: Gasto de terceiro sem entrada
- **WHEN** uma despesa tem o responsável "Maria" e nenhum reembolso vinculado
- **THEN** a linha mostra "Sem reembolso"

#### Scenario: Entrada de reembolso
- **WHEN** a pessoa abre as entradas de novembro
- **THEN** o reembolso de "Ana" mostra "Reembolso de Jantar", e clicar abre a edição do jantar
