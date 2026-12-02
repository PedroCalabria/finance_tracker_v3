## MODIFIED Requirements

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
