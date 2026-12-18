# MCP remoto: o Fin4n como conector do Claude

Com isto, o Claude do celular, do site, do Desktop e do Claude Code lê e lança no app. Exemplos:

- "quanto gastei esse mês?"
- "lança almoço 32 no inter"
- "quanto falta no teto de mercado?"
- "apaga aquele uber de ontem"

São as mesmas 7 ferramentas do [MCP local](mcp-local.md). A diferença é que aqui o servidor fica na nuvem: o Claude fala com o Fin4n do servidor da Anthropic, e você não precisa do PC ligado. O porquê de cada escolha está no ADR 0030.

O Claude entra como **você**, só depois de você aprovar numa tela do app com o código do 2FA. A conexão vale até você cortar em Ajustes › Apps conectados.

## Parte 1: preparar o Supabase (uma vez, quem administra a instância)

Pule esta parte se a instância já tem o conector ligado (o app mostra o endereço em Ajustes › Apps conectados, e alguém já te passou o ID e o segredo do cliente).

1. **Banco e função.** Da raiz do repositório:

   ```bash
   pnpm supabase db push
   pnpm supabase functions deploy mcp
   ```

   O `db push` vem antes do merge do código do app: a tela de consentimento chama RPCs que só existem depois dele.

2. **Ligue o servidor OAuth.** No painel do Supabase, em Authentication, ative o OAuth Server com:
   - caminho de autorização `/oauth/consent` (fica dentro do Site URL, que já é o endereço do app);
   - registro dinâmico de cliente **desligado**.

3. **Registre o cliente do Claude.** Em Authentication › OAuth Apps, crie um app:
   - nome: `Claude`;
   - tipo: **confidencial** (com segredo);
   - redirect URI exato: `https://claude.ai/api/mcp/auth_callback`;
   - Token Endpoint Auth Method: **`client_secret_post`**. O Claude manda o segredo no corpo do pedido; com o padrão do painel (`client_secret_basic`) a troca do código falha com "invalid authentication method" e o Claude mostra "não conseguiu concluir a conexão".

   Guarde o **client ID** e o **client secret**. O segredo aparece uma vez só. Ele vai só no claude.ai (Parte 2) e nunca no repositório, no `.env` do app ou numa variável `VITE_`.

4. **Segredos da função.** Use uma pasta sem `supabase/` no `--workdir`, pelo motivo explicado em [`instancia-propria.md`](instancia-propria.md):

   ```bash
   pnpm supabase --workdir ~/supabase-segredos secrets set --remote=<ref-do-projeto> MCP_OAUTH_CLIENT_ID=<client-id>
   ```

   - O `MCP_PUBLIC_BASE_URL` só é preciso se o endereço público do projeto não for o `SUPABASE_URL` (domínio próprio). No local ele já vem do `config.jsonc`.
   - Confira se o `ALLOWED_ORIGINS` tem o endereço do app. É dele que sai o aviso de conexão para o Telegram.
   - Sem o `MCP_OAUTH_CLIENT_ID`, a função não abre para ninguém.

5. **Confira.** `curl -i https://<ref-do-projeto>.supabase.co/functions/v1/mcp -X POST` deve responder `401` com um cabeçalho `WWW-Authenticate` que cita `oauth-protected-resource`.

## Parte 2: adicionar o conector no Claude

Faça no navegador do PC. Depois de adicionado, o conector aparece também no app do Claude no celular.

1. Abra `claude.ai/customize/connectors` e escolha **Adicionar** › **Conector personalizado** (em inglês: "+ Add" › "Add custom connector").
2. Cole o endereço do conector. Ele aparece em Ajustes › Apps conectados, com botão de copiar, e tem a forma `https://<ref-do-projeto>.supabase.co/functions/v1/mcp`.
3. No método de login, escolha **OAuth** com **o seu próprio cliente** ("Your own OAuth client") e preencha o client ID e o client secret da Parte 1.
4. Confira o nome (por exemplo, `Fin4n`) e adicione.
5. Toque em **Conectar**. O Claude abre o app do Fin4n.

## Parte 3: aprovar no app

1. Se pedir, entre com e-mail, senha e o código do 2FA. A tela avisa que o Claude está esperando e volta para o pedido sozinha.
2. Confira o cartão:
   - **Pedido vindo de** tem que ser `claude.ai` ou `claude.com`. Se for outro endereço, o app bloqueia e só deixa negar.
   - **Pode ver**, **Pode fazer** e **Não pode** dizem o que a chave do Claude abre. Ela abre contas, categorias, regras, orçamento, reembolsos (com o nome de quem te deve) e lançamentos. Não abre senha, 2FA, chave Pix, metas, ajustes nem a exclusão da conta.
3. Se o último código do 2FA tiver mais de 5 minutos, digite um código novo.
4. Toque em **Aprovar**. O app volta para o Claude. Se não voltar em alguns segundos, toque em **Voltar para o Claude**.

O pedido vale 10 minutos. Se vencer, volte ao Claude e toque em Conectar de novo.

Com o Telegram vinculado, chega uma mensagem a cada conexão: "Um app de IA ganhou acesso ao Fin4n às HH:MM". Confira qual em Ajustes › Apps conectados. Se não foi você, corte o acesso e troque a senha.

## Permissões no Claude

O Claude pede aprovação antes de usar uma ferramenta. No pedido, dá para escolher **Permitir sempre** ("Allow always").

- **Permitir sempre** só nas quatro de leitura: `contas_e_categorias`, `listar_lancamentos`, `resumo_do_mes` e `orcamento_do_mes`.
- **Aprove uma a uma** as de escrita: `lancar`, `editar_lancamento` e `excluir_lancamento`. As descrições dos lançamentos podem vir de terceiros (extrato do banco, mensagem de um Pix), e um texto desses pode tentar dar ordens ao Claude. A sua aprovação antes de gravar é a trava que fica com você.
- Para desligar uma ferramenta de vez, use o menu de ferramentas do conector ("Search and tools").

A exclusão tem uma trava a mais no banco: o Claude precisa pedir antes uma prévia do lançamento e usar o código que ela devolve. O código vale 5 minutos e uma vez só, e nem quem tiver o token apaga lançamento de outro jeito.

## Cortar o acesso

Em Ajustes › Apps conectados, toque em **Cortar acesso** e confirme. O Claude para de ler e de lançar no pedido seguinte.

- Sair da conta no app **não** corta a conexão. Para cortar, use o botão.
- Depois de cortar, remova o conector no claude.ai para ele parar de oferecer o Fin4n.
- Para usar de novo, conecte pelo Claude: o app pede a sua aprovação outra vez.
- Excluir a conta apaga as concessões junto.

## O que fica de fora (só pelo app)

Compra parcelada, lançamento com data futura, transferência entre contas, parcelas, importação de extrato, reembolso e tetos do orçamento. Num lançamento importado, o Claude só muda descrição e categoria.

## Para onde vão os dados

O que o Claude lê vai do servidor do Fin4n para o da Anthropic e fica na sua conta do Claude, pelas regras de lá. Sai só o que ele buscar para responder o que você pedir. A política de privacidade do app tem a seção "Conector do Claude e do Muse (opcional)".

## Muse, o agente da Meta (ADR 0031)

O Muse usa o mesmo conector, com a mesma chave e as mesmas 7 ferramentas. A diferença é para onde vão os dados: o que ele buscar vai para a Meta e fica na sua conta de lá, pelas regras dela. A tela de aprovação mostra isso.

O Muse se registra sozinho no Supabase (registro dinâmico), com o redirect `https://agent.meta.ai/api/hatch/oauth/callback`. Desde 17/12/2026 ele se registra como cliente **público** (sem segredo) e cria um cliente novo a cada conexão, sem reaproveitar o anterior. O banco aceita cliente público só com esse redirect exato; qualquer outro precisa ser confidencial. Para conectar:

1. Em Authentication › OAuth Server, ligue o registro dinâmico de cliente.
2. No Muse, toque para conectar ao Fin4n e aprove no app com o 2FA. A tela tem que dizer "Conectar o Muse ao Fin4n?", pedido vindo de `agent.meta.ai`, e que os dados vão para a Meta. A primeira pergunta no Muse pode falhar: o ID novo ainda não está na função.
3. Em Authentication › OAuth Apps, pegue o **client ID** do cliente do Muse mais novo (redirect exato acima). Apague os clientes do Muse antigos e qualquer outro que você não reconheça.
4. Ponha o ID do Claude e o do Muse no segredo da função, separados por vírgula e sem espaço (no painel, em Edge Functions › Secrets, ou pela CLI). No PowerShell, use `$HOME\supabase-segredos`, porque ele não entende o `~`:

   ```bash
   pnpm supabase --workdir "$HOME/supabase-segredos" secrets set --remote=<ref-do-projeto> MCP_OAUTH_CLIENT_ID=<client-id-do-claude>,<client-id-do-muse>
   ```

   O segredo novo vale sem publicar a função de novo.
5. **Desligue o registro dinâmico de novo** e pergunte algo no Muse. Com ele ligado, qualquer um registra um cliente no seu Supabase. As outras barreiras seguram (domínio na lista da tela, cliente na lista da função, aprovação com 2FA), mas não há motivo para deixar a porta aberta. O Muse renova o acesso sem registrar de novo; se um dia ele pedir para conectar do zero, repita estes passos.

Se a tela aprovar e o Muse logo pedir para conectar de novo, a função recusou o token: falta o ID novo do Muse no `MCP_OAUTH_CLIENT_ID` (item 4).

## Problemas comuns

- **"Esse pedido venceu"**: passaram os 10 minutos. Volte ao Claude e toque em Conectar de novo.
- **Você aprova, e o Claude diz que "não conseguiu concluir a conexão"**: o cliente está com `client_secret_basic`. Troque para `client_secret_post` (Parte 1, item 3); se o painel não deixar editar, apague o app, crie de novo e atualize o `MCP_OAUTH_CLIENT_ID`.
- **"App não reconhecido"**: o client ID do conector não é o do cliente registrado no Supabase, ou o cliente não é confidencial (o único público aceito é o do Muse, com o redirect exato dele). Confira a Parte 1, item 3.
- **"Pedido bloqueado"**: o redirect não é do Claude nem do Muse. Confira o redirect URI do cliente no Supabase.
- **Você aprova, e o Claude logo pede para conectar de novo**: a função recusou o token. Confira o `MCP_OAUTH_CLIENT_ID` da função (Parte 1, item 4). Ele tem que ser o mesmo client ID do conector.
- **"Foram muitas tentativas de conectar nesta hora"**: o limite é de 10 aprovações por hora. Espere e tente de novo.
- **O Claude pede para conectar de novo depois de um tempo**: o token venceu e não foi renovado. Remova o conector e adicione de novo (o claude.ai não edita conector personalizado). Se continuar, avise: é um ponto que ainda falta conferir na produção (ADR 0030).
