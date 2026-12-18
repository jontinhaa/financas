# 0038 — Repositório público por exportação, sem o histórico do privado

Status: proposto (2026-12-18). Emenda a parte "Dois repositórios, um código" do ADR 0020.

## Contexto
O ADR 0020 previa um só histórico nos dois repositórios: o mesmo commit ia para `origin` (público) e `pessoal` (privado). Na prática, o público parou na fatia 18 e o privado seguiu sozinho. Levar o histórico do privado para o público agora traria dois problemas:
- um commit antigo do privado chegou a versionar um arquivo de configuração local do CLI do Supabase com o endereço do projeto de produção (apagado logo depois, mas ainda no histórico);
- a fatura do cartão Inter (ADR 0032) é uma automação só da instância pessoal, com IDs fixos da conta de produção nas migrations e na função.

## Decisão
- O público recebe o código do privado como **exportação**: um commit só, com a árvore do privado naquele momento, sem os commits dele. Cada sincronização futura é um novo commit desse tipo, num PR próprio, revisado antes do merge.
- Ficam de fora da exportação: a função `abrir-fatura-inter`, as migrations e o teste da fatura do Inter, o ADR 0032 e as linhas de segredo dessa função no `.env.example`. O resto vai igual.
- Antes de cada exportação: `gitleaks` no histórico e na pasta, e busca pelos IDs de produção (projeto do Supabase, projeto e time da Vercel, contas da fatura do Inter, caminhos do PC). Nada disso pode aparecer no público.
- O que é só do público (o guia `INSTALAR.md`, `docs/instalacao.md`) volta para o privado na próxima vez que o privado for atualizado a partir dele, ou fica só no público, sem prejuízo para a produção.

## Alternativas descartadas
- **Empurrar o histórico do privado**: levaria o commit com o endereço de produção, e reescrever o histórico do privado mexeria no repositório de onde a Vercel publica.
- **Manter o fluxo do ADR 0020 a partir de agora**: os históricos já divergiram, e um merge entre eles traria o mesmo commit antigo.

## Consequências
- `git push origin main` deixa de funcionar a partir do privado; o público só muda por PR de exportação.
- O público não tem a fatura do Inter. Quem instala o Fin4n importa a fatura por OFX, como antes (ADR 0015).
- A numeração dos ADRs tem um buraco no público (falta a 0032), de propósito.
