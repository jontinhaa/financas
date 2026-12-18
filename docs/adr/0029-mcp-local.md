# 0029 — MCP local: o Claude Code do PC lê e lança no app como a própria pessoa

Status: aceito (2026-12-14). Abre uma exceção pessoal e explícita à regra 5 do AGENTS.md (ver "Dados que saem"); a regra continua valendo para a IA de dentro do app (ADR 0004, 0019 e 0021). O MCP remoto, conector do claude.ai, está no ADR 0030.

## Contexto
O Jhonatan usa o Claude Code no PC e quer pedir coisas como "quanto gastei com mercado esse mês?" ou "lança almoço 32 no inter" sem abrir o app. O jeito padrão de dar ferramentas ao Claude é um servidor MCP (Model Context Protocol).

Começamos pelo MCP **local**: um processo no PC dele, iniciado pelo próprio Claude Code. Uma versão remota (Edge Function) fica para depois.

## Decisão

### Onde mora e como roda
- Pacote novo `apps/mcp` (`@financas/mcp`), no mesmo monorepo.
- Roda TypeScript direto no Node 24, sem build (o Node tira os tipos; o core já exporta `.ts`).
- Transporte stdio: JSON-RPC 2.0, uma mensagem por linha. O stdout é só do protocolo; avisos vão para o stderr.
- Protocolo escrito à mão (`src/protocol.ts`, ~150 linhas): `initialize`, `ping`, `tools/list` e `tools/call`.
  - Não usamos o SDK oficial (`@modelcontextprotocol/sdk`) porque dependência nova pede aprovação (AGENTS.md).
  - Trocar pelo SDK depois é mudar só esse arquivo e o `bin/servidor.mjs`.

### Age como a pessoa, nunca como administrador
- Usa só a chave **publishable** (pública) e a sessão da própria pessoa.
- A RLS decide o que ela vê; toda tabela exige o segundo fator (aal2, ADR 0011 e 0012).
- O MCP recusa, antes de gravar, a chave secreta (`sb_secret_...`) e a `service_role`.
- Antes de cada ferramenta, confere que a sessão existe e está em aal2. Sessão só de senha não abre nada.

### Login com 2FA, uma vez por PC
- `pnpm mcp:entrar` pede e-mail, senha (sem aparecer na tela) e o código de 6 dígitos do autenticador.
- **Não gravamos a senha nem o segredo do TOTP.** Com os dois num arquivo, quem copiasse o arquivo teria o segundo fator também; o 2FA deixaria de valer.
- Fica gravada só a sessão do Supabase (refresh token), fora do repositório:
  - Windows: `%LOCALAPPDATA%\financas-mcp` (a pasta Local, que não vai junto com perfil móvel nem com a sincronia de pastas);
  - Linux/macOS: `~/.config/financas-mcp`;
  - escrita atômica; no Linux/macOS, arquivos só para o dono (0600). No Windows o modo não vale: a proteção é a permissão herdada da pasta do perfil.
- A sessão vence em 30 dias **do lado do MCP** (`FINANCAS_MCP_DIAS`, de 1 a 90): ao vencer, o MCP revoga a sessão no Supabase e apaga o arquivo. Esse prazo não protege contra uma cópia do arquivo, porque o plano Free do Supabase não tem prazo de sessão no servidor.
- O que revoga de verdade: `pnpm mcp:sair`, um `pnpm mcp:entrar` novo (encerra a sessão anterior antes de abrir outra) ou "sair de todos os dispositivos" no app.
- Ctrl+C no meio do login encerra a sessão só de senha e não deixa nada no disco.
- O token é renovado na hora do uso (sem timer). A sessão é relida do disco a cada vez, então a renovação feita por um processo vale para o outro.

### As ferramentas
Sete, com nomes em pt-BR. Toda conta e toda regra vêm do core (regra 7):

| Ferramenta | O que faz | Do core |
|---|---|---|
| `contas_e_categorias` | contas ativas com saldo; árvore de categorias | `balancesByAccount` |
| `listar_lancamentos` | mês ou período; filtros por conta, categoria (com subcategorias) e texto; traz o id | `monthRange`, `normalizeText` |
| `resumo_do_mes` | receitas, gastos, saldo; gasto e receita por categoria | `toFlows`, `totalsOf`, `spendingByCategory`, `incomeBySource` |
| `orcamento_do_mes` | teto, gasto, quanto falta e nível de cada teto | `effectiveBudgets`, `budgetProgress` |
| `lancar` | frase ("almoço 32 inter") ou campos (descrição, valor, tipo, conta, categoria, data) | `parseEntryPhrase`, `resolveEntryParts`, `transactionInputSchema` |
| `editar_lancamento` | muda descrição, valor, tipo, conta, categoria ou data pelo id | `parseBRL`, `transactionInputSchema` |
| `excluir_lancamento` | sem `confirmacao` só mostra o lançamento e devolve um código; o código vale 5 minutos, uma vez só, e só para aquele id (ADR 0030) | — |

Regras de escrita:
- Entrada validada com Zod; o texto de erro volta em pt-BR para o Claude corrigir.
- O lançamento entra como `source: 'manual'` e `status: 'confirmed'`, igual ao formulário do app: é a própria pessoa pedindo, e a resposta mostra o que foi gravado.
  - Não criamos um `source` novo: precisaria de migration, e o app trata valor desconhecido como erro.
  - Consequência: no app, um lançamento do MCP não se distingue de um manual.
- Conta de reserva só quando há uma conta ativa só. Com mais de uma, o MCP pede a conta.
- Trava de repetido (`findRecentTwin` do core): mesmo valor, conta, data e descrição gravados há menos de 10 minutos pedem `repetir_mesmo_assim: true`, o que pega a retentativa sem querer do modelo. Com menos de 2 minutos, a resposta é "já está lançado" e não grava, nem com `repetir_mesmo_assim`: é a mesma chamada repetida porque a resposta se perdeu na rede (ADR 0030).
- Fora do MCP, só pelo app: compra parcelada, data futura, transferência, parcelas, importação, reembolso e tetos. Num lançamento importado, o MCP só muda descrição e categoria.
- `excluir_lancamento` é marcada como destrutiva (`destructiveHint`). A prévia grava no banco o hash de um código de uso único (`mcp_preview_delete`), e só `mcp_confirm_delete` com esse código exclui. Assim o modelo não exclui numa chamada só, e a regra vale igual no MCP remoto, que não guarda estado entre chamadas (ADR 0030).
- Descrições podem vir de terceiros (extrato, mensagem de Pix) e chegam ao modelo. Por isso vão numa linha só, com até 120 caracteres, e as instruções do servidor dizem que são dados, não ordens. O guia exige que `lancar`, `editar_lancamento` e `excluir_lancamento` sempre perguntem no Claude Code.

### Dados que saem (exceção à regra 5)
A regra 5 diz que a IA do app nunca recebe dados do banco. Aqui é o contrário, de propósito: o MCP existe para o Claude ler os dados e responder.

O que limita:
- só roda no PC da pessoa, com o login dela, e só quando ela usa o Claude Code;
- cada ferramenta devolve só o necessário: nome de conta e categoria, valor, data, descrição e o id do lançamento;
- não devolve id de conta nem o extrato bruto (`bank_description`), que só entra na busca;
- logs do servidor têm só o nome da ferramenta e o código do erro, nunca argumentos nem dados.

O app, o bot e o Financin continuam com a regra 5 como está.

## Consequências
- O Claude Code do PC passa a ler e lançar no app pelas mesmas regras do bot e do painel.
- O arquivo de sessão no PC vale como uma sessão aberta no navegador. Mitigação: validade de 30 dias no MCP, revogação no `pnpm mcp:sair` e no login novo, e a pasta Local do usuário.
- O que sai para a Anthropic depende do que a pessoa pede ao Claude. É escolha dela, registrada aqui.
- Testes: unitários com uma porta falsa (`src/testing.ts`) e integração contra o Supabase local (`tests/integration/mcp.test.ts`): login com TOTP, recusa de sessão sem 2FA, ponta a ponta das ferramentas e isolamento entre duas pessoas.
- Para o repositório público: copiar `apps/mcp`, este ADR, o guia `docs/mcp-local.md`, o teste de integração e as linhas do AGENTS.md, `package.json`, `vitest.config.ts` e `pnpm-lock.yaml`. Nada aqui tem dado real.
- O MCP remoto (Edge Function com OAuth) saiu na fatia 19: ADR 0030. Continua possível trocar o protocolo à mão pelo SDK oficial, se aprovado.
