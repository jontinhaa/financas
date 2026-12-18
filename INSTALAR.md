# INSTALAR.md — roteiro para o agente que vai instalar o Fin4n

Este arquivo é para o agente de IA (Claude, Codex, Antigravity ou outro) que a pessoa abriu nesta pasta para subir a **instância própria** do app. Se você é uma pessoa, comece por [`docs/instalacao.md`](docs/instalacao.md).

O app roda de graça nos planos Free do Supabase, da Vercel e da Groq. No fim, a pessoa tem o app no celular e no PC, com login de 2FA, e, se quiser, o bot do Telegram, a IA e o Claude lendo os dados dela.

## Como conduzir

- **Uma etapa por vez.** Diga o que vai acontecer, quem faz (a pessoa no navegador ou você no terminal), rode ou mostre o comando, confira o resultado com a checagem da etapa e só então siga.
- **Explique o porquê em uma frase.** A pessoa pode não ser da área. Evite jargão; quando não der, diga o que a palavra quer dizer.
- **Guarde o progresso** em `.instalacao/progresso.md` (a pasta está no `.gitignore`). Anote a etapa concluída e os dados **não secretos** que vão aparecer: sistema operacional, ref do projeto Supabase, endereço do app, nome do bot. Se a sessão cair, retome daí. Nunca anote senha, token, chave ou código.
- **Pergunte no começo** o sistema (Windows, macOS ou Linux) e o que a pessoa quer ligar. O mínimo é o app (etapas 1 a 8). O resto é opcional: Telegram (9), IA (10), Claude no PC (11), Claude e Muse como conector (12), backup automático (13).

## Regras que não mudam

1. **Você nunca lê nem escreve o `.env`.** A pessoa cria e preenche. Os nomes das variáveis estão no `.env.example`.
2. **Segredo nunca passa pelo chat.** Senha, token do bot, chave da Groq, segredo do cliente OAuth: a pessoa digita direto no terminal dela ou cola no painel do serviço. Se ela colar um segredo na conversa, avise que ele vazou para o histórico e que o certo é gerar outro.
3. **Comando interativo é da pessoa.** Login no CLI, senha do banco e os comandos com `read -rs` pedem digitação. Mostre o comando num bloco e peça que ela rode no terminal dela.
4. **Antes de mexer na nuvem da pessoa, mostre o comando e espere o ok.** Vale para `db push`, `functions deploy`, `secrets set`, `setWebhook` e qualquer coisa que grave no projeto Supabase ou na Vercel.
5. **Nunca rode o `seed.sql` na nuvem.** Ele cria usuários de mentira e abre o cadastro para qualquer um. Ele é só para o banco local.
6. **Nunca ponha valor de verdade no `supabase/config.jsonc`.** Ele vai para o git. Os segredos de produção vão por `supabase secrets set`.
7. **Siga o `AGENTS.md`** se for mudar código. Para instalar, não é preciso mudar código, com uma exceção: o endereço do Supabase na CSP (etapa 7).

### Windows

Rode os comandos deste roteiro no **Git Bash**, que vem com o Git para Windows. Ele entende `~`, `openssl`, `read -rs` e `sha256sum` como no macOS e no Linux. O Claude Code no Windows já usa o Git Bash.

Se a pessoa estiver no PowerShell, troque `~` por `$HOME`. O PowerShell não expande o `~` e o CLI cria uma pasta chamada `~` dentro do repositório (o `.gitignore` já barra, mas a pasta fica lá).

## Etapa 1. O que precisa estar instalado

**Quem faz:** a pessoa instala; você confere.

- Git, Node 24 ou mais novo e Docker Desktop (o banco local e o deploy das funções usam o Docker).
- O pnpm vem pelo Corepack, que já vem com o Node.

```bash
git --version
node -v                 # v24 ou maior
corepack enable pnpm    # sem permissão de admin: corepack enable pnpm --install-directory "$(npm prefix -g)"
pnpm -v
docker info --format '{{.ServerVersion}}'   # tem que mostrar uma versão, não erro
```

**Checagem:** os cinco comandos respondem sem erro, e o `node -v` começa com `v24` ou maior.

Contas que a pessoa vai criar ao longo do caminho, todas gratuitas: GitHub, Supabase e Vercel. Opcionais: Telegram (etapa 9) e Groq (etapa 10).

## Etapa 2. Um repositório privado só dela

**Por quê:** a Vercel publica a partir de um repositório no GitHub, e os robôs de backup e de "não deixar o Supabase pausar" só rodam em repositório privado (num público, os logs ficam abertos). Um fork de repositório público é sempre público, então o caminho é outro.

**Quem faz:** a pessoa cria o repositório vazio e **privado** no GitHub (sem README). Você liga a pasta a ele.

```bash
git remote rename origin original      # o repositório público fica como "original", para puxar novidades
git remote add origin https://github.com/<usuario>/<repositorio-privado>.git
git push -u origin main
```

Se o `gh` estiver logado, dá para fazer tudo de uma vez: `gh repo create <nome> --private --source . --remote origin --push` (depois do `git remote rename`).

**Checagem:** `git remote -v` mostra `origin` apontando para o repositório privado, e a página dele no GitHub mostra os arquivos e o cadeado de privado.

## Etapa 3. Rodar no computador primeiro

**Por quê:** confere que tudo funciona antes de mexer na nuvem.

**Quem faz:** você roda; a pessoa cria o `.env`.

```bash
pnpm install
pnpm supabase start     # sobe banco, login e funções no Docker; a primeira vez demora
pnpm supabase status    # mostra API_URL e PUBLISHABLE_KEY
```

Peça para a pessoa copiar o `.env.example` para `.env` e preencher `VITE_SUPABASE_URL` com o `API_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com o `PUBLISHABLE_KEY` do `status`. No local, o resto pode ficar vazio.

```bash
pnpm dev                # http://localhost:5173
```

**Checagem:** a pessoa abre http://localhost:5173 e entra com `ana@exemplo.test`, senha `Demo-Financas-2026` (usuária fictícia). O app pede o cadastro do 2FA; ela pode usar qualquer app autenticador. Os e-mails do local aparecem no Mailpit: http://127.0.0.1:55424.

Opcional, para quem quer ver os testes passando: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

Pare o banco local com `pnpm supabase stop` quando não for mais usar.

## Etapa 4. Projeto no Supabase

**Quem faz:** a pessoa, no navegador e no terminal dela. Você confere.

1. Em supabase.com, a pessoa cria um projeto (região São Paulo, se ela estiver no Brasil). A senha do banco vai para o gerenciador de senhas dela; você não precisa saber.
2. O **ref** do projeto está no endereço do painel (`supabase.com/dashboard/project/<ref>`). Não é segredo: anote no progresso.
3. No terminal dela:

   ```bash
   pnpm supabase login
   pnpm supabase link --project-ref <ref>    # pede a senha do banco
   ```

4. Mostre e espere o ok para aplicar o banco:

   ```bash
   pnpm supabase db push
   ```

**Checagem:** `pnpm supabase migration list` mostra cada migration com a mesma versão nas colunas Local e Remote, sem linha vazia em nenhuma das duas.

O plano Free deixa até dois projetos ativos por conta. Projeto Free parado por uma semana pausa; a etapa 13 resolve isso.

## Etapa 5. Login no painel do Supabase

**Quem faz:** a pessoa, no painel. Você diz onde clicar e confere com SQL.

Siga o item 3 e o item 4 da seção 2 de [`docs/instancia-propria.md`](docs/instancia-propria.md). Em resumo:

- No SQL Editor, o e-mail dela na lista de quem pode se cadastrar: `insert into private.signup_allowlist (email) values ('<email-dela>');`
- Authentication › Hooks › Before User Created: tipo Postgres, função `private.before_user_created`.
- Confirmação de e-mail ligada, "Secure password change" ligado, senha com no mínimo 12 caracteres (minúsculas, maiúsculas e dígitos), TOTP ligado em Multi-Factor.
- Emails › Templates: os modelos de `supabase/templates/`. O link padrão do Supabase não funciona com este app.
- URL Configuration fica para depois da etapa 7, quando o endereço do app existir.

**Checagem** (SQL Editor):

```sql
select signup_mode from private.app_settings;      -- allowlist
select count(*) from private.signup_allowlist;     -- 1 ou mais
```

## Etapa 6. Funções e segredos

**Quem faz:** os comandos de segredo, a pessoa no terminal dela; os deploys, você, depois do ok.

A armadilha principal: `supabase secrets set` rodado na pasta do projeto lê o `config.jsonc` e manda junto os segredos **de mentira** do local, quebrando o bot e a IA. Por isso todo `secrets set` usa `--workdir` numa pasta vazia fora do repositório e `--remote` com o ref.

Siga o item 5 da seção 2 de [`docs/instancia-propria.md`](docs/instancia-propria.md), que tem os comandos e o laço que confere se algum valor de mentira foi parar na nuvem. O `ALLOWED_ORIGINS` recebe o endereço do app; se ele ainda não existe, use um provisório e troque na etapa 7.

**Checagem:**

- `pnpm supabase functions list` mostra `mfa-recovery`, `account-delete` e `monitors` como ativas.
- O laço de conferência dos hashes não imprime nada.
- No SQL Editor, depois de gravar os dois segredos no Vault: `select private.invoke_monitors();` e, alguns segundos depois, `select status_code from net._http_response order by id desc limit 1;` dá `200`. A pessoa apaga essa consulta do histórico do SQL Editor, porque ela tem o segredo.

## Etapa 7. O app na Vercel

**Quem faz:** a pessoa, no painel da Vercel; você troca a CSP e confere.

1. Na Vercel, a pessoa importa o repositório privado. Raiz do projeto: `apps/web`. Build: `pnpm build`. Saída: `dist`.
2. Variáveis (Settings › Environment Variables): `VITE_SUPABASE_URL` (`https://<ref>.supabase.co`), `VITE_SUPABASE_PUBLISHABLE_KEY` (Project Settings › API Keys, a **publishable**, nunca a `sb_secret_`), `VITE_PRIVACY_CONTACT` (o e-mail que aparece na política de privacidade) e, se for ligar o bot, `VITE_TELEGRAM_BOT_USERNAME`.
3. Você troca, em `apps/web/vercel.json`, o `https://*.supabase.co` do `connect-src` pelo endereço exato `https://<ref>.supabase.co`, faz commit e push no repositório privado dela (com o ok). Assim um script estranho no app não consegue mandar a sessão para outro projeto Supabase.
4. Com o endereço do app em mãos (`https://<algo>.vercel.app`), volte ao Supabase:
   - Authentication › URL Configuration: Site URL = endereço do app; Redirect URLs com `https://<endereço-do-app>/auth/confirm`.
   - `ALLOWED_ORIGINS` com o endereço do app (mesmo jeito da etapa 6).

**Checagem:** o endereço abre a tela de login; no DevTools do navegador, Console sem erro de CSP e, em Application › Service Workers, o service worker ativo.

## Etapa 8. Primeiro acesso

**Quem faz:** a pessoa, no app.

1. Cadastro com o e-mail da lista e confirmação pelo link do e-mail.
2. Cadastro do 2FA num app autenticador.
3. **Os 10 códigos de recuperação vão para fora do celular** (gerenciador de senhas ou papel). Sem o celular e sem os códigos, a conta trava.
4. Se ninguém mais vai entrar: `update private.app_settings set signup_mode = 'closed';`

O SMTP padrão do Supabase só manda e-mail para membros do time do projeto e tem limite baixo. Para uma pessoa só, dá conta.

**Checagem:** ela entra no app com 2FA e vê a tela inicial vazia. No celular, dá para instalar: Android pelo menu do Chrome (Instalar app), iPhone pelo Safari (Compartilhar › Adicionar à Tela de Início).

## Etapa 9 (opcional). Bot do Telegram

Lança gasto por frase ("almoço 32 inter") e recebe os avisos dos vigias.

**Quem faz:** a pessoa cria o bot no @BotFather e roda os comandos com o token no terminal dela. O token é senha.

Siga o item 6 da seção 2 de [`docs/instancia-propria.md`](docs/instancia-propria.md). O `setWebhook` tem que rodar no mesmo terminal em que o token foi lido.

**Checagem:** `getWebhookInfo` mostra a `url` da função `telegram` e nenhum `last_error_message`. No app, Ajustes › Telegram › Vincular; no bot, Iniciar; mandar "teste 1" deve devolver um cartão com Confirmar e Desfazer.

## Etapa 10 (opcional). IA

Sem IA o app funciona com o parser local. Com ela, entram as frases que o parser não entende e as perguntas ("quanto gastei com mercado?"). A IA nunca recebe valores do banco (ADR 0009).

**Quem faz:** a pessoa cria a chave em console.groq.com (API Keys) e põe um limite de gasto; roda o `secrets set` no terminal dela. Você faz o deploy depois do ok.

O caminho mais simples é só a Groq: `LLM_CHAIN=groq` e `LLM_GROQ_API_KEY`. Reserva no Bedrock, outros provedores e áudio no Telegram estão no item 7 da seção 2 de [`docs/instancia-propria.md`](docs/instancia-propria.md).

**Checagem:** no app, Ajustes › IA ligado; na caixa do Início, "paguei trinta e dois no almoço ontem" vira um lançamento para confirmar.

## Etapa 11 (opcional). Claude Code do PC lendo e lançando

**Quem faz:** a pessoa roda `pnpm mcp:entrar` (pede e-mail, senha e código do 2FA); você registra o servidor no Claude Code.

Guia: [`docs/mcp-local.md`](docs/mcp-local.md).

**Checagem:** `claude mcp list` mostra `financas` conectado, e "quanto gastei esse mês?" volta com um número.

## Etapa 12 (opcional). Claude e Muse como conector, no celular e na web

**Só se existir a pasta `supabase/functions/mcp`.** Ela chega com a fatia 19. Se não existir, diga à pessoa que esse passo ainda não está nesta versão e pule.

Guia: `docs/mcp-remoto.md`. Pontos de atenção:

- O cliente do Claude é **confidencial**, com `client_secret_post`; o segredo dele vai só no claude.ai.
- O Muse se registra sozinho: ligue o registro dinâmico só durante a conexão e desligue logo depois.
- `MCP_OAUTH_CLIENT_ID` leva os IDs de cliente separados por vírgula, sem espaço.

**Checagem:** `curl -i -X POST https://<ref>.supabase.co/functions/v1/mcp` responde `401` com `WWW-Authenticate` citando `oauth-protected-resource`; no claude.ai, o conector aparece como conectado depois da aprovação com 2FA no app.

## Etapa 13 (opcional, recomendada). Backup semanal e anti-pausa

Os workflows `backup.yml` e `ping.yml` só rodam no repositório privado com a variável `PRODUCTION_OPS=true`.

Guia: [`docs/backup-e-restauracao.md`](docs/backup-e-restauracao.md). A chave privada do `age` fica com a pessoa (gerenciador de senhas e papel), nunca no GitHub.

**Checagem:** em Actions, uma rodada manual dos dois workflows fica verde.

## Fechamento

Mostre à pessoa o que ficou ligado, o endereço do app e o que ficou para depois. Lembre que:

- novidades do projeto chegam com `git pull original main`; depois, `pnpm supabase db push` (com o ok) e o deploy das funções que mudaram;
- o que quebrar tem uma seção de problemas em cada guia, e os motivos estão nos ADRs (`docs/adr/`).
