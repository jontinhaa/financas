# 0018 — Bot do Telegram: vínculo por link, API direta e funções por pessoa

Status: aceito (2026-12-08). Substitui em parte o ADR 0003 (vínculo e biblioteca).

## Contexto
O ADR 0003 escolheu o Telegram como canal do bot, com grammY numa Edge Function e vínculo por um código de 6 dígitos (`/vincular 482913`). O ADR 0009 pediu o lançamento por frase com os botões Confirmar, Editar e Desfazer, e a fila de revisão pelo bot. Na fatia 7 apareceram três problemas:
- O código de 6 dígitos tem só 1 milhão de combinações. Ele precisaria de trava por chat, e a própria migration da fatia 2 já sugeria o link direto.
- O grammY repetiria o que já fazemos: o payload do webhook é validado com Zod (AGENTS.md), e as funções testam com dependências injetadas, sem rede.
- O bot roda com a chave de serviço, sem uma pessoa logada. As RPCs do app dependem de `auth.uid()`.

## Decisão

### Vínculo por link de uso único
- Em Ajustes › Telegram, o app chama `create_telegram_link_code()`. A função devolve, uma vez, um token de 128 bits em base64url (22 caracteres), válido por 10 minutos. Ela continua com o limite de 5 por hora e o evento de segurança. O banco guarda só o SHA-256.
- O app abre `https://t.me/<bot>?start=<token>`. A pessoa toca em Iniciar, e o bot recebe `/start <token>`.
- `telegram_link_chat` vincula num único `update`, que confere o hash e a validade e apaga o código. O token vale uma vez. Chat que já tem dono não troca de dono. As tentativas têm limite de 10 por hora por chat, só para conter carga: com 128 bits, não há o que adivinhar.
- Gerar, vincular e desvincular ficam no histórico de segurança (`telegram_code_created`, `telegram_linked`, `telegram_unlinked`). Desvincular vale pelo `/sair` e por Ajustes. Em Ajustes, o app chama `unlink_my_telegram()`, e a pessoa não tem mais `DELETE` direto na tabela, então nenhum desvínculo fica sem rastro.

### API do Telegram direta, sem grammY
- O update passa por Zod (`supabase/functions/telegram/update.ts`). Só são tratados `message` e `callback_query` de **chat privado**. O resto recebe 200 e é ignorado, para o Telegram não reenviar.
- O handler é puro: o banco (`BotStore`) e o Telegram (`TelegramApi`) entram injetados. O `index.ts` faz o `fetch` para a Bot API, com o endereço configurável (no local, uma porta que não responde).
- As mensagens vão em texto puro, sem `parse_mode`: o que a pessoa digitou nunca vira marcação.
- Nenhuma dependência nova.

### Quem é a pessoa
- O `user_id` vem **sempre** do chat vinculado (`telegram_user_for_chat`), nunca da mensagem. A allowlist é a própria tabela `telegram_links`, então o `TELEGRAM_ALLOWED_CHAT_ID` sai. A instância pode ter várias contas isoladas (ADR 0012).
- Chat sem vínculo só consegue vincular. Fora isso, o bot não responde nada.
- O bot chama funções `security definer` com `p_user_id`, que só o `service_role` executa. É o mesmo padrão dos vigias (ADR 0017): `bot_context`, `bot_balance_rows`, `bot_entry`, `bot_review_next`, `bot_create_entry`, `bot_confirm_entry` e `bot_undo_entry`. O `/mes` reusa o `monitor_snapshot`. O filtro por pessoa fica no SQL, e o pgTAP confere.

### Lançamento por frase
- O parser local do core (`packages/core/src/phrase/`) entende:
  - valor;
  - conta pelo nome;
  - data ("ontem", "dia 5", "05/12");
  - receita ("recebi", "+");
  - categoria, pela regra aprendida ou pelo nome.
  Compra parcelada fica no app por enquanto. A IA (fatia 8) só entra quando o parser não entende.
- Duas contas diferentes na mesma frase ("almoço 32 inter nubank") são ambíguas, e o bot pede de novo. Data sem ano ("20/12") é a mais recente que não está no futuro; com ano no futuro, é recusada.
- Frase sem conta usa a última conta do bot (`telegram_links.last_account_id`).
- O lançamento entra **pendente** (`source = 'telegram'`, `status = 'pending_review'`). Se a pessoa não tocar em nada, ele espera na fila de revisão do app, e nada vira gasto sem ela ver.
- O cartão tem **Confirmar**, **Editar categoria** e **Desfazer**. O toque edita a própria mensagem. Confirmar ensina a regra, como a revisão do app.
- Desfazer só apaga o que veio do bot e ainda está pendente. Um botão forjado não apaga lançamento do extrato nem um já confirmado.

### Botões e idempotência
- `callback_data` = `<modo><ação>:<uuid em base64url>[:<uuid>]`, até 48 bytes. Leva só ids opacos, nunca valor nem descrição. Um cliente modificado pode mandar qualquer dado, então cada id passa pelo filtro por pessoa.
- Cada `update_id` é reivindicado em `private.telegram_updates` antes de agir. Um update reenviado não age de novo. A regra é no máximo uma vez: se a função cair no meio, a pessoa manda de novo, mas nada duplica. As linhas somem em 2 dias (pg_cron).
- Os botões também são idempotentes pelo estado: um toque duplo em Confirmar responde "já estava confirmado". Na revisão, o próximo cartão só sai quando a confirmação acontece de fato. Pular não muda nada no banco: no toque duplo, o Telegram recusa a segunda edição (mesmo texto), e o próximo cartão não sai duas vezes.
- `bot_confirm_entry` recusa uma categoria de tipo diferente do lançamento (receita num gasto), mesmo vinda de um botão forjado.

### Fila de revisão pelo bot
- O `/revisar` mostra um pendente por vez, com a categoria sugerida pelas regras.
- Ficam só para o app os casos em que a revisão de lá tem uma saída que o bot não tem:
  - pagamento de fatura importado, que vira transferência;
  - importado com possível duplicado: mesma conta, mesmo valor, até 3 dias.
  O bot conta esses e diz "pedem o app". O filtro no SQL é mais largo que o pareamento do core, então o bot nunca mostra algo que o app marcaria como duplicado.

## Riscos aceitos
- Quem tomar a conta do Telegram da pessoa vê saldos e o resumo do mês, lança gastos pendentes e confirma a fila. Não apaga nem exporta nada além do que veio do próprio bot, e não mexe no login. A pessoa desvincula em Ajustes, e o evento fica no histórico de segurança.
- Saldos, resumo e descrições passam pelos servidores do Telegram quando a pessoa pede. A política de privacidade diz isso.
- No máximo uma vez: uma queda entre reivindicar o update e responder perde aquela mensagem. É melhor que lançar duas vezes.
- O teclado de categorias mostra no máximo 40. Quem tiver mais escolhe as outras no app.
- Aviso dos vigias repetido (fatia 7b): se o Telegram entrega o resumo mas a resposta passa dos 8 s do timeout, o envio conta como falha, os avisos voltam para a fila e saem de novo na rodada seguinte (15 min depois). Aqui é ao contrário do bot: repetir um aviso é melhor que perdê-lo, e o caso é raro. Se o envio falhar e a devolução também, os avisos ficam só no app, e o log conta quantas pessoas ficaram assim.

## Consequências
- Configurar uma instância ganha três passos: criar o bot no BotFather, `supabase secrets set TELEGRAM_BOT_TOKEN TELEGRAM_WEBHOOK_SECRET` e `setWebhook` com o `secret_token` (`docs/instancia-propria.md`). O app ganha `VITE_TELEGRAM_BOT_USERNAME`, que é público.
- A exportação dos dados vai para a versão 6, com a conta de reserva do bot.
- A entrega dos avisos dos vigias pelo Telegram (silêncio, resumo e canal por vigia) é a fatia 7b, sobre esta base.
