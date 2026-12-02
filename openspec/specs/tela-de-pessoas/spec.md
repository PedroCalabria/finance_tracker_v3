# tela-de-pessoas Specification

## Purpose
Saldos por pessoa (te deve e você deve) na API e a tela Pessoas (ADR-0004, ADR-0009).
## Requirements
### Requirement: Saldos por pessoa na API
`GET /api/wallets/:walletId/people/balances` SHALL devolver, por pessoa com valores em aberto (ativa ou arquivada):
- **`owesMe`**: as entradas da pessoa a receber, ou seja, as ocorrências gravadas com responsável igual a ela e restante maior que zero, vinculadas ou não. Separadas em `dueCents` (competência até o mês atual) e `upcomingCents` (meses seguintes).
- **`iOwe`**: o mesmo para as despesas com `payee` igual a ela.
- **`recurring`**: a soma mensal das recorrentes ativas de reembolso e de "Pagar a" da pessoa. As projeções não entram nos totais.
- **`lines`**: as linhas do detalhe, com:
  - `occurrenceId`, `itemId`, `type`, `description` e `installmentLabel`;
  - `month` (mês do gasto) e `dueDate`;
  - `remainingCents` e `late`;
  - `linkedExpense` (`{ itemId, description } | null`, nas entradas).

Pessoas sem nada em aberto SHALL NOT aparecer. A rota autoriza por membro da carteira.

#### Scenario: Ana com uma parte vencida e uma futura
- **WHEN** "Ana" tem R$ 66,66 a receber em novembro (mês atual) e R$ 66,68 em dezembro, e a pessoa deve R$ 40,00 a "Ana" por um "Pagar a" de outubro não pago
- **THEN** "Ana" vem com `owesMe.dueCents` 6666, `owesMe.upcomingCents` 6668 e `iOwe.dueCents` 4000
### Requirement: Tela Pessoas
O menu principal SHALL ter o item "Pessoas" (`/pessoas`). A tela SHALL mostrar um card por pessoa com:
- "Te deve": vencido até este mês, com o previsto embaixo;
- "Você deve": vencido até este mês, com o previsto embaixo;
- a recorrência mensal, quando houver ("+ R$ X por mês").

Abrir o card SHALL mostrar as linhas, agrupadas em "Te deve" e "Você deve", ordenadas por mês. Cada linha tem a descrição, a parcela, o mês, o valor que falta, o selo "Atrasado" quando for o caso e, nas entradas, a despesa vinculada ou "Sem despesa vinculada". Clicar numa linha SHALL abrir a visão do mês daquele lançamento (`/?mes=<mês>&aba=<despesas|entradas>`).

Sem pessoas com valores em aberto, a tela SHALL mostrar o estado vazio "Ninguém te deve nada, e você não deve a ninguém.". A tela SHALL caber no celular sem rolagem horizontal, e o cadastro de pessoas continua na tela de Categorias.

#### Scenario: Conferir o que a Ana me deve
- **WHEN** a pessoa abre "Pessoas"
- **THEN** o card de "Ana" mostra "Te deve R$ 66,66" e "previsto R$ 66,68", "Você deve R$ 40,00", e abrir o card lista as três linhas

#### Scenario: Ir para o lançamento
- **WHEN** a pessoa clica na linha de dezembro do reembolso de "Ana"
- **THEN** o app abre a aba de entradas de dezembro
