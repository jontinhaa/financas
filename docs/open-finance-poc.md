# Prova de conceito do Open Finance (MeuPluggy)

Esta prova responde, com números, à porta de decisão da fatia 12 (`docs/roadmap.md`):
- o MeuPluggy traz o mesmo que o extrato?
- a fatura fecha, com os encargos?
- as parcelas vêm marcadas?
- os ids continuam os mesmos entre as atualizações?

Se aprovar, o ADR 0024 é escrito com o resultado. Se reprovar, a fatia 12 fica adiada e segue a 13.

O script só lê os dados, nunca grava no app nem no banco. Ele roda no seu PC.

## Regras de dado

- **O que pode ir para a conversa com o Claude:** a saída padrão do `pnpm poc:pluggy`. Ela é agregada: contagens, porcentagens, diferenças de fatura em reais, o nome do banco e as datas de consentimento e de atualização. Não mostra descrição nem nome de conta.
- **Diferenças de fatura podem coincidir com um lançamento.** Quando falta um único lançamento, a diferença é o valor dele. Se não quiser expor isso, apague esses valores antes de colar.
- **`--detalhe` mostra cada lançamento** e é só para o seu terminal. Ele se recusa a rodar quando a saída vai para um arquivo ou um pipe, e também dentro de uma sessão do Claude Code. Rode num terminal separado.
- **Extratos OFX e retratos ficam em `dados-reais/`**, que é ignorado pelo git. Se essa pasta sair do `.gitignore`, o script se recusa a gravar o retrato.
- **O bloqueio para o Claude é parcial:** as ferramentas de leitura de arquivo dele não abrem `dados-reais/`, mas um comando de terminal (`cat`, `type`) ainda abriria. Não peça ao Claude para rodar nada sobre essa pasta e recuse se ele propuser.
- **As credenciais ficam só no `.env`.** O script nunca imprime o client secret nem a apiKey.
- **Depois da decisão** (ADR 0024 escrito ou fatia 12 adiada), apague `dados-reais/pluggy/` e os OFX da prova. Eles não têm mais finalidade.

## 1. Preparar (uma vez)

1. **Criar a aplicação.** Em [dashboard.pluggy.ai](https://dashboard.pluggy.ai), crie uma conta e uma aplicação. Em **Aplicações**, copie o **Client ID** e o **Client Secret**. O secret aparece uma vez só e vale 180 dias. Se perder, gere outro.
2. **Conectar os bancos.** Em [meu.pluggy.ai](https://meu.pluggy.ai), entre **com o mesmo e-mail da conta do passo 1** e conecte o **Itaú** e o **Inter**. Cada banco pede a autorização no app dele.
3. **Ligar o conector MeuPluggy.** No dashboard, vá em **Customização → Conectores**, aba **Conectores Diretos**, grupo **Pessoal**, e habilite o **MeuPluggy**.
4. **Autorizar a aplicação.** Em **Aplicações → sua aplicação → Demo → Conectar Conta**, escolha **MeuPluggy** e autorize.
5. **Copiar os itemIds.** Ainda em **Demo**, abra **Itens Conectados** e copie o id de cada item. A API não lista os itens do MeuPluggy, então o caminho é este.
6. **Preencher o `.env`** na raiz do repositório (os nomes estão no `.env.example`):

   ```
   PLUGGY_CLIENT_ID=...
   PLUGGY_CLIENT_SECRET=...
   PLUGGY_ITEM_IDS=id-do-itau,id-do-inter
   ```

**Teste:** rode `pnpm poc:pluggy`. Deu certo quando aparece um bloco `■` por banco, com `status: UPDATED / SUCCESS` e a lista de contas numeradas. Se faltar alguma variável, o script diz qual.

## 2. Rodar a prova

O MeuPluggy atualiza sozinho a cada 24 h, e não dá para forçar. Por isso a prova tem duas rodadas, em dias diferentes.

**Dia 1:**

1. Rode `pnpm poc:pluggy --salvar`. O retrato vai para `dados-reais/pluggy/`, e o relatório numera as contas de todos os bancos em sequência. Por exemplo:
   - `conta 1 · BANK / CHECKING_ACCOUNT` (Itaú);
   - `conta 2 · CREDIT / CREDIT_CARD` (Itaú);
   - `conta 3 · BANK / CHECKING_ACCOUNT` (Inter).

   Anote o número de cada conta.
2. **Para cada cartão**, troque `5` e `12` pelo fechamento e pelo vencimento cadastrados no app para esse cartão:

   ```
   pnpm poc:pluggy --conta 2 --fechamento 5 --vencimento 12
   ```

3. **Para cada banco**, baixe um OFX da conta corrente com **pelo menos 2 meses e 100 lançamentos**. Com 1 mês só, a amostra pode falhar: o relatório corta os últimos dias, que a Pluggy ainda não atualizou. Salve em `dados-reais/` e rode com o número da **conta corrente** daquele banco:

   ```
   pnpm poc:pluggy --ofx dados-reais/itau.ofx --conta 1
   pnpm poc:pluggy --ofx dados-reais/inter.ofx --conta 3
   ```

**Dia 2** (24 h ou mais depois):

1. Rode `pnpm poc:pluggy --salvar` de novo.
2. Compare as duas rodadas. Este passo não usa a internet:

   ```
   pnpm poc:pluggy comparar dados-reais/pluggy/<dia-1>.json dados-reais/pluggy/<dia-2>.json
   ```

3. **Se `► Pluggy atualizou` sair `– não testado`**, a Pluggy ainda não atualizou ou não deram 24 h. Isso não reprova a prova. Espere mais um dia, rode `--salvar` de novo e compare o retrato do dia 1 com esse novo.

**O que colar na conversa:** a saída do dia 1, a de cada `--ofx`, a de cada cartão com `--fechamento` e a do `comparar`.

## 3. Como ler o relatório

As linhas com `►` são os critérios da porta e saem como `✔ passou`, `✘ falhou` ou `– não testado`. "Não testado" quer dizer que faltou amostra, não que reprovou. Cada critério vale **por banco**. O critério "Conecta" não tem `►`: ele é lido no bloco `■` de cada banco.

| Critério | Linha do relatório | Passa se |
|---|---|---|
| Conecta | `status` e `consentimento até` | Itaú e Inter com status `UPDATED` e data de consentimento visível |
| Amostra | `► amostra` | OFX com ≥ 100 linhas e ≥ 28 dias depois do corte |
| Bate com o extrato | `► OFX encontrados na Pluggy` | ≥ 98% (mesmo valor, até 3 dias). Com mais de 1% de linhas ilegíveis no OFX, fica "não testado" |
| Sobras | `► sobras do OFX` | ≤ 1% do volume do período |
| Controle | `► controle (datas +30 dias)` | < 10%. Se passar disso, o casamento pode estar acontecendo por acaso. Precisa de Pluggy 30 dias antes do OFX: o script busca sozinho, e sem esse histórico fica "não testado" |
| Fatura fecha | `► fatura fecha` | Pelo menos 1 fatura fechada em que o total do banco = a soma de todas as transações do `billId` (diferença R$ 0,00) |
| Fatura com encargo | `fatura com encargo que fecha` | Pelo menos 1 por cartão, com IOF, juros ou multa de atraso |
| Parcelas | `parcelas` e `fatura do app = billId` | Parcelas com número e total. Anota a % de concordância |
| Atualizou | `► Pluggy atualizou` | ≥ 24 h entre as rodadas e `lastUpdatedAt` diferente |
| Ids estáveis | `► ids POSTED de A presentes em B` | ≥ 99% no período consultado pelas duas rodadas |
| PENDING → POSTED | `► PENDING de A` | Viraram POSTED com o mesmo id e nenhum sumiu. Sem PENDING no dia 1, fica "não testado" |
| Datas do cartão | `datas do cartão` | Só anota a diferença em dias |

Linhas que não decidem, mas explicam:

- **`unidade do amount: centavos?`:** nenhum valor veio com centavos. Talvez a Pluggy mande centavos inteiros. As sobras "com valor ÷100" confirmam.
- **`sinal × type divergente`** acima de zero: o sinal do cartão não segue a regra (positivo = despesa).
- **`dia do texto ≠ dia em Belém`:** quantas datas viriam um dia antes se fossem convertidas para o fuso. As `horas UTC` mostram o padrão.
- **Sobras com sinal invertido, janela de 45 dias ou valor ÷100:** são diagnósticos e não entram nos 98%.
- **`sem créditos`:** a diferença da fatura sem os pagamentos e estornos. Só explica, não aprova. Se ela bate e a soma completa não, o pagamento da fatura anterior provavelmente veio com o mesmo `billId`; anote para o ADR.
- **`com createdAt alterado`** (no `comparar`): decide como a fatia 12 sincroniza. Perto de 0, buscar por `createdAtFrom` perde a mudança de status.

## Erros comuns

- **`CLIENT_SECRET_EXPIRED`:** gere outro secret em Aplicações e atualize `PLUGGY_CLIENT_SECRET`.
- **`401`/`403`:** confira o Client ID e o secret no `.env`.
- **`404` no item:** confira os itemIds. Depois de reautorizar, o itemId pode mudar: copie o novo (passo 5) e atualize `PLUGGY_ITEM_IDS`.
- **Consentimento vencido** (dura 1 ano): segundo a documentação da Pluggy, o item fica com status `LOGIN_ERROR` e as leituras voltam vazias. Repita o passo 4 da preparação e confira se o itemId mudou.
- **`Erro inesperado (...)`:** o script mostra só o código do erro, sem caminhos da sua máquina. `EEXIST` quer dizer que já existe um retrato com o mesmo carimbo: rode de novo.
