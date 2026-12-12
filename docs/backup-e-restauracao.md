# Backup e restauração

Como o backup da instância pessoal funciona, como ligar e como trazer os dados de volta. Os motivos estão nos ADRs 0006 e 0020.

## Como funciona

- Todo domingo às 03:00 (Belém), o workflow `backup.yml` do repositório **privado** faz o dump dos dados da produção (`auth`, `public` e `private`). O schema não entra no dump: ele vem das migrations do repositório.
- O que fica de fora: sessões, refresh tokens, tokens de uso único e o log de auditoria do Auth (IP e navegador de cada entrada). Restaurar não reativa sessões antigas: todo mundo entra de novo, com senha e 2FA.
- Antes de criptografar, o workflow carrega o dump num Supabase descartável dentro do próprio runner e confere se cada tabela ficou com o mesmo número de linhas do arquivo. Se não bater, o job falha e o GitHub manda e-mail.
- O arquivo é criptografado com [age](https://age-encryption.org) para a sua chave pública e fica como artifact do workflow por **30 dias**. Depois disso, o GitHub apaga sozinho, como diz a política de privacidade.
- A chave privada nunca entra no GitHub. Sem ela, ninguém lê o backup, nem você.
- O workflow `ping.yml` chama `public.keepalive()` às segundas e quintas para o projeto Free não pausar.
- O workflow `restore-reminder.yml` abre uma issue a cada 3 meses para lembrar do teste com a chave privada.

Os três só rodam com a variável de repositório `PRODUCTION_OPS=true`. O backup confere, além disso, se o repositório é privado.

## Ligar (uma vez)

1. Instale o age (Windows: `winget install FiloSottile.age`; macOS: `brew install age`; Linux: `apt install age`) e gere o par de chaves **fora do repositório**:

   ```bash
   age-keygen -o ~/financas-backup.key
   # a linha "Public key: age1..." é a chave pública
   ```

2. Guarde o **conteúdo** de `~/financas-backup.key` (a chave privada, que começa com `AGE-SECRET-KEY-`) no gerenciador de senhas e numa cópia em papel. Depois, apague o arquivo. Ela não pode ficar numa pasta sincronizada (OneDrive, Google Drive), nem no repositório.

   Quer uma segunda chave de reserva? Gere outra e ponha as duas chaves públicas no segredo, separadas por espaço: qualquer uma das duas abre o backup.

3. No repositório privado:

   ```bash
   gh variable set PRODUCTION_OPS --body true
   gh variable set SUPABASE_URL --body https://<ref>.supabase.co
   gh variable set SUPABASE_PUBLISHABLE_KEY --body <chave publicável>
   gh secret set AGE_RECIPIENT     # cole a chave pública age1...
   gh secret set SUPABASE_DB_URL   # cole a string do session pooler (abaixo)
   ```

   A `SUPABASE_DB_URL` fica no painel do Supabase, em **Connect → Session pooler** (porta 5432). Use o pooler: a conexão direta do plano Free é só IPv6, e os runners do GitHub não têm IPv6. O `gh secret set` pede o valor sem mostrar na tela.

4. Rode os dois à mão uma vez e veja os dois verdes:

   ```bash
   gh workflow run ping.yml && gh workflow run backup.yml
   gh run list --limit 2
   ```

## Quando o backup falha

- **Erro de coluna ou tabela em `auth`**: o Auth da produção ganhou uma versão nova, e o Supabase local do CLI ficou para trás. Atualize o pacote `supabase` do `package.json` (com a sua aprovação, como toda dependência) e rode de novo. Nada é guardado sem a conferência, então o backup da semana anterior continua valendo.
- **Erro de coluna em `public` ou `private`**: alguma migration ainda não foi aplicada na produção, ou o contrário. Alinhe os dois (`supabase db push`) e rode de novo.
- O log mostra só o código do erro do Postgres (por exemplo `ERROR: 22P02`), sem a mensagem, que pode repetir um dado da linha. Para ver a mensagem inteira, baixe o backup e rode a carga no seu computador (seção **Restaurar**).

## Restaurar

Precisa do Docker ligado, do age e da chave privada. Trabalhe numa pasta **fora do repositório**, para nada com dado real cair num `git add`.

1. Baixe o backup mais recente:

   ```bash
   gh run list --workflow backup.yml --status success --limit 1
   gh run download <id da execução> --dir ~/financas-restauracao
   ```

2. Ponha o Supabase local na versão do repositório que gerou o backup (o schema precisa bater). Para um projeto novo na nuvem, aplique as migrations primeiro (`supabase db push`).
3. Descriptografe e carregue no Supabase local. O `load-local.sh` apaga os dados locais das tabelas do backup e confere a contagem:

   ```bash
   pnpm supabase start
   age -d -i <arquivo com a chave privada> -o ~/financas-restauracao/data.sql ~/financas-restauracao/*/backup-*.sql.age
   scripts/backup/load-local.sh ~/financas-restauracao/data.sql
   ```

   No Git Bash do Windows, rode com `MSYS_NO_PATHCONV=1` na frente.

4. Para restaurar num projeto novo na nuvem, carregue o mesmo `data.sql` com `psql "<string do session pooler do projeto novo>" -v ON_ERROR_STOP=1 -f ~/financas-restauracao/data.sql`, num banco recém-criado com as migrations e sem o `seed.sql`. O próprio arquivo já desliga os gatilhos durante a carga (`session_replication_role = replica`).
5. Depois de restaurar na nuvem:
   - Crie de novo os segredos do Vault (`monitors_url` e `monitors_secret`; veja `instancia-propria.md`, seção 2, item 5). Eles não vão no backup, porque são cifrados com uma chave de cada projeto.
   - Rode de novo os `supabase secrets set` das Edge Functions (com `--workdir` numa pasta vazia e `--remote`, como em `instancia-propria.md`, para não levar os segredos de desenvolvimento do `config.jsonc`) e o `setWebhook` do bot.
   - **Refaça as exclusões** pedidas depois da data do backup: uma conta excluída ou um dado corrigido nesse intervalo volta com o backup. A LGPD pede que o pedido da pessoa continue valendo.
   - Confira em Ajustes que a sua conta, o 2FA e os lançamentos estão lá.
6. **Apague a pasta inteira** (`rm -rf ~/financas-restauracao`): o `data.sql` tem os seus dados em texto puro, e os `.age` baixados são cópias que o GitHub não apaga em 30 dias.

## Teste trimestral

Quando a issue do lembrete abrir:

1. Faça os passos 1 a 3 de **Restaurar** no Supabase local.
2. Se o `load-local.sh` disser "Restauração conferida", a chave abre o backup e os dados carregam.
3. Se quiser ver os dados, entre no app local com a sua conta. Se o código do 2FA não passar no local, tudo bem: a contagem já provou a restauração.
4. Apague a pasta `~/financas-restauracao` e rode `pnpm supabase db reset` para voltar aos dados fictícios.
5. Feche a issue.
