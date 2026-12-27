# AGENTS.md — Fin4n

Regras deste projeto para qualquer agente (Claude Code, Codex, Antigravity). O `CLAUDE.md` importa este arquivo; mantenha as regras gerais aqui.

**Se a pessoa quer instalar a própria instância do app** (e não mudar o código), siga o roteiro do [`INSTALAR.md`](INSTALAR.md). Ele diz o que você roda, o que a pessoa faz no navegador e como conferir cada etapa.

Antes de qualquer tarefa, leia `docs/produto.md` (o que o app faz), `docs/arquitetura.md` (como as peças se encaixam e o fluxo do login) e `docs/adr/` (por que cada decisão foi tomada). Antes de começar uma fatia, leia também `docs/roadmap.md` (as próximas fatias e o porquê). Como os agentes, skills e ganchos se organizam: `docs/harness.md`.
Não reabra uma decisão registrada em ADR sem avisar e explicar o motivo.

## Projeto

- O que é: app de finanças pessoais que roda no PC e no celular (PWA), com lançamento de gastos por bot do Telegram e IA aberta.
- Cliente: uso pessoal do Jhonatan + repositório público de portfólio (com dados fictícios).
- Tipo: cofre — Risco: alto (dinheiro, login ou dados pessoais)
- Público e tom dos textos: uso pessoal do Jhonatan (e quem vir o portfólio). Português do Brasil coloquial, frases curtas, sempre com o número e o próximo passo. Os vigias falam como personagens com nome e jeito próprios (humor leve, nunca bronca ou culpa, no máximo um emoji por mensagem). Regras completas no ADR 0009; nomes e falas definidos na fatia 6.

## Stack

- Backend: Supabase (Postgres + Auth + RLS + Edge Functions em Deno). Plano Free.
- Frontend: Vite + React + TypeScript + vite-plugin-pwa, Tailwind + shadcn/ui, Recharts.
- App Android: Expo SDK 58 + React Native em `apps/mobile/`, APK pelo GitHub Actions (ADR 0038). Tokens do design em `apps/mobile/src/theme/tokens.ts` (ADR 0039).
- Bot: Telegram, com grammY, rodando numa Edge Function via webhook.
- IA: Groq (gpt-oss, API compatível com OpenAI) como principal; gpt-oss no Amazon Bedrock como reserva; qualquer provedor no formato OpenAI por variável de ambiente (ADR 0019).
- Monorepo com pnpm workspaces (pnpm 12, Node 24, TypeScript 6 estrito). App em: `apps/web/`. Ferramentas no ADR 0010.
- Hospedagem: Vercel (PWA) + Supabase (banco, Auth e Edge Functions)

## Comandos


```
corepack enable pnpm   # uma vez por máquina (sem admin: --install-directory "$(npm prefix -g)")
pnpm install
pnpm dev               # app web local (http://localhost:5173)
pnpm test              # Vitest (TZ=UTC) + deno test das Edge Functions
pnpm test:watch
pnpm lint              # ESLint + Prettier --check
pnpm format            # Prettier --write
pnpm typecheck
pnpm build
pnpm --filter @financas/mobile test     # Jest do app Android (já entra no pnpm test)
pnpm --filter @financas/mobile bundle   # confere se o pacote do Android fecha (Metro + Hermes)
                       # APK de teste: mude apps/mobile/apk-teste.json (versão e o que mudou, que o app mostra) e dê push
pnpm supabase start    # banco local (Docker Desktop ligado)
pnpm supabase stop
pnpm test:db           # pgTAP: RLS, grants e hook de cadastro (Supabase ligado)
pnpm test:integration  # fluxo real contra o Supabase local (Auth, Edge Functions, Mailpit)
pnpm db:types          # regenera packages/app-data/src/lib/database.types.ts depois de mudar migration
pnpm mcp:entrar        # conecta o MCP local à conta (senha + 2FA; guia em docs/mcp-local.md)
pnpm mcp:sair          # desconecta e apaga a sessão do MCP deste PC
                       # conector do claude.ai (MCP remoto): guia em docs/mcp-remoto.md
```

Segredos (mesmo comando do CI, precisa do Docker):

```
docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f git /repo --redact --exit-code 1
```

No Git Bash do Windows, use `MSYS_NO_PATHCONV=1` e `$(pwd -W)` no lugar de `$PWD`.

## Comandos de verificação

O pente-fino roda estes comandos, nesta ordem, antes de entregar. Todos precisam passar.


1. `pnpm lint`
2. `pnpm typecheck`
3. `pnpm test`
4. `pnpm build`

## Estrutura

```
apps/web/              PWA
apps/mobile/           app Android em Expo (ADR 0038 a 0040)
apps/mcp/              ferramentas do MCP: servidor local (stdio) do Claude Code do PC (ADR 0029)
                       e o mesmo código servido pela função mcp (ADR 0030)
packages/core/         regras de negócio puras (sem banco, sem UI): parsers OFX/CSV,
                       parser de frase, fatura e parcelas, orçamento, previsão
packages/app-data/     portas, adaptadores do Supabase, domínio e hooks das telas, divididos entre
                       o site e o app (sem DOM)
supabase/migrations/   schema + RLS versionados
supabase/functions/    bot (Telegram), ia (adaptadores de provedor) e mcp (conector do Claude, ADR 0030)
supabase/seed.sql      dados FICTÍCIOS para demo e testes
docs/                  produto.md, roadmap.md, harness.md, arquitetura.md + adr/
.claude/               agentes e skills do projeto (mapa em docs/harness.md)
.github/workflows/     CI, backup, ping semanal
```

## Regras inegociáveis

1. **Dinheiro é inteiro em centavos** (`bigint` no banco, `number` inteiro no TS). Nunca `float`/`numeric` com casas decimais para cálculo. Formatação para R$ só na camada de UI.
2. **Fuso fixo `America/Belem`** para datas de lançamento, fechamento e vencimento de fatura.
3. **RLS em TODA tabela**, política `user_id = auth.uid()`. Toda migration que cria tabela também cria a política. Existe teste no CI que tenta ler como anônimo e como outro usuário.
4. **Nenhum segredo no código ou no git.** Só `.env.example` é versionado. Segredos de Edge Function vão via `supabase secrets set`.
5. **IA recebe o mínimo:** para lançar, só a frase digitada; para perguntas, só o texto da pergunta, que a IA traduz numa consulta estruturada para o core calcular (ADR 0009). Nunca dados vindos do banco: valores, totais, extrato bruto, nome de banco, nome de pessoa ou ID de conta. Há teste que inspeciona o payload.
6. **Parser local primeiro:** frases como "almoço 32 inter" são resolvidas por regras no `core`. A IA só entra quando o parser não entende.
7. **Toda regra de cálculo vive em `packages/core`** e tem teste unitário (Vitest). Edge Functions e UI só chamam o core.
8. **Importação idempotente:** cada lançamento importado guarda hash (data + valor + descrição + conta); reimportar não duplica.
9. **Dados reais nunca entram no repositório.** `seed.sql` e fixtures de teste são inventados.

## Convenções

- Código, nomes de tabelas e variáveis em inglês. Interface e mensagens do bot em português brasileiro.
- Toda decisão nova de arquitetura vira um ADR em `docs/adr/NNNN-titulo.md`.
- Validação de entrada com Zod (formulários, arquivos importados, payload do webhook).
- Dependência nova só com justificativa no pedido e aprovação do usuário.
- Textos visíveis em português do Brasil, no tom definido acima.
- Ação que muda a tela (salvar, remover, erro, abrir painel) leva o foco ao resultado ou anuncia numa região `aria-live` já montada antes da mudança; alvo de toque com no mínimo 44 px.
- Todo valor em reais lido de texto (frase, áudio, compartilhar, compra) passa pelo `parseBRL` do core e tem teste com `1.234`, `1.234,56`, `12.50`, `32,5`, `10x de 240` e número dentro do nome (`iphone 15 de 5000`).
- Mudou um comportamento descrito em ADR, na política de privacidade ou num texto que promete algo à pessoa: atualize o texto no mesmo commit. Dado novo guardado, prazo de guarda ou envio à IA entra na política de privacidade.
- Botões do app e callbacks do bot aguentam toque duplo e nova tentativa depois de falha: não duplicam registro nem apagam estado (desabilite durante o envio; grave com upsert ou chave natural).

## Postura

Atue como engenheiro de software sênior e engenheiro de dados sênior. Na prática, isso quer dizer:

- **Medir antes de otimizar.** Otimização só com número antes e depois (tempo, consultas, tamanho do bundle).
- **Dado entra uma vez só.** Toda ingestão é idempotente e tem chave natural ou externa; reprocessar não duplica nem perde.
- **Reaproveitar antes de criar.** Procure no `core`, nas migrations e nos ADRs se a regra já existe antes de escrever uma nova.
- **Transparente:** todo relatório de entrega separa o que foi verificado (com o comando que rodou), o que não foi e por quê.
- **Conclusivo:** termina com uma recomendação e o próximo passo, nunca só com opções.
- Quando a fatia mexe em banco ou ingestão, ouvir o `engenheiro-dados`; quando mexe em tela ou bot, o `designer-ux`. No Claude Code, chame os agentes; nos outros agentes (Codex, Antigravity), aplique o checklist de `.claude/agents/<nome>.md`. Eles desenham antes; o escritório revisa depois.

## Como trabalhar

- Uma sessão por fatia (lista abaixo). No Claude Code, use a skill `/fatia`. O loop, para qualquer agente:
  1. Retomar: `.escritorio/estado.md`, `docs/roadmap.md` e os ADRs da fatia.
  2. Planejar: pareceres dos especialistas, plano e rascunho do ADR, aprovação do usuário.
  3. Construir: `core` com teste antes, depois migration com RLS e pgTAP, Edge Functions e UI.
  4. Verificar em loop: os comandos de verificação até ficarem verdes (3 voltas sem melhora: parar e relatar).
  5. Revisar (pente-fino), aplicar o aprovado, voltar ao passo 4; fechar com ADR aceito, status atualizado e passagem.
- Ao terminar uma fatia: verificações verdes e status atualizado abaixo. O commit só sai com o pedido do usuário (seção Git).
- Desenvolvimento local com `supabase start` (Docker). Nunca rodar migration direto na produção sem passar pelo local.

## Fatias (status)

- [x] 1. Fundação: monorepo pnpm, Supabase CLI local, CI (lint, typecheck, testes, gitleaks)
- [x] 2. Dados e login: schema, Auth com 2FA (TOTP), RLS + teste de RLS no CI, tabela de regras de alerta (ADR 0009)
- [x] 3. PWA básico: instalável, contas, categorias, lançamento manual (fila offline adiada, ADR 0013)
- [x] 4. Importação OFX/CSV (Itaú, Inter), deduplicação, fila de revisão, regras que aprendem, tags (ADR 0014)
- [x] 5. Cartão de crédito: fechamento, vencimento, parcelas nas faturas futuras, limite, pagamento como transferência (ADR 0015)
- [x] 6. Painel do mês: linha de ritmo, orçamento flexível, previsão, comparativo, reembolsos, receitas por origem, vigias automáticos e personagens (ADR 0009)
  - [x] 6a. Painel, orçamento, previsão, comparativo, receitas por origem e reembolsos (ADR 0016)
  - [x] 6b. Vigias automáticos, agenda e personagens (ADR 0009 e 0017)
- [x] 7. Bot do Telegram: vínculo por link, lançamento por frase, alertas, /saldo e /mes, cartões com botões Confirmar/Editar/Desfazer e fila de revisão no bot (ADR 0009 e 0018)
  - [x] 7a. Vínculo, lançamento por frase com botões, /saldo, /mes e /revisar (ADR 0018)
  - [x] 7b. Avisos dos vigias pelo Telegram: horário de silêncio, resumo agrupado e canal por vigia
- [x] 8. IA: reserva do parser, perguntas estruturadas no app e no bot (ADR 0009), roteador de provedores Groq → Bedrock com opt-in por pessoa, teste de payload mínimo (ADR 0019)
- [x] 9. Produção: instância pessoal, backup criptografado semanal, ping anti-pausa, README de portfólio (ADR 0020)
  - [x] 9a. Código: backup conferido, ping, lembrete trimestral, política nova, README, licença
  - [x] 9b. Montagem: repositórios público e privado, Supabase, Vercel, segredos e primeira rodada do backup
- [x] 10. Financin: botão flutuante com chat que responde pelos dados do app, sem RAG (pergunta estruturada + core), continuações e conversa locais, "onde mais gastei" (ADR 0021)
- [x] 11. Financin que conversa: assunto achado no aparelho (categoria, tag, conta ou descrição), pergunta de volta com botões, parser que admite o que não entendeu, previsão, "quanto posso gastar", lista e maiores gastos, destaque do mês ao abrir e próximas perguntas (ADR 0023)
  - [x] 11a. Resolvedor de assunto, pergunta de volta, sobra do parser e quatro intenções novas
  - [x] 11b. Destaque ao abrir, próximas perguntas e comparação com o mesmo ponto do mês anterior

Próximas (detalhes, ordem e porta de decisão em `docs/roadmap.md`):

- [ ] 12. Open Finance via MeuPluggy (depende da prova de conceito)
- [ ] 13. Entrada na hora: lançar por voz no Telegram e pelo compartilhar do Android
  - [x] 13a. Áudio no Telegram: transcrição com consentimento, teto de 30 s e cota diária
  - [x] 13b. Compartilhar do Android: share target só de texto, prévia sem gravar nada (ADR 0013)
  - [ ] 13c. Notificações do banco (ADR 0025, proposto: espera a amostra real)
- [x] 14. Antes de comprar: "Cabe no bolso?" e geladeira de desejos, com a Preguiça (ADR 0026)
- [x] 15. Detectores: contas que voltam e raio-X do dinheiro perdido (ADR 0027)
- [x] 16. Ritual e cobrança: fechamento do mês em 5 minutos e cobrar com Pix (ADR 0028)
- [ ] 17. Nota fiscal item por item (NFC-e), começando por prova de conceito
- [x] 18. MCP local: o Claude Code do PC lê e lança no app como a própria pessoa (senha + 2FA uma vez, sessão fora do repo), 7 ferramentas pelo core, exclusão com confirmação (ADR 0029)
- [ ] 19. MCP remoto: o Fin4n como conector do claude.ai (celular, web e Claude Code), OAuth do Supabase com concessão própria e portão nas políticas, aprovação com 2FA, vale até cortar com aviso no Telegram, exclusão por código de uso único (ADR 0030)
- [ ] 20. Painéis e retrospectiva: aba Painéis e retrospectiva em telas, calculadas pelo core no aparelho, sem migration (plano dos painéis, seções 1 a 3)
  - [x] 20a (contratos). Período, entrada dos cálculos (InsightsInput, ajustes padrão achados pelo nome da categoria), catálogo de gráficos com status ready/soon/excluded, assinaturas finais das funções (ainda "não implementado"), links diretos (/paineis e /retrospectiva) e histórico inventado para testes
  - [x] 20a (dados). Funções dos painéis e da retrospectiva no core, histórico completo carregado no app com cache de 2 minutos, ajustes no aparelho, conquistas, desempenho abaixo de 300 ms com 20 mil linhas e auditoria contra a produção batendo no centavo (ADR 0035)
  - [x] 20b (telas). Aba Painéis com os 27 cartões em quatro grupos, período, ajustes e links diretos; Painéis no lugar de Categorias na barra (Categorias segue em Ajustes e em Lançamentos); retrospectiva em telas tipo stories, com toque, arrastar e teclado, e imagem de resumo gerada no aparelho (canvas, sem dependência nova); cores de gráfico no design system (ADR 0036)
- [x] 21. Lupa: busca em linguagem natural que leva à tela certa, busca local (BM25F + trigramas, fundidos por RRF, com sinônimos e erro de digitação), IA opcional que só escolhe ids entre as candidatas, trava no código, gabarito de 109 perguntas no CI e `pnpm lupa:avaliar` com a IA de verdade (ADR 0037)
- [ ] 22. App Android em Expo, por APK (ADR 0038 a 0051)
  - [ ] 22a. Base: vidro, abas, login com 2FA, sessão cifrada, bloqueio por digital, leitura de Início, Lançamentos, Contas e Painéis, APK de teste
  - [ ] 22b. Funções do site no app, com as animações, e as funções novas: dados sem internet (ADR 0043), lançar e livre por dia (0044), Financin único (0045), painéis, retrospectiva e Tua semana (0047), contas a pagar, orçamento, fechamento e te devem (0048); valores escondidos e avisos no aparelho (0049); widget, atalhos e compra avisada pelo banco (0050), acertos do QA (0051), atualização dentro do app (0041)
  - [ ] 22c. Revisão, QA no APK, avaliações e aposentadoria do site
- [ ] 23. Planos de compra: o desejo da geladeira vira plano, com custo real, recomendação, data e acompanhamento (ADR 0042)
  - [x] 23a. Core, migration e contratos do Financin
  - [x] 23b. Telas no app, "e se eu comprar?" e aviso quando a data anda (ADR 0046); a IA como reserva da frase fica para depois

## Design system

- Fonte da verdade: `apps/web/src/index.css` (tokens do tema Noite no `@theme`, escuro sempre, ADR 0033) e os componentes em `apps/web/src/components/ui/` (estilo shadcn, sobre radix-ui). Guia da direção e tabela de contraste: `docs/design.md`. Nome Fin4n e marca (ícone em `apps/web/public/icon.svg`, logotipo no componente `Wordmark`): ADR 0034.
- Use os tokens e as classes do design system; nada de cor, espaçamento, raio, sombra ou fonte fixos no código.
- Breakpoints: os padrões do Tailwind v4 (`sm` 40rem, `md` 48rem, `lg` 64rem, `xl` 80rem). Telas pensadas primeiro para o celular.

## Crédito Koraki

- O rodapé de todas as páginas termina com "Feito por" seguido do logo horizontal da Koraki, os dois dentro de um só link para `https://korakitech.com` (`target="_blank" rel="noopener"`). A imagem leva `alt="Koraki"`, para o link ser lido como "Feito por Koraki". Neste app (PWA), o crédito vai na tela "Sobre" ou "Configurações".
- Arquivos em `koraki-marca-final/` (não edite; regras em `koraki-marca-final/GUIA.md`). Use `svg/koraki-horizontal-fundo-escuro.svg` em rodapé escuro e `svg/koraki-horizontal-fundo-claro.svg` em rodapé claro. Em fundo de cor média, use a versão de uma cor que der mais contraste (`*-1cor-noite` ou `*-1cor-creme`).
- O logo tem no mínimo 96 px de largura, sem esticar, girar, sombra ou contorno. Deixe um respiro de pelo menos metade da altura do símbolo entre o texto e o logo.
- O texto "Feito por" segue a fonte, o tamanho e a cor dos outros textos do rodapé, sem sublinhado. O hover fica discreto (opacidade) e só em `(hover:hover) and (pointer:fine)`.

## Segurança e dados

- Nunca ler nem editar `.env`; os nomes das variáveis ficam em `.env.example`, sem valores reais.
- Segredo nunca vai para variável com prefixo público (`PUBLIC_`, `NEXT_PUBLIC_`, `VITE_`, `EXPO_PUBLIC_`).
- Nada de dado pessoal em log, URL, analytics ou commit.
- O app não faz pagamentos (fora do escopo). Se um dia fizer, valem as regras de pagamento do tipo cofre do escritório.
- Totais, saldos, faturas e previsões são calculados pelo `core`; valor vindo do navegador ou do bot é só entrada a validar.
- Webhooks são idempotentes: o mesmo update do Telegram (reenviado quando falha) não duplica lançamento nem mensagem.
- Toda leitura e escrita confere se o usuário logado pode acessar aquele registro; admin é conferido no servidor.
- Banco com RLS (ou regras equivalentes) em toda tabela exposta; chave de serviço só no servidor.
- Login, cadastro, recuperação de senha e criação de pagamento têm rate limit.
- LGPD: coleta mínima, finalidade clara, consentimento registrado quando for a base legal, canal para a pessoa pedir acesso, correção e exclusão.
- Webhook do Telegram confere o header `X-Telegram-Bot-Api-Secret-Token` e só aceita o chat vinculado; o resto é ignorado sem resposta.

## Git

- Commits em Conventional Commits (`feat:`, `fix:`, `test:`, `chore:`, `docs:`), com a descrição em português (por exemplo `feat(core): adiciona parser de frase`).
- Não fazer commit nem push sem o usuário pedir.

## Escritório

- Ao fim de cada entrega, o pente-fino automático revisa as mudanças com os revisores e pede aprovação; correções só depois do "aplica".
- Só ajustes mecânicos (formatação, typo, import sem uso) são corrigidos sem perguntar.
- Achados que se repetem viram regra neste arquivo pela `/escritorio:retro`.
