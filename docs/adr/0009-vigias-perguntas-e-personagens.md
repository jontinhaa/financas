# 0009 — Vigias automáticos, perguntas estruturadas e personagens (inspiração Pierre)

Status: aceito (2026-12-07)

## Contexto
O Pierre (CloudWalk) é a referência brasileira de "pergunte em vez de procurar": agentes que monitoram as contas e avisam sem a pessoa pedir, chat em linguagem natural e confirmação explícita antes de qualquer ação. O usuário escolheu trazer quatro ideias dele e dar personalidade aos textos.
O Pierre faz isso com IA em cima do extrato inteiro. Aqui isso esbarra no ADR 0004 (IA recebe o mínimo) e na regra 6 (parser local primeiro). Este ADR adapta as ideias sem abrir mão disso.
Fontes: https://lp.pierre.finance/ · https://apps.apple.com/br/app/id6749781755 · https://www.letsmoney.com.br/noticias/cloudwalk-pierre-ia-multiagente-financas-pessoais/

## Decisão

### 1. Vigias automáticos são regras, não IA
- Cada vigia é uma função pura em `packages/core/src/monitors/` com teste: recebe lançamentos e orçamento e devolve alertas. Sem IA, sem rede.
- Três ritmos:
  - **Na hora / diário:** cobrança possivelmente duplicada (mesmo valor + descrição parecida + até 3 dias), gasto fora do padrão da categoria, teto do orçamento em 80% e 100%.
  - **Quinzenal:** tendências — categorias acelerando em relação à média dos meses anteriores.
  - **Mensal:** fechamento do mês, comparativo por categoria e previsão do próximo.
- Entrega pelo Telegram (canal principal) e no app.
- Anti-ruído, porque alerta demais faz a pessoa silenciar tudo: horário de silêncio (padrão 22h–7h em America/Belem), agrupamento num resumo quando houver vários e nunca o mesmo alerta duas vezes (chave de idempotência por alerta).

### 2. "Pergunte do seu jeito": a IA só traduz a pergunta
- Primeiro, o parser local do `core` tenta entender padrões comuns ("quanto gastei com mercado esse mês").
- Se não entender, a IA recebe **só o texto da pergunta** e devolve uma consulta estruturada (intenção + período + texto da categoria), validada com Zod.
- O `core` resolve a categoria localmente, calcula e monta a resposta com um modelo de texto pronto, na voz do personagem.
- Resultado: a IA **só recebe o texto que a pessoa digitou, nunca dados vindos do banco** (valores, totais, lista de categorias, contas). É mais estrito que o ADR 0004, que permitia enviar totais agregados. O teste de payload da fatia 8 cobre o corpo da requisição e o prompt de sistema.
- Limite honesto: o que a pessoa digita vai como está. Se ela escrever um nome ou um valor na pergunta, isso chega ao provedor. A fatia 8 avalia mascarar sequências numéricas longas e e-mails antes do envio, e a tela de privacidade lista Groq e Amazon como operadores.

### 3. Confirmar com botões
- No Telegram, todo lançamento por frase volta como cartão com botões inline: **Confirmar**, **Editar categoria**, **Desfazer**. Ao tocar, a própria mensagem é editada com o resultado.
- `callback_data` carrega só um id curto e opaco (nunca valor nem descrição). Cada `callback_query` é processada uma vez só (idempotência) e só do chat vinculado (ADR 0003).
- A fila de revisão também pode ser resolvida pelo bot, um cartão por lançamento.

### 4. Rotinas próprias (v2, com dados preparados agora)
- A pessoa cria lembretes como "toda segunda, quanto gastei com delivery".
- A tabela de regras de alerta nasce na fatia 2 já com: tipo (embutida ou da pessoa), agenda (diária, semanal ou mensal + hora), filtro em JSON validado por Zod, canal, personagem e ativo/inativo. Os vigias do item 1 são as regras embutidas.

### 5. Personagens com nome
- Cada vigia é um personagem com nome e jeito próprios. Os nomes são **nossos**: não reusamos os do Pierre (Albert, Sherlock, Julius etc.), que são a marca deles.
- Regras de voz, para todos:
  - frase curta, português do Brasil coloquial;
  - sempre traz o número e o próximo passo possível;
  - humor leve é bem-vindo, bronca e culpa não;
  - emoji no máximo um por mensagem.
- Nomes e falas de cada personagem são definidos com o usuário na fatia 6, num catálogo único de textos (um arquivo só, fácil de revisar).

## Consequências
- A IA continua opcional: sem Groq e sem Nova, vigias e perguntas comuns funcionam pelo parser.
- O que muda nas fatias:
  - fatia 2: tabela de regras de alerta;
  - fatia 6: vigias e catálogo de personagens;
  - fatia 7: botões e fila no bot;
  - fatia 8: perguntas estruturadas.
- A agenda dos vigias (pg_cron ou GitHub Actions chamando uma Edge Function) é decidida num ADR próprio na fatia 6.
- Rejeitado do Pierre: Open Finance como única entrada (ADR 0007), agente que faz compras (fora do escopo), coleta de CPF e telefone no cadastro (aqui só e-mail) e limites de mensagens.

## Atualização (2026-12-08, fatia 6b)
- **Personagens** (escolha do Jhonatan): bichos da Amazônia, um por vigia, no catálogo único `packages/core/src/monitors/catalog.ts`.

  | Vigia | Personagem | Jeito |
  |---|---|---|
  | cobrança repetida | Coruja 🦉 | olho vivo, desconfia com educação |
  | gasto fora do padrão | Onça 🐆 | faro fino para o que foge do normal |
  | teto do orçamento | Jabuti 🐢 | calmo, devagar e sempre |
  | tendência da quinzena | Arara 🦜 | tagarela, conta como a quinzena vai |
  | fechamento do mês | Pirarucu 🐟 | o grandão que fecha o mês |

  O emoji do personagem é o único da mensagem. O teste do catálogo confere as regras de voz: no máximo um emoji, sempre um número, nenhuma palavra de bronca.
- **Coruja**: além de mesmo valor, mesma descrição e até 3 dias, ignora dois casos:
  - **lote**: três ou mais compras iguais em poucos dias;
  - **hábito**: a mesma compra em 2 ou mais outros dias nos 30 dias antes.

  Sem isso, o café de todo dia viraria "cobrança repetida". A assinatura mensal cobrada duas vezes continua sendo pega.
- **Onça**: um gasto maior que o dobro da média por lançamento da categoria nos 3 meses da média. Precisa de pelo menos 4 gastos de histórico e de R$ 30 de diferença.
- **Jabuti**: o mesmo `budgetProgress` do painel. Avisa só o nível mais alto (80% ou 100%).
- **Arara**: roda no dia 16 e compara os dias 1–15 com os mesmos dias da média. Fala das categorias 30% ou mais acima e com pelo menos R$ 50 a mais. No dia 1, quem fala é o Pirarucu.
- **Pirarucu**: fecha o mês anterior. A "previsão do próximo" é a média de gasto dos últimos meses, dita como média; a previsão com saldo e faturas fica no painel.
- Agenda, idempotência e retenção: ADR 0017. Os avisos chegam na caixa de avisos do app e, desde a fatia 7b, também no Telegram, com horário de silêncio, resumo agrupado e canal por vigia (atualização do ADR 0017).
