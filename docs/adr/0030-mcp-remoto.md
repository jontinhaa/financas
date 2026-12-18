# 0030 — MCP remoto: o Finanças como conector do Claude

Status: aceito (2026-12-15). O ADR 0031 acrescenta o Muse, da Meta: mais um domínio na tela, uma lista de clientes na função e o registro dinâmico só pelo tempo de um app novo se registrar. Estende o ADR 0029: as mesmas 7 ferramentas, agora numa Edge Function com OAuth. A exceção à regra 5 do AGENTS.md cresce: os dados saem da nuvem do Finanças direto para a Anthropic, sem passar pelo PC da pessoa.

## Contexto
O MCP local (ADR 0029) só existe no PC, porque é o Claude Code que inicia o processo. O Jhonatan quer usar o Finanças pelo Claude do celular, da web e do Desktop. No claude.ai, um conector personalizado aparece em todos esses lugares e também no Claude Code. Para isso, o servidor precisa estar na internet (HTTPS na porta 443) e o login precisa ser por OAuth.

O Supabase tem um servidor OAuth 2.1 próprio (`oauth_server` no Auth), e a tela de consentimento fica por conta do app. A prova da etapa 0, no Supabase local, mostrou o que molda o resto:
- **O token emitido para o cliente OAuth sai `aal1`**, com `client_id` e `session_id`. Todas as nossas tabelas exigem `aal2`, então o token do Claude não abre nada por padrão.
- O pedido de autorização vale 10 minutos. Pedido vencido ou de outra pessoa volta 404 `oauth_authorization_not_found`.
- Quando a pessoa já aprovou o cliente uma vez, o Auth lembra o consentimento e aprova sozinho: devolve só o `redirect_url`, sem dizer qual cliente pediu.
- `getAuthorizationDetails`, `approveAuthorization` e `denyAuthorization` (supabase-js 2.120) servem para montar a tela.

## Decisão

### Concessão própria e portão nas políticas
Não usamos um hook que "promove" o token para `aal2`. Ele forjaria o claim em que todas as políticas confiam e abriria cerca de 20 tabelas e RPCs, inclusive as de 2FA e de recuperação.

No lugar dele:
- **`private.mcp_grants`** (pessoa, cliente, aprovado em, cortado em, avisado em). Só a RPC `mcp_grant` grava, e ela exige `aal2`, um TOTP de até 5 minutos (lido do `amr`, como na exclusão de conta), um cliente confidencial cadastrado e o limite de 10 aprovações por hora. `mcp_revoke` corta e `mcp_grants_list` lista. Aprovar e cortar ficam em `security_events` (`oauth_grant_approved` e `oauth_grant_revoked`).
- **`private.mcp_gate()`**: sem `client_id` no token, vale o `aal2` de sempre. Com `client_id`, vale só se existe concessão ativa daquela pessoa para aquele cliente. Entra nas políticas como `(select private.mcp_gate())`, para rodar uma vez por consulta.
- **O portão vale só em 6 tabelas**, as que o MCP usa:

  | Tabela | Com o portão | Continua só `aal2` de sessão comum |
  |---|---|---|
  | `transactions` | ler, criar e alterar | apagar (o Claude só exclui pela `mcp_confirm_delete`) |
  | `reimbursements` | leitura e alteração | criar e apagar |
  | `accounts`, `categories`, `category_rules`, `budgets` | leitura | escrita |

  A alteração de `reimbursements` entra porque o trigger `sync_reimbursement_settlement_date` não é `security definer`: sem o portão, a RLS filtraria a atualização em silêncio, e a data da quitação ficaria errada quando o Claude muda a data de um lançamento.
- **`private.require_aal2()` passa a recusar qualquer token com `client_id`.** Todas as RPCs do app chamam essa função, então o Claude fica de fora de todas elas: 2FA, exportação, exclusão de conta, ajustes, Telegram e o resto.
- **As outras tabelas também recusam `client_id`.** Toda política "exige aal2" ganhou `and client_id is null`, e o `00_estrutura.test.sql` exige isso de toda tabela nova. Hoje o token sai `aal1` e já não passaria. Se um dia o Supabase emitir o token do cliente em `aal2`, nada além das 6 tabelas se abre.
- **As funções `assistant`, `account-delete` e `mfa-recovery` recusam token de app** (`isAppToken`, em `_shared/auth.ts`). Só a função `mcp` aceita o token do Claude.
- **No Auth, o token do Claude não troca senha, e-mail nem 2FA.** O teste de integração confere que trocar senha ou e-mail, cadastrar fator e apagar fator voltam erro. Ele lê o e-mail da conta (`GET /auth/v1/user`), e a tela de consentimento e a política dizem isso.

Por que portão nas políticas e não RPCs dedicadas: com o portão, o `supabaseStore.ts` do `apps/mcp` serve igual para o local e para o remoto. É um código só e um teste só. O risco fica contido pelas três últimas linhas acima.

### O que a chave abre (decisão do Jhonatan, 15/12)
A chave do Claude abre as 6 tabelas inteiras para leitura, não só as colunas que as ferramentas devolvem. Isso inclui o nome de quem te deve, nos reembolsos. Fica assim: cortar colunas pediria views ou RPCs só para o Claude, e o ganho seria pequeno, porque a descrição dos lançamentos já pode trazer nomes (Pix). A tela de consentimento e a política de privacidade descrevem o que a chave abre, não só o que as ferramentas leem.

### Cliente confidencial, registrado à mão
- Um cliente só, `confidential`, criado no painel do Supabase. O registro dinâmico fica desligado.
- Redirect exato `https://claude.ai/api/mcp/auth_callback` e PKCE S256.
- O segredo fica só no conector do claude.ai ("seu próprio cliente OAuth"). Quem tem só a senha não troca o código por token.
- A função `mcp` aceita só token com `client_id` igual ao segredo `MCP_OAUTH_CLIENT_ID`. O token comum do PWA é recusado, e sem esse segredo a função não abre.

### Tela de consentimento no PWA (`/oauth/consent`)
- O `authorization_id` vai para o `sessionStorage` por 10 minutos e sobrevive ao login, ao 2FA e ao aceite da política.
- Quem pede é mostrado pelo domínio de volta, nunca pelo nome que o cliente dá a si mesmo. Fora de `claude.ai` ou `claude.com`, a tela é de bloqueio: só "Negar", sem redirecionar.
- Se o último TOTP tem mais de 5 minutos, a tela pede o código (erro `28000` da `mcp_grant`).
- Aprovar segue a ordem `mcp_grant` → `approveAuthorization` → redirect. Se o redirect não acontecer em 3 s, aparece o botão "Voltar para o Claude".
- Se o Auth aprovou sozinho e não há concessão nossa (o acesso foi cortado antes), a tela descobre o cliente por `mcp_authorization_client` e pede a aprovação de novo antes de entregar o código. Sem isso, o Claude receberia um token barrado no portão e pediria outra autorização, em laço.
- Negar devolve `access_denied` montado a partir do redirect, sem o código, e esquece o consentimento no Auth.

### Vale até cortar
A conexão não vence sozinha (escolha do Jhonatan). Mitigações:
- aviso pelo Telegram a cada conexão, uma vez por aprovação (`mcp_take_connect_notice`). O aviso ignora o horário de silêncio dos vigias, porque é um aviso de segurança;
- corte na hora em Ajustes › Apps conectados: `mcp_revoke` primeiro (o próximo pedido já não passa no portão) e depois `revokeGrant`, que esquece o consentimento no Auth e derruba o refresh token;
- histórico em `security_events`.

Sair da conta no app não corta a conexão. A tela de Apps conectados diz isso.

### A função `mcp`
- Streamable HTTP sem estado: `POST` com uma mensagem JSON-RPC volta `application/json`. Não há SSE nem sessão de protocolo; `GET` e `DELETE` voltam 405.
- `GET /.well-known/oauth-protected-resource` aponta para o Auth do projeto. Sem token, ou com token inválido, a resposta é 401 com `WWW-Authenticate: Bearer resource_metadata=...`. Por isso a função roda com `verify_jwt: false`: o gateway responderia 401 sem esse cabeçalho. A função confere assinatura, emissor e validade (`getClaims`) e depois o `client_id`.
- A cada pedido, `mcp_call_gate` confere a concessão e o limite de 60 pedidos por minuto por pessoa (429 com `Retry-After`).
- Os dados saem com o token da própria pessoa: a RLS e o portão decidem. A função nunca usa a chave de serviço para ler dados.
- Corpo de até 64 KB, sem lote. `Cache-Control: no-store`, `nosniff` e sem CORS na rota do Claude, porque quem chama é o servidor da Anthropic. Se vier `Origin`, só `claude.ai` e `claude.com` passam.
- O log leva só o método, a ferramenta, o tempo e um hash curto da pessoa.
- Rota extra `POST /mcp/conectado`: chamada pelo PWA logo depois de aprovar, com o token da sessão `aal2`, manda o aviso pelo Telegram. Só ela tem CORS, restrito ao `ALLOWED_ORIGINS`.

### As ferramentas
As mesmas 7 do ADR 0029, com escrita. Duas regras mudaram para os dois MCPs, porque o remoto não guarda nada entre chamadas:
- **Exclusão com código de uso único.** A prévia (`mcp_preview_delete`) gera um código, guarda só o hash em `private.mcp_delete_previews` e devolve o código ao Claude. Só `mcp_confirm_delete` com esse código exclui. Ele vale 5 minutos, uma vez só e só para aquele id. O modelo não consegue excluir numa chamada só. Nem quem tiver o token: apagar direto no PostgREST continua exigindo a sessão comum com `aal2`, e a `mcp_confirm_delete` (`security definer`) é o único caminho do Claude. A prévia não confirmada é apagada pelo pg_cron a cada 5 minutos.
- **"Já está lançado".** `findRecentTwin` (core): um gêmeo idêntico gravado há menos de 2 minutos responde "já está lançado" e não grava, nem com `repetir_mesmo_assim`. É a retentativa HTTP de uma resposta que se perdeu. De 2 a 10 minutos, continua a pergunta do ADR 0029.

### Dados que saem (exceção à regra 5, ampliada)
- Saem da nuvem do Finanças para a da Anthropic, sem o PC da pessoa no meio. O que sai é o que o Claude busca para responder o que a pessoa pediu.
- Na Anthropic, os dados ficam na conta do Claude da pessoa, pelas regras de lá.
- A política de privacidade (versão `2026-12-15`) ganhou a seção "Conector do Claude (opcional)", que cobre o MCP local e o remoto. Ela diz o que sai, o que guardamos, como cortar e que a exclusão da conta apaga as concessões. A exportação (`export_my_data` versão 11) inclui as concessões.

O app, o bot e o Financin continuam com a regra 5 como está.

## Alternativas descartadas
- **Hook promovendo `aal2`**: abriria tudo para o token do Claude (ver acima).
- **RPCs dedicadas só para o Claude**: mais estreito, mas duplicaria o `supabaseStore` e os testes. O portão em 6 tabelas, com `require_aal2` recusando `client_id`, dá quase o mesmo isolamento.
- **Registro dinâmico de cliente (DCR)**: qualquer um registraria um cliente e pediria aprovação com um nome enganoso. Com um cliente só, confidencial e registrado à mão, o segredo vira uma barreira a mais.
- **A própria função como servidor OAuth**: era o plano B se o OAuth do Supabase não servisse. Como serviu, ficou de fora.
- **Conexão com prazo**: recusada pelo Jhonatan. O aviso no Telegram e o corte na hora compensam.

## Consequências
- O Finanças funciona no Claude do celular, da web, do Desktop e do Claude Code, com o mesmo código de ferramentas do MCP local.
- Uma conta do Claude tomada passa a ler as 6 tabelas e a lançar, editar e excluir lançamentos até alguém cortar. O aviso no Telegram, o corte na hora e o histórico de segurança são as travas.
- Duas tabelas novas em `private` (`mcp_grants` e `mcp_delete_previews`) e 8 RPCs.
- O teste `00_estrutura.test.sql` aceita o portão só nas 6 tabelas e exige `aal2` sem `client_id` em toda política das outras.
- Testes:
  - pgTAP `16_mcp_remoto.test.sql`: portão, concessão, corte, isolamento, `require_aal2`, token de cliente em `aal2` sem acesso fora das 6 tabelas, `DELETE` direto recusado, trigger de reembolso e prévia;
  - `deno test` da função `mcp`: 401 com metadados, token errado, 429, `Origin` e log;
  - Vitest da tela de consentimento e de Apps conectados;
  - integração `tests/integration/mcp-remoto.test.ts`: OAuth completo contra o Supabase local e o token do Claude recusado no Auth para senha, e-mail e 2FA.
- **Produção**, nesta ordem: `supabase db push` antes do merge; ligar o servidor OAuth com `authorization_url_path=/oauth/consent`; registrar o cliente confidencial; `supabase secrets set MCP_OAUTH_CLIENT_ID` (e `MCP_PUBLIC_BASE_URL` só com domínio próprio); `functions deploy mcp`; conferir se o `ALLOWED_ORIGINS` tem a origem do PWA. Passo a passo em `docs/mcp-remoto.md`.
- **Falta conferir no primeiro teste real**:
  - se o Supabase entrega refresh token ao Claude, para ele não pedir login de novo a cada hora;
  - o aviso de conexão (`keepalive` + CORS) num navegador real;
  - o PWA instalado no Android abrindo o link de consentimento do Claude.
- Para o repositório público: este ADR, `docs/mcp-remoto.md`, a migration, a função, o pgTAP e os testes. Nada aqui tem dado real.
