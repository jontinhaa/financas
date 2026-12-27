# Arquitetura

Como o app é montado, como o login funciona e por que um dado de uma pessoa não vaza para outra.
As decisões e o motivo de cada uma estão nos ADRs (`docs/adr/`). Aqui está o desenho que resulta delas.

## 1. Contêineres

```mermaid
flowchart LR
  subgraph Navegador
    PWA["PWA React<br/>(Vercel)"]
  end
  Claude["Claude<br/>(nuvem da Anthropic)"]
  subgraph Supabase
    Auth["Auth<br/>(senha, TOTP, e-mail)"]
    Rest["PostgREST<br/>(/rest/v1)"]
    Fn["Edge Functions<br/>(Deno)"]
    DB[("Postgres<br/>+ RLS")]
  end
  Core["@financas/core<br/>(regras puras)"]

  PWA -- "HTTPS + JWT" --> Auth
  PWA -- "HTTPS + JWT" --> Rest
  PWA -- "HTTPS + JWT" --> Fn
  Claude -- "OAuth (cliente confidencial)" --> Auth
  Claude -- "HTTPS + token OAuth" --> Fn
  Rest --> DB
  Fn -- "chave de serviço<br/>(só no servidor)" --> DB
  Fn -- "API admin" --> Auth
  Auth -- "hook antes de criar usuário" --> DB
  PWA -. importa .-> Core
  Fn -. importa .-> Core
```

- **PWA** (`apps/web`): só mostra e coleta. Não decide nada de segurança: tudo o que ela checa, o servidor checa de novo.
- **PostgREST**: expõe só o schema `public`. Cada requisição roda como o papel `authenticated`, com o JWT da pessoa; quem filtra é a RLS do Postgres.
- **Edge Functions** (`supabase/functions`): o que exige a chave de serviço, a API admin do Auth ou uma chamada de fora (Telegram, provedor de IA, Claude). Hoje são sete:
  - `mfa-recovery`: usar código de recuperação;
  - `account-delete`: excluir a conta;
  - `monitors`: rodada dos vigias, chamada pelo pg_cron a cada 15 minutos com um segredo do Vault, sem pessoa logada (ADR 0017);
  - `telegram`: webhook do bot, chamado pelo Telegram com o header `X-Telegram-Bot-Api-Secret-Token`; a pessoa vem do chat vinculado (ADR 0018);
  - `assistant`: reserva do parser e tradução de perguntas pela IA, com o JWT da pessoa (ADR 0019);
  - `mcp`: o Fin4n como conector do Claude (ADR 0030) e do Muse, da Meta (ADR 0031). Recebe o token OAuth do Claude e lê e grava com ele, sem a chave de serviço: a RLS e o portão do banco decidem.
- **Core** (`packages/core`): regras de negócio sem banco nem UI. A web e as funções importam o mesmo código.
- **Service worker**: guarda só a casca do app (HTML, JS, CSS, ícones e fonte). Nenhuma chamada ao Supabase passa por cache (ADR 0013).

### Camadas e dependências permitidas

```
apps/web     ──►  packages/app-data  ──►  packages/core  ◄──  supabase/functions
apps/mobile  ──►  packages/app-data
   ╳ (site, app e funções nunca importam um do outro)
```

O que o site e o app Android dividem fica em `packages/app-data`, um diretório por assunto e sem nada de DOM (ADR 0038). As telas ficam em cada app:

| Pasta | Papel | Pode depender de |
|---|---|---|
| `packages/app-data/src/*/domain` | Regras puras da tela (estado, schemas Zod, mensagens) | core |
| `packages/app-data/src/*/data` | Porta (interface) + adaptador do Supabase | domain, lib |
| `packages/app-data/src/*/session` | Estado React compartilhado (provider, hooks) | domain, data (só a porta) |
| `apps/web/src/features/*/ui` e `apps/mobile/src/features/*` | Telas e componentes | session, domain, componentes do próprio app |
| `app/` de cada um | Raiz de composição: rotas, guard, injeção do adaptador | tudo |

No app, a guarda das rotas é a mesma máquina de estados do login (`authStep`): cada passo abre só as telas dele, em `apps/mobile/src/app/_layout.tsx`. A sessão fica cifrada no aparelho e a tela bloqueia por digital (ADR 0040).

Hoje são as features `auth` (login e 2FA), `ledger` (contas, categorias, lançamentos, regras e tags), `import` (importar extrato), `review` (fila de revisão), `card` (fatura), `dashboard` (painel do mês, orçamento e reembolsos), `home` e `settings`. Importação, revisão, cartão e painel usam a mesma porta do ledger.

A UI só conhece as **portas** `AuthGateway` e `LedgerGateway`. Os adaptadores reais (`supabaseAuthGateway.ts` e `supabaseLedgerGateway.ts`) são injetados em `main.tsx`, sobre um único cliente do Supabase. Nos testes entram o `FakeAuthGateway` e o `FakeLedgerGateway`, em memória, com as mesmas regras do banco (nome único, árvore de categorias, conta com lançamento não sai). Assim os fluxos inteiros da interface rodam em milissegundos, sem rede.

Contas, categorias e tags ficam num provider (`LedgerDataProvider`) carregado uma vez por sessão logada. Saldos, resumos do mês e o painel (ritmo, orçamento, previsão, comparativo, reembolsos) são calculados no core (`balancesByAccount`, `summarize`, `packages/core/src/dashboard/`), nunca no banco nem na tela (ADR 0016).

Erros esperados (senha errada, código inválido, limite de tentativas, nome repetido) voltam como valor (`Result<T>`, `LedgerResult<T>`), não como exceção. Cada código vira um texto em pt-BR em um só lugar (`domain/errors.ts` de cada feature). No ledger, `mapLedgerError` traduz o erro do Postgres (23505, 23503, 23514, `PGRST116`, `42501`, `PT429`) e erro sem código vira `network`.

O formulário valida com Zod; o adaptador não revalida, porque o banco confere de novo com `check`, FK composta e RLS. Listagens que somam valores leem em páginas de 1000 linhas (`fetchAllPages`), o teto do PostgREST.

## 2. Defesa em camadas

O cliente nunca é confiável. Cada camada abaixo funciona sozinha, mesmo que a de cima falhe.

| # | Camada | O que barra | Onde está |
|---|---|---|---|
| 1 | Auth: e-mail confirmado, senha forte (12+, minúscula, maiúscula e dígito) e TOTP obrigatório | Conta falsa, senha fraca, senha vazada | `supabase/config.jsonc` |
| 2 | Hook *before user created* | Cadastro fora da lista de convidados (modos `open`, `allowlist`, `closed`) | `private.before_user_created` |
| 3 | Política RLS **restrictive** `aal2` em toda tabela | Sessão sem o 2FA não lê nem grava nada, nem os próprios dados | migrations (laço `DO`) |
| 4 | Políticas por operação `user_id = auth.uid()` | Ler ou mudar dado de outra pessoa | migrations |
| 5 | FKs compostas `(id, user_id)` | Ligar um lançamento à conta ou categoria de outra pessoa, mesmo com bug na política | `transactions`, `categories`, `budgets` |
| 6 | GRANTs por coluna, só para `authenticated` | `anon` não vê tabela nenhuma (nem no OpenAPI); colunas como `user_id`, `kind` e `code_hash` não são graváveis | migrations |
| 7 | Schema `private` fora da API | Rate limit, lista de convidados e funções internas ficam inacessíveis pela API | `api.schemas = ["public"]` |
| 8 | `EXECUTE` revogado de `PUBLIC` por padrão | Função nova nasce fechada; cada uma recebe grant explícito | migration de fundação |
| 9 | `security definer` com `search_path = ''` | Sequestro de função por objeto com o mesmo nome | todas as funções |
| 10 | Tabelas só de inclusão | Apagar rastro: `consents` e `security_events` não têm UPDATE nem DELETE | grants |
| 11 | Rate limit próprio (janela fixa, erro `PT429` → HTTP 429) | Força bruta em código de recuperação, geração de códigos e código do Telegram | `private.rate_limit_hit` |
| 12 | Sem GraphQL | Introspecção do schema | `api.schemas` |
| 13 | Trigger da árvore de categorias | Neta, mistura de gasto com receita, mãe que vira filha | `private.check_category_tree` |
| 14 | CSP e cabeçalhos | Script de fora, iframe, envio de formulário para outro site | `apps/web/vercel.json` |
| 15 | Portão do conector (`private.mcp_gate`); `client_id` recusado no `require_aal2`, nas outras políticas `aal2` e nas funções fora a `mcp` | Token OAuth do Claude sem concessão ativa, fora das 6 tabelas do MCP, apagando lançamento direto ou chamando RPC e função do app | migration `mcp_remoto`, `_shared/auth.ts` (ADR 0030) |

O teste `00_estrutura.test.sql` varre o catálogo: **uma tabela nova em `public` sem RLS ou sem a política `aal2` quebra o CI**. Só as 6 tabelas do MCP aceitam o portão no lugar do `aal2` puro.

## 3. Máquina de estados da autenticação

A função pura `deriveAuthStep` (`packages/app-data/src/auth/domain/authStep.ts`) olha o retrato da sessão e diz em que passo a pessoa está. O guard `StepGate` leva a pessoa para a rota do passo. Rotas protegidas só abrem em `ready`.

```mermaid
stateDiagram-v2
  [*] --> signed_out
  signed_out --> enroll_mfa: login (aal1), sem fator
  signed_out --> challenge_mfa: login (aal1), com fator
  challenge_mfa --> ready: código TOTP (aal2)
  challenge_mfa --> enroll_mfa: código de recuperação<br/>(o fator é removido)
  enroll_mfa --> save_recovery_codes: QR + primeiro código (aal2)
  save_recovery_codes --> accept_policy: "guardei os códigos"<br/>(primeiro acesso ou política nova)
  save_recovery_codes --> ready
  accept_policy --> ready
  challenge_mfa --> reset_password: veio do link de "esqueci a senha"
  reset_password --> ready
  ready --> signed_out: sair, 30 min parado<br/>ou conta excluída
  ready --> error: servidor sem resposta
  error --> ready: tentar de novo
```

A ordem das regras em `deriveAuthStep` é a prioridade: primeiro o 2FA, depois a troca de senha, depois os códigos, depois a política. Os testes cobrem cada transição.

E-mail não confirmado não chega a ter sessão: o login responde "confirme seu e-mail" e a pessoa fica em `signed_out`.
Falha de rede com sessão válida vai para `error` (tentar de novo ou sair), nunca para `signed_out`: assim os códigos recém-gerados não somem da tela.

## 4. Fluxos

### Cadastro

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant W as PWA
  participant A as Auth
  participant H as Hook (Postgres)
  participant M as E-mail
  P->>W: e-mail, senha, aceite da política
  W->>A: signUp (versão da política no metadata)
  A->>H: before_user_created
  H-->>A: {} ou erro 403 (fora da lista)
  A->>M: link /auth/confirm?token_hash=...
  A-->>W: e-mail novo ou já usado: mesma resposta<br/>fora da lista: 403 (a tela mostra o mesmo passo)
  P->>W: abre o link
  W->>A: verifyOtp(token_hash)
  A-->>W: sessão aal1
  Note over W: trigger já criou perfil, categorias<br/>e regras de alerta padrão
  W->>P: cadastrar o 2FA
```

O link usa `token_hash` e só vira sessão quando a página chama `verifyOtp`. Assim, a pré-visualização de links do provedor de e-mail não consome o link.
O aceite da política é gravado em `consents` no primeiro acesso com 2FA, na tela "Política de privacidade", com a hora do clique. Antes disso a RLS não deixa gravar.

### Login com 2FA

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant W as PWA
  participant A as Auth
  participant D as Postgres
  P->>W: e-mail e senha
  W->>A: signInWithPassword
  A-->>W: sessão aal1
  W->>D: select ... (aal1)
  D-->>W: 0 linhas (política restrictive aal2)
  P->>W: código do autenticador
  W->>A: challengeAndVerify
  A-->>W: sessão aal2
  W->>D: select ...
  D-->>W: só as linhas da pessoa
```

### Esqueci a senha

O Supabase exige `aal2` para trocar a senha de quem tem 2FA. Então o link de recuperação abre uma sessão `aal1`, a pessoa passa pelo desafio TOTP e só depois define a senha nova. Quem perdeu o celular usa um código de recuperação no desafio.
A resposta de "esqueci a senha" é a mesma para e-mail cadastrado ou não.

### Recuperar o 2FA com código

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant W as PWA
  participant F as mfa-recovery
  participant D as Postgres
  participant A as Auth (admin)
  P->>W: código XXXX-XXXX-XXXX (sessão aal1)
  W->>F: POST {code} + JWT
  F->>F: valida JWT (getClaims) e normaliza o código
  F->>D: consume_recovery_code(user, code)
  Note over D: rate limit 5/h, compara bcrypt,<br/>marca como usado, registra evento
  F->>A: remove os fatores TOTP
  Note over F,D: se falhar, release_recovery_code<br/>devolve o código
  F->>D: discard_recovery_codes (resto do lote)
  F->>A: encerra as outras sessões
  F-->>W: 200
  W->>W: renova a sessão (aal1, sem fator)
  W->>P: cadastrar o 2FA de novo e guardar um lote novo
```

Cada código vale uma vez. Os 10 códigos são gerados no banco, mostrados uma única vez e guardados só como hash bcrypt numa tabela sem grant nenhum para a API. Um lote recém-gerado só vale depois que a pessoa confirma que guardou; se ela recarregar a página antes, o app gera outro.
A remoção do fator pela API admin não dispara o e-mail "2FA removido" do Auth. O aviso que chega é o "2FA ativado", quando a pessoa (ou um invasor) cadastra o fator novo.

### Importar extrato

O arquivo é lido no aparelho; o servidor recebe só as linhas (ADR 0014).

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant W as App (navegador)
  participant C as core
  participant DB as Postgres (RPC, RLS, aal2)
  P->>W: escolhe a conta e o arquivo OFX/CSV
  W->>C: prepareImport(bytes)
  C-->>W: formato, linhas, linhas puladas, período, totais
  W->>DB: listRules()
  W->>C: suggestCategory + importHashes (com ordinal)
  W-->>P: prévia
  P->>W: Importar
  W->>DB: import_transactions(conta, formato, linhas)
  Note over DB: insere com on conflict do nothing,<br/>cria imports só se entrou algo
  DB-->>W: novos e já existentes
  P->>W: Revisar: escolhe a categoria e confirma
  W->>DB: confirm_review(id, categoria, ruleKeyOf(descrição))
  Note over DB: confirma o pendente e aprende a regra
```

Na revisão, o core também aponta possíveis duplicados de lançamentos feitos à mão (mesma conta e valor, até 3 dias). "É o mesmo" fica com o importado (`merge_manual_duplicate`). Se o manual era perna de transferência ou parcela, o importado herda o vínculo (ADR 0015).
A fatura do cartão entra só em OFX: o core diz se o arquivo é extrato de banco ou fatura, e a tela só deixa importar fatura em conta cartão. Entrada no cartão sem par manual pode virar pagamento na revisão ("É pagamento da fatura", `mark_card_payment`).

### Lançar pelo Telegram

O bot não tem sessão de usuário: a pessoa vem do chat vinculado, e cada função do banco recebe o `user_id` e filtra por ele (ADR 0018).

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant T as Telegram
  participant F as telegram (Edge Function)
  participant C as core
  participant DB as Postgres (service_role)
  P->>T: almoço 32 inter
  T->>F: update + X-Telegram-Bot-Api-Secret-Token
  F->>F: confere o segredo e valida o update (Zod)
  F->>DB: telegram_user_for_chat(chat_id)
  F->>DB: telegram_claim_update(update_id)
  Note over DB: reenviado? não age de novo
  F->>DB: bot_context(user)
  F->>C: parseEntryPhrase(frase, contas, categorias, regras)
  C-->>F: -3200, Inter, Alimentação, hoje
  F->>DB: bot_create_entry(user, ...)
  Note over DB: entra pendente (source telegram)
  F->>T: cartão com Confirmar / Editar categoria / Desfazer
  P->>T: toca em Confirmar
  T->>F: callback_query (só ids opacos)
  F->>DB: bot_confirm_entry(user, id, categoria, regra)
  F->>T: edita a mesma mensagem: Confirmado
```

O vínculo usa um link de uso único gerado no app (`t.me/<bot>?start=<token de 128 bits>`, 10 minutos). Chat sem vínculo só consegue vincular; o resto fica sem resposta. `/saldo` e `/mes` são calculados no core (`balancesByAccount`, `monthSummary`), como no app.

### Perguntar e lançar com a IA

A IA é reserva e tradutora (ADR 0019): o core tenta primeiro, e o modelo só converte texto em campos que o core valida e calcula. Ela começa desligada; cada pessoa liga em Ajustes › IA (consentimento `ai_processing`).

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant W as App ou bot
  participant C as core
  participant A as assistant / telegram (Edge Function)
  participant DB as Postgres
  participant L as Groq → Bedrock → ...
  P->>W: paguei trinta e dois no almoço ontem
  W->>C: classifyText → parseEntryPhrase
  C-->>W: no_amount
  W->>A: {task: entry, text}
  A->>DB: ai_allowed() (consentimento + 40 por dia)
  A->>A: redactForAi(text)
  A->>L: prompt fixo + frase mascarada (json_schema strict)
  Note over A,L: 429 respeita retry-after, 3 falhas pausam, prazo total de 12 a 15 s
  L-->>A: {amountText: "trinta e dois", ...}
  A->>A: Zod da tarefa
  A-->>W: interpretação (texto, sem ids nem centavos)
  W->>C: resolveEntryParts (valor, data, conta pelo nome)
  W->>P: prévia com Lançar / cartão com Confirmar
```

Perguntas seguem o mesmo caminho com `parseQuestion` e a tarefa `question`. A resposta é calculada por `answerQuestion` com as funções do painel e escrita por `renderAnswer`: no app, no navegador com os dados da RLS; no bot, com o `monthSnapshot`. Nenhum dado do banco vai para o provedor.

### Claude: MCP local e conector

As mesmas 7 ferramentas (`apps/mcp/src/tools.ts`) rodam de dois jeitos. As contas vêm do core, e os dados, do PostgREST com o token da própria pessoa.

- **MCP local** (ADR 0029): processo no PC, iniciado pelo Claude Code por stdio. Entra uma vez com senha e TOTP (`pnpm mcp:entrar`) e guarda só a sessão, fora do repositório. O token é `aal2` comum.
- **Conector** (ADR 0030): a função `mcp`, chamada pela nuvem da Anthropic. O token OAuth sai `aal1` com `client_id`; o que abre os dados é a concessão em `private.mcp_grants`, conferida pelo portão.
- **Muse, da Meta** (ADR 0031): o mesmo conector, chamado pela nuvem da Meta. A tela de consentimento reconhece o app pelo domínio de volta (`agent.meta.ai`), e a função aceita a lista de clientes de `MCP_OAUTH_CLIENT_ID`.

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant C as Claude (nuvem)
  participant Au as Auth (OAuth 2.1)
  participant W as PWA /oauth/consent
  participant F as mcp (Edge Function)
  participant DB as Postgres (RLS + portão)
  C->>F: POST sem token
  F-->>C: 401 + resource_metadata
  C->>Au: authorize (client_id, PKCE S256)
  Au->>W: redireciona com authorization_id
  P->>W: login + 2FA (se preciso)
  W->>DB: mcp_grant (aal2 + TOTP de até 5 min)
  W->>Au: approveAuthorization
  Au-->>C: código → token (com client_secret)
  W->>F: POST /conectado (sessão do PWA)
  F->>P: aviso no Telegram
  C->>F: tools/call com o token OAuth
  F->>DB: mcp_call_gate (concessão + 60/min)
  F->>DB: leituras e escritas com o token (portão nas 6 tabelas)
  F-->>C: resposta da ferramenta
```

Cortar em Ajustes › Apps conectados grava `revoked_at` (o próximo pedido já não passa no portão) e depois esquece o consentimento no Auth. A exclusão, nos dois MCPs, só sai com o código de uso único da prévia (`mcp_preview_delete` → `mcp_confirm_delete`).

### Cartão de crédito

A fatura não é guardada: o core (`packages/core/src/card/`) calcula a partir das datas e da configuração do cartão (ADR 0015).

```mermaid
sequenceDiagram
  actor P as Pessoa
  participant W as App (navegador)
  participant C as core
  participant DB as Postgres (RPC, RLS, aal2)
  P->>W: compra de R$ 1.200 em 10× no cartão
  W->>C: installmentSchedule(data, total, 10, ciclo)
  C-->>W: 10 parcelas, cada uma no período da fatura certa
  W->>DB: create_installment_purchase(conta, descrição, parcelas)
  Note over DB: grava as 10 com o mesmo installment_group_id
  P->>W: abre a fatura
  W->>DB: lançamentos do cartão
  W->>C: cardStatements(lançamentos, ciclo, saldo inicial, hoje)
  C-->>W: total, pago, falta pagar e situação de cada fatura
  P->>W: Pagar fatura
  W->>DB: create_transfer(corrente, cartão, valor, data)
  Note over DB: duas pernas com o mesmo transfer_id;<br/>trigger adiado confere soma zero
```

Pagamentos (transferências que entram no cartão) quitam as faturas da mais antiga para a mais nova. Transferência fica fora de entradas e saídas do mês (`summarizeLedger`), mas move os saldos. Excluir uma perna exclui a outra.

### Excluir a conta

`account-delete` exige `aal2` **e** um TOTP feito há no máximo 10 minutos (lido do `amr` do JWT). Se passou disso, a tela pede o código de novo. A pessoa também digita o próprio e-mail. A função chama `auth.admin.deleteUser`, e o `on delete cascade` apaga todos os dados.

Antes, a pessoa pode baixar tudo em JSON (`export_my_data()`, que roda com as permissões dela, então a RLS vale). No app, dá para levar também só os lançamentos em planilha, feita no aparelho a partir do mesmo pacote (ADR 0054). Desde a fatia 4 (`format_version` 2), o export inclui importações, regras de categoria, tags e as tags de cada lançamento; na fatia 5 (`format_version` 3), a configuração do cartão, as transferências e as parcelas.

## 5. Modelo de dados

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : tem
  AUTH_USERS ||--o{ CONSENTS : aceita
  AUTH_USERS ||--o{ SECURITY_EVENTS : gera
  AUTH_USERS ||--o{ MFA_RECOVERY_CODES : guarda
  AUTH_USERS ||--o{ ACCOUNTS : possui
  AUTH_USERS ||--o{ CATEGORIES : possui
  AUTH_USERS ||--o{ ALERT_RULES : configura
  AUTH_USERS ||--o| TELEGRAM_LINKS : vincula
  ACCOUNTS ||--o{ TELEGRAM_LINKS : "última conta do bot"
  ACCOUNTS ||--o{ TRANSACTIONS : "(id, user_id)"
  CATEGORIES ||--o{ TRANSACTIONS : "(id, user_id)"
  CATEGORIES ||--o{ BUDGETS : "(id, user_id)"
  CATEGORIES ||--o{ CATEGORIES : "pai (id, user_id)"
  ACCOUNTS ||--o{ IMPORTS : "(id, user_id)"
  IMPORTS ||--o{ TRANSACTIONS : "(id, user_id), cascade"
  CATEGORIES ||--o{ CATEGORY_RULES : "(id, user_id)"
  TRANSACTIONS ||--o{ TRANSACTION_TAGS : "(id, user_id)"
  TAGS ||--o{ TRANSACTION_TAGS : "(id, user_id)"
  AUTH_USERS ||--o{ WISHES : guarda
  ACCOUNTS ||--o{ WISHES : "(id, user_id), set null"
  AUTH_USERS ||--o{ RECURRING_SERIES : decide
  TRANSACTIONS ||--o{ RECURRING_SERIES : "âncora (id, user_id), set null"
  AUTH_USERS ||--o{ GOALS : guarda
  GOALS ||--o{ GOAL_ALLOCATIONS : "(id, user_id), cascade"

  TRANSACTIONS {
    uuid id
    uuid user_id
    uuid account_id
    uuid category_id
    bigint amount_cents "nunca 0"
    date occurred_on "data local de Belém"
    text source "manual, import, telegram, app_chat"
    text status "pending_review, confirmed"
    text import_hash "único por pessoa"
    uuid import_id "importação de origem"
    uuid transfer_id "duas pernas, soma zero"
    uuid installment_group_id "parcelas da mesma compra"
    smallint installment_number "1 a installment_count"
    smallint installment_count "2 a 48"
  }
  IMPORTS {
    text format "ofx, csv_inter, csv_itau, csv"
    date first_date
    date last_date
    int rows_inserted
  }
  CATEGORY_RULES {
    text pattern "chave normalizada, única por pessoa"
    int hits
  }
  TAGS {
    text name "único por pessoa"
  }
  ACCOUNTS {
    text name "único entre as ativas"
    text kind "checking, savings, credit_card, cash, wallet"
    bigint opening_balance_cents "saldo inicial"
    smallint card_closing_day "só cartão"
    smallint card_due_day "só cartão"
    bigint card_limit_cents "opcional"
    timestamptz archived_at
  }
  CATEGORIES {
    text kind "expense, income"
    uuid parent_id "um nível, mesmo tipo"
  }
  BUDGETS {
    date month "sempre dia 1"
    bigint planned_cents
  }
  WISHES {
    text title "1 a 80, nunca vai à IA nem ao aviso"
    bigint amount_cents
    text status "waiting, still_want, gave_up, bought"
    date remind_on "Belém, padrão hoje + 7"
    date decided_on "trigger, base do placar"
  }
  RECURRING_SERIES {
    text series_key "sha-256 da pessoa + chave, nunca o texto"
    text cadence "monthly, yearly"
    text status "confirmed, ignored"
    date anchor_on "só na anual confirmada"
    bigint amount_cents "só na anual confirmada"
  }
  GOALS {
    text name "1 a 40"
    timestamptz archived_at
  }
  GOAL_ALLOCATIONS {
    date month "dia 1, uma por mês"
    bigint amount_cents "só anota, não move dinheiro"
  }
  PROFILES {
    text pix_key "normalizada no core, troca vai ao security_events"
    text pix_name "até 25, sem acento"
    text pix_city "até 15, sem acento"
  }
  ALERT_RULES {
    text kind "builtin, custom"
    text cadence
    jsonb filter "formato validado no core; custom = foco do mês, um por mês"
  }
```

Padrão de toda tabela em `public`:
- `user_id uuid not null default auth.uid()`, com FK para `auth.users` e `on delete cascade`;
- `unique (id, user_id)` para servir de alvo das FKs compostas;
- RLS ligada, política por operação e a restrictive `aal2`;
- grant explícito das colunas que a pessoa pode gravar;
- índice que começa por `user_id`, porque toda consulta passa pelo filtro da RLS (em `accounts` e `alert_rules` ele é parcial, o que basta para o volume de uma pessoa).

Dinheiro é `bigint` em centavos (regra 1 do AGENTS.md). Datas de lançamento são `date` no fuso de Belém (regra 2).
O valor do lançamento tem sinal: gasto negativo, receita positiva. Saldo da conta = `opening_balance_cents` + soma dos lançamentos.
A árvore de categorias tem um nível só, e a filha tem o mesmo tipo da mãe. O trigger `private.check_category_tree` (security invoker) recusa o resto com `check_violation`. Conta com lançamentos não é excluída (FK), só arquivada.
Conta cartão exige dia de fechamento e de vencimento (diferentes); as outras não têm nenhum dos três campos de cartão. Transferência não tem categoria nem parcela e nasce confirmada.

## 6. Modelo de ameaças (STRIDE resumido)

| Ameaça | Exemplo | Mitigação |
|---|---|---|
| **S**poofing | Senha vazada de outro site | TOTP obrigatório; sem ele, o banco não devolve nada |
| **S**poofing | Cadastro de estranho na instância pessoal | Modo `allowlist` no hook, conferido no servidor |
| **T**ampering | Gravar `user_id` de outra pessoa | `default auth.uid()`, sem grant na coluna, `with check` na política |
| **T**ampering | Lançamento apontando para a conta de outra pessoa | FK composta `(account_id, user_id)` |
| **R**epudiation | "Não fui eu que troquei o 2FA" | `security_events` só de inclusão + e-mails de aviso do Auth |
| **I**nformation disclosure | Descobrir se um e-mail tem conta ou está convidado | Respostas iguais no login, cadastro e "esqueci a senha"; recusa do hook mostra a mesma tela do sucesso |
| **I**nformation disclosure | Listar tabelas pela API anônima | Sem grant para `anon`; o OpenAPI só mostra o `keepalive`, que não lê dados (ADR 0020; teste de integração) |
| **I**nformation disclosure | Ler código de recuperação ou código do Telegram | Só hash, sem grant na coluna ou na tabela |
| **D**enial of service | Força bruta no código de recuperação | Rate limit 5/hora no banco + limites do Auth (risco aceito: quem tem a senha atrasa a recuperação do dono em até 1 h, ADR 0011) |
| **S**poofing | Senha vazada + troca de IP para testar TOTP | Limites do Auth por IP; sem trava por conta no plano Free (risco aceito, ADR 0011) |
| **E**levation of privilege | Sessão aal1 roubada antes do TOTP | Política restrictive `aal2` |
| **E**levation of privilege | Função `security definer` sequestrada | `search_path = ''` e `EXECUTE` revogado por padrão |
| Sessão esquecida aberta | PC compartilhado | Logout após 30 min parado (no cliente; o limite no servidor é do plano Pro) e "sair de todos os aparelhos" |
| XSS lendo o token | Script injetado | Nada de `dangerouslySetInnerHTML` (o QR do TOTP vira `<img>`); CSP `script-src 'self'` sem inline, travada por teste (ADR 0013) |
| Dado financeiro no aparelho | Celular perdido ou compartilhado | Service worker sem cache da API; sair limpa o cache em tempo de execução e o token |
| Clickjacking | App dentro de um iframe de outro site | `frame-ancestors 'none'` e `X-Frame-Options: DENY` |
| **I**nformation disclosure | Extrato com agência e conta parado no servidor | O arquivo é lido no aparelho; só data, valor, descrição e hash sobem (ADR 0014) |
| **T**ampering | Importar na conta de outra pessoa ou duplicar ao reimportar | RPC `security invoker` (RLS e `aal2` valem), FK composta e hash único por pessoa |
| **S**poofing | Mensagem falsa no webhook do bot | Header `X-Telegram-Bot-Api-Secret-Token` comparado em tempo constante; sem segredo configurado, a função recusa tudo |
| **S**poofing | Estranho conversando com o bot | Só o chat vinculado por link de uso único (128 bits, 10 min) é atendido; o resto fica sem resposta |
| **T**ampering | Botão forjado (`callback_data` com id de outra pessoa) | Funções do bot filtram por `p_user_id` vindo do chat; Desfazer só apaga pendente do próprio bot |
| **T**ampering | Update reenviado lançando duas vezes | `update_id` reivindicado antes de agir (`private.telegram_updates`); botões idempotentes pelo estado |
| **S**poofing | App falso pedindo conexão em nome do Claude | Cliente OAuth confidencial registrado à mão, sem registro dinâmico; redirect exato do claude.ai; a tela mostra o domínio de volta e bloqueia o que não é do Claude |
| **E**levation of privilege | Token do Claude usado para mexer em 2FA, ajustes ou exportação | Token sai `aal1`; o portão abre só 6 tabelas (4 só leitura); `client_id` recusado em toda RPC, nas outras tabelas e nas funções do app; o Auth recusa trocar senha, e-mail e fator (teste de integração) |
| **E**levation of privilege | Quem tem só a senha aprova o Claude | `mcp_grant` exige `aal2` e TOTP de até 5 minutos; o token só sai com o segredo do cliente |
| **T**ampering | Texto no extrato manda o Claude apagar lançamentos, ou o token vaza | Exclusão só pela `mcp_confirm_delete`, com o código de uso único da prévia (5 min); `DELETE` direto exige sessão comum; a pessoa aprova as ferramentas de escrita no Claude |
| **I**nformation disclosure | Conta do Claude tomada | Lê as 6 tabelas e lança até alguém cortar; aviso no Telegram a cada conexão, corte na hora e `security_events` (risco aceito, ADR 0030) |
| **I**nformation disclosure | Conta do Telegram tomada | Vê saldos e o mês e lança pendentes, mas não apaga, não exporta e não mexe no login; desvincular nos Ajustes (risco aceito, ADR 0018) |

## 7. Testes

| Camada | Ferramenta | O que prova | Comando |
|---|---|---|---|
| Core | Vitest | Dinheiro, datas, meses, sinal e saldo, senha, códigos, filtro de alerta, OFX e CSV (fixtures inventadas), codificação, hash de importação, regras e duplicados, fatura e parcelas, painel do mês (fluxos, ritmo, teto, previsão, comparativo, reembolsos), vigias, parser de frase e resumo do mês do bot, perguntas (parser, cálculo, voz), mascaramento e contrato JSON Schema = Zod das tarefas da IA | `pnpm test` |
| Telas | Vitest + Testing Library (jsdom) + `FakeAuthGateway` e `FakeLedgerGateway` | Cada fluxo de login, contas, categorias, lançamentos, importação, revisão, regras, tags e a caixa "Lance ou pergunte" (com e sem IA) de ponta a ponta na interface, acessibilidade dos formulários, CSP do `vercel.json` | `pnpm test` |
| App Android | Jest + Testing Library (React Native) + os mesmos adaptadores falsos | Login com 2FA, bloqueio por digital, demonstração e todas as abas pela rota de verdade; guarda cifrada da sessão; recusa da chave secreta; geometria do gráfico. Vidro e desfoque só no emulador, com fotos (`apk.yml`) | `pnpm test` |
| Edge Functions | `deno test`, com dependências injetadas | Regras das funções sem rede, inclusive o bot inteiro (vínculo, frase, botões, fila, /saldo, /mes, perguntas e reserva da IA) com o Telegram e o banco falsos; roteador de IA (cadeia, disjuntor, `retry-after`, prazo) e payload mínimo enviado ao provedor; função `mcp` (401 com metadados do OAuth, token errado, limite, `Origin`, log) | `pnpm test` |
| Banco | pgTAP | RLS em toda tabela, `aal2`, isolamento entre pessoas, FKs compostas, grants, append-only, hook de cadastro, árvore de categorias, saldo inicial, importação idempotente e atômica, revisão, regras, "é o mesmo", tags, cartão e transferência, reembolsos e teto do orçamento, vigias, vínculo do Telegram e funções do bot por pessoa, consentimento e cota diária da IA, geladeira de desejos e funções do bot da geladeira, decisões das contas que voltam (só hash, âncora, retrato e exportação), chave Pix (tudo ou nada, só ASCII, registro da troca), metas, tetos em lote e foco do mês (um por mês, filtro conferido), portão e concessão do conector do Claude (corte na hora, `require_aal2` recusando `client_id`) e prévia de exclusão de uso único | `pnpm test:db` |
| Integração | Vitest contra o Supabase local | Cadastro com e-mail real (Mailpit), TOTP gerado no teste, recuperação, exclusão, superfície da API anônima, adaptador do ledger (erros traduzidos, paginação acima de 1000 linhas, isolamento), importação ponta a ponta (core + RPC), cartão e painel (teto, reembolso com erro adiado traduzido), vigias e bot do Telegram (link do app → webhook → lançamento pendente, sem duplicar), geladeira, o hash das contas que voltam casando entre o app e a função monitors, e o fechamento (chave Pix só da dona, meta e foco um por mês, aviso do foco pela rodada real sem repetir), o MCP local (login com TOTP, ferramentas, isolamento) e o conector do Claude (OAuth completo, aviso uma vez, corte na hora) | `pnpm test:integration` |

O CI roda tudo: o job `verificar` (lint, tipos, testes rápidos, build) e o job `banco` (Supabase em Docker, lint do banco, pgTAP, tipos gerados em dia e integração).

## 8. Notas de operação

- **Bundle:** a carga inicial fica perto de 197 KB gzip (meta de 200 KB). Toda tela carrega sob demanda; React, supabase-js, Zod e o resto ficam em pedaços separados, e o Zod só desce com os formulários (ADR 0013).
- **Versão nova:** o service worker não troca a versão sozinho. O app mostra "Saiu uma versão nova do app." e a pessoa escolhe a hora de atualizar.
- **Plano Free:** o limite de duração e de inatividade da sessão no servidor é do plano Pro. Por isso o logout por inatividade é no cliente, e o refresh token rotaciona.
- **Instância própria:** o passo a passo está em `docs/instancia-propria.md` (modo de cadastro, hook no painel, templates de e-mail e `ALLOWED_ORIGINS`).
