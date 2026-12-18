# MCP local: o Claude Code falando com o app

Com isto, o Claude Code do seu PC consegue ler e lançar no app. Exemplos:

- "quanto gastei esse mês por categoria?"
- "lança almoço 32 no inter"
- "quanto falta no teto de alimentação?"
- "lista os gastos com uber de novembro"
- "muda o valor daquele almoço para 35"

Ele entra com o **seu** login (senha + 2FA) e vê só o que você vê no app. O porquê de cada escolha está no ADR 0029.

Quer usar pelo celular ou pelo claude.ai? Veja o conector em [`mcp-remoto.md`](mcp-remoto.md). Os dois podem ficar ligados ao mesmo tempo.

## Antes de começar

- Node 24 ou mais novo (`node -v`) e o pnpm do projeto (`corepack enable pnpm`).
- Claude Code instalado (`claude --version`).
- O endereço do projeto no Supabase e a chave **publishable**. São os mesmos valores de `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` do app (no painel do Supabase: Project Settings > API Keys).
  - Nunca use a chave secreta (`sb_secret_...`): o MCP recusa.

## Passo a passo (PowerShell)

1. Pegue o código e instale:

   ```powershell
   cd "C:\caminho\da\pasta\do\app"
   git pull
   pnpm install
   ```

   Troque `C:\caminho\da\pasta\do\app` pela pasta onde você clonou, aqui e no passo 3. No macOS e no Linux, use o caminho normal (`~/fin4n`, por exemplo).

2. Entre (uma vez por PC):

   ```powershell
   pnpm mcp:entrar
   ```

   Ele pede o endereço do projeto e a chave publishable (só na primeira vez), depois e-mail, senha (não aparece enquanto você digita) e o código de 6 dígitos do autenticador.

   Para não digitar endereço e chave, dá para passar antes:

   ```powershell
   $env:FINANCAS_SUPABASE_URL = "https://SEU-PROJETO.supabase.co"
   $env:FINANCAS_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_..."
   pnpm mcp:entrar
   ```

3. Registre no Claude Code (vale em qualquer pasta):

   ```powershell
   claude mcp add financas --scope user -- node "C:\caminho\da\pasta\do\app\apps\mcp\bin\servidor.mjs"
   claude mcp list
   ```

   O `claude mcp list` deve mostrar `financas` como conectado.

4. Abra o Claude Code e peça. O `/mcp` mostra o servidor e as 7 ferramentas.

## Permissões no Claude Code

O Claude Code pergunta antes de usar cada ferramenta. Para não perguntar nas de leitura, coloque no `%USERPROFILE%\.claude\settings.json`:

```json
{
  "permissions": {
    "allow": [
      "mcp__financas__contas_e_categorias",
      "mcp__financas__listar_lancamentos",
      "mcp__financas__resumo_do_mes",
      "mcp__financas__orcamento_do_mes"
    ]
  }
}
```

**Libere só essas quatro, que são de leitura.** `lancar`, `editar_lancamento` e `excluir_lancamento` precisam perguntar sempre. As descrições dos lançamentos podem vir de terceiros (extrato do banco, mensagem de um Pix), e um texto desses pode tentar dar ordens ao Claude. A pergunta do Claude Code antes de gravar é a trava que fica com você. A exclusão tem ainda uma trava no banco: só apaga com o código que a prévia devolveu, que vale 5 minutos e uma vez só.

## O que fica de fora (só pelo app)

Compra parcelada, lançamento com data futura, transferência entre contas, parcelas, importação de extrato, reembolso e tetos do orçamento. Num lançamento importado, o MCP só muda descrição e categoria.

O lançamento feito pelo MCP entra confirmado, igual ao do formulário do app.

## Sessão e segurança

- A senha e o segredo do 2FA **não** ficam gravados. Fica só a sessão, em `%LOCALAPPDATA%\financas-mcp`, fora do repositório e fora da sincronia do perfil. Se você usou uma versão anterior, rode `pnpm mcp:sair` antes de atualizar (ou apague a pasta velha `%APPDATA%\financas-mcp`) e depois `pnpm mcp:entrar`.
- A sessão vale 30 dias. Depois disso, o Claude avisa para rodar `pnpm mcp:entrar` de novo. Para mudar o prazo (1 a 90 dias), defina `FINANCAS_MCP_DIAS`.
- Esse prazo é contado no PC. Se o arquivo da sessão for copiado (backup, PC vendido), só uma destas opções corta o acesso: `pnpm mcp:sair`, um `pnpm mcp:entrar` novo (ele encerra a sessão anterior) ou "sair de todos os dispositivos" no app.
- Para desconectar na hora (PC emprestado, troca de senha):

  ```powershell
  pnpm mcp:sair
  ```

- O que o Claude lê vai para a Anthropic, como qualquer conversa. Peça só o que quiser compartilhar.

## Problemas comuns

- **"O MCP não está conectado à conta"**: rode `pnpm mcp:entrar`.
- **`financas` aparece com falha no `claude mcp list`**: confira o caminho do `servidor.mjs` no passo 3 e o `node -v` (precisa ser 24+). Para remover e registrar de novo: `claude mcp remove financas --scope user`.
- **"O código não conferiu"**: use o código mais novo do autenticador e confira se o relógio do PC está certo.
