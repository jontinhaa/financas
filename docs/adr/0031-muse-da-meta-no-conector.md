# 0031 — Muse, o agente da Meta, como segundo app do conector

Status: proposto (2026-12-17). Muda quatro pontos do ADR 0030: a tela de consentimento aceita mais um domínio, a função `mcp` aceita mais de um cliente OAuth o registro dinâmico de cliente deixa de ser regra fixa e, desde a revisão de 17/12, o banco aceita o Muse como cliente público. A exceção à regra 5 do AGENTS.md cresce de novo: os dados podem sair também para a Meta, sempre só depois da aprovação com 2FA.

## Contexto
O Jhonatan quer usar o Finanças pelo Muse, o agente da Meta (`agent.meta.ai`), além do Claude. Para conectar, ele ligou o registro dinâmico de cliente (DCR) no painel do Supabase, e o Muse se registrou sozinho em 16/12/2026 como cliente `confidential`, com o redirect `https://agent.meta.ai/api/hatch/oauth/callback`. Esse endereço foi lido do próprio cliente registrado na instância (`auth.oauth_clients`). Não achamos documentação oficial da Meta com o endereço de retorno, então a fonte é o registro real.

Com isso, a conexão parou em duas barreiras do ADR 0030:
- a tela `/oauth/consent` só aceita `claude.ai` e `claude.com` e mostrou "não é o Claude";
- mesmo aprovado, o token do Muse seria recusado pela função, que só aceita `client_id = MCP_OAUTH_CLIENT_ID` (um valor).

O `mcp_grant` do banco já aceita o Muse: ele exige só um cliente `confidential` cadastrado e não apagado.

## Decisão
- **Lista de apps confiáveis na tela**, por domínio exato e só https, sem curinga: `claude.ai` e `claude.com` (Claude, da Anthropic) e `agent.meta.ai` (Muse, da Meta). Fica em `apps/web/src/features/connect/domain/consent.ts`, num `Map` (domínio como `constructor` não acha nada no protótipo).
- **A tela diz qual app e qual empresa recebem os dados**, sempre pelo domínio de volta e nunca pelo nome que o cliente dá a si mesmo (regra do ADR 0030). Título, "Para onde vão os dados", "Voltando para…" e o botão de reserva mudam com o app. O resto do escopo é o mesmo, porque a chave é a mesma.
- **O retorno tem de ser do mesmo app que a pessoa viu.** Se o Auth devolver o código para outro domínio confiável (por exemplo, a tela mostrou o Muse e a volta é `claude.ai`), a tela bloqueia e desfaz a concessão.
- **A função `mcp` aceita uma lista de clientes**: `MCP_OAUTH_CLIENT_ID` passa a aceitar IDs separados por vírgula. Um ID só continua valendo, então nada muda na instância enquanto o segredo não for trocado. Só UUID entra; o resto é descartado. Lista vazia: a função não abre.
- **`Origin` aceito**: `https://agent.meta.ai` entra ao lado do `claude.ai` e do `claude.com`, se o servidor da Meta mandar o cabeçalho.
- **Registro dinâmico**: a recomendação continua sendo desligado. Ele só fica ligado o tempo de o app novo se registrar. Mesmo ligado, um cliente novo não passa sem domínio de volta na lista da tela, sem estar na lista da função e sem a aprovação com 2FA.

## Revisão de 17/12/2026: Muse como cliente público
Na segunda conexão, o Muse passou a se registrar como cliente `public` (sem segredo, `token_endpoint_auth_method` `none`) e cria um cliente novo a cada conexão. O `mcp_grant` só aceitava cliente `confidential`, então a tela mostrava "App não reconhecido".

- O `mcp_grant` aceita cliente `public` **só** quando o `redirect_uris` cadastrado é exatamente `https://agent.meta.ai/api/hatch/oauth/callback`. Qualquer outro cliente continua precisando ser `confidential` (migration `20261222120000_mcp_muse_publico.sql`, pgTAP `17_mcp_muse_publico`).
- O que segura um cliente público: o código só vai para o redirect cadastrado, que é da Meta; a tela confere o domínio; a função só aceita IDs da lista; a aprovação pede 2FA. O OAuth 2.1 do Supabase exige PKCE no fluxo de código.
- Como o ID muda a cada conexão, quem administra a instância põe o ID novo no `MCP_OAUTH_CLIENT_ID` depois de cada conexão do zero (passo a passo em `docs/mcp-remoto.md`).
- Descartado: aceitar qualquer cliente público. O nome que o cliente dá a si mesmo não prova nada; o redirect exato é o que amarra o cliente à Meta.

## Consequências
- Os dados que o Muse buscar saem da nuvem do Finanças para a da Meta e ficam na conta da pessoa lá, pelas regras da Meta. A política de privacidade ganha a Meta como destinatária e muda de versão, então o app pede o aceite de novo.
- Na produção, depois do merge, quem administra a instância troca o segredo `MCP_OAUTH_CLIENT_ID` para os dois IDs e publica a função `mcp` de novo (passo a passo em `docs/mcp-remoto.md`). Sem isso, a tela aprova, mas o Muse recebe 401.
- Cortar em Ajustes › Apps conectados vale para os dois, cada um com o próprio nome.
- O endereço de retorno do Muse veio do registro real, não de documentação. Se a Meta mudar o caminho mantendo o domínio, a tela segue aceitando; se mudar o domínio, a tela bloqueia até a lista ser atualizada.

## Alternativas descartadas
- **Aceitar qualquer subdomínio de `meta.ai`**: abriria espaço para qualquer serviço da Meta ou subdomínio mal configurado receber o código. Domínio exato basta.
- **Um conector separado só para o Muse**: duplicaria a função, o portão e os testes sem ganho de segurança, porque o escopo é o mesmo.
- **Trocar a lista da função por "qualquer cliente confidencial"**: um cliente registrado pelo DCR por qualquer pessoa passaria na função. A lista explícita mantém a decisão nas mãos de quem administra a instância.
