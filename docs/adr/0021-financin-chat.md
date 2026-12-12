# 0021 — Financin: chat com botão flutuante, sem RAG

Status: aceito (2026-12-12). Estende o ADR 0019 (a IA só traduz) e o ADR 0009 (perguntas estruturadas).

## Contexto
A pessoa quer um botão flutuante, como nos apps de banco, que abre uma conversa com o **Financin**, um assistente que responde a partir dos dados do próprio app. A pergunta de engenharia é como ele "sabe" das finanças:
- Os dados são **estruturados** (lançamentos, contas, categorias, tetos), já ficam no navegador pela RLS e já existem funções do core que calculam tudo o que o painel mostra (ADR 0016).
- O app já tem um assistente: `parseQuestion` e `parseEntryPhrase` resolvem o comum sem rede, a IA só entra como reserva e devolve JSON validado por Zod, e `answerQuestion` + `renderAnswer` calculam e escrevem a resposta (ADR 0019).
- A regra 5 do AGENTS.md proíbe mandar dados do banco para o provedor de IA. O provedor principal é a Groq no plano gratuito, com 40 chamadas por pessoa por dia.

### Alternativas avaliadas
| Opção | Como funcionaria | Por que não |
|---|---|---|
| RAG vetorial (pgvector + embeddings) | Indexar lançamentos e buscar trechos parecidos com a pergunta para mandar ao modelo | Busca por semelhança é ruim para conta exata ("quanto gastei em dezembro" precisa de soma, não de trechos parecidos). Mandaria lançamentos ao provedor (fere a regra 5), exige migração, extensão, custo de embeddings e reindexação a cada lançamento. |
| RAG contextual (mandar agregados do mês no prompt) | O app monta um resumo do mês e o modelo responde em texto livre | Também manda valores ao provedor (regra 5), o modelo pode errar a conta ou inventar, e gasta muito mais tokens da cota gratuita. |
| Tool calling com o modelo vendo o resultado | O modelo escolhe a ferramenta, recebe o número e redige a resposta | O resultado volta para o provedor, então cai na mesma regra 5. |
| **Pergunta estruturada (escolhida)** | O parser local ou a IA traduz a pergunta para `{intent, period, month, categoryHint}`; o core calcula no navegador com a RLS e `renderAnswer` escreve | Já existe, é testado, é exato e não manda dado nenhum. É, na prática, uma chamada de ferramenta única em que o modelo só escolhe a ferramenta e os argumentos. |

## Decisão

### Não há RAG
O Financin não usa RAG, nem vetorial nem contextual. O "conhecimento" dele é o próprio core: a pergunta vira uma consulta estruturada e o cálculo acontece no aparelho. Se um dia houver perguntas de texto livre sobre o app (uma ajuda maior, por exemplo), a primeira opção é busca lexical em documentos locais, não vetorial.

### Camadas
- **core (`packages/core/src/assistant/`)**, puro e testado:
  - intenção nova `top_categories` ("onde mais gastei esse mês?"): categorias raiz ordenadas pelo gasto, as três primeiras no texto, com a parte de cada uma.
  - `parseFollowUp(texto, perguntaAnterior, hoje)`: entende continuações curtas que começam com "e" ("e no mês passado?", "e com farmácia?", "e o saldo?") a partir da pergunta anterior, sem IA.
  - `smallTalkOf(texto)`: oi, ajuda e obrigado, respondidos localmente, sem cota de IA.
- **web (`apps/web/src/features/financin/`)**:
  - `domain/texts.ts`: nome, apresentação, sugestões e respostas de conversa.
  - `session/FinancinProvider.tsx`: a conversa fica só na memória do aparelho (até 40 mensagens) e some ao recarregar a página. Guarda a última pergunta para as continuações.
  - `ui/FinancinLauncher.tsx` e `ui/FinancinChat.tsx`: botão redondo fixo acima da barra de baixo (no celular) ou no canto (no computador), que abre um diálogo do radix (tela cheia no celular, painel no computador). Fecha no Esc, tem rótulos de acessibilidade e região `role="log"`.
  - `ui/FinancinAvatar.tsx`: carinha em SVG com as cores do tema e uma piscada que respeita `prefers-reduced-motion`. A foto definitiva entra em `apps/web/src/assets/financin/` trocando a constante `FINANCIN_PHOTO`.
- **Reuso:** o chat chama o mesmo `useAssistant` da caixa "Lance ou pergunte". Lançamento continua com prévia e só grava no toque em Lançar, com `createTransaction` e a RLS.

### Fluxo de uma mensagem
1. Conversa (oi, ajuda, obrigado) → resposta local.
2. Dados ainda carregando → "Ainda estou carregando seus dados".
3. Continuação de uma pergunta anterior → `parseFollowUp`.
4. O resto segue o caminho do ADR 0019: parser local, IA como reserva (se a pessoa ligou e tem cota), core calcula, `renderAnswer` escreve.

### Segurança e privacidade
- Nada muda no que vai ao provedor: frase mascarada por `redactForAi` e prompt fixo. A conversa, a pergunta anterior e as respostas nunca saem do aparelho.
- O que a IA devolve é só um enum e campos de texto validados por Zod; uma tentativa de injeção no texto não consegue pedir dados nem mudar o cálculo.
- Sem migração, sem tabela nova, sem função nova. A RLS continua sendo quem decide o que o navegador vê.

## Consequências
- Respostas exatas e iguais às do painel, sem custo extra de IA para o que o parser entende.
- O Financin só responde ao que o core sabe calcular. Pergunta fora disso recebe "Essa eu não entendi", com um exemplo. Cada pergunta nova é uma intenção nova no core, com testes.
- A função `assistant` e o bot do Telegram importam a lista de intenções do core. Até serem publicados de novo, a IA deles não conhece `top_categories`; o parser local do app já entende "onde mais gastei" sem isso.
- A conversa não é guardada entre sessões. Guardar exigiria tabela com RLS e uma decisão de retenção (LGPD), então fica para outro ADR se fizer falta.
- Testes: `smallTalk.test.ts`, os casos novos de `question.test.ts` e `answer.test.ts`, e `apps/web/src/app/financinFlow.test.tsx` (abrir e fechar, sugestão, continuação, lançar e descartar, conversa sem IA, botão escondido no formulário).
