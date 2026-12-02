## 1. Regra de filtragem

- [x] 1.1 `filters.ts` (em `apps/web/src/month/` ou em `packages/shared`, conforme o design):
  - os tipos `ColumnFilters`;
  - os acessores por coluna (texto, opção, faixa);
  - `applyFilters` e `optionsFor`;
  - a normalização sem acento.
- [x] 1.2 Testes unitários:
  - texto com e sem acento;
  - várias opções;
  - "Sem categoria" e "Sem banco";
  - "Eu" e "Pagar a";
  - faixa de valor e de datas (inclusiva, datas vazias de fora);
  - Status de projeção;
  - combinação de colunas.

## 2. Tabela

- [x] 2.1 `OccurrenceTable.tsx`: o botão de filtro em cada cabeçalho com dados (`aria-label` "Filtrar <coluna>", `aria-pressed` quando ativo), ao lado da ordenação.
- [x] 2.2 `TableFilters.tsx`:
  - `FilterPopover` em portal, com as seções de texto, opções e faixa;
  - "Limpar" da coluna;
  - Esc, clique fora e foco de volta ao botão.
- [x] 2.3 Colunas recolhidas: abaixo de 1280px, juntar as seções (Categoria + Responsável, Banco + Método, Serviço + Observação).
- [x] 2.4 `MonthPage.tsx`:
  - estado `ColumnFilters`, zerado ao trocar de aba;
  - linhas filtradas com `useMemo`;
  - "Limpar filtros" na barra;
  - o estado vazio "Nada com esse filtro" considerando os filtros de coluna.

## 3. Celular

- [x] 3.1 Botão "Filtros" / "Filtros (N)" na barra quando `compact`. Painel `Modal` com todas as seções, "Limpar filtros" e "Ver resultados".

## 4. Estilo e ícone

- [x] 4.1 `Icon.tsx`: ícone `filter`, se faltar. `app.css`: popover, o botão do cabeçalho e o destaque ativo, só com tokens do design system.

## 5. Verificação e documentação

- [x] 5.1 `npm run typecheck` e `npm test`. Roteiro no navegador em 1920px, 1440px, 900px e 390px, claro e escuro:
  - cada tipo de filtro;
  - combinação;
  - trocar de mês e de aba;
  - colunas recolhidas;
  - painel no celular;
  - sem rolagem horizontal e sem erros no console.
- [x] 5.2 ADR-0009: os filtros por coluna, o popover, o painel e as regras de ciclo de vida. Registrar `FilterPopover` e o ícone para sincronizar com o artifact do Design System.
- [x] 5.3 `docs/PROGRESS.md`: registrar a entrega.
