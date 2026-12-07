# 0003 — Bot do Telegram com grammY em Edge Function

Status: aceito (2026-12-05)

## Contexto
O usuário quer lançar gastos por mensagem. WhatsApp oficial exige conta empresarial verificada na Meta; bibliotecas não oficiais podem banir o número.

## Decisão
Telegram Bot API (gratuita) com grammY, rodando numa Edge Function do Supabase via webhook.

## Consequências
- Deploy com `--no-verify-jwt`; a autenticação é feita por `secret_token` do webhook (header `X-Telegram-Bot-Api-Secret-Token`) + allowlist de `chat_id`.
- Vínculo da conta por código de uso único (10 min) gerado no app: `/vincular 482913`.
- Token do bot só em `supabase secrets`.
