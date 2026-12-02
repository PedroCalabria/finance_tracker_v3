# 0005 — Cartões e faturas

**Status:** aceita · 03/11/2026 · revisada em 08/11/2026, 12/11/2026 e 16/11/2026 · código: `packages/shared/src/invoices.ts`, `apps/server/src/domain/invoice*.ts`

## Decisão
- **Fatura = cartão × mês de vencimento** (`reference_month`). Índice único `(account_id, reference_month)`; criada sob demanda (`ensureInvoice`, idempotente).
- **Datas padrão:** vencimento = dia de vencimento do cartão naquele mês; fechamento = o último "dia de fechamento" **antes** do vencimento (mesmo mês se o dia de fechamento é menor que o de vencimento; senão, mês anterior). Ex.: fecha 25/vence 1 → fatura de nov fecha 25/10.
- **Em qual fatura cai a compra:** compra **antes** do fechamento entra na fatura que fecha; **no dia do fechamento ou depois**, vai para a seguinte. Considera datas ajustadas manualmente nas faturas já criadas.
- **Datas que mudam:** a pessoa ajusta fechamento/vencimento **só daquele mês** na própria fatura ("ajustar"); os itens acompanham o vencimento. Mudar os dias padrão do cartão vale só para faturas ainda não criadas.
- **Parcelas no crédito:** parcela k na fatura (primeira + k − 1).
- **Recorrente no crédito:** cobrada todo mês no dia da data do cadastro; a fatura é calculada por mês; a cobrança é gravada quando chega (mesmo com fatura futura) e as cobranças futuras entram projetadas no total da fatura.
- **Dois meses no crédito (ADR-0004):** a ocorrência fica na fatura pelo mês de vencimento (`competence_month`) e na tabela e nos cards pelo **mês do gasto** (`charge_month`).
- **Mês do gasto no crédito = o do período de compras da fatura** (`invoiceChargeMonth`, `packages/shared/src/invoices.ts`): o mês em que cai a **maior parte** do período (do fechamento da anterior até a véspera do seu; empate, o primeiro). Todas as compras de uma fatura contam no mesmo mês, e faturas seguidas em meses seguidos. Ex.: fecha 28/vence 5 → a fatura de dez tem as compras de 28/10 a 27/11 e elas contam como **novembro** (a compra de 30/10, depois do fechamento, já é de novembro). Fecha 25/vence 1 → compras de 25/10 a 24/11 na fatura de dez, novembro. Fecha 3/vence 10 → compras de 03/10 a 02/11 na fatura de nov, **outubro** (a maior parte do período). Considera as datas ajustadas: ajustar o fechamento recalcula o mês do gasto desta fatura e da seguinte; mover um item de fatura o leva para o mês do gasto da fatura nova (`syncChargeMonths`).
  - *Por quê (revisão de 12/11/2026):* antes era o mês da compra. Num cartão que fecha no fim do mês, a compra feita depois do fechamento ficava no mês anterior, junto com compras de outra fatura. A pessoa pensa na fatura como "os gastos do mês"; o período de compras resolve isso. A regra da maior parte do período evita jogar para o mês seguinte as compras de cartões que fecham no começo do mês. O pagamento da fatura é caixa, não gasto: não entra no consumo do mês (só em "Na conta até agora"). O "Saldo restante da fatura" fica fora do consumo.
- **Fatura no mês dos gastos (revisão de 02/12/2026):** cada fatura guarda o seu mês do gasto (`invoices.charge_month`, gravado por `ensureInvoice` e recalculado por `syncChargeMonths` ao ajustar o fechamento; migração `0009`, com o mesmo cálculo SQL da `0006`). A fatura **aparece e conta** nesse mês, não no do vencimento:
  - o bloco "Faturas do mês" de novembro mostra a fatura com as compras de novembro (ex.: fecha 25/vence 5 → a fatura de dez, que vence em 05/12), com o período das compras e o vencimento;
  - o "Ajuste da fatura" e o "Saldo restante da fatura" têm o mês do gasto da fatura em que estão (antes, o mês de referência): os juros contam junto com as compras;
  - o pagamento da fatura entra no caixa ("Na conta até agora") do mês dos gastos, mesmo quando é feito no mês seguinte. O caixa de um mês passado pode mudar quando a fatura dele é paga depois;
  - a fatura continua identificada pelo vencimento ("Fatura · dez", "vence 05/12"), e o `competence_month` dos itens continua sendo o mês da fatura (pagamento automático, lembretes, importação, mover de fatura);
  - o pagamento automático de faturas passadas continua pelo vencimento: pelo mês dos gastos, uma compra de 10/11 cadastrada em 03/12 pagaria sozinha uma fatura que ainda vai vencer em 05/12.
  - *Por quê:* a tabela já mostrava as compras no mês do gasto, e o bloco mostrava ao lado a fatura das compras do mês anterior. Voltar atrás no código não desfaz a migração: o `charge_month` dos itens de sistema só volta a ser o mês de referência quando cada fatura for tocada.
- **Itens no crédito não têm "Marcar como pago":** o status vem da fatura (`Fatura em aberto · nov`, `Fatura atrasada`, `Fatura paga`, `Fatura parcialmente paga`).
- **Pagar fatura:** a pessoa informa o **valor real** (do banco), o **valor pago** e a data.
  - Real ≠ soma dos itens → item de sistema **"Ajuste da fatura"** com a diferença (pode ser negativo). Um por fatura, recalculado.
  - Pago < real → **parcialmente paga**: o restante vira automaticamente o item **"Saldo restante da fatura <mês> · <cartão>"** na fatura seguinte e esta fica `carried` (encerrada), deixando de contar como atraso — o valor nunca conta duas vezes. Juros aparecem pelo ajuste da fatura seguinte.
  - Fatura paga ou encerrada não aceita outro pagamento (`invoice_closed`).
  - Antes do ajuste, as cobranças recorrentes **previstas** daquela fatura são gravadas (`materializeProjection`). Antes, o ajuste as absorvia e a projeção ainda era somada ao total (contava duas vezes).
- **Desfazer pagamento:** remove o pagamento, o saldo transferido e o "Ajuste da fatura" e reabre a fatura; bloqueado se a fatura seguinte (que contém o saldo) já foi paga. O valor real informado fica guardado e volta preenchido no próximo pagamento. O ajuste não pode ser excluído à mão (deixaria a fatura paga com total diferente do banco): desfaz-se o pagamento.
- **Mover item de fatura:** entre faturas do mesmo cartão (anterior/seguinte na interface), abertas ou não. O mês do gasto acompanha a fatura nova, e as duas faturas são recompostas (abaixo).
- **Fatura fechada aceita mudanças nos itens (revisão de 16/11/2026):** cadastrar uma compra que cai numa fatura paga ou encerrada, editar (inclusive a edição estrutural), excluir, "Só este mês", "Este e os próximos", cancelar parcelas e mover não são mais recusados. Toda escrita em ocorrências no crédito termina em `reconcileInvoices` (`domain/invoice-core.ts`) com as faturas tocadas, antes e depois:
  - paga ou encerrada à mão: o **"Ajuste da fatura" é recalculado** (valor real − soma dos itens sem o ajuste), atualizado no lugar, criado ou removido. O valor real, os pagamentos, o status e o saldo levado não mudam, então o total continua igual ao do banco. Corrigir um valor errado faz o ajuste encolher ou sumir;
  - paga automaticamente: o pagamento acompanha (abaixo);
  - aberta: nada, salvo o pagamento automático no cadastro e na edição estrutural.
  - *Por quê:* desfazer o pagamento de cada fatura para corrigir um campo era o maior gargalo de uso. E a trava já não cobria tudo: cadastrar uma compra ou mudar o valor de uma parcela numa fatura paga passava sem recálculo, deixando a fatura "Paga" com total diferente do pago.
- **Faturas passadas pagas automaticamente (16/11/2026):** ao cadastrar ou editar estruturalmente um lançamento no crédito, cada fatura que recebeu parte dele é paga automaticamente (`invoice_payments.automatic`) quando cumpre três condições:
  - é de mês anterior ao atual;
  - está aberta;
  - não tem pagamento nem itens vivos de outros lançamentos.

  Uma fatura que já está paga automaticamente continua assim e acompanha os itens. Os valores do pagamento automático:
  - valor real = o gravado na fatura (importado), ou, sem ele, a soma dos itens;
  - valor pago = valor real;
  - data = vencimento.

  O valor real só é gravado na fatura quando vem de fora. Quando a soma muda, o pagamento é refeito; sem itens, ele sai e a fatura reabre.
  - A virada do mês não paga nada, e as faturas passadas que já estavam abertas ficam como estão.
  - No bloco, o selo é "Paga automaticamente"; "Desfazer pagamento" remove o automático e a fatura fica aberta até alguém pagar à mão.
  - *Por quê:* cadastrar compras antigas no crédito (única, recorrente, parcelada) deixava as faturas passadas "Atrasadas", embora já pagas no banco. Só a parcelada tinha a pergunta, e só para faturas exclusivas dela. O critério continua sendo "sem itens de outros lançamentos", para não quitar em silêncio uma fatura que a pessoa ainda acompanha.
- **Itens da fatura:** o nome do cartão no bloco abre um modal somente leitura (`GET /invoices/:id/items`). Ele mostra serviço, responsável, parcela, data da compra (na recorrente, a da cobrança no mês da regra) e valor; as recorrentes previstas nas faturas futuras; o ajuste e o saldo transferido no fim; a soma e, se paga, o valor real e o pagamento.
- **Bloco "Faturas do mês"** acima da tabela de despesas: uma linha por cartão, com as faturas cujo mês do gasto é o mês exibido (revisão de 02/12/2026; antes, as que venciam nele, mais as atrasadas no mês atual). Mostra o **período das compras** (`purchasesFrom` = fechamento da anterior, `purchasesTo` = véspera do fechamento) e o vencimento. As faturas atrasadas ficam no mês dos gastos delas; o mês atual só avisa (ADR-0004).

## Consequências
- Faturas vazias são criadas ao abrir o mês (uma por cartão ativo), mas só aparecem com itens ou pagamentos.
- A importação (ADR-0010) concilia o pagamento da fatura com a fatura (`payInvoice`), nunca como despesa.
- **Valor real antes do pagamento:** importar a fatura do banco grava o total em `real_amount_cents` da fatura aberta, sem pagá-la. O pagamento vem com esse valor preenchido ("Valor da fatura importada"), e o "Ajuste da fatura" continua nascendo no pagamento.
- **Datas do banco:** a importação pode ajustar fechamento e vencimento daquele mês, como o "ajustar" manual.
- **Compra antiga no crédito:** substituído pelo pagamento automático acima (16/11/2026), que vale para qualquer forma e dispensa a pergunta das parcelas anteriores. O critério continua não sendo "criada agora", porque abrir o mês já cria faturas vazias.
- **Importação com fatura paga automaticamente (ADR-0010):** é tratada como aberta. A confirmação remove o pagamento automático no início e cria itens e datas normalmente. Ao fim, se a fatura continua sem pagamento, ela volta a ser paga automaticamente com o valor real importado (`autoPayAny`). Um pagamento do extrato substitui o automático.
