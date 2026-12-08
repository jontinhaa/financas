# 0014 — Importação de extrato, fila de revisão, regras que aprendem e tags

Status: aceito (2026-12-08)

## Contexto
A fatia 4 traz o extrato do banco para dentro do app (ADR 0007). Isso levanta seis perguntas:
- Onde ler o arquivo, que traz agência, número da conta e às vezes o nome completo?
- Como não duplicar nada ao reimportar, sem perder dois gastos iguais no mesmo dia?
- Como gravar centenas de linhas de uma vez sem deixar a importação pela metade?
- Como o app aprende a categoria sem mandar nada para a IA?
- O que fazer com o gasto que a pessoa já lançou à mão e que agora chega pelo extrato?
- Fatura de cartão entra agora?

## Decisão

### O arquivo nunca sai do aparelho
O parser roda no navegador, a partir do `packages/core` (`prepareImport`). O servidor só recebe as linhas lidas: data, valor, descrição e hash. Não há bucket no Storage, e o nome do arquivo não é salvo.
O core não depende do DOM: recebe `decode` (o `TextDecoder`) e `sha256Hex` (o `crypto.subtle`) como uma plataforma injetada. O navegador e o Deno passam as suas, e o bot (fatia 7) reaproveita o mesmo código.

### Formatos
- **OFX 1.x (SGML) e 2.x (XML)**, lidos por um leitor próprio, sem dependência nova. O leitor pega cada `<STMTTRN>` e ignora o resto do arquivo (conta, agência, saldo).
- **CSV do Inter, do Itaú (com e sem cabeçalho) e CSV genérico** com colunas de data, descrição e valor. O formato é reconhecido pelo conteúdo, não pela extensão.
- **Codificação:** vale a declarada no OFX (`CHARSET:1252`, `encoding="UTF-8"`). Sem declaração, o app usa UTF-8 se os bytes forem válidos, senão Windows-1252.
- **Data:** com hora e fuso declarados, o instante é convertido para Belém (02h GMT do dia 6 é dia 5 aqui). Sem fuso, vale a data escrita.
- **Valor:** é lido como texto, sem float. No OFX, o único separador é sempre o decimal. No CSV, vale a leitura brasileira (`parseBRL`).
- **Tetos:** 5 MB por arquivo e 5.000 linhas por importação, conferidos no core e de novo no banco. Linha com valor zero, data inválida ou anterior a 2000 fica de fora, e a prévia diz qual linha saiu e por quê.

### Hash com ordinal
`sha256("v1|conta|data|valor|descrição normalizada|n")`, em que `n` é a ordem da linha entre as iguais do mesmo arquivo. Dois cafés de R$ 5 no mesmo dia viram `|0` e `|1` e entram os dois. Reimportar o arquivo, ou um período que se sobrepõe e traz o dia inteiro, gera os mesmos hashes. A descrição entra normalizada (sem acento, caixa ou pontuação), para que um OFX e um CSV do mesmo dia se reconheçam. O `v1` deixa trocar a receita no futuro sem confundir os hashes antigos.
O `FITID` do OFX não é usado, porque alguns bancos o mudam entre exportações e o CSV não tem nada parecido.

### Gravação atômica
A RPC `import_transactions` é `security invoker`, então a RLS e a exigência de `aal2` valem. Ela insere tudo com `on conflict (user_id, import_hash) do nothing` e só então cria o registro em `imports`, e apenas se algo entrou. Por isso a FK `transactions.import_id` é *deferrable*. Uma linha ruim desfaz a importação inteira. A função devolve quantos lançamentos entraram e quantos já existiam.
**Desfazer** é apagar a importação: o cascade leva os lançamentos dela, inclusive os já revisados, e a tela avisa antes. `imports.account_id` não tem cascade: senão apagar a conta levaria os lançamentos importados junto, furando a regra "conta com lançamento não sai".

### Fila de revisão
Todo importado chega como `pending_review` e fica no Início (cartão "Para revisar · N") até a pessoa confirmar. A RPC `confirm_review` confirma só o que ainda está pendente e, na mesma transação, ensina as regras. Salvar a edição de um pendente também conta como revisão.

### Regras que aprendem (sem IA)
- A chave é `ruleKeyOf(descrição)`, calculada no core: minúsculas, sem acento, sem números (datas, códigos, finais de cartão), sem prefixos de operação ("pix enviado", "compra no débito", "pag*") e com no máximo 3 palavras. "PIX ENVIADO 10/11 AÇOUGUE BOI BOM" vira "acougue boi bom".
- Confirmar grava `padrão → categoria` (`learn_category_rules`, upsert). A mesma categoria soma um uso. Uma categoria diferente vence e zera o uso: a correção mais recente manda.
- Na importação seguinte, `suggestCategory` escolhe a regra de padrão mais longo contido na descrição, casando palavra inteira, e só aceita categoria ativa do mesmo tipo do valor. Um estorno do mercado não vira "Mercado".
- A chave sai da descrição **original do banco**, mesmo que a pessoa reescreva o texto, porque é essa descrição que volta na próxima importação. A importação guarda essa descrição em `transactions.bank_description`, que não pode ser alterada (não há grant de update). Assim, a regra continua certa mesmo depois de várias edições.
- Se o mesmo padrão aparecer duas vezes no mesmo lote, com categorias diferentes, vale o último (`with ordinality`).
- Isso cumpre as regras 5 e 6 do AGENTS.md: nada vai para a IA, e o parser local resolve.

### Possível duplicado com lançamento manual
O hash não pega "almoço R$ 32,50" digitado à mão contra "PIX ENVIADO RESTAURANTE" do extrato. O core (`findLikelyManualDuplicates`) aponta o par com mesma conta, mesmo valor e até 3 dias de diferença, um para um, com o mais próximo primeiro. A revisão mostra o aviso com "É o mesmo" e "Não é".
"É o mesmo" (`merge_manual_duplicate`) mantém o **importado**, que herda as tags do manual, e apaga o manual. O extrato do banco vale como verdade, e o hash dele protege a próxima importação. O banco recusa juntar valores ou contas diferentes, e também recusa um importado que já saiu da fila de revisão.
A categoria é a que a pessoa escolheu na tela; sem escolha, vale a do manual. A sugestão das regras sozinha não confirma nada: sem categoria escolhida nem no manual, o importado continua na fila. Desfazer a importação apaga também o lançamento que entrou pelo "é o mesmo", e a pergunta do "Desfazer" avisa disso.

### Tags
`tags` e `transaction_tags`, com FKs compostas. `set_transaction_tags` troca a lista inteira de uma vez, com no máximo 10 tags por lançamento. A lista de tags carrega junto com contas e categorias. Lançamentos filtram por tag, e o resumo do mês acompanha o filtro.

### Cartão de crédito fica para a fatia 5
A fatura tem sinal invertido, parcelas e fechamento. O core reconhece o OFX de cartão e recusa com o motivo. O banco recusa importar em conta `credit_card`, e a tela mostra essa conta desabilitada.

## Alternativas consideradas
- **Enviar o arquivo para uma Edge Function ler:** centralizaria o parser, mas mandaria agência, conta e o extrato bruto para o servidor sem necessidade.
- **Hash sem ordinal:** mais simples, mas perderia o segundo café do dia.
- **Usar o FITID:** é instável em alguns bancos e não existe no CSV.
- **Inserir pela API REST com `upsert`:** não seria atômico com o registro da importação e pediria grant de UPDATE.
- **Regras com IA:** violaria o ADR 0004 e a regra 6. As regras locais cobrem o caso comum, e a IA (fatia 8) só entra onde o parser não entende.
- **Manter o manual no "é o mesmo":** a próxima importação traria o lançamento do banco de novo, porque o manual não tem hash.

## Consequências
- Os layouts de CSV mudam de tempos em tempos. As fixtures são inventadas a partir do layout conhecido. Arquivo real que falhar mostra "Não reconheci esse arquivo", e ajustar o perfil em `csv.ts` é rápido.
- Mudar `normalizeText` ou a receita do hash exige uma versão nova (`v2`), senão reimportar duplicaria tudo.
- A lista de prefixos de operação em `normalize.ts` vai crescer com o uso, e cada prefixo novo precisa de teste.
- Desfazer uma importação apaga também o que já foi revisado. A tela diz isso antes de confirmar.
