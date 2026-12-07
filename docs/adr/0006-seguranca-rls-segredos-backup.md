# 0006 — Segurança: RLS testado, segredos fora do git, backup criptografado

Status: aceito (2026-12-05)

## Contexto
O risco real é erro bobo: tabela sem RLS, chave no repositório público, bot aceitando qualquer pessoa.

## Decisão
- RLS em todas as tabelas (`user_id = auth.uid()`), com teste no CI que tenta ler como anônimo e como outro usuário.
- gitleaks no CI bloqueia merge com segredo.
- Login com e-mail + senha forte + 2FA TOTP.
- Backup: dump semanal via GitHub Actions, criptografado com `age`, guardado FORA do repositório público.
- Arquivos importados: limite de tamanho + validação com Zod.
- Criptografia de coluna: pgsodium está sendo descontinuado; usar Supabase Vault só para segredos (ex.: token futuro do MeuPluggy).

## Consequências
- Restauração de teste do backup a cada 3 meses.
