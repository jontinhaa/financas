# 0017 — Agenda dos vigias

Status: aceito (2026-12-08)

## Contexto
Os vigias do ADR 0009 avisam sem a pessoa pedir, então alguém precisa rodá-los sozinho. O ADR 0009 deixou a escolha da agenda para um ADR próprio na fatia 6: pg_cron no banco ou GitHub Actions chamando uma Edge Function. As regras de cálculo vivem no `core` em TypeScript (regra 7 do AGENTS.md), então quem roda os vigias é uma Edge Function, não SQL.

## Decisão

### pg_cron + pg_net, a cada 15 minutos
- A rotina `monitors-tick` do pg_cron chama `private.invoke_monitors()` a cada 15 minutos. Essa função faz um `net.http_post` para a Edge Function `monitors`.
- A URL da função e o segredo ficam no **Vault** do Supabase (`monitors_url` e `monitors_secret`), nunca na migration. Sem os dois no Vault, a rotina não faz nada e não dá erro. É assim numa instância nova até alguém configurar.
- "Na hora" vira "em até 15 minutos". Para uso pessoal, com a caixa de avisos no app e o Telegram só na fatia 7, é suficiente.
- Os dois existem no plano Free do Supabase. São 2.880 chamadas por mês, longe do limite de invocações.

### A função `monitors`
- `verify_jwt: false`, porque quem chama é o banco, não uma pessoa. A função exige o header `x-monitors-secret`, comparado em tempo constante com o `MONITORS_SECRET` (um segredo de Edge Function). Segredo ausente ou com menos de 16 caracteres: a função recusa tudo (falha fechada).
- Para cada pessoa com algum vigia ligado (`monitor_users`):
  1. lê o retrato pelo banco (`monitor_snapshot`);
  2. valida com o schema do core;
  3. roda os vigias;
  4. grava os avisos (`save_alerts`, em lotes de 100).
- As três funções do banco são `security definer` e só o `service_role` executa. O filtro por pessoa fica num lugar só, no SQL, e o pgTAP confere. O retrato não leva o nome de quem deve (regra 5).
- **Idempotência pela chave de cada aviso** (`unique (user_id, dedupe_key)`). Por exemplo, `dup:<id>:<id>`, `budget:<categoria>:<mês>:80` e `close:<mês>`. Rodar de novo, ou duas rodadas se cruzarem, não repete aviso.
- A falha de uma pessoa não derruba as outras. O log só traz contagens, nunca id, valor ou texto.

### Quando cada vigia fala
- **Vigias de lançamento** (Coruja, Onça e Jabuti) olham os últimos 7 dias a cada rodada.
- **Vigias agendados** só falam no dia marcado, depois da hora da regra (`local_time`):
  - Arara, no dia 16;
  - Pirarucu, no `day_of_month`, que por padrão é o dia 1.
- Uma rodada perdida (função fora do ar) é recuperada em até 2 dias. Passado isso, o aviso daquele período não sai mais: um fechamento atrasado demais é mais ruído que ajuda.

### Retenção
A rotina diária `alerts-retention` apaga os avisos com mais de 180 dias, como a política de privacidade promete.

### Dispensar, não apagar
A pessoa não apaga aviso pela API: apagar a linha soltaria a trava da `dedupe_key`, e o mesmo aviso voltaria na rodada seguinte (o Jabuti, o mês inteiro). Ela **dispensa** (`dismissed_at`). Um trigger apaga o conteúdo na hora (`payload` vira `{}`), marca como lido e não deixa desfazer. Fica só a chave, com ids e mês e nenhum valor, até a retenção levar a linha.

## Alternativas rejeitadas
- **GitHub Actions com cron**: costuma atrasar, é desligado sozinho num repositório sem commit há 60 dias e põe o segredo no GitHub. Além disso, o repositório é público.
- **Trigger a cada lançamento** (pg_net no insert): uma importação de 300 linhas viraria 300 chamadas. Pode voltar na fatia 7, se o Telegram pedir resposta mais rápida, chamando a função uma vez por lote.
- **Vigias em SQL**: duplicaria as regras do core e faria o aviso discordar do painel.

## Consequências
- Configurar uma instância passa a ter dois passos a mais: `supabase secrets set MONITORS_SECRET=...` e dois `vault.create_secret` (`docs/instancia-propria.md`).
- No ambiente local, o seed põe no Vault a URL interna (`http://kong:8000/...`) e um segredo de desenvolvimento, igual ao do `supabase/config.jsonc`. Com o Supabase local ligado, os vigias rodam sozinhos.
- O runtime local só lê o `config.jsonc` e o código do `core` ao subir. Depois de mudar um dos dois, reinicie o contêiner das funções.
- O horário de silêncio, o resumo agrupado e o canal de cada vigia entram na fatia 7, na entrega pelo Telegram. A caixa de avisos do app não precisa deles, porque a pessoa abre quando quer.
