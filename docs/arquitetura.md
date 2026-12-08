# Arquitetura

Como o app é montado, como o login funciona e por que um dado de uma pessoa não vaza para outra.
As decisões e o motivo de cada uma estão nos ADRs (`docs/adr/`). Aqui está o desenho que resulta delas.

## 1. Contêineres

```mermaid
flowchart LR
  subgraph Navegador
    PWA["PWA React<br/>(Vercel)"]
  end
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
  Rest --> DB
  Fn -- "chave de serviço<br/>(só no servidor)" --> DB
  Fn -- "API admin" --> Auth
  Auth -- "hook antes de criar usuário" --> DB
  PWA -. importa .-> Core
  Fn -. importa .-> Core
```

- **PWA** (`apps/web`): só mostra e coleta. Não decide nada de segurança: tudo o que ela checa, o servidor checa de novo.
- **PostgREST**: expõe só o schema `public`. Cada requisição roda como o papel `authenticated`, com o JWT da pessoa; quem filtra é a RLS do Postgres.
- **Edge Functions** (`supabase/functions`): só o que exige a chave de serviço ou a API admin do Auth. Hoje são duas: `mfa-recovery` (usar código de recuperação) e `account-delete` (excluir a conta).
- **Core** (`packages/core`): regras de negócio sem banco nem UI. A web e as funções importam o mesmo código.

### Camadas e dependências permitidas

```
apps/web  ──►  packages/core  ◄──  supabase/functions
   ╳ (web e funções nunca importam uma da outra)
```

Dentro da web, cada feature segue o mesmo corte:

| Pasta | Papel | Pode depender de |
|---|---|---|
| `features/*/domain` | Regras puras da tela (estado, schemas Zod, mensagens) | core |
| `features/*/data` | Porta (interface) + adaptador do Supabase | domain, lib |
| `features/*/session` | Estado React compartilhado (provider, hooks) | domain, data (só a porta) |
| `features/*/ui` | Telas e componentes | session, domain, components |
| `app/` | Raiz de composição: rotas, guard, injeção do adaptador | tudo |

A UI só conhece a **porta** `AuthGateway`. O adaptador real (`supabaseAuthGateway.ts`) é injetado em `main.tsx`. Nos testes entra o `FakeAuthGateway`, em memória. Assim os fluxos inteiros da interface rodam em milissegundos, sem rede.

Erros esperados (senha errada, código inválido, limite de tentativas) voltam como valor (`Result<T>`), não como exceção. Cada código vira um texto em pt-BR em um só lugar (`domain/errors.ts`).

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

O teste `00_estrutura.test.sql` varre o catálogo: **uma tabela nova em `public` sem RLS ou sem a política `aal2` quebra o CI**.

## 3. Máquina de estados da autenticação

A função pura `deriveAuthStep` (`apps/web/src/features/auth/domain/authStep.ts`) olha o retrato da sessão e diz em que passo a pessoa está. O guard `StepGate` leva a pessoa para a rota do passo. Rotas protegidas só abrem em `ready`.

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

### Excluir a conta

`account-delete` exige `aal2` **e** um TOTP feito há no máximo 10 minutos (lido do `amr` do JWT). Se passou disso, a tela pede o código de novo. A pessoa também digita o próprio e-mail. A função chama `auth.admin.deleteUser`, e o `on delete cascade` apaga todos os dados.

Antes, a pessoa pode baixar tudo em JSON (`export_my_data()`, que roda com as permissões dela, então a RLS vale).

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
  ACCOUNTS ||--o{ TRANSACTIONS : "(id, user_id)"
  CATEGORIES ||--o{ TRANSACTIONS : "(id, user_id)"
  CATEGORIES ||--o{ BUDGETS : "(id, user_id)"
  CATEGORIES ||--o{ CATEGORIES : "pai (id, user_id)"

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
  }
  BUDGETS {
    date month "sempre dia 1"
    bigint planned_cents
  }
  ALERT_RULES {
    text kind "builtin, custom"
    text cadence
    jsonb filter "formato validado no core"
  }
```

Padrão de toda tabela em `public`:
- `user_id uuid not null default auth.uid()`, com FK para `auth.users` e `on delete cascade`;
- `unique (id, user_id)` para servir de alvo das FKs compostas;
- RLS ligada, política por operação e a restrictive `aal2`;
- grant explícito das colunas que a pessoa pode gravar;
- índice que começa por `user_id`, porque toda consulta passa pelo filtro da RLS (em `accounts` e `alert_rules` ele é parcial, o que basta para o volume de uma pessoa).

Dinheiro é `bigint` em centavos (regra 1 do AGENTS.md). Datas de lançamento são `date` no fuso de Belém (regra 2).

## 6. Modelo de ameaças (STRIDE resumido)

| Ameaça | Exemplo | Mitigação |
|---|---|---|
| **S**poofing | Senha vazada de outro site | TOTP obrigatório; sem ele, o banco não devolve nada |
| **S**poofing | Cadastro de estranho na instância pessoal | Modo `allowlist` no hook, conferido no servidor |
| **T**ampering | Gravar `user_id` de outra pessoa | `default auth.uid()`, sem grant na coluna, `with check` na política |
| **T**ampering | Lançamento apontando para a conta de outra pessoa | FK composta `(account_id, user_id)` |
| **R**epudiation | "Não fui eu que troquei o 2FA" | `security_events` só de inclusão + e-mails de aviso do Auth |
| **I**nformation disclosure | Descobrir se um e-mail tem conta ou está convidado | Respostas iguais no login, cadastro e "esqueci a senha"; recusa do hook mostra a mesma tela do sucesso |
| **I**nformation disclosure | Listar tabelas pela API anônima | Sem grant para `anon`; o OpenAPI sai vazio (teste de integração) |
| **I**nformation disclosure | Ler código de recuperação ou código do Telegram | Só hash, sem grant na coluna ou na tabela |
| **D**enial of service | Força bruta no código de recuperação | Rate limit 5/hora no banco + limites do Auth (risco aceito: quem tem a senha atrasa a recuperação do dono em até 1 h, ADR 0011) |
| **S**poofing | Senha vazada + troca de IP para testar TOTP | Limites do Auth por IP; sem trava por conta no plano Free (risco aceito, ADR 0011) |
| **E**levation of privilege | Sessão aal1 roubada antes do TOTP | Política restrictive `aal2` |
| **E**levation of privilege | Função `security definer` sequestrada | `search_path = ''` e `EXECUTE` revogado por padrão |
| Sessão esquecida aberta | PC compartilhado | Logout após 30 min parado (no cliente; o limite no servidor é do plano Pro) e "sair de todos os aparelhos" |
| XSS lendo o token | Script injetado | Nada de `dangerouslySetInnerHTML` (o QR do TOTP vira `<img>`); CSP e cabeçalhos na fatia 3 |

## 7. Testes

| Camada | Ferramenta | O que prova | Comando |
|---|---|---|---|
| Core | Vitest | Dinheiro, datas, senha, códigos, filtro de alerta | `pnpm test` |
| Telas | Vitest + Testing Library (jsdom) + `FakeAuthGateway` | Cada fluxo de login de ponta a ponta na interface, acessibilidade dos formulários | `pnpm test` |
| Edge Functions | `deno test`, com dependências injetadas | Regras das funções sem rede | `pnpm test` |
| Banco | pgTAP | RLS em toda tabela, `aal2`, isolamento entre pessoas, FKs compostas, grants, append-only, hook de cadastro | `pnpm test:db` |
| Integração | Vitest contra o Supabase local | Cadastro com e-mail real (Mailpit), TOTP gerado no teste, recuperação, exclusão, superfície da API anônima | `pnpm test:integration` |

O CI roda tudo: o job `verificar` (lint, tipos, testes rápidos, build) e o job `banco` (Supabase em Docker, lint do banco, pgTAP, tipos gerados em dia e integração).

## 8. Notas de operação

- **Bundle:** a carga inicial fica perto de 210 KB gzip, um pouco acima da meta de 200 KB. React, supabase-js e o resto ficam em chunks separados, e home, configurações e privacidade carregam sob demanda. Revisar na fatia 3, com o service worker.
- **Plano Free:** o limite de duração e de inatividade da sessão no servidor é do plano Pro. Por isso o logout por inatividade é no cliente, e o refresh token rotaciona.
- **Instância própria:** o passo a passo está em `docs/instancia-propria.md` (modo de cadastro, hook no painel, templates de e-mail e `ALLOWED_ORIGINS`).
