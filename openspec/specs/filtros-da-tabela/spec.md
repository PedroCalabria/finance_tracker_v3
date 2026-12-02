# filtros-da-tabela Specification

## Purpose
Filtros por coluna na tabela e na lista do mês (texto, opções e faixa), combinação, colunas recolhidas, painel no celular e ciclo de vida (ADR-0009).
## Requirements
### Requirement: Filtro por coluna
Na tabela do mês, de despesas e de entradas, cada coluna com dados SHALL ter um botão de filtro no cabeçalho, ao lado da ordenação, com o rótulo acessível "Filtrar <coluna>". O botão abre um popover com o campo da coluna:

| Coluna | Tipo | Regra |
| --- | --- | --- |
| Serviço, Observação | texto | a linha fica se o campo **contém** o texto, sem diferenciar maiúsculas nem acentos |
| Categoria, Responsável, Parcela, Método, Banco, Status | opções | lista com várias marcáveis; a linha fica se o valor dela está entre os marcados |
| Data da compra (nas entradas, Data), Valor, Data p/ pagamento (recebimento), Data do pagamento (recebimento) | faixa | "de" e "até", opcionais e inclusivos |

As opções SHALL ser montadas com os valores presentes nas linhas do mês e da aba, em ordem alfabética:
- **Categoria:** inclui "Sem categoria".
- **Responsável:** "Eu" primeiro e as pessoas; quando houver despesas com `payee`, também o grupo "Pagar a" com as pessoas.
- **Parcela:** "Única", "Parcelada" e "Recorrente".
- **Método:** os rótulos de `METHOD_LABEL`.
- **Banco:** inclui "Sem banco".
- **Status:** os rótulos do selo da linha, como "Pago", "A pagar", "Atrasado", "Fatura em aberto", "Fatura paga" e "Previsto".

O Valor compara o valor exibido na linha. As datas sem valor ficam de fora quando a faixa tem algum limite. Em "Data do pagamento", a data considerada é a do último pagamento.

#### Scenario: Buscar pelo nome
- **WHEN** a pessoa digita "merca" no filtro de Serviço
- **THEN** ficam as linhas "Mercado", "Supermercado" e "Mercadão", e saem as outras

#### Scenario: Sem acento
- **WHEN** a pessoa digita "agua" no filtro de Serviço
- **THEN** a linha "Conta de água" continua na tabela

#### Scenario: Várias categorias
- **WHEN** a pessoa marca "Casa" e "Alimentação" no filtro de Categoria
- **THEN** ficam só as linhas dessas duas categorias

#### Scenario: Faixa de valor
- **WHEN** a pessoa informa "de R$ 100,00" no filtro de Valor
- **THEN** ficam só as linhas de R$ 100,00 ou mais

#### Scenario: Faixa da data da compra
- **WHEN** a pessoa informa de 2026-11-01 até 2026-11-15 no filtro de "Data da compra"
- **THEN** ficam só as linhas com data da compra nesse intervalo, e as linhas sem data saem

### Requirement: Combinação e indicação de filtro ativo
Os filtros de colunas diferentes SHALL ser combinados (a linha precisa passar em todos), também com os chips "Apenas recorrentes e parceladas" e "Só a pagar/receber". A coluna com filtro ativo SHALL mostrar o ícone destacado. O popover SHALL ter "Limpar", que limpa aquela coluna. Com algum filtro ativo, a barra acima da tabela SHALL mostrar "Limpar filtros", que limpa todos os filtros de coluna (os chips continuam). Se nenhuma linha passar, a tabela SHALL dar lugar ao estado vazio "Nada com esse filtro", com "Tire o filtro para ver todos os lançamentos.". A ordenação SHALL continuar funcionando sobre as linhas filtradas. Os cards do mês e o bloco de faturas SHALL NOT mudar com os filtros.

#### Scenario: Dois filtros
- **WHEN** a pessoa marca "Nubank" em Banco e digita "uber" em Serviço
- **THEN** ficam só as linhas do Nubank cujo serviço contém "uber"

#### Scenario: Nada encontrado
- **WHEN** nenhuma linha passa nos filtros
- **THEN** aparece "Nada com esse filtro" e o botão "Limpar filtros" continua visível

### Requirement: Colunas recolhidas
A tabela do mês SHALL caber no contêiner, sem rolagem interna, a partir de 1280px de largura da janela. Para isso, colunas saem conforme a largura do contêiner, e a informação delas aparece embutida em outra célula:
- abaixo de 1320px, saem Responsável (embaixo da Categoria) e Método (embaixo do Banco);
- abaixo de 1600px, sai Observação (embaixo do Serviço);
- abaixo de 1200px, as células ficam com menos espaçamento e as datas com o ano em dois dígitos.

Os cabeçalhos SHALL poder quebrar em duas linhas, e os selos e o botão "Marcar como pago" dentro da tabela também.

Quando uma coluna sai, o filtro dela SHALL ir para o popover da coluna onde a informação aparece:
- Responsável no popover de Categoria;
- Método no popover de Banco;
- Observação no popover de Serviço.

Os filtros ativos SHALL continuar valendo quando a largura muda.

#### Scenario: Notebook
- **WHEN** a tabela é aberta numa tela de 1440px (contêiner abaixo de 1320px) e a pessoa abre o filtro de Categoria
- **THEN** o popover mostra as opções de Categoria e, abaixo, as de Responsável

#### Scenario: Tela larga
- **WHEN** a tabela é aberta numa tela de 1920px
- **THEN** Responsável e Método aparecem como colunas, a Observação aparece embaixo do Serviço, e a tabela cabe sem rolagem interna

### Requirement: Filtros no celular
Na lista de cards (abaixo de 1024px), a barra SHALL ter o botão "Filtros", que mostra "Filtros (N)" quando há N colunas filtradas. O botão abre um painel (`Modal`) com todos os campos de filtro, na ordem das colunas, com "Limpar filtros" e "Ver resultados". Os filtros SHALL ser os mesmos da tabela: mudar a largura da janela não perde nada. O painel SHALL caber em 390px sem rolagem horizontal.

#### Scenario: Filtrar no celular
- **WHEN** a pessoa toca em "Filtros", marca "Pix" em Método e toca em "Ver resultados"
- **THEN** a lista mostra só os cards no Pix e o botão passa a "Filtros (1)"

### Requirement: Ciclo de vida dos filtros
Os filtros de coluna SHALL continuar ao trocar de mês e SHALL ser limpos ao trocar entre Despesas e Entradas, porque as categorias e os rótulos são diferentes. Uma opção marcada que não existe no mês novo SHALL continuar marcada e aparecer na lista, para a pessoa poder desmarcar. Os filtros SHALL NOT ir para a URL e SHALL NOT ser guardados no armazenamento do navegador.

#### Scenario: Trocar de mês
- **WHEN** a pessoa filtra "Casa" em novembro e vai para dezembro
- **THEN** dezembro abre com o filtro "Casa" ativo

#### Scenario: Trocar de aba
- **WHEN** a pessoa tem filtros nas despesas e abre Entradas
- **THEN** as entradas abrem sem filtro de coluna
