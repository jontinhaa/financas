# 0020 — Produção: instância pessoal num repositório privado, backup conferido e ping

Status: aceito (2026-12-11). Detalha o ADR 0006 (backup) e a mitigação de pausa do ADR 0001.

## Contexto
A fatia 9 põe o app no ar para uso pessoal. O ADR 0006 pede um dump semanal criptografado com `age`, guardado fora do repositório público, e o ADR 0001 pede um job que impeça o projeto Free de pausar depois de 7 dias sem uso. Pesaram quatro pontos:
- Num repositório público, qualquer pessoa vê os logs do Actions, e qualquer pessoa logada no GitHub baixa os artifacts.
- O GitHub desliga os workflows agendados de repositório público depois de 60 dias sem atividade.
- A conexão direta do Postgres no plano Free é só IPv6, e os runners do GitHub não têm IPv6.
- Um backup que nunca foi restaurado não prova nada. A restauração manual a cada 3 meses (ADR 0006) deixa até 3 meses de cópias possivelmente inúteis.

## Decisão (aprovada pelo Jhonatan em 2026-12-11)

### Dois repositórios, um código
- `origin` é o público, o portfólio, com dados fictícios. `pessoal` é um repositório **privado** com o mesmo histórico: a instância pessoal. A Vercel publica a partir dele.
- Os workflows de produção (`backup.yml`, `ping.yml`, `restore-reminder.yml`) ficam versionados nos dois, mas só rodam com a variável de repositório `PRODUCTION_OPS=true`, que só existe no privado. O backup ainda confere pela API que o repositório é privado antes de começar.

### Backup semanal
- `scripts/backup/run.sh`, chamado pelo workflow no domingo às 03:00 de Belém:
  1. `supabase db dump --data-only --use-copy --schema auth,public,private`, pela string do **session pooler**. O schema vem das migrations; o Vault fica de fora, porque é cifrado com uma chave de cada projeto. Também ficam de fora as sessões, os refresh tokens, os tokens de uso único e o log de auditoria do Auth: restaurar não reativa sessão antiga (nem a de um invasor), e o backup não guarda IP e navegador sem necessidade.
  2. **Conferência**: carrega o dump num Supabase local descartável, no próprio runner, e compara a contagem de linhas de cada tabela com a do arquivo (`scripts/backup/load-local.sh`). Se não bater, o job falha.
  3. Criptografa com `age` para uma ou mais chaves públicas (`AGE_RECIPIENT`). A chave privada fica com o Jhonatan, no gerenciador de senhas e em papel, e nunca no GitHub.
- O arquivo fica como artifact com `retention-days: 30`. É o "até 30 dias" da política de privacidade: um dado excluído sai de todas as cópias nesse prazo.
- O teste trimestral do ADR 0006 continua, agora para provar que a **chave privada** abre o arquivo. O workflow `restore-reminder.yml` abre uma issue a cada 3 meses. Passo a passo em `docs/backup-e-restauracao.md`.

### Ping
- Função `public.keepalive()`: `security invoker`, sem tabela, devolve `true`. É a única função que o papel `anon` executa, e o teste de estrutura (`00_estrutura`) aceita só ela.
- O `ping.yml` chama a função com a chave publicável às segundas e quintas, para uma falha não estourar os 7 dias. Se não vier `true`, o job falha e o GitHub avisa por e-mail.

## Alternativas descartadas
- **Artifact no repositório público**: o arquivo é criptografado, mas o ADR 0006 pede o backup fora do público, e os logs ficariam abertos.
- **Bucket no Cloudflare R2**: exigiria outra conta e outra credencial, e os logs continuariam públicos.
- **Commitar o `.age` num repositório privado**: o histórico do git guardaria as cópias para sempre, contra os 30 dias da política.
- **Ping no `/auth/v1/health`**: não toca o banco, e não está claro que conte como atividade do projeto.
- **Dar `select` a `anon` numa tabela**: a política `aal2` não deixa o anônimo ler nada, e abrir uma tabela só para isso seria uma brecha nova.

## Consequências
- São dois remotos para empurrar (`git push origin main` e `git push pessoal main`). Uma mudança só do privado, como a CSP com o endereço exato do projeto, tem de ser feita sem quebrar o público.
- O backup usa uns 10 minutos de Actions por semana no repositório privado, dentro dos 2.000 minutos grátis por mês.
- Perder a chave privada perde todos os backups. Por isso a segunda chave de reserva é recomendada.
- Restaurar exige o schema na mesma versão do repositório que gerou o backup.
- O schema do `auth` vem do Supabase local do CLI, e não das migrations. Se o Auth hospedado ganhar coluna nova antes do CLI, a conferência falha e o backup para até o CLI ser atualizado. A falha é segura: nada é guardado sem conferência.
- Erros da carga saem no log só com o código SQLSTATE (`VERBOSITY=sqlstate`), para o log do Actions, que dura mais de 30 dias, não guardar dado pessoal.
