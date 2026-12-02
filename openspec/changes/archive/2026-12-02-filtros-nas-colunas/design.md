## Context

`MonthPage` carrega as linhas do mês (`useOccurrences`) com os chips "recorrentes" e "só a pagar", que são enviados à API. `OccurrenceTable` só ordena, e `OccurrenceList` (abaixo de 1024px) nem isso. Abaixo de 1280px, as colunas Responsável, Método e Observação são escondidas por CSS de contêiner (`app-col-person`, `app-col-method`, `app-col-note`), e a informação delas aparece embutida em outras células. Um mês tem dezenas de linhas, não milhares.

## Goals / Non-Goals

**Goals:**
- Filtro por coluna rápido, sem ida ao servidor, igual na tabela e na lista.
- Regra de filtragem pura e testável.

**Non-Goals:**
- Filtros salvos, na URL ou entre sessões.
- Filtrar os cards do mês ou o bloco de faturas.
- Busca entre meses.

## Decisions

### 1. Filtragem no cliente, numa função pura
`month/filters.ts` exporta:
- o tipo `ColumnFilters` (`text: Partial<Record<'service'|'note', string>>`, `options: Partial<Record<OptionCol, string[]>>` e `range: Partial<Record<RangeCol, { from?, to? }>>`);
- `applyFilters(rows, filters)`;
- `optionsFor(rows, column)`.

O valor de cada coluna é extraído por uma tabela de acessores, a mesma usada para montar as opções, o que garante que a opção exibida casa com a linha. Os rótulos de Status vêm de `rowBadge` (ou de "Previsto" para as projeções). A normalização usa `normalize('NFD')`, remove os diacríticos e passa para minúsculas. Se `packages/shared` já tiver um helper equivalente (a importação normaliza texto), ele é reaproveitado.

*Alternativa:* enviar os filtros para a API, que já aceita `categoryId`/`accountId`. Foi descartada porque o conjunto é pequeno, a resposta fica instantânea e evita mudar a API para texto e faixas.

O teste fica em `packages/shared` se a função for para lá. Como a regra é de interface, ela fica em `apps/web` e o teste roda com o vitest do web, se configurado. Senão, a função vai para `packages/shared/src/table-filters.ts`, com teste unitário. Decide-se na implementação pelo que já existe no repositório.

### 2. Estado em `MonthPage`
`useState<ColumnFilters>` em `MonthPage`, zerado num `useEffect` quando `type` muda. O estado é passado a `OccurrenceTable` (cabeçalhos) e ao painel do celular. As linhas filtradas são calculadas com `useMemo` antes da ordenação, que continua dentro da tabela.

### 3. Popover simples, sem biblioteca
O componente `FilterPopover` é posicionado abaixo do botão do cabeçalho (`position: absolute` dentro do `th`). Ele fecha com Esc, com um clique fora e no "Limpar", e o foco volta ao botão. Os campos usam `ff-input`, `app-checkbox` e `MoneyInput`, e as datas usam `input type="date"`. O botão usa `ff-icon-btn`, com `aria-pressed` quando há filtro e `aria-haspopup="dialog"`.

### 4. Colunas recolhidas
O componente de cabeçalho recebe uma lista de "seções" para mostrar. A tabela já usa uma consulta de contêiner, então o mesmo critério (`useContainerWidth` ou a classe aplicada) decide quais seções vão juntas:
- até 1280px: `Categoria` = [Categoria, Responsável], `Banco` = [Banco, Método] e `Serviço` = [Serviço, Observação];
- acima disso: uma seção por coluna.

### 5. Painel do celular
`Modal` com os mesmos componentes de seção empilhados, em ordem fixa. O botão "Filtros" entra na `app-toolbar__left`, depois dos chips, só quando `compact`.

## Risks / Trade-offs

- [Popover cortado pelo `overflow` do `ff-table-wrap`] → o popover é renderizado num portal fixo, posicionado pelo `getBoundingClientRect` do botão.
- [Rótulos de Status mudarem e quebrarem a casa entre opção e linha] → os dois saem do mesmo acessor.
- [Mês com muitas linhas] → a filtragem é O(n) por mudança; dezenas de linhas não pesam.

## Migration Plan

Só interface: não há migração nem mudança de API. Para voltar atrás, basta reverter.

## Open Questions

Nenhuma.
