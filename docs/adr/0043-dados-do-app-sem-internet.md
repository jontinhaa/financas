# 0043 — App: lançar sem internet e nunca em dobro

Status: proposto (2026-12-24). A função foi aprovada pelo Jhonatan em 2026-12-24.

## Contexto
O ADR 0013 adiou a fila sem internet: o navegador guardaria valores num lugar que qualquer script lê, e sem chave única a sincronização poderia lançar em dobro. No app os dois motivos caem: há armazenamento cifrado (ADR 0040) e o servidor já tem uma chave única por pessoa. O inventário de QA pediu isto com urgência: tentar de novo depois de uma falha duplicava o lançamento (falha D), e ficar sem rede com o token vencido parecia "saiu da conta" (falha E).

## Decisão
- **Chave escolhida no aparelho.** Todo lançamento criado pelo app nasce com um uuid. O servidor recusa a segunda gravação com a mesma chave, e o gateway devolve o que já existe:
  - lançamento comum: `import_hash = 'app:<uuid>'`, na mesma coluna única por pessoa que já protege a importação. O prefixo separa os dois, porque hash de extrato é só hexadecimal;
  - transferência e compra parcelada: a chave é o próprio `transfer_id` ou `installment_group_id`, gravados num comando só.

  Não precisa de migration, então vale na produção de hoje.
- **`createOfflineLedgerGateway`** (`packages/app-data/src/offline`) fica na frente do gateway do Supabase e cumpre a mesma porta:
  - **ler**: responde na hora com a cópia do aparelho e confere o servidor por trás, no máximo uma vez por minuto;
  - **criar**: grava na fila, no disco, e só então envia. Sem resposta em 6 segundos, a tela segue e o item sobe depois;
  - **editar, excluir, importar e revisar** o que já está no servidor pede rede, e o app diz isso.
- **Recusa do servidor não some.** O item fica visível com o motivo, para corrigir ou descartar.
- **Excluir tem volta**: a linha some na hora e só é excluída de verdade depois do prazo do "Desfazer".
- **Abrir sem internet** só para quem já entrou por completo neste aparelho (senha, 2FA, códigos e política), por até 14 dias, e depois do desbloqueio do ADR 0040.
- **Cópia, fila e retrato da entrada** ficam cifrados pela chave do cofre. Sair apaga tudo. Outra pessoa no aparelho apaga antes de abrir. Se a sessão cair sozinha, a cópia sai e a fila espera a mesma pessoa.
- **Toda chamada tem limite de 20 segundos.** Depois disso vale como sem rede.

## Consequências
- O site continua sem fila. A correção da sessão vencida sem rede vale para os dois: o site mostra "tente de novo" em vez da tela de entrada.
- A cópia traz todos os lançamentos de uma vez. Com dezenas de milhares, a conferência passa a pesar e pede leitura só do que mudou, o que depende de o banco guardar as exclusões.
- Quem lê `import_hash` direto no banco vê também as chaves `app:`.

## Alternativas
- **Coluna nova para a chave**: mais explícita, mas pede migration na produção antes de o app poder lançar com segurança.
- **Só cache de respostas**: não daria busca no histórico inteiro nem números iguais em todas as telas sem rede.
