# 0019 — IA: roteador de provedores, reserva no Bedrock e opt-in por pessoa

Status: aceito (2026-12-10). Atualiza o ADR 0004 (a reserva troca o Nova Micro pelo gpt-oss no Bedrock) e fecha o item 2 do ADR 0009 (perguntas estruturadas).

## Contexto
A fatia 8 liga a IA em dois pontos: quando o parser local não entende uma frase de lançamento (regra 6) e quando a pessoa faz uma pergunta que o core não reconhece. Quatro pontos pesaram:
- O **Nova Micro não aceita a API de Chat Completions** do Bedrock, só a Converse. Isso exigiria um segundo adaptador e a assinatura SigV4 da AWS, sem SDK. O Bedrock serve o **gpt-oss-20b**, o mesmo modelo aberto da Groq, pelo endpoint compatível com a OpenAI e com chave de API própria (`Authorization: Bearer`).
- O repositório é público, e quem clonar deve poder usar a própria API: Groq, OpenRouter, Cerebras, Ollama ou um gateway como OmniRoute e LiteLLM.
- Gateways como o OmniRoute (cadeia de provedores, disjuntor, cota, `retry-after`) precisam de um servidor sempre ligado, e isso não cabe no plano Free do Supabase e da Vercel.
- A IA mexe com dados pessoais (LGPD): a pessoa precisa escolher se quer.

## Decisão

### A IA só traduz; o core decide e calcula
- **Lançamento:** a IA recebe a frase e devolve só texto: `{understood, kind, amountText, description, accountHint, dateHint}`.
  - O core (`resolveEntryParts`) converte o valor com o mesmo `parseBRL`, a data com as mesmas regras do parser e casa a conta pelo nome com as contas da pessoa.
  - Conta citada que não existe não é escolhida pela IA: cai na conta de reserva ou na pergunta "em qual conta?".
  - A IA nunca devolve id nem centavos.
- **Pergunta:** a IA devolve `{intent, period, month, categoryHint}`.
  - `answerQuestion` acha a categoria e calcula com as mesmas funções do painel (ADR 0016).
  - `renderAnswer` monta o texto na voz do app.
- As duas respostas passam por Zod (`strictObject`). Para o provedor vai o JSON Schema equivalente, com `strict: true`, e um teste confere que os dois têm os mesmos campos.
- A IA só entra quando ajuda:
  - Na frase, quando o parser não achou o valor ou a descrição (`no_amount`, `ambiguous_amount`, `no_description`).
  - Data futura, parcelas e conta ambígua continuam com a mensagem do parser.
  - Pergunta comum ("quanto gastei com mercado esse mês?") é resolvida por `parseQuestion`, sem rede.

### Payload mínimo (regra 5)
- Vão só o prompt fixo e a frase, depois de `redactForAi`, que troca e-mail, CPF, CNPJ, telefone, cartão e sequências de 8 ou mais dígitos por `[oculto]`.
- O prompt não leva contas, categorias, valores do banco nem ids. A função `assistant` nem lê dados financeiros: o cálculo do app acontece no navegador, com o core e a RLS.
- Testes de payload no roteador, na função `assistant` e no bot. Eles conferem os campos do corpo (`model`, `messages`, `response_format`, `temperature`, `max_tokens`) e que nenhum nome de conta ou categoria, id, valor do banco, token ou e-mail das claims aparece.

### Roteador próprio (`supabase/functions/_shared/llm/`)
- **Um adaptador para todos** (`openaiCompatible.ts`): `POST {base}/chat/completions` com `response_format: json_schema` em modo `strict`, `temperature: 0`, `max_tokens` 1024 (o gpt-oss gasta parte em raciocínio) e tempo-limite por provedor. Nunca lança exceção.
- **Falha classificada:**

  | Falha | O que o roteador faz |
  |---|---|
  | 429 | Pausa o provedor pelo `retry-after` (sem o header, 60 s; no máximo 10 min) |
  | 5xx, timeout ou rede | Conta a falha; com 3 seguidas, pausa por 2 min |
  | 401 ou 403 (chave) | Pausa por 10 min, e o log manda conferir a chave |
  | 400, 404 ou 422 (modelo ou formato) | Pausa por 10 min, e o log manda conferir o modelo |
  | JSON inválido ou fora do Zod | Tenta o próximo |

- **Cadeia ordenada:** `LLM_CHAIN=groq,bedrock`, com até 4 provedores. Há prazo total por pedido: 12 s no bot, 15 s no app.
- **Estado do disjuntor:** fica na memória da instância da função. Some quando ela esfria, o que basta para não martelar um provedor fora do ar.
- **Configuração só por variável de ambiente:** `LLM_<NOME>_BASE_URL`, `_API_KEY`, `_MODEL` e `_TIMEOUT_MS`.
  - Há presets para `groq`, `bedrock` (com `LLM_BEDROCK_REGION`), `openrouter`, `cerebras` e `ollama`. Qualquer outro nome precisa de URL própria.
  - A URL tem de ser https, ou http só em endereço local, sem usuário, senha nem query, porque a chave vai no cabeçalho.
- **Log:** só provedor, tipo da falha, status e latência. Nunca o texto nem a chave.
- **Nenhuma dependência nova:** fetch e Zod. A Vercel AI SDK foi descartada: dependência pesada, e o fallback continuaria escrito à mão.

### Opt-in por pessoa e limite diário
- A IA começa **desligada**. Em Ajustes › IA, ligar e desligar gravam uma linha em `consents` (`kind = 'ai_processing'`) com a versão da política, e vale a mais recente.
- `ai_allowed()` (app, com o JWT `aal2`) e `bot_ai_allowed(user)` (só o `service_role`) conferem o consentimento e depois contam a chamada: 40 por dia de Belém, que volta à meia-noite local (regra 2). Quem está desligado não gasta cota.
- Sem cadeia configurada, as funções nem consultam o banco e seguem só com o parser.

### Onde aparece
- **App:** caixa "Lance ou pergunte" no topo do Início.
  - A frase vira uma prévia, que só é gravada no toque em Lançar. Lançamento lido pela IA leva o aviso "Li com a ajuda da IA".
  - A pergunta mostra a resposta numa região `aria-live`.
- **Bot:** texto que termina com "?" ou começa com palavra de pergunta (quanto, qual, saldo...) vai para as perguntas. O resto segue como lançamento.
  - O cartão de um lançamento lido pela IA diz "Li com a ajuda da IA".
  - IA desligada ou sem cota: a mensagem do parser diz onde ligar ou que volta amanhã.

## Consequências
- A IA continua opcional. Sem chave, ou com a pessoa desligada, tudo funciona pelo parser, como antes.
- Trocar de provedor, ou pôr um gateway próprio na frente, é só mudar variáveis. Nenhum código muda.
- A reserva no Bedrock usa a mesma família de modelo, então a qualidade da resposta não muda quando a Groq cai.
- Limites conhecidos:
  - O disjuntor não é compartilhado entre instâncias da função.
  - O limite de 40 por dia é por pessoa, não pela cota real do provedor.
  - O texto mascarado ainda pode levar nomes de pessoas digitados (a política avisa).
- A versão da política sobe na fatia 9, antes do primeiro deploy (decisão da 6a).

Fontes: limites e Structured Outputs da Groq (console.groq.com/docs/rate-limits e /structured-outputs), compatibilidade de APIs do Bedrock (docs.aws.amazon.com/bedrock/latest/userguide/models-api-compatibility.html e inference-chat-completions.html), OmniRoute (github.com/diegosouzapw/OmniRoute).
