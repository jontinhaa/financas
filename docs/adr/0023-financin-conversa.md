# 0023 — Financin que conversa: assunto local, pergunta de volta e destaque do mês

Status: aceito (2026-12-12). Estende o ADR 0021 (Financin sem RAG) e o ADR 0019 (a IA só traduz). A regra 5 do AGENTS.md não muda.

## Contexto
No primeiro uso real, o Financin errou três perguntas seguidas:
1. "Qual a previsão de gastos para esse mês?" → respondeu o gasto até agora. O parser viu "gastos", ignorou "previsão" e não deu chance à IA.
2. "Quanto eu gastei com a <pessoa>?" → "Não achei a categoria". O nome estava na descrição do Pix, mas a busca só olhava nomes de categoria.
3. "A minha namorada" (respondendo à mensagem anterior) → "Não achei o valor". Sem `?`, a frase virou lançamento, e o chat não sabia que esperava uma resposta.

O modelo não era o problema: nas duas primeiras, a IA nem foi chamada. O que faltava era estrutura:
- o parser respondia com certeza depois de entender só metade da frase;
- a busca olhava um lugar só;
- não existia pergunta de volta;
- eram só 7 tipos de pergunta;
- o Financin só falava quando chamado.

## Decisão

### Resolvedor de assunto local (`core/assistant/subject.ts`)
O termo que a pessoa usou ("mercado", "a minha namorada", "uber", o nome de quem recebeu um Pix) vira um assunto. A busca segue esta ordem:
1. nome igual de categoria, tag ou conta;
2. nome que contém o termo;
3. sinônimos genéricos (comida → alimentação, uber → transporte);
4. erro de digitação de 1 ou 2 letras;
5. texto nas descrições dos lançamentos do período.

Artigos e possessivos são ignorados. Resultado:
- um assunto só → responde;
- vários → **pergunta de volta**, com opções;
- nenhum → diz o que procurou e sugere as categorias com mais gasto.

**Por que não fere a regra 5:** a busca acontece no aparelho, sobre o que a RLS já entregou ao navegador. A IA, quando entra, continua recebendo só a frase digitada, mascarada por `redactForAi`, e devolvendo o termo como a pessoa escreveu. O que vem do banco (nomes de categoria, tag e conta, descrições, valores) nunca vai ao provedor. O que a pessoa digita vai como digitou, inclusive um nome ("quanto gastei com a Bia ontem?"), e só quando ela ligou a IA: o mascaramento tira documentos, contatos e números longos, não nomes. A alternativa de mandar os nomes de categoria no prompt foi recusada: "Namorada" já é dado pessoal, e o resolvedor local cobre o caso comum.

### Pergunta de volta e estado da conversa
- `Answer` ganhou `clarify` (opções) e `category_not_found` com sugestões. Cada opção é uma `Question` já resolvida (campo `subject`). O toque no botão responde direto, sem parser e sem IA.
- O chat guarda a pergunta pendente só na memória do aparelho. A próxima frase curta, sem valor e que não seja pergunta nova (`replyToClarify`), é a resposta: "a minha namorada" refaz a pergunta com o assunto novo.

### Parser que admite o que não entendeu
- `parseQuestionDetailed` devolve também as palavras que o parser não conhece (`leftover`).
- Com sobra, o app tenta a IA (se ligada e com cota). Sem IA, responde o que entendeu e avisa ("Respondi a parte que entendi").
- `classifyText`: frase sem algarismo e sem número por extenso é pergunta, porque lançamento sempre tem valor. Quando ela também não tem cara de pergunta (`looksLikeQuestion`: sem "?" e sem palavra de pergunta) e ninguém a entende, a resposta dá as duas dicas, já que pode ser um gasto sem o valor ("almoço inter"). No bot, que não tem pergunta de volta, essa frase só vira pergunta se o parser a entender; senão segue como lançamento e ganha "Não achei o valor".

### Quatro intenções novas
| Intenção | Exemplo | De onde vem o número |
|---|---|---|
| `forecast` | "qual a previsão do mês?" | `monthForecast` do painel |
| `safe_to_spend` | "quanto ainda posso gastar?" | tetos + dias que faltam; sem teto, a previsão |
| `list_transactions` | "o que gastei com uber?" | lançamentos do assunto, os 5 mais recentes |
| `biggest_expenses` | "qual meu maior gasto?" | os 3 maiores lançamentos do mês |

- O app monta o painel do mês com a mesma função da tela (`loadDashboard` + `buildDashboard`) e entrega a previsão pronta ao core (`AnswerData.forecast`).
- O bot não calcula a previsão e responde `needs_app` ("Essa eu mostro no app").

### Financin puxa assunto
- **Ao abrir o chat** (uma vez por sessão), `pickOpening` escolhe um destaque do mês atual nesta ordem:
  1. teto passado ou acima de 80%;
  2. ritmo pelo menos 10% e R$ 50 acima do normal;
  3. previsão negativa;
  4. ritmo abaixo do normal (elogio);
  5. onde mais foi dinheiro.

  Cada destaque vem com até 2 botões. Mês sem gasto fica só com a apresentação.
- **Depois de cada resposta**, `followUpsFor` oferece até 3 próximas perguntas (ver os lançamentos, comparar com o mês anterior, previsão…).
- **Gasto do mês atual** (total ou categoria) diz como está em relação ao mesmo dia do mês anterior ("8% abaixo de novembro no mesmo ponto").

## Consequências
- As três frases do teste real passaram a funcionar sem IA. Elas viraram teste de fluxo em `financinFlow.test.tsx`, com nomes inventados.
- Cada resposta lê também as tags. A previsão e "quanto posso gastar" leem o painel inteiro do mês; o custo é o mesmo de abrir o painel.
- Perguntas com palavra desconhecida gastam cota da IA quando ela está ligada (40 por dia). É o preço de não responder errado com confiança.
- O prompt e as intenções vêm do core: as funções `assistant` e `telegram` precisam de redeploy para a IA conhecer as intenções novas.
- Fica para depois: apelidos aprendidos ("Bia = Namorada"), porque exigem tabela com RLS e decisão de retenção (LGPD); e botões inline da pergunta de volta no Telegram (lá ela vira texto com as opções).
