# Regras de segurança do projeto

Contexto: app de finanças pessoais (PWA em Vite + React + TypeScript, Supabase com RLS, Edge Functions em Deno, bot do Telegram e IA via Groq/Bedrock), feito por um desenvolvedor solo. O repositório é público com dados fictícios. Além do que você já procura, trate como achado:

Segredos
- Chave, token ou senha em código, teste, comentário ou arquivo versionado. Só `.env.example`, sem valores reais, é versionado.
- Segredo em variável com prefixo público (`PUBLIC_`, `NEXT_PUBLIC_`, `VITE_`, `EXPO_PUBLIC_`): ela vai parar no navegador ou no app.
- Dado real (extrato, OFX, nome de banco com número de conta, CPF, chat id) em seed, fixture, teste ou commit.

Navegador
- HTML vindo de usuário, URL ou API em `innerHTML`, `outerHTML`, `set:html`, `dangerouslySetInnerHTML` ou `v-html` sem sanitização.
- Script de terceiro sem necessidade clara, ou carregado de CDN sem `integrity`.
- Dado pessoal (nome, telefone, e-mail, CPF, endereço) em URL, query string, analytics, `console.log` ou guardado no `localStorage` sem prazo.

Servidor e rotas
- Rota ou função de servidor sem validação de entrada por schema (Zod), sem limite de tamanho do corpo ou sem rate limit quando cria, envia ou cobra algo.
- CORS `*` em rota com efeito; erro que devolve stack, token ou resposta crua de provedor.
- Redirecionamento para URL vinda do usuário sem lista de destinos permitidos.
- Webhook do Telegram sem conferir `X-Telegram-Bot-Api-Secret-Token` em tempo constante ou sem filtrar pelo chat vinculado; update repetido gerando lançamento duplicado.
- Payload para a IA com mais que o mínimo: só a frase digitada ou totais agregados; nunca extrato, nome de banco, nome de pessoa ou ID de conta.

Configuração e cadeia de suprimentos
- Deploy sem os cabeçalhos Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, Referrer-Policy, Permissions-Policy e frame-ancestors.
- Dependência nova desconhecida, com nome parecido com o de pacote famoso, ou com script de instalação estranho.
- Workflow do GitHub com `pull_request_target`, permissões amplas ou segredo impresso em log; backup sem criptografia `age` ou salvo no repositório público.

# Sala do cofre: dinheiro, login e dados pessoais

Dinheiro
- Valor em float, `numeric` com casas decimais ou `parseFloat` em cálculo: dinheiro é inteiro em centavos; R$ só na UI.
- Data de lançamento, fechamento ou vencimento sem o fuso `America/Belem`.
- Cálculo de saldo, fatura, parcela ou orçamento fora de `packages/core` ou sem teste.
- Importação sem hash de deduplicação (reimportar duplica lançamentos); arquivo importado sem limite de tamanho.

Pagamentos (se um dia existirem)
- Preço ou total aceitos do navegador; pedido marcado como pago sem webhook com assinatura validada e consulta à API do provedor; webhook sem idempotência; cartão passando pelo servidor; access token de provedor fora do servidor.

Login e permissões
- Senha sem argon2id ou bcrypt; login caseiro quando um provedor pronto resolveria. Aqui: Supabase Auth com 2FA TOTP.
- Cookie de sessão sem `HttpOnly`, `Secure` e `SameSite`; sessão sem expiração; logout que não invalida no servidor.
- Login, cadastro e recuperação de senha sem rate limit, ou com mensagem que revela se o e-mail existe.
- Rota ou ação de admin que confere permissão só no front-end.
- Registro buscado pelo id sem conferir se pertence ao usuário logado (IDOR).
- Supabase: tabela exposta sem RLS, política sem `auth.uid()`, migration que cria tabela sem criar a política, `service_role` fora do servidor.

Dados pessoais (LGPD)
- Coleta além do necessário para a finalidade; consentimento não registrado quando ele for a base legal.
- Upload sem validar tipo e tamanho no servidor, em bucket público, ou foto de pessoa sem remover EXIF e GPS.
- Nenhum caminho para a pessoa pedir acesso, correção ou exclusão dos próprios dados.
