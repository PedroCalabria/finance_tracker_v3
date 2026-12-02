## Why

A tabela do mês só tem dois filtros, "Apenas recorrentes e parceladas" e "Só a pagar". Achar um lançamento por nome, categoria, banco ou pessoa exige rolar a lista inteira, e a lista cresce com parcelas, recorrentes e reembolsos.

## What Changes

- **Filtro em cada coluna da tabela de despesas e de entradas.** Um ícone no cabeçalho abre um popover:
  - **Texto** (Serviço, Observação): "contém", sem diferenciar maiúsculas nem acentos.
  - **Opções** (Categoria, Responsável, Parcela, Método, Banco, Status): lista com várias marcáveis, montada com os valores que aparecem no mês. Responsável inclui "Eu" e o grupo "Pagar a".
  - **Faixa** (Valor, Data p/ pagamento ou recebimento, Data do pagamento ou recebimento): de/até.
- **Combinação.** Os filtros se somam (E) entre colunas e com os chips atuais. O ícone fica destacado na coluna filtrada, e "Limpar filtros" aparece quando há algum ativo.
- **Colunas recolhidas.** Abaixo de 1280px, os filtros de Responsável, Método e Observação vão para o popover da coluna onde a informação aparece (Categoria, Banco e Serviço).
- **Celular e telas abaixo de 1024px** (lista de cards): o botão "Filtros", com o número de filtros ativos, abre um painel com os mesmos campos.
- **Ciclo de vida.** Os filtros continuam ao trocar de mês e são limpos ao trocar entre Despesas e Entradas.
- **Sem mudança na API.** O filtro roda no navegador, sobre as linhas já carregadas do mês. Os cards do mês não mudam.

## Capabilities

### New Capabilities
- `filtros-da-tabela`: filtros por coluna (texto, opções e faixa) na tabela e na lista do mês, combinação, colunas recolhidas, painel no celular e ciclo de vida.

### Modified Capabilities
(nenhuma)

## Impact

- **Interface:**
  - `month/MonthPage.tsx`: estado dos filtros por aba, aplicação e estado vazio;
  - `month/OccurrenceTable.tsx`: ícone e popover por coluna;
  - `month/TableFilters.tsx` (novo): popover, campos e painel do celular;
  - `month/filters.ts` (novo): função pura de filtragem e de montagem das opções;
  - `components/Icon.tsx`: ícone `filter`, se faltar;
  - `styles/app.css`.
- **Compartilhado:** a normalização de texto sem acento (`normalizeText`), se ainda não existir em `packages/shared`, com teste.
- **Docs:** ADR-0009 e `docs/PROGRESS.md`.
- **Depende do bloco B** (`divisao-e-terceiros`) para o grupo "Pagar a" (campo `payee`). Sem o bloco B, o grupo não aparece.
