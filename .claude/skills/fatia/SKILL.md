---
name: fatia
description: Conduz uma fatia do roadmap do Finanças de ponta a ponta, em loop - retomar, planejar com os especialistas (engenheiro-dados e designer-ux), construir, verificar até ficar verde, revisar com o pente-fino e fechar. Use quando o usuário disser "/fatia", "bora a fatia 12", "começa a próxima fatia", "toca a prova do Open Finance" ou pedir para executar um item do docs/roadmap.md.
when_to_use: Início ou retomada de qualquer fatia ou prova de conceito listada em docs/roadmap.md. Não use para correções pontuais fora do roadmap.
argument-hint: "[número da fatia ou nome; vazio = a próxima do roadmap]"
---

# Fatia — o loop de execução

Esta skill só define a **ordem** e o **critério de pronto**. As regras de conteúdo vivem em outro lugar e não são copiadas aqui:

- Regras inegociáveis, Postura, comandos e convenções: `AGENTS.md`.
- O que fazer em cada fatia e o porquê: `docs/roadmap.md`.
- Decisões passadas: `docs/adr/`. Não reabrir ADR sem avisar e explicar.
- Mapa do harness: `docs/harness.md`.

Se houver conflito entre esta skill e o `AGENTS.md`, vale o `AGENTS.md`. Avise o usuário para corrigir a skill.

## 1. Retomar

1. Se existir `.escritorio/estado.md`, rode `escritorio:passagem` no modo retomar.
2. Sem argumento, "a próxima fatia" é o primeiro item desmarcado (`- [ ]`) da lista de fatias no `AGENTS.md`, pulando as marcadas como adiadas. Leia a seção dela em `docs/roadmap.md` e os ADRs que ela cita.
3. Rode `git status` e `git log --oneline -5`: a árvore precisa estar limpa ou com mudanças conhecidas. Se houver mudança desconhecida, pergunte antes de seguir.

## 2. Planejar

1. Decida quais especialistas a fatia pede e chame-os **em paralelo**, numa única mensagem:
   - mexe em banco, migration, ingestão ou cálculo pesado → agente `engenheiro-dados`;
   - mexe em tela, chat (Financin) ou bot → agente `designer-ux`;
   - abre caminho fora da RLS, guarda dado pessoal novo ou fala com terceiro → também o `auditor-dados` do escritório, já no planejamento (não só na revisão);
   - nenhum dos casos (prova de conceito só de script, por exemplo) → nenhum ou só o de dados.

   No pedido a cada um, inclua: a seção do roadmap, as perguntas em aberto da fatia e o que você já sabe do código. Peça o parecer no formato definido no agente.
2. Consolide os pareceres. Onde discordarem, decida e registre o porquê.
3. Entre no modo de planejamento. O plano traz:
   - contexto;
   - arquivos;
   - o que reaproveitar (com caminho);
   - o rascunho do ADR quando houver decisão nova;
   - a verificação;
   - a **definição de pronto** abaixo, adaptada à fatia.
4. Faça uma revisão adversarial do próprio plano antes de mostrar: o que já existe e eu ia recriar? Onde dado pode duplicar ou se perder? Qual é o plano B?
5. Espere a aprovação do usuário.

## 3. Construir

Se a fatia tem migration ou Edge Function, rode antes `pnpm supabase status`: `db:types`, `test:db` e `test:integration` precisam do Supabase local (Docker ligado). Se estiver desligado, avise o usuário agora, não no fim.

Ordem: `packages/core` (teste antes da regra) → migration com RLS e teste pgTAP → `pnpm db:types` → Edge Functions → UI e bot.

- Tarefa mecânica em muitos arquivos (renomear, trocar import, formatação): delegue ao `ajudante-rapido`.
- Dependência nova só com justificativa e aprovação do usuário.
- Dado real nunca entra no repositório; fixtures são inventadas.

## 4. Verificar (loop)

Rode, nesta ordem, e só avance quando o anterior passar:

1. `pnpm lint`
2. `pnpm typecheck`
3. `pnpm test`
4. `pnpm build`
5. Se houver migration: `pnpm test:db`. Se houver Edge Function ou fluxo com Auth: `pnpm test:integration`. Os dois precisam do Supabase local ligado; se o Docker estiver desligado, diga que não rodou, não finja.

Falhou? Corrija a causa (não o teste) e rode de novo a partir do passo que falhou. Conte as voltas: se **3 voltas seguidas** não reduzirem o número de falhas, pare e relate o erro, o que tentou e sua hipótese.

## 5. Revisar (loop)

1. Rode `escritorio:pente-fino`. Ele já roda os 4 comandos de verificação.
2. Ajustes mecânicos são corrigidos sem perguntar. O resto espera o "aplica" do usuário.
3. Depois de aplicar, o próprio pente-fino confere de novo os 4 comandos. Rode por fora só o que ele não cobre (`test:db`, `test:integration`) quando a correção mexeu em migration ou função. O pente-fino só roda inteiro de novo se a correção for grande.

## 6. Fechar

Definição de pronto. Cada item fica marcado ou como **N/A com o motivo** (por exemplo, "N/A: fatia só de tela, sem tabela"). Nada fica em branco.

- [ ] Os comandos de verificação verdes, com os comandos citados no relatório
- [ ] Regra de cálculo nova no `core`, com teste
- [ ] Tabela nova com RLS, `aal2`, grants por coluna e teste pgTAP
- [ ] ADR escrito ou atualizado para "aceito"
- [ ] Status da fatia marcado no checklist do `AGENTS.md` (o status só existe lá)
- [ ] Nenhum segredo nem dado real nas mudanças: depois do `git add`, rode o gitleaks do `AGENTS.md` trocando `git /repo` por `git --staged /repo` (precisa do Docker)
- [ ] `escritorio:passagem` rodado

**Prova de conceito** (como a do Open Finance) tem definição de pronto própria:

- [ ] O script e as funções puras dele verdes nos 4 comandos de verificação
- [ ] O relatório responde a cada critério da porta de decisão do `docs/roadmap.md`, com número
- [ ] Toda saída com dado real fica em `dados-reais/` (fora do git); na conversa entra só o agregado
- [ ] O resultado (aprovou ou reprovou, e por quê) registrado no `docs/roadmap.md`; o ADR só é escrito se aprovou

Relatório final (Postura do `AGENTS.md`): o que foi feito, o que foi verificado e com qual comando, o que não foi verificado e por quê, e a recomendação do próximo passo.

**Commit e publicação só com o OK explícito do usuário.** Peça separadamente:

- Commit: Conventional Commits em português, sem linhas de atribuição. Antes do push, rode `git fetch`, porque o remoto pode ter commits de documentação.
- Migrations na produção: `pnpm supabase db push`, só depois de testar no local. O comando pede confirmação: só confirme com o OK do usuário.
- Edge Functions: `pnpm supabase functions deploy <nome>`, só com OK.
- Segredos: sempre `pnpm supabase --workdir <pasta-vazia> secrets set --remote=<ref> ...`, nunca na pasta do projeto. O motivo e os comandos estão em `docs/instancia-propria.md`.
- O front publica sozinho na Vercel a partir do `origin/main`.
