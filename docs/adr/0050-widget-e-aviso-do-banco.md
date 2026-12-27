# ADR 0050: Widget, atalhos e compra avisada pelo banco

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa G)
- **Completa:** ADR 0038, 0043 e 0049

## Contexto

Lançar tem de ser mais rápido que esquecer. O widget e o aviso que o banco já manda ao celular
encurtam o caminho, mas ler avisos é a permissão mais delicada que o app pede.

## Decisão

1. **Um módulo nativo do próprio app** (`apps/mobile/modules/phone`) no lugar de `expo-widgets`,
   `@expo/ui`, `expo-intent-launcher` e `expo-updates`: são poucas funções do Android, sem mais
   quatro dependências e o peso delas.
2. **Widget**: perguntar e lançar. O livre por dia só aparece se a pessoa ligar, nunca com os
   valores escondidos, e só no dia em que foi calculado.
3. **Aviso do banco nasce desligado.** A peça fica desativada no Android até a pessoa escolher um
   banco; ao desligar, ela é desativada de novo e o que esperava é apagado.
4. **O filtro acontece antes de guardar**: só os aplicativos escolhidos, só texto com valor, e
   nada que fale em código, senha ou token.
5. **O texto do aviso** espera na pasta privada do app, fora do backup, até o app abrir. Aí o core
   (`parseBankNotice`) tira valor, loja, dia e se é crédito, e o texto é apagado. O que sobrou fica
   cifrado no aparelho por até 30 dias. Nada disso vai para o servidor.
6. **Nada é lançado sozinho.** A compra vira um lançamento pronto para conferir. O que não ficar
   claro é ignorado: negada, estorno, fatura, agendado, propaganda.
7. **Sem dobrar**: some da lista o que já tem lançamento de mesmo valor a até dois dias, um
   lançamento para cada aviso (ADR 0051). O extrato
   que chegar depois passa pela conferência de repetidos que já existe.
8. **A lista de bancos é fixa** no manifesto, porque enxergar todos os aplicativos instalados
   pediria outra permissão.

## Consequências

- O Android libera a leitura de todos os avisos do celular, e a tela diz isso. Quem separa os
  bancos é o app.
- APK de fora da loja precisa de um passo a mais ("configurações restritas"), explicado na tela.
- As frases dos bancos mudam. As regras foram escritas com frases inventadas e precisam ser
  conferidas com avisos de verdade.
