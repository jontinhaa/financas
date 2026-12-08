# 0011 — Identidade e acesso: cadastro controlado e 2FA obrigatório

Status: aceito (2026-12-07)

## Contexto
O app guarda a vida financeira de uma pessoa. O repositório é público e serve de portfólio: qualquer um pode subir uma instância própria, e o login precisa ser um bom exemplo de como fazer.
A instância pessoal tem uma única pessoa, no plano Free do Supabase. Recursos do Pro (limite de sessão, inatividade no servidor) não estão disponíveis.

## Decisão
- **Cadastro em 3 modos**, guardados em `private.app_settings.signup_mode` e aplicados pelo hook *Before User Created* (`private.before_user_created`), que roda dentro do Auth:
  - `open`: qualquer e-mail (só com captcha; ver Consequências);
  - `allowlist` (padrão): só e-mails em `private.signup_allowlist`;
  - `closed`: ninguém.
  O hook está no schema `private`, fora da API, e só o `supabase_auth_admin` pode executá-lo.
- **E-mail confirmado** antes do primeiro login. **Senha**: 12+ caracteres, com minúscula, maiúscula e dígito, até 72 bytes (limite do bcrypt). A regra vive no `config.jsonc`, com uma cópia em `packages/core/src/auth/passwordPolicy.ts` para a tela avisar antes de enviar.
- **TOTP obrigatório.** Não é só a tela que exige: uma política RLS *restrictive* em toda tabela pede `aal2` no JWT. Sessão sem o segundo fator não lê nem os próprios dados.
- **10 códigos de recuperação**, gerados no banco (`regenerate_recovery_codes`), mostrados uma vez e guardados como hash bcrypt numa tabela sem grant para a API. O lote só passa a valer quando a pessoa confirma que guardou (`confirm_recovery_codes`); se ela fechar a aba antes, o app gera outro lote. O uso passa pela Edge Function `mfa-recovery`: confere o código, remove o fator, descarta o resto do lote e encerra as outras sessões; a pessoa cadastra o 2FA de novo e guarda um lote novo. Se a remoção do fator falhar, o código volta a valer.
- **Links de e-mail com `token_hash`** levando a `/auth/confirm`, que chama `verifyOtp`. O cliente usa PKCE e `detectSessionInUrl: false`. A pré-visualização de link do provedor de e-mail não consome o link.
- **Esqueci a senha com 2FA ativo:** o link dá `aal1`; a pessoa passa pelo desafio TOTP (ou usa um código) e só então troca a senha. É o que o Auth exige com `secure_password_change`.
- **Anti-enumeração:** login, cadastro e "esqueci a senha" respondem igual para e-mail existente ou não. No cadastro, a recusa do hook (e-mail fora da lista ou cadastro fechado) leva à mesma tela "confira seu e-mail" do sucesso, para ninguém descobrir quem está na lista de convidados. A API ainda devolve 403 para quem chamar o Auth direto; numa instância pessoal o risco é aceito (revela no máximo que um e-mail adivinhado está convidado).
- **Aceite da política:** gravado em `consents` no primeiro acesso com 2FA, na tela própria, com a hora do clique. O cadastro não leva o aceite no metadado do usuário, que o cliente controla.
- **Sessão:** refresh token com rotação; logout no cliente após 30 minutos sem uso; botão "sair de todos os aparelhos".
- **Excluir a conta** pede `aal2` com TOTP feito há no máximo 10 minutos e o e-mail digitado.
- **Rastro:** eventos de segurança em `security_events`, só de inclusão; e-mails do Auth avisam troca de senha e 2FA ativado. A remoção do fator pela API admin (recuperação) **não** dispara o e-mail "2FA removido" (conferido no Supabase local); o aviso que chega é o "2FA ativado", quando o fator novo é cadastrado.
- **Porta e adaptador:** a UI depende da interface `AuthGateway`; o Supabase é um adaptador. A máquina de estados `deriveAuthStep` é uma função pura com teste.

## Alternativas consideradas
- **2FA opcional:** mais simples, mas o dano de uma senha vazada aqui é alto, e o 2FA opcional quase nunca é ligado.
- **Limite de sessão no servidor:** só no Pro. O logout no cliente cobre o caso do PC esquecido aberto; não cobre um token roubado, que continua valendo até expirar (1 hora).
- **Passkeys:** ficam para depois. Rever quando o Auth do Supabase oferecer passkey como fator no plano Free.
- **Códigos de recuperação pelo próprio Auth:** não existem no Supabase. Por isso a tabela, a RPC e a Edge Function.

## Riscos aceitos
- **Sem trava por conta no login e no TOTP.** Os limites do Auth são por IP; os hooks que contariam falhas por conta (*MFA verification attempt* e *Password verification attempt*) são só dos planos Team e Enterprise (nem o Pro tem). Quem tem a senha e troca de IP pode tentar códigos TOTP devagar. Mitigação: senha forte, aviso por e-mail ao trocar senha e ao ativar 2FA, e histórico de segurança. Rever se a instância for para o plano Team.
- **Bloqueio da recuperação por 1 hora.** O limite de 5 tentativas por hora no código de recuperação é por pessoa. Quem tem a senha pode gastar as 5 com códigos falsos e atrasar a recuperação do dono por até 1 hora. É o preço de impedir força bruta nos códigos.

## Consequências
- Abrir o cadastro (`open`) exige antes: captcha no Auth e SMTP próprio. O SMTP padrão do Supabase só envia para membros do time e tem limite baixo.
- Perder o celular e os códigos ao mesmo tempo trava a conta. A saída é o dono da instância remover o fator pelo painel do Supabase.
- Mudar a regra de senha exige mudar o `config.jsonc` e o core juntos; `passwordPolicy.config.test.ts` confere os dois.
- `supabase config push` para produção só depois de revisar `signup`, `mfa` e `email`.
