# 0042 — Planos de compra: quanto custa, se recomenda e quando dá

Status: proposto (2026-12-24). Pedido do Jhonatan: ele diz "quero um carro", e o app descobre quanto custa, usa os dados dele, coloca nos planos, diz se recomenda e quando dá para comprar. Evolui o "Antes de comprar" e a geladeira (ADR 0026), as metas do Fechamento (ADR 0028) e as contas dos painéis (ADR 0035). A regra 5 do AGENTS.md não muda.

## Contexto
O app já respondia "cabe no bolso?" para uma compra no cartão e guardava desejos. Faltavam o custo de ter o bem, a reserva de emergência, uma data, a fila entre planos e o acompanhamento. As metas existiam no banco sem tela. O inventário de QA também mostrou que o simulador ignorava parcelas que o banco ainda não trouxe (falha Z).

## Decisão

### Um plano é um desejo com detalhes
`purchase_plans` é 1:1 com `wishes`: nome, preço, status e o lembrete da Preguiça continuam no desejo. `purchase_plan_deposits` guarda o que foi separado, com id vindo de quem grava. `goals.wish_id` liga a meta do Fechamento ao plano, e a sobra do mês passa a contar nele. O app só anota: quem move o dinheiro é a pessoa.

### O retrato (`picture.ts`)
- Até 6 meses fechados. O primeiro mês só entra se o primeiro lançamento for até o dia 5.
- Renda e gasto pela **mediana**; o conservador usa o quarto de baixo da renda e o de cima do gasto. Com 1 ou 2 meses, margem fixa de 15%.
- Renda irregular: algum mês zerado, ou variação de 40% ou mais. A reserva sobe de 3 para 6 meses.
- Renda que mudou: os 2 últimos meses fora de toda a faixa anterior, por 20% ou mais. O provável usa a nova, e o conservador olha a antiga.
- Dinheiro livre: contas até hoje, menos a dívida do cartão, com o saldo inicial dele.
- Parcela fica fora do gasto típico e entra mês a mês, inclusive a que o banco não trouxe. No conservador, parcela que acaba dá lugar a outra.

### Quando dá "sem aperto" (`timeline.ts`)
O primeiro mês em que, com a compra feita:
1. paga e, em todos os 12 meses seguintes, as contas ficam acima da reserva, sem tocar no separado para outros planos;
2. se a compra cria custo por mês, ainda sobram 10% da renda (o mesmo número do ADR 0026).

Compra de até 10% da renda, sem custo mensal, não espera a reserva. Três datas: **apertado** (1 mês de reserva, sem folga mínima), **provável** e **conservador**.

### A resposta (`evaluate.ts`)
`buy_now` só quando dá também no conservador; `buy_careful` quando um mês ruim aperta; `wait` até 36 meses; `cheaper` quando dá para pagar pelo menos metade do preço; senão `not_recommended`. Sem preço, renda ou gasto, `need_data`. Todos saem com motivos em números e confiança alta, média ou baixa. Existir crédito nunca melhora a resposta: financiado e consórcio aparecem como comparação, com o custo a mais.

### Fila
Os planos são resolvidos por prioridade sobre a mesma linha do tempo. Um plano de trás pode passar na frente se atrasar o da frente em até 1 mês. Plano a mais de 36 meses não segura a fila: dele só se respeita o separado.

### Preço e custos
- **O preço nunca é inventado.** Sem ele, o app pergunta e já mostra até quanto cabe.
- **Fipe sem automação.** O site oficial diz que a consulta é só por ele e pelo aplicativo, sem API nem arquivo. O app abre a página, e a pessoa traz o preço, que fica com fonte e data. As APIs de terceiros não mostram autorização da Fipe.
- Custos de ter (IPVA, licenciamento, seguro, combustível, manutenção, desvalorização) são suposições marcadas, com nota e fonte, todas editáveis. Custo conhecido sem número confiável vai para uma lista "ficou de fora".

### IA
Ela só lê a frase que o parser não entendeu, e recebe apenas o texto. Preço, prazo e nome que não estão escritos na frase são descartados no código. **A explicação também não é da IA:** sai de `texts.ts`, com os números da avaliação. A tarefa está definida (`AI_PLAN_TASK`), mas ainda não foi ligada na função `assistant`.

### Falha Z
`missingInstallmentsOf` saiu dos painéis para o módulo do cartão, e o "Cabe no bolso?" passou a usar a mesma conta. `bot_card_snapshot` manda o número da parcela. O app web ainda precisa mandar os dois campos em `beforeBuying/session/simulationBase.ts`; sem isso, a tela atual segue com a falha.

## Consequências
- Publicação: Edge Functions antes da migration `20261224210000`.
- `export_my_data` vai para a versão 12. **Antes de as telas irem ao ar**, a política de privacidade precisa citar planos, depósitos e a renda informada.
- As falhas A, P e O estão resolvidas dentro dos planos, não no resto do app: até lá, o saldo do Início pode diferir do usado aqui. A falha Y (parcela antecipada que volta como dívida) também afeta os planos.
- O aviso "a data andou" tem a regra pronta (`planChange`, `shouldNotifyChange`), mas nenhum vigia a chama ainda.

## Alternativas recusadas
- **Consultar uma API não oficial da Fipe:** contraria o que a Fipe diz e deixa o plano dependente de terceiro.
- **Tabela de planos separada da geladeira:** seriam duas listas de vontades.
- **Média em vez de mediana:** um 13º ou uma compra grande mudaria a data de todos os planos.
- **Render o dinheiro guardado na projeção:** adiantaria a data com um ganho que ninguém garante. O rendimento aparece só como informação.
