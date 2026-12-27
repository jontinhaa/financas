# 0052 — O que só existia no site passa para o app

Status: proposto (2026-12-25).

## Contexto
O ADR 0038 mantém o site no ar até o app fazer tudo o que ele faz. O QA listou o que faltava: exportar e excluir a conta, senha, 2FA, códigos de recuperação, sessões, categorias, regras, vigias, Telegram, dívidas, lupa e apps conectados.

## Decisão
- **Mesmas regras, outra tela.** As telas do app usam as portas, os esquemas e os textos de `packages/app-data`. As confirmações do site continuam: excluir a conta pede o e-mail digitado e, passados 10 minutos do 2FA, o código de novo; um lote de códigos de recuperação só vale depois do "Guardei".
- **2FA no mesmo aparelho.** O QR code não serve para quem tem o autenticador no próprio celular. O app abre o autenticador pelo endereço `otpauth://` que o Auth devolve, mostra a chave para copiar e deixa o QR para quem usa outro aparelho.
- **Sair de todos os aparelhos** só vale com a confirmação do servidor, no app e no site. Sem ela, este aparelho também continua dentro e a tela diz que os outros seguem conectados: é o botão de quem perdeu o celular, e um "pronto" falso é pior que uma falha (QA, X1). Sair só deste aparelho continua funcionando sem internet.
- **Códigos de recuperação na lista de aplicativos abertos:** do Android 13 em diante o app inteiro já some dela. Do 12 para trás, a tela dos códigos liga a proteção do sistema, que também impede a foto da tela ali; para guardar, há Salvar e Mandar.
- **Exportação** é um arquivo JSON sem senha. A pessoa escolhe a pasta, ou o app de destino. A cópia que passa pelo app para ser mandada fica numa pasta só dele e some na exportação seguinte e ao sair da conta. Com lançamento por enviar, o app avisa e não exporta pela metade.
- **"Esqueci a senha"** é pedido no app, mas o link do e-mail abre no navegador. Abrir direto no app pediria domínio verificado e a chave definitiva de assinatura.
- **Categorias, regras e tags** ficam numa tela só, em Ajustes. Mudar ou excluir uma regra tem desfazer; excluir uma tag, que mexe em vários lançamentos, pede confirmação.
- **Vigias** aparecem no Início só quando há aviso novo. Os avisos do próprio celular (ADR 0049) são outra coisa e têm o seu ajuste.
- **Telegram**: com `FIN4N_TELEGRAM_BOT` nas Variables do repositório, o app abre a conversa com o bot. Sem ela, mostra a mensagem para mandar à mão. O vínculo muda fora do app, então é conferido no servidor a cada visita.
- **Lupa** (ADR 0037) entra na busca de lançamentos, com um campo só. Pergunta com resposta certa mostra a tela antes dos lançamentos; palavra solta, depois. A IA continua só no toque. A lupa e o Financin param no painel pedido, e não no topo da tela.
- **Dívidas**: a mesma conta do ADR 0027, aberta pelos Painéis. Nada é gravado.
- **Apps conectados**: o app mostra e corta. A leitura e o corte passam a ser um adaptador só, usado pelo site e pelo app. O corte vale no banco primeiro; se o login não esquecer o app, a tela oferece terminar.

## Consequências
- Mesmo com o app completo, uma parte pequena do site continua no ar: links de e-mail, política de privacidade e a aprovação do Claude, que acontece no navegador dele.
- O cadastro de conta nova continua só no site.

## Alternativas
- **Abrir o site dentro do app (WebView)**: pede entrar de novo, com outra sessão, e é a parte com mais cara de site.
