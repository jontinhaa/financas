# Fin4n

App de finanças pessoais com app Android (Expo) e site (PWA). Você importa o extrato do banco, lança um gasto por frase ("almoço 32 inter") no app ou no Telegram, e o app mostra o ritmo do mês, o orçamento e a previsão do saldo. Vigias com nome e personalidade avisam quando algo sai do normal.

> Este repositório é o portfólio. Todos os dados que aparecem aqui (seed e fixtures) são **fictícios**. A instância pessoal roda separada, num repositório privado (ADR 0020).

## Quer o seu?

Dá para ter o seu, de graça, nos planos gratuitos do Supabase, da Vercel e da Groq. Clone, abra o Claude (ou outro agente) na pasta e peça: "Leia o INSTALAR.md e me guie". Ele conduz etapa por etapa e confere cada uma. Quem cria as contas e digita as senhas é você. Detalhes em [`docs/instalacao.md`](docs/instalacao.md).

## O que ele faz

- **Importa OFX e CSV** (Itaú e Inter) sem duplicar: cada lançamento guarda um hash, e reimportar o mesmo arquivo não cria nada de novo.
- **Fila de revisão** na tela inicial, com regras de categoria que aprendem com as suas correções.
- **Lançamento por frase** no app e no bot do Telegram. Um parser local resolve quase tudo; a IA só entra quando ele não entende, e só para quem ligou.
- **Cartão de crédito de verdade**: fechamento, vencimento, parcelas nas faturas futuras, limite, e pagamento da fatura como transferência (não conta como gasto duas vezes).
- **Painel do mês**: linha de ritmo, orçamento flexível com alerta em 80%, previsão do saldo, comparativo por categoria, receitas por origem e reembolsos a receber.
- **Vigias automáticos**: cobrança repetida, gasto fora do padrão, teto do orçamento, tendência da quinzena e fechamento do mês, com horário de silêncio e aviso pelo Telegram.
- **Perguntas em linguagem natural** ("quanto gastei com mercado esse mês?"). A IA só traduz a pergunta, e quem calcula é o app: ela nunca vê um valor do banco.
- **App Android** em Expo, com o mesmo design escuro e de vidro, que lança sem internet sem dobrar e avisa quando tem versão nova (ADR 0038 a 0043 e 0052). O APK sai pelo GitHub Actions.
- **Planos de compra**: quanto custa, se vale a pena e quando dá para comprar ("quero um carro"), e o "e se eu comprar?" antes de fechar (ADR 0042 e 0046).
- **Contas a pagar** com vencimento, e reembolso recebido em partes (ADR 0048).
- **Painéis, retrospectiva e "Tua semana"**, e a lupa, uma busca que leva à tela certa (ADR 0036, 0037 e 0047).
- **Conector do Claude e do Muse** (MCP): o agente lê e lança pelo app, com login e 2FA da própria pessoa (ADR 0029 a 0031).
- **Financin**, o assistente do botão flutuante: uma conversa para perguntar ("onde mais gastei esse mês?", "e no mês passado?") e lançar, com as mesmas contas do painel. Sem RAG: a pergunta vira uma consulta estruturada e o cálculo fica no aparelho (ADR 0021).

| Painel do mês | Fatura do cartão | Avisos dos vigias |
| --- | --- | --- |
| <img src="docs/img/painel.png" width="260" alt="Painel do mês com gasto, receita, previsão de saldo e gráfico do ritmo de gastos"> | <img src="docs/img/fatura.png" width="260" alt="Fatura do cartão com total, valor pago, falta pagar e limite disponível"> | <img src="docs/img/avisos.png" width="260" alt="Avisos dos vigias Coruja e Pirarucu sobre cobrança repetida e fechamento do mês"> |

<sub>Capturas no celular, com os dados fictícios do `seed.sql`.</sub>

## Segurança

O app guarda a vida financeira de uma pessoa, então o login e o isolamento são o centro do projeto, e não um detalhe.

- **2FA obrigatório no banco, não só na tela.** Uma política RLS *restrictive* em toda tabela exige `aal2` no JWT: sem o segundo fator, a sessão não lê nem os próprios dados (ADR 0011).
- **Duas barreiras contra vazamento entre contas**: RLS por operação e FKs compostas `(id, user_id)`. Um lançamento só aponta para conta e categoria da mesma pessoa, mesmo com bug numa política (ADR 0012).
- **Testes que varrem o catálogo**: o pgTAP falha se qualquer tabela nova vier sem RLS, sem a política `aal2` ou aberta para o papel anônimo.
- **IA com payload mínimo**: só a frase digitada, com e-mail, CPF, telefone e números longos escondidos antes de sair. Um teste inspeciona o payload (ADR 0009 e 0019).
- **Dinheiro em centavos inteiros** e fuso fixo `America/Belem` em todo cálculo (ADR 0005).
- **Webhook do Telegram idempotente**, com header secreto e só o chat vinculado (ADR 0018).
- **Segredos fora do git**: gitleaks no histórico inteiro a cada push, e actions do CI fixadas por SHA.
- **Backup semanal criptografado com age**, conferido por uma restauração automática antes de ser guardado (ADR 0020).

## Arquitetura

```mermaid
flowchart LR
  subgraph Navegador
    PWA["PWA React<br/>(Vercel)"]
  end
  TG["Telegram"]
  subgraph Supabase
    Auth["Auth<br/>(senha, TOTP)"]
    Rest["PostgREST"]
    Fn["Edge Functions<br/>(Deno)"]
    DB[("Postgres<br/>+ RLS")]
  end
  IA["IA (Groq → Bedrock)<br/>só a frase"]
  Core["@financas/core<br/>(regras puras)"]

  PWA -- "JWT" --> Auth
  PWA -- "JWT" --> Rest
  PWA -- "JWT" --> Fn
  TG -- "webhook + segredo" --> Fn
  Rest --> DB
  Fn --> DB
  Fn -. "opt-in" .-> IA
  PWA -. importa .-> Core
  Fn -. importa .-> Core
```

Toda regra de cálculo (parsers, fatura, parcelas, orçamento, previsão e vigias) vive em `packages/core`, sem banco nem UI, com testes unitários. A web e as Edge Functions só chamam o core. O desenho completo, com o fluxo do login e o modelo de ameaças, está em [docs/arquitetura.md](docs/arquitetura.md).

## Stack

- **App Android:** Expo SDK 58 e React Native, em `apps/mobile/`.
- **Frontend:** Vite, React 19, TypeScript estrito, Tailwind v4, componentes no estilo shadcn/ui, Recharts e vite-plugin-pwa.
- **Backend:** Supabase (Postgres, Auth, RLS e Edge Functions em Deno), no plano Free.
- **Testes:** Vitest (core, web e scripts), `deno test` (funções), pgTAP (RLS, grants e hook de cadastro) e integração contra o Supabase local.
- **Monorepo:** pnpm workspaces, Node 24, ESLint e Prettier.

## Rodar no seu computador

Precisa de Git, Node 24, Docker Desktop ligado e o pnpm via Corepack.

```bash
git clone <endereço deste repositório> financas
cd financas
corepack enable pnpm
pnpm install
pnpm supabase start     # banco, Auth, funções e Mailpit em Docker
cp .env.example .env    # preencha com a API_URL e a PUBLISHABLE_KEY do `pnpm supabase status`
pnpm dev                # http://localhost:5173
```

Usuários de demonstração: `ana@exemplo.test` e `bruno@exemplo.test`, senha `Demo-Financas-2026`. No primeiro login, o app pede o cadastro do 2FA.

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:db            # pgTAP
pnpm test:integration   # fluxo real contra o Supabase local
```

Usa o Claude Code? As regras para o agente estão no [AGENTS.md](AGENTS.md), e o [guia da instância própria](docs/instancia-propria.md#0-com-o-claude-code-opcional) traz um pedido pronto para ele te guiar na montagem. Ao abrir uma sessão na pasta, um gancho traz do GitHub a versão mais nova da branch, só quando é seguro, e avisa quando não dá (ADR 0022).

Para subir a sua própria instância (Supabase, Vercel, bot, IA, backup), siga [docs/instancia-propria.md](docs/instancia-propria.md).

## Decisões

Cada decisão de arquitetura tem um ADR em [docs/adr/](docs/adr/), com o contexto, as alternativas descartadas e as consequências. Alguns pontos de partida:

- [0005 — Dinheiro em centavos e fuso fixo](docs/adr/0005-dinheiro-centavos-fuso.md)
- [0011 — Identidade e acesso](docs/adr/0011-identidade-e-acesso.md)
- [0012 — Modelo de dados e isolamento](docs/adr/0012-modelo-de-dados-e-isolamento.md)
- [0015 — Cartão, fatura e parcelas](docs/adr/0015-cartao-fatura-parcelas-transferencias.md)
- [0019 — Roteador de IA](docs/adr/0019-roteador-de-ia.md)
- [0020 — Produção, backup e ping](docs/adr/0020-producao-backup-e-ping.md)
- [0021 — Financin, chat sem RAG](docs/adr/0021-financin-chat.md)

## Licença

[MIT](LICENSE). Feito por [Koraki](https://korakitech.com).
