# 0026 — Antes de comprar: "Cabe no bolso?" e geladeira de desejos

Status: aceito (2026-12-13). Fatia 14 do roadmap (ideias 1 e 4). Reaproveita a fatura e as parcelas (ADR 0015), o histórico do painel (ADR 0016), a agenda dos vigias (ADR 0017), os botões do bot (ADR 0018) e a voz dos personagens (ADR 0009). A regra 5 do AGENTS.md não muda. A folga da compra à vista neste mês usa a previsão do mês (ADR 0055).

## Contexto
A vontade de comprar parcelado é o momento em que o app mais ajuda, e hoje ele não diz nada antes da compra: só registra depois. O `core` já sabe em qual fatura cada parcela cai e qual é a média de receitas e gastos. Faltava juntar as duas coisas numa resposta curta, e dar um lugar para guardar a vontade sem comprar na hora.

## Decisão

### "Cabe no bolso?" (`core/purchase/simulate.ts`)
`simulatePurchase` encaixa uma compra hipotética nas próximas faturas **sem gravar nada**. A folga de cada mês é medida, não inventada:

```
folga = receita média − gasto médio fora do cartão − faturas previstas de todos os cartões − parte da compra
```

- As médias são dos meses de histórico do painel (até 3, `historyMonths`), sem transferência e sem reembolso (`purchaseHistory`).
- A fatura prevista de um cartão num mês é o maior valor entre o que ela já tem e as parcelas já marcadas + o gasto médio do cartão sem parcela.
- **Atualização (ADR 0042):** parcela que o banco ainda não trouxe ("3 de 10" gravada, faltam 7) também conta, nas faturas seguintes e no limite livre, como nos painéis (ADR 0035). Antes ela ficava de fora, e a resposta podia dizer que cabia quando não cabia.
- Veredito: `fits` (folga ≥ 10% da receita média em todos os meses), `tight` (entre 0 e 10%), `no_fit` (folga negativa ou a compra passa do limite livre), `limit_only` (sem receita no histórico, mas cabe no limite) e `unknown` (sem receita e sem limite).
- Quando aperta ou não cabe pela folga, testa esperar até 6 meses e diz o primeiro mês em que caberia.
- "Linha das parcelas": a parcela em andamento que acaba primeiro e quanto ela libera por mês.
- À vista com desconto × parcelado (`compareCashOffer`): economia, desconto em % e a taxa mensal implícita (bisseção, só inteiros). Se à vista deixa o mês no vermelho, diz isso.
- Tudo em centavos inteiros. Os textos sempre dizem "pela média": é estimativa.

### Frases no bot (`core/purchase/phrase.ts`)
`parseBeforeBuying` roda **antes** do parser de lançamento, só por regras (regra 6):
- compra: "posso comprar um celular de 2400 em 10x no inter?", "cabe um fone de 300?", "à vista 2200 ou 10x de 240?";
- desejo: "quero um fone de 300", "guarda na geladeira um tênis de 450". "Quero saber…" não é desejo.

A conta vem do nome digitado (nome mais longo vence; dois nomes diferentes = ambíguo). Parcelado sem cartão nomeado usa o único cartão ou pergunta qual. **A IA não entra nesta fatia**: frase que o parser não entende segue o caminho de antes (lançamento ou pergunta).

### Geladeira de desejos
- Tabela `wishes` com RLS por dono e a restrictive `aal2`: nome (1 a 80), valor, parcelas e conta opcionais, status (`waiting`, `still_want`, `gave_up`, `bought`), `remind_on` (padrão: hoje em Belém + 7) e `decided_on`, preenchido por trigger. Grants por coluna: a pessoa não grava `user_id` nem `decided_on`.
- O vigia **`wish_check`**, da **Preguiça 🦥**, roda na mesma rodada dos outros (pg_cron a cada 15 min) e pergunta às 19h do dia marcado, com até 30 dias de atraso tolerado. A chave de dedupe é `wish:<id>:<remind_on>`. O aviso guarda só id, valor e data.
- No Telegram, cada lembrete vai numa mensagem própria, com os botões [Ainda quero] [Desisti] [Comprei] (até 3 por rodada; o resto vai no resumo). "Ainda quero" roda o "Cabe no bolso?" e encerra os lembretes. Botão repetido, de outra pessoa ou de desejo já decidido não muda nada.
- Placar do ano: a soma dos desejos que esfriaram (`wishScoreboard`), por `decided_on` em Belém.
- No app: a tela **Antes de comprar** (simulador e geladeira), um cartão no Início, um link na fatura do cartão e o aviso com o link "Ver a geladeira".

### Privacidade
O nome do desejo fica no banco, no app e no chat da própria pessoa. Ele **nunca** vai à IA, ao payload do aviso nem a log: a função dos vigias busca o nome só na hora de montar a mensagem (`claim_telegram_alerts`), como já fazia com descrição e conta. A política de privacidade ganhou o item e a versão `2026-12-13`; `export_my_data` passou para a versão 8, com os desejos.

## Consequências
- **Ordem de publicação: as Edge Functions sobem antes da migration.** O retrato dos vigias (`monitor_snapshot`) passa a ter `wishes`, e a função antiga recusa campo a mais (schema estrito). A nova aceita o retrato com e sem o campo (`.default([])`).
- Quem já tinha conta ganha o vigia `wish_check` pelo backfill da migration; quem se cadastrar ganha pelo `handle_new_user`.
- A simulação lê os lançamentos dos cartões inteiros e os 3 meses do painel. No volume de uma pessoa, isso é o mesmo custo da tela da fatura.

## Fica para depois
- Intenções "cabe no bolso" e "quero" no Financin (o app já tem a tela; o chat do app segue respondendo só perguntas).
- IA como reserva das frases de compra (só se o parser falhar muito no uso real).
- Botão "Guardar na geladeira" na resposta da simulação, ligação entre o desejo e o lançamento da compra, "Comprei" já abrindo o lançamento preenchido e mais de um lembrete por desejo.

## Alternativas recusadas
- **Gravar a simulação**: não há o que guardar; refazer a conta é barato e sempre usa os dados de hoje.
- **Lembrete por agenda própria (um cron só da geladeira)**: duplicaria claim, silêncio, resumo e canal. O vigia reaproveita tudo isso.
- **Mandar o nome do desejo no aviso**: deixaria um texto livre da pessoa guardado em `alerts`, que tem outra retenção. O nome é lido na hora do envio.
