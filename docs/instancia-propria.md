# Rodar uma instância própria

Passo a passo para subir o app no seu próprio projeto Supabase (plano Free) com o login completo: cadastro controlado, e-mail confirmado e 2FA obrigatório.

O desenho e os motivos estão em `docs/arquitetura.md` e nos ADRs 0011, 0012 e 0013.

## 0. Com o Claude Code (opcional)

O repositório já vem preparado para agentes: o `AGENTS.md` traz as regras (dinheiro em centavos, RLS em toda tabela, nada de segredo no git, IA com o mínimo de dados) e o `CLAUDE.md` liga essas regras ao Claude Code. Ao abrir uma sessão na pasta, um gancho traz a versão nova do GitHub quando é seguro (ADR 0022).

O roteiro que o agente segue, etapa por etapa e com uma checagem no fim de cada uma, está no [`INSTALAR.md`](../INSTALAR.md). Para montar a sua instância com a ajuda dele, clone, abra o Claude Code na pasta e peça algo como:

```text
Leia o INSTALAR.md e me guie para subir a minha instância, uma etapa por vez.
Eu mesmo crio as contas e colo as chaves no .env e nos painéis; não leia nem escreva o .env.
Antes de qualquer coisa que mexa em produção (migração, deploy de função, segredo), me mostre o comando e espere o meu ok.
```

As contas (Supabase, Vercel, Groq, bot do Telegram) e as chaves são suas: o agente explica onde clicar e quais comandos rodar, mas quem cola segredo é você. O resto deste guia é o mesmo passo a passo que ele vai seguir.

## 1. Local primeiro

Precisa de Git, Node 24, Docker Desktop ligado e o pnpm via Corepack.

```bash
git clone <endereço deste repositório> financas
cd financas
corepack enable pnpm
pnpm install
pnpm supabase start        # banco, Auth, Edge Functions e Mailpit em Docker
pnpm supabase status       # copie API_URL e PUBLISHABLE_KEY
```

Crie o `.env` na raiz a partir do `.env.example`, com `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`. Depois:

```bash
pnpm dev                   # http://localhost:5173
```

No local o cadastro fica no modo `open` (o `seed.sql` muda isso). Os e-mails chegam no Mailpit: http://127.0.0.1:55424.
Usuários de demonstração: `ana@exemplo.test` e `bruno@exemplo.test`, senha `Demo-Financas-2026`. Eles ainda não têm 2FA: o app pede o cadastro do TOTP no primeiro login.

Para conferir tudo:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:db               # pgTAP: RLS, grants, hook
pnpm test:integration      # fluxo real contra o Supabase local
```

## 2. Projeto no Supabase

1. Crie o projeto e ligue o CLI a ele: `pnpm supabase link --project-ref <ref>`.
2. Aplique as migrations: `pnpm supabase db push`. **Não** rode o `seed.sql` em produção: ele cria usuários fictícios e abre o cadastro.
3. Escolha o modo de cadastro no SQL Editor do painel. O padrão já é `allowlist`; basta pôr o seu e-mail na lista:

   ```sql
   insert into private.signup_allowlist (email) values ('voce@exemplo.com');
   -- outros modos:
   -- update private.app_settings set signup_mode = 'closed';
   -- update private.app_settings set signup_mode = 'open';   -- só com captcha e SMTP próprio
   ```

4. No painel, em **Authentication**:
   - **Hooks → Before User Created**: tipo Postgres, função `private.before_user_created`.
   - **Sign In / Providers → Email**: confirmação de e-mail ligada e "Secure password change" ligado.
   - **Policies de senha**: mínimo 12, com minúsculas, maiúsculas e dígitos.
   - **Multi-Factor**: TOTP ligado (enroll e verify).
   - **URL Configuration**: Site URL = endereço do app; Redirect URLs com `https://<seu-app>/auth/confirm`.
   - **Emails → Templates**: cole os modelos de `supabase/templates/` (confirmação, recuperação, troca de e-mail e os avisos). Os links usam `{{ .SiteURL }}/auth/confirm?token_hash=...`; o link padrão do Supabase não funciona com este app.

   Em **Emails → Rate limits**, deixe o intervalo entre e-mails em 60 s (o `config.jsonc` usa 1 s só por causa dos testes locais).

   Dá para fazer tudo isso com `pnpm supabase config push`, mas revise antes o bloco `auth` do `config.jsonc`: ele tem URLs locais e o intervalo de 1 s.

5. Edge Functions:

   > **No PowerShell, troque `~` por `$HOME`** nos comandos abaixo. Ele não expande o `~`, e o CLI cria uma pasta chamada `~` dentro do repositório. No Git Bash, o `~` funciona.

   > **Cuidado com o `secrets set` na pasta do projeto.** Rodado ali, o CLI lê o `supabase/config.jsonc` e manda junto os segredos de desenvolvimento do bloco `edge_runtime.secrets`: token falso do bot, segredo público do webhook, `TELEGRAM_API_BASE` e IA apontando para `127.0.0.1`. Com isso, o bot e a IA quebram em produção, e o segredo do webhook fica igual ao do repositório. Por isso, todo `secrets set` deste guia usa `--workdir` numa pasta sem `supabase/` e `--remote` com o ref do projeto. Os comandos continuam saindo da raiz do repositório, por causa do `pnpm`.

   ```bash
   mkdir -p ~/supabase-segredos   # pasta vazia, só para isso
   pnpm supabase --workdir ~/supabase-segredos secrets set --remote=<ref-do-projeto> ALLOWED_ORIGINS=https://<seu-app>
   MONITORS_SECRET=$(openssl rand -hex 32)
   echo "$MONITORS_SECRET"   # copie: vai de novo no Vault, logo abaixo
   pnpm supabase --workdir ~/supabase-segredos secrets set --remote=<ref-do-projeto> MONITORS_SECRET="$MONITORS_SECRET"
   pnpm supabase functions deploy mfa-recovery account-delete monitors
   ```

   Confira com `pnpm supabase --workdir ~/supabase-segredos secrets list --remote=<ref-do-projeto>`. A lista mostra o nome e um hash de cada valor, nunca o valor. Ver os nomes não basta: os de dev usam os mesmos nomes da produção (`MONITORS_SECRET`, `TELEGRAM_*`, `LLM_CHAIN`, `ALLOWED_ORIGINS`). Este laço compara os hashes com os valores de dev do `config.jsonc` e avisa se algum deles foi para a produção:

   ```bash
   LISTA=$(pnpm supabase --workdir ~/supabase-segredos secrets list --remote=<ref-do-projeto>)
   for v in local-only-fake-token local-only-telegram-secret local-only-monitors-secret local \
            http://127.0.0.1:9 http://127.0.0.1:9/v1 local-only-fake-model \
            http://localhost:5173,http://127.0.0.1:5173; do
     h=$(printf '%s' "$v" | sha256sum | cut -d' ' -f1)
     case "$LISTA" in *"$h"*) echo "valor de dev em produção: $v" ;; esac
   done
   ```

   Sem saída, está tudo certo. Se você já rodou `secrets set` na pasta do projeto, ou se o laço avisar de algo, apague os nomes que só existem em dev:

   ```bash
   pnpm supabase --workdir ~/supabase-segredos secrets unset --remote=<ref-do-projeto> \
     TELEGRAM_API_BASE LLM_LOCAL_BASE_URL LLM_LOCAL_MODEL
   ```

   Depois, regrave com valores novos os nomes válidos que levaram valor de dev: `ALLOWED_ORIGINS`, `MONITORS_SECRET` (e o Vault, logo abaixo), `TELEGRAM_BOT_TOKEN` e `TELEGRAM_WEBHOOK_SECRET` (e o `setWebhook`, no item 6). Se ainda não ligou o bot, apague esses dois do Telegram com `secrets unset`. Faça o mesmo com o `LLM_CHAIN` (item 7) se ainda não ligou a IA.

   `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já existem nas funções hospedadas. A chave de serviço nunca vai para o app nem para variável `VITE_`.

   Os vigias (ADR 0017) rodam pelo pg_cron, que lê do Vault o endereço da função e o mesmo segredo. Rode no SQL Editor do Supabase, uma vez, com o valor que o `echo` mostrou:

   ```sql
   select vault.create_secret('https://<ref-do-projeto>.supabase.co/functions/v1/monitors', 'monitors_url');
   select vault.create_secret('<o mesmo MONITORS_SECRET>', 'monitors_secret');
   ```

   Depois, apague essa consulta do histórico do SQL Editor, para o segredo não ficar guardado lá. Nunca reaproveite o `local-only-monitors-secret` do `config.jsonc` e do `seed.sql`: ele é público, está no repositório.

   Sem esses dois, os vigias ficam parados, mas nada quebra. Para conferir, chame `select private.invoke_monitors();` e veja a resposta em `select status_code, content from net._http_response order by id desc limit 1;` (o esperado é 200 com `"failed":0`). Para trocar o segredo, rode `secrets set` com o valor novo e `vault.update_secret` com o mesmo valor.

6. Bot do Telegram (opcional, ADR 0018):

   1. No Telegram, fale com o @BotFather, mande `/newbot` e escolha o nome de usuário (termina em `bot`). Ele devolve o token do bot: trate como senha.
   2. Configure a função e publique:

      ```bash
      TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 32)
      read -rs TELEGRAM_BOT_TOKEN   # cole o token do BotFather e aperte Enter (não aparece na tela)
      pnpm supabase --workdir ~/supabase-segredos secrets set --remote=<ref-do-projeto> \
        TELEGRAM_BOT_TOKEN="$TELEGRAM_BOT_TOKEN" TELEGRAM_WEBHOOK_SECRET="$TELEGRAM_WEBHOOK_SECRET"
      pnpm supabase functions deploy telegram
      # A monitors usa o mesmo token para mandar os avisos dos vigias (fatia 7b).
      pnpm supabase functions deploy monitors
      ```

   3. Diga ao Telegram para onde mandar as mensagens, com o mesmo segredo. Rode **no mesmo terminal** do passo anterior: o token e o segredo só existem nas variáveis dele, e num terminal novo o `curl` sai sem os dois.

      ```bash
      curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
        -d url="https://<ref-do-projeto>.supabase.co/functions/v1/telegram" \
        -d secret_token="$TELEGRAM_WEBHOOK_SECRET" \
        -d allowed_updates='["message","callback_query"]' \
        -d drop_pending_updates=true
      ```

      Confira com `curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"`: a `url` certa e nenhum `last_error_message`. Como o token entrou pelo `read -s`, ele não fica no histórico; feche o terminal no fim para ele sair da memória.
   4. Na Vercel, ponha `VITE_TELEGRAM_BOT_USERNAME` com o nome do bot, sem `@`. Sem ela, Ajustes › Telegram diz que o bot não está configurado.
   5. No app, em Ajustes › Telegram, toque em "Vincular o Telegram", abra o link e toque em Iniciar.

   Quem pode usar o bot é quem vinculou pelo app. Qualquer outra conversa é ignorada sem resposta. Para trocar o segredo do webhook, rode `secrets set` (com `--workdir` e `--remote`, como acima) com o novo e o `setWebhook` de novo.

   No local, a função `telegram` sobe com um token falso e não fala com o Telegram (`supabase/config.jsonc`). Para testar no celular antes da produção, use um bot de teste:
   - sirva a função com um arquivo de ambiente fora do git (`pnpm supabase functions serve telegram --env-file <arquivo>`), com `TELEGRAM_BOT_TOKEN` do bot de teste e `TELEGRAM_API_BASE=https://api.telegram.org` (as funções só aceitam a API oficial ou um endereço local, porque o token vai na URL);
   - abra um túnel (`cloudflared tunnel --url http://127.0.0.1:55421`);
   - rode o `setWebhook` com a URL do túnel + `/functions/v1/telegram` e o segredo local `local-only-telegram-secret`.

   Nunca ponha um token de verdade no `config.jsonc`: ele vai para o git.

   A `mfa-recovery` importa a normalização do código de `packages/core`, fora de `supabase/functions`. A `monitors` e a `telegram` também importam o core (vigias, catálogo, parser de frase e resumo do mês). No primeiro deploy, confira que a função sobe e responde (um código errado deve dar 400 `invalid_code`). Se o bundle não levar o arquivo, copie a função para `supabase/functions/_shared/` com um teste que a compare com a do core.

7. IA (opcional, ADR 0019). Sem ela, o app e o bot funcionam só com o parser local. Com ela, entram quando o parser não entende a frase ou a pergunta, e só para quem ligou em Ajustes › IA.

   1. Crie as chaves:
      - **Groq** (principal): console.groq.com › API Keys.
      - **Amazon Bedrock** (reserva): no console da AWS, em Bedrock › API keys, gere uma chave de longo prazo na região escolhida e confirme o acesso ao modelo `openai.gpt-oss-20b-1:0`.
      
      Ponha um limite de gasto nas duas contas.
   2. Configure a cadeia e publique:

      ```bash
      read -rs LLM_GROQ_API_KEY      # cole a chave da Groq e aperte Enter
      read -rs LLM_BEDROCK_API_KEY   # cole a chave do Bedrock e aperte Enter
      pnpm supabase --workdir ~/supabase-segredos secrets set --remote=<ref-do-projeto> \
        LLM_CHAIN=groq,bedrock LLM_GROQ_API_KEY="$LLM_GROQ_API_KEY" \
        LLM_BEDROCK_API_KEY="$LLM_BEDROCK_API_KEY" LLM_BEDROCK_REGION=us-east-1
      pnpm supabase functions deploy assistant
      pnpm supabase functions deploy telegram
      ```

      No fim, feche o terminal, para as chaves saírem da memória. O modelo de cada uma pode ser trocado com `LLM_GROQ_MODEL` e `LLM_BEDROCK_MODEL`. Os nomes estão no `.env.example`.
   3. Para usar outro provedor no formato da OpenAI, dê um nome e diga a URL, a chave e o modelo. Exemplos:
      - um gateway seu (OmniRoute, LiteLLM): `LLM_CHAIN=meu,groq`, `LLM_MEU_BASE_URL=https://ia.seudominio.com/v1`, `LLM_MEU_API_KEY` e `LLM_MEU_MODEL`;
      - os presets prontos (`openrouter`, `cerebras`, `ollama`), que só precisam da chave e do modelo.

      A cadeia aceita até 4 provedores, na ordem. A URL tem de ser `https`; `http` só vale em endereço local. O modelo precisa aceitar `response_format` com `json_schema` em modo `strict`.
   4. Confira no app: ligue em Ajustes › IA e escreva na caixa do Início uma frase que o parser não entende (por exemplo, "paguei trinta e dois no almoço ontem"). Nos logs da função, cada falha aparece com o provedor, o tipo e o status, sem o texto.
   5. Áudio no Telegram (opcional, fatia 13). O bot transcreve áudios de voz de até 30 segundos com o Whisper da Groq, para quem ligar em Ajustes › IA › Áudio no Telegram. É um provedor só, sem reserva: o áudio vai inteiro e sem máscara, então ele só vai para o provedor que a política de privacidade cita.

      ```bash
      pnpm supabase --workdir ~/supabase-segredos secrets set --remote=<ref-do-projeto> STT_PROVIDER=groq
      pnpm supabase functions deploy telegram
      ```

      No preset `groq`, a chave é a mesma `LLM_GROQ_API_KEY` do passo 2. Para outra conta ou outro provedor compatível com `/audio/transcriptions`, use `STT_API_KEY`, `STT_BASE_URL` e `STT_MODEL`.
      - Na conta da Groq, em **Data Controls**, ligue a retenção zero (Zero Data Retention). Sem ela, a Groq pode guardar o que passa pela transcrição por até 30 dias, para investigar falhas ou abuso ([documentação](https://console.groq.com/docs/your-data), conferida em 2026-12-12).
      - Se trocar o provedor de transcrição, ajuste a política de privacidade (`apps/web/src/features/legal/PrivacyPolicyPage.tsx`) e suba a versão em `policy.ts`: a política cita a Groq pelo nome.
      - Cada pessoa tem até 300 segundos cobrados por dia (cada áudio conta pelo menos 10, o mínimo que a Groq cobra). O limite de gasto da conta da Groq (passo 1) continua valendo.

## 3. App na Vercel

- Raiz do projeto: `apps/web`. Build: `pnpm build`. Saída: `dist`.
- Variáveis: `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` do projeto (as duas são públicas por natureza), `VITE_PRIVACY_CONTACT`, o e-mail de contato que aparece na política de privacidade, e `VITE_TELEGRAM_BOT_USERNAME`, se você ligar o bot.
- O `apps/web/vercel.json` já traz a reescrita de todas as rotas para `index.html` (o app usa rotas no navegador), a CSP e os cabeçalhos de segurança. Não precisa configurar nada no painel.
- A CSP do repositório deixa o app falar com qualquer `https://*.supabase.co`. Na sua instância, troque o curinga pelo endereço exato do projeto (`https://<ref>.supabase.co`, o mesmo de `VITE_SUPABASE_URL`) no `connect-src` do `vercel.json`. Assim, se um dia um script estranho rodar no app, ele não consegue mandar o token da sessão para um projeto Supabase de outra pessoa. O teste `securityHeaders.test.ts` aceita os dois formatos.
- Domínio próprio no Supabase (por exemplo `https://api.seudominio.com`) entra no mesmo lugar; sem isso, o login não carrega.
- Depois do primeiro deploy, abra o app, veja no DevTools (Application → Service Workers) que o service worker está ativo e, em Console, que não há erro de CSP.
- O app pode ser instalado no celular: no Android, pelo menu do Chrome ("Instalar app"); no iPhone, pelo Safari (Compartilhar → Adicionar à Tela de Início).

## 4. Primeiro acesso

1. Cadastre-se com o e-mail da lista e confirme pelo link.
2. Cadastre o 2FA num app autenticador.
3. **Guarde os 10 códigos de recuperação** fora do celular. Perder o celular e os códigos trava a conta; a única saída é remover o fator pelo painel (Authentication → Users).
4. Depois do seu cadastro, se ninguém mais vai entrar, mude para `closed`.

## 5. Backup e ping

Os workflows `backup.yml` (dump semanal criptografado, conferido por uma restauração no próprio runner) e `ping.yml` (impede a pausa do plano Free) vêm no repositório, mas só rodam num repositório **privado** com a variável `PRODUCTION_OPS=true`. Num repositório público, os logs e os artifacts do Actions ficam abertos. O passo a passo, com a chave `age` e a restauração, está em `docs/backup-e-restauracao.md`; o motivo, no ADR 0020.

## Limites do plano Free

- O SMTP padrão do Supabase só envia para membros do time do projeto e tem limite baixo por hora. Para mais de uma pessoa, configure SMTP próprio.
- Limite de sessão e de inatividade no servidor são do Pro. O app desloga no cliente após 30 minutos parado.
- Projetos Free pausam depois de uma semana sem uso. O `ping.yml` (seção 5) chama o banco duas vezes por semana; se ele falhar, o GitHub avisa por e-mail. Para reativar um projeto pausado, use o painel do Supabase.
- O plano Free não tem backup diário. O `backup.yml` (seção 5) cobre isso uma vez por semana.
