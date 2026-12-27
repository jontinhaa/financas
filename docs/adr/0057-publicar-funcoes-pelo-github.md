# 0057 — Publicar as funções pelo GitHub, sem o PC

Status: aceito (2026-12-26). O Jhonatan pediu o botão ("Cria o botão").

## Contexto
As Edge Functions só eram publicadas pelo Supabase CLI no PC dele. Sem o PC, nada saía: o conector de dentro do Claude não consegue mandar o código das funções, que passa de 1,7 MB com tudo o que elas importam. E, depois dos merges, telegram, assistant, monitors e mcp precisam subir de novo para o bot e os conectores darem os mesmos números do app.

## Decisão
- **Um fluxo manual no GitHub Actions, "Publicar funções".** Roda só com o Run workflow, só da `main` e só no repositório privado. Dá para escolher uma função ou as quatro.
- **O mesmo CLI do PC**, na versão fixa do `package.json`, com `--use-api` e a config de cada função (verify_jwt e import_map) lida do `supabase/config.jsonc`.
- **O token fica num segredo do repositório** (`SUPABASE_ACCESS_TOKEN`). Ele dá acesso à conta inteira do Supabase, então pode ser apagado no painel depois de usar e criado de novo na próxima vez.
- **O projeto vem da variável de repositório `SUPABASE_PROJECT_REF`**, com o ref do seu projeto no Supabase. Sem ela, o fluxo para antes de publicar.
- O fluxo não mexe no banco, não grava segredo de função e não apaga função nenhuma (sem `--prune`).

## Consequências
- Cada publicação gasta poucos minutos do Actions.
- O PC continua servindo: os dois caminhos publicam o mesmo código da `main`.

## Alternativas
- **Só pelo PC:** deixa a produção parada quando ele está longe do computador.
- **Publicar a cada merge na main:** sobe função sem ele ver, e um merge de tela sozinho republicaria tudo.
