# 0025 — Notificações do banco no Android

Status: proposto (2026-12-13). Fatia 13c do roadmap. Espera uma amostra real das notificações (veja "Antes de construir"). Reaproveita o lançamento pendente com revisão (ADR 0018), o "é o mesmo" da importação (ADR 0014), o rate limit no banco (ADR 0011), os grants por coluna com `aal2` (ADR 0012) e o consentimento por recurso (ADR 0019). A regra 5 do AGENTS.md não muda: nada deste caminho passa pela IA.

## Contexto
O lançamento mais rápido é o que ninguém digita. No Android, o banco avisa cada compra ("Compra aprovada R$ 32,00 PADARIA X"). Um app de automação no celular (MacroDroid ou Tasker) consegue ler a notificação e mandá-la para o Finanças. Isso abre o primeiro endpoint público sem sessão de usuário além do webhook do Telegram, e por isso precisa de ADR próprio.

## Decisão

### Endpoint e token
- **Edge Function nova, `bank-notification`.** Só aceita `POST` com `application/json`, corpo de até 2 KB (pelo `Content-Length` e pelo tamanho lido) e schema Zod estrito: texto (até 300 caracteres), banco e instante da notificação.
- **Token:**
  - **Formato:** um token por pessoa, `fnb_` seguido de 32 bytes aleatórios em base64url (256 bits). O prefixo ajuda o gitleaks e a pessoa a reconhecer o token.
  - **Envio:** vai no header `Authorization: Bearer`, nunca na URL.
  - **Guarda:** no banco fica só o SHA-256, com índice único. A alta entropia dispensa bcrypt.
  - **Validação:** comparação em tempo constante. Token inexistente ou revogado recebe o mesmo `401`. Sem o segredo de ambiente da função, ela recusa tudo.
- **Gerar e revogar** ficam em Ajustes:
  - **Gerar:** exige `aal2` e TOTP feito há no máximo 10 minutos, a mesma regra do `account-delete`.
  - **Exibição:** o token aparece uma vez só.
  - **Rotação:** gerar outro revoga o anterior.
  - **Uso:** Ajustes mostra `last_used_at`, para a pessoa notar uso estranho.
  - **Registro:** `security_events` grava `capture_token_created` e `capture_token_revoked`, sem conteúdo.
- **O token só cria lançamento pendente e nunca lê nada.**
  - **No banco:** a função chama uma RPC `security definer` estreita (`capture_ingest`), executável só pelo `service_role`. Ela resolve a pessoa pelo hash e só grava na fila de revisão.
  - **Resposta:** `202`, sem id nem dado financeiro.
- **Limites:**
  - **Por token:** 60 por hora, via `private.rate_limit_hit('capture:<id>', ...)`.
  - **Por IP:** 30 tentativas com token inválido por hora.
  - **Valor:** de 1 centavo a R$ 50.000.
  - **Fila:** no máximo 200 pendentes vindos daqui por pessoa. Passou disso, a função responde `429` e grava o evento.
- **Consentimento conferido a cada chamada:** a `capture_ingest` confere se o consentimento `bank_notification_capture` está vigente. Sem ele, responde como token inválido (`401`) e não grava. Desligar o recurso em Ajustes revoga o token.
- **Pior caso com o token vazado:** ruído na fila de revisão, nunca saldo alterado (a confirmar na construção: o pendente não pode entrar em saldo nem previsão). A confirmação continua exigindo o app com `aal2` ou o chat vinculado do Telegram.

### Interpretação (`core/notification/`)
- **Modelos por banco:** parser local, um modelo de texto por banco, com teste. O valor sai por `parseCsvAmount`, que já lê "1.234,56". A Edge Function só chama o core (regra 7).
- **Descarte:** notificação que nenhum modelo reconhece é descartada. A resposta é `204`, nada é guardado e o texto nunca vai para a IA. Isso também vale para promoção e fatura fechada.
- **Fora da v1:**
  - estorno e cancelamento: o OFX acerta depois;
  - parcelado no cartão: passa pelo ADR 0015 e não pode virar lançamento solto.
- **Entrada:** tudo entra `pending_review`, com `source = 'bank_notification'`. A regra de categoria só sugere.

### Idempotência e conciliação
- **Sem `import_hash`:** ele depende do ordinal do lote, e a descrição e a data do aviso não batem com as do extrato.
- **Recibos:** `private.bank_notification_receipts (user_id, key)`, com a chave `sha256(user_id | banco | texto normalizado | instante da notificação no minuto)`.
  - **Separada da transação:** quando o "é o mesmo" apaga o lançamento do aviso, um reenvio atrasado não o traz de volta.
  - **Limpeza:** em 30 dias, por pg_cron, no mesmo molde do `private.telegram_updates` (que limpa em 2 dias). A janela maior cobre o reenvio atrasado do celular.
  - **Reenvio:** a mesma chave responde `200` e não grava nada.
- **A mesma compra avisada duas vezes com textos diferentes:** as duas entram pendentes e a pessoa apaga uma. Nada é descartado por suposição.
- **Aviso e depois o OFX:** o `findLikelyManualDuplicates` (mesma conta, mesmo valor, até 3 dias) já sugere o par, e o "é o mesmo" fica com o importado (ADR 0014). O item aparece também no `/revisar` do bot.
- **Conta de destino:** `bank_notification_accounts (user_id, bank, account_id)`, com FK composta, diz onde cai cada banco. Sem mapeamento, o item vai sem conta para a revisão.

### Dados pessoais
- **O que fica:** data, valor, estabelecimento e, se o parser reconhecer, o final do cartão.
- **O que é descartado antes de gravar:** o texto bruto, o saldo, o nome do titular e qualquer sequência longa de dígitos.
- **Logs:** só `token_id`, status e código de erro.
- **Consentimento:** `consents.kind` ganha `bank_notification_capture`, registrado ao ligar o recurso em Ajustes, pelo mesmo critério do `voice_transcription`. O recurso começa desligado.
- **Política de privacidade** (versão nova):
  - o recurso é opcional;
  - o app de automação do celular lê todas as notificações do aparelho, e o Finanças só recebe o que a macro enviar;
  - o que fica e o que é descartado;
  - os prazos;
  - como revogar;
  - nada disso vai para a IA.
- **Retenção:** o hash de um token revogado é apagado em 90 dias. A exclusão da conta apaga tudo por cascata, e um teste pgTAP vai provar isso.
- **A decidir com o Jhonatan:** se o pendente vindo daqui que ninguém revisou expira (por exemplo em 30 dias). Os ADRs 0014 e 0018 deixam o pendente na fila até a pessoa agir. Expirar alivia a fila, mas pode sumir com uma compra real, e aí é o OFX que fecha o mês.

## Riscos aceitos
- **O token fica em texto puro no celular,** dentro da macro do MacroDroid. Quem tiver o aparelho desbloqueado, root, backup do app ou um export da macro lê o token.
  - **O que limita o dano:** o token só cria pendente e tem limites.
  - **Orientação na tela de Ajustes:** não exportar nem compartilhar a macro e gerar outro token ao trocar ou perder o celular.
- **Economia de bateria do Android:** o app de automação pode ser encerrado sem aviso, e a pessoa acha que lançou. O OFX continua sendo a fonte que fecha o mês.

## Antes de construir
- **Amostra:** o Jhonatan manda de 10 a 20 notificações por banco (Itaú e Inter), registradas pelo log do próprio MacroDroid. Valor e loja vão trocados à mão, mantendo o formato, e a amostra fica fora do repositório. Os fixtures do core são inventados a partir desse formato.
- **O que a amostra precisa responder:**
  - o texto de crédito, débito, Pix enviado e recebido, estorno e parcelado;
  - se o aviso traz final do cartão, saldo ou nome;
  - o nome do pacote de cada app;
  - se o app de automação expõe o instante da notificação e se ele se repete no reenvio;
  - se a mesma compra gera dois avisos;
  - o formato do valor.
- **Sem a amostra, só dá para construir:** a tabela de tokens, os recibos e o esqueleto da função. O parser e o mapeamento de contas esperam.

## Consequências
- Primeiro caminho de escrita sem sessão de usuário fora do Telegram. Ele entra no modelo de ameaças da `docs/arquitetura.md` e no teste de superfície da API.
- Duas tabelas novas com RLS e `aal2`, uma tabela em `private`, um `source` novo (no `check` de `transactions.source` e nos grants por coluna), um `consents.kind` novo, e uma versão nova da política de privacidade.
- Ficam para depois: estorno e parcelado pelo aviso, outros bancos, e o Tasker (a v1 documenta só o MacroDroid).
