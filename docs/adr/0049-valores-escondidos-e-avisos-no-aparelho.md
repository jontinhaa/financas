# ADR 0049: Valores escondidos, tempo do bloqueio e avisos agendados no aparelho

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa F)
- **Completa:** ADR 0011, 0040 e 0048

## Contexto

O app abre em lugar público e guarda a vida financeira da pessoa. A digital já existia (ADR
0040), com um tempo fixo. Faltavam esconder os valores e lembrar do vencimento sem depender do
Telegram. Aviso vindo do servidor pede Firebase, que depende de conta do dono.

## Decisão

1. **O valor some no texto, na última hora.** `Txt` e `Press` trocam "R$ 10,00" por
   "R$ ••••", e o leitor de tela diz "valor escondido". Tela nova nasce protegida. Um teste
   abre as telas e procura qualquer valor que tenha passado.
2. **O que a pessoa digita ou confere antes de gravar aparece**, mesmo com o resto escondido.
   O formato do gráfico também fica: sem número, ele não diz quanto.
3. **Tempo do bloqueio à escolha**: na hora, 2 minutos (padrão) ou 10. Ao abrir, sempre pede.
   Não há como desligar: quem não quer digital usa a senha da tela.
4. **Miniatura da troca de aplicativos em branco** no Android 13 ou mais novo. Foto da tela
   continua permitida, para a pessoa poder mostrar um problema.
5. **Quem agenda o aviso é o próprio aparelho** (`planAlerts`, em app-data). Nada sai dele. O
   plano cobre 31 dias, tem chave fixa por aviso e é refeito a cada mudança: conta paga some
   e nada chega duas vezes.
6. **Só vira aviso o que tem data certa**: fatura e conta cadastrada. O que se repete sem
   cadastro é palpite. Contas do mesmo dia vão num aviso só.
7. **Tudo começa desligado.** A permissão do Android é pedida no primeiro que a pessoa liga. O
   valor só entra no texto se ela quiser, e nunca com os valores escondidos.
8. **Sair da conta apaga a agenda e os avisos na tela.** Na demonstração só existe o teste.
9. **O toque só abre tela de uma lista fixa** do app, nunca um endereço.

## Consequências

- Sem abrir o app por 31 dias, os avisos param. Conta paga em outro aparelho ainda pode avisar.
- O horário pode atrasar alguns minutos: o app não pede a permissão de alarme exato.
- Os avisos dos vigias continuam no Telegram até existir o Firebase.
