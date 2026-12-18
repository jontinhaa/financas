# Instale o seu

Este app é de código aberto. Você pode ter o seu, com os seus dados, de graça, sem pagar assinatura: ele roda nos planos gratuitos do Supabase (banco e login), da Vercel (o site) e, se quiser IA, da Groq.

O repositório foi preparado para um agente de IA te guiar. Você abre o Claude (ou outro agente) na pasta, e ele te leva etapa por etapa, conferindo cada uma antes de seguir. Quem cria as contas e digita as senhas é você; ele explica onde clicar e roda os comandos que não envolvem segredo.

## O que você vai ter no fim

- O app no PC e no celular, instalável como aplicativo, com login de senha e 2FA.
- Importação de extrato (OFX e CSV), cartão de crédito com fatura e parcelas, painel do mês, orçamento e previsão.
- Se quiser: lançar gasto pelo Telegram ("almoço 32 inter"), perguntar em linguagem natural e pedir ao Claude do seu PC para ler e lançar.

## O que precisa

- Um computador com Git, Node 24 ou mais novo e Docker Desktop. No Windows, o Git já traz o Git Bash, que é onde os comandos rodam.
- Um agente de IA que abre pastas do computador: Claude Code, Codex, Antigravity ou parecido.
- Contas gratuitas no GitHub, no Supabase e na Vercel. Para o bot, o Telegram; para a IA, a Groq.
- Umas duas horas na primeira vez, sem pressa.

## Como começar

1. Baixe o repositório:

   ```bash
   git clone https://github.com/jontinhaa/financas.git fin4n
   cd fin4n
   ```

2. Abra o agente nessa pasta (no Claude Code: `claude`) e mande:

   ```text
   Quero instalar o meu Fin4n. Leia o INSTALAR.md e me guie, uma etapa por vez.
   ```

3. Siga o que ele pedir. Ele anota o progresso em `.instalacao/progresso.md`, então dá para parar e continuar outro dia: é só pedir para ele retomar.

## Combinados de segurança

- **Senha, token e chave nunca vão no chat.** Você digita direto no terminal ou cola no painel do serviço. Se colar uma chave na conversa sem querer, gere outra.
- **O agente não lê o seu `.env`.** É você quem cria e preenche.
- **Antes de mexer no seu Supabase ou na sua Vercel**, ele mostra o comando e espera o seu ok.
- **O seu repositório fica privado.** Ele guarda a configuração da sua instância e roda o backup semanal.

## Sem agente

Dá para fazer tudo à mão. O passo a passo completo, com os motivos de cada escolha, está em [`instancia-propria.md`](instancia-propria.md). O roteiro em [`../INSTALAR.md`](../INSTALAR.md) também serve de lista de conferência: cada etapa tem uma checagem no fim.
