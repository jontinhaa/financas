# 0034 — Nome Fin4n e marca "o 4 que vira n"

Status: proposto (2026-12-17). Pedido do Jhonatan: o app passa a se chamar Fin4n, com ícone escuro e uma marca mais sofisticada. Ele escolheu a marca entre três opções.

## Contexto
O app se chamava "Finanças", um nome genérico, e o ícone (círculo com ondas sobre verde-escuro) era da identidade Igarapé, que o ADR 0033 trocou pelo tema Noite. O ícone verde ficou destoando do app preto.

As três opções foram feitas com o método da skill brand-identity (repositório fatihaydost/brand-identity-skill): uma ideia por marca, opções diferentes em pelo menos dois eixos (redondo ou reto, com ou sem cor, número ou nome), desenho em grade de 100, teste em 16 e 32 px e uma correção por rodada. Só o método foi usado; nenhum script da skill rodou e nada dela entrou no repositório.

## Decisão
- **Nome visível: Fin4n.** Troca onde a pessoa lê o nome: título da página, manifest da PWA, telas de entrada e de 2FA, Ajustes, política de privacidade, textos de conectar apps, assuntos e cabeçalho dos e-mails, aviso do Telegram de conexão de app, título do servidor MCP e o README e os guias.
- **Marca: o 4 e o n dividem a mesma haste**, então "4n" sai num traço só. Traço redondo (pontas e cantos arredondados), branco (`#f5f5f7`) sobre o preto do tema Noite, sem cor de destaque: o azul continua só para link e foco.
- **Ícone:** `apps/web/public/icon.svg`, fundo preto cheio e o "4n" reduzido a 88% para caber na zona segura do ícone maskable. Os PNGs (64, 192, 512, maskable 512, apple-touch 180) e o `favicon.ico` saem dele com `pnpm dlx @vite-pwa/assets-generator@2.0.0`, sem virar dependência.
- **Logotipo:** `apps/web/src/components/wordmark.tsx`, o nome desenhado em SVG com o mesmo traço e a mesma ligadura do ícone. Usa `currentColor` e tem nome acessível "Fin4n". Fica no cabeçalho, nas telas de entrada e na política de privacidade.

## O que não muda
Nomes internos continuam como estão, para não quebrar deploy, banco nem integrações: o repositório `financas-pessoal`, os pacotes `@financas/*`, o `name: 'financas'` do servidor MCP, os projetos do Supabase e da Vercel, variáveis de ambiente, objetos do banco e URLs. ADRs antigos e migrations mantêm "Finanças" como registro histórico.

## Consequências
- Os assuntos e o cabeçalho dos e-mails (`supabase/config.jsonc` e `supabase/templates/`) e o aviso do Telegram na função `mcp` só mudam na produção quando o Jhonatan aplicar a configuração do Auth e publicar a função de novo.
- No Claude, o nome do conector é o que a pessoa digitou ao adicionar; o título novo do servidor aparece onde o cliente mostrar o título.
- Quem já instalou a PWA pode ver o ícone antigo até o sistema atualizar o atalho.
