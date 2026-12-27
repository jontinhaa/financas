# ADR 0046: Planos de compra no app e "e se eu comprar?"

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa P)
- **Completa:** ADR 0026, 0042, 0044 e 0045

## Contexto

O core já dizia se uma compra é recomendada e quando ela cabe (ADR 0042), mas não havia tela.
Faltava também a pergunta de quem está na loja: "se eu gastar isso agora, o que muda?".

## Decisão

1. **Todo desejo da geladeira já é um plano.** Sem detalhes, entra na conta com as suposições
   do tipo dele. A pessoa não precisa preencher nada para ter a primeira resposta.
2. **Plano novo nasce de uma frase**, com uma pergunta por vez. Só o preço é obrigatório; o
   resto aceita "não sei agora". A resposta aparece desde que há preço. A frase é lida no
   aparelho: por ora, a IA não participa de planos (`AI_PLAN_TASK` segue sem uso).
3. **"E se eu comprar?"** põe a compra no histórico, em memória, e refaz a conta: as faturas,
   o livre por dia (só à vista, porque no cartão o dinheiro sai depois) e quantos meses cada
   plano atrasa. Nada é gravado até a pessoa lançar ou guardar como plano.
4. **O separado para planos sai do "livre por dia"**, menos a parte que já está na poupança,
   que nunca entrou nele. Falha ao ler o separado vira erro, e não um número maior.
5. **"A data andou"**: a primeira resposta vista fica guardada (`last_snapshot`). Quando a
   conta muda, o plano diz quanto e por quê, até a pessoa tocar em "Entendi".
6. **Servidor sem a migration dos planos**: o app avisa, responde com o que o desejo tem e
   esconde o que não dá para guardar (separar, combinar por mês).
7. **O Financin** abre a montagem do plano, responde sobre um plano pelo nome e leva "cabe um
   celular de 2400 em 10x?" para a tela da conta. Só continuação declarada ("e se eu guardar
   500?") herda o plano da conversa.

## Consequências

- A conta dos planos percorre 10 anos por plano. Ela é feita uma vez por mudança nos dados e
  dividida entre o Início, a lista e o plano aberto.
- O próximo passo do Início não espera por ela: aparece antes e se ajusta quando ela chega.
- A política de privacidade ganhou os dados dos planos e mudou de versão; o aceite é pedido de
  novo no site e no app.
