# 0028 — Fechamento do mês em 5 minutos e cobrar com Pix

Status: aceito (2026-12-13). Fatia 16 do roadmap (ideias 8 e 7). Reaproveita os tetos e o `set_budget` (ADR 0016), os reembolsos e a quitação (ADR 0016), a agenda e a rodada dos vigias (ADR 0017), o catálogo dos personagens (ADR 0009), o "o app sugere, a pessoa decide" (ADR 0014) e os grants por coluna com `aal2` (ADR 0012). Nada disso passa pela IA (regra 5).

## Contexto
O Pirarucu fecha o mês no dia 1, mas só informa: nenhuma decisão sai dali, e o mês seguinte começa igual. A sobra não tem destino anotado, e o motor de regras próprias (`alert_rules.kind = 'custom'`) existe no banco desde a fatia 2 sem que nada o avalie. Do outro lado, o reembolso a receber ("a Bia me deve R$ 40") só fecha quando a pessoa lembra de cobrar e depois de dar baixa à mão.

## Decisão

### Fechamento do mês (tela `/fechamento`)
- **Uma tela no app, não uma conversa no bot.** Os três cartões de leitura (Deu certo, Fugiu do plano, Previsto × real) têm listas e números que não cabem bem num chat. O aviso do Pirarucu passa a levar à tela ("Fazer o fechamento", `AlertAction` `closing`). O Telegram ganha a mesma frase no texto, **sem botão de link**: o botão precisaria da URL do app num segredo novo das Edge Functions, e isso fica para quando a pessoa pedir.
- **Leitura** (`core/dashboard/closing.ts`, `monthClosing`): por categoria com teto, o planejado × o gasto, o que ficou abaixo (deu certo) e o que passou (fugiu). Sem teto, a comparação é com a média dos 3 meses anteriores, como no Pirarucu. O "Previsto × real" compara a soma dos tetos com o gasto **dessas** categorias (a filha com teto dentro da mãe com teto não conta duas vezes); sem teto, a média do mês inteiro.
- **Três decisões de um toque**, cada uma com "Pular" e "Desfazer", sem "Salvar tudo":
  1. **Tetos.** `suggestBudgets` propõe a média dos 3 meses fechados com atividade, arredondada **para cima** em múltiplos de R$ 10, só nas categorias que já têm teto e onde a diferença passa de 10% **e** de R$ 20. Aplica tudo de uma vez pela RPC `set_budgets(p_month, p_items)`, numa transação: uma chamada por teto poderia deixar metade aplicada. O "Desfazer" reaplica os valores antigos pela mesma RPC.
  2. **Sobra → meta.** Tabelas `goals` (nome, alvo opcional, arquivada) e `goal_allocations` (meta, mês, valor). `unique (user_id, month)`: uma decisão por mês, gravada pela RPC `set_month_goal` com upsert, então tocar de novo troca o valor em vez de somar. **O app só anota:** a transferência a pessoa faz no banco, e a tela diz isso. Sem sobra, a decisão vira texto.
  3. **Foco do mês.** Vira um vigia (abaixo). O app sugere a categoria que mais passou do teto ou da média, com o limite igual às vezes do mês anterior menos 2 (mínimo 1).
- O cartão do Início aparece do dia 1 ao dia 10. "Fechamento feito" é derivado do que existe (alocação do mês, foco do mês); não há tabela de estado.

### Foco do mês: o primeiro uso das regras próprias
- Linha em `alert_rules` com `kind = 'custom'`, `cadence = 'realtime'`, `persona = 'pirarucu'` e `filter = {type: 'focus', month: 'YYYY-MM', categoryId, maxCount}` (1 a 31). A categoria vai por id: renomear não quebra o foco. Foco por descrição ou tag fica para depois.
- **Um foco por mês:** índice único `(user_id, filter->>'month')` onde `kind = 'custom'` e o tipo é `focus`. A RPC `set_month_focus` grava com upsert (só em categoria de gasto da pessoa), e o "Desfazer" apaga a linha. Um `check` na tabela recusa filtro de foco fora do formato, mesmo gravado direto.
- O filtro é conferido pelo `focusFilterSchema` (Zod estrito) no core. Filtro inválido pula **só aquela regra**: os vigias embutidos seguem.
- Contagem: as saídas comuns do mês na categoria e nas filhas (sem transferência), descontando nada, porque o foco é de **vezes**. O fechamento usa a mesma função (`expenseCountByCategory`, pelos lançamentos e não pelos fluxos), para o número da tela e o do aviso nunca discordarem.
- **Dois avisos, nunca a cada gasto:** `focus:<regra>:<mês>:<limite>:at` quando a contagem chega ao limite e `:over` quando passa. O limite está na chave para o aviso voltar se a pessoa mudar o número. O aviso guarda só ids e números; o nome da categoria é lido na hora de mostrar.
- `MonitorKey` ganha `month_focus`, assinado pelo Pirarucu (quem combinou o foco acompanha). Não é vigia embutido: não aparece na lista de ligar e desligar.
- `monitor_snapshot` ganha `customRules` e `save_alerts` passa a aceitar regra `custom` de foco. O schema do retrato usa `.default([])` em `customRules`: a Edge Function sobe **antes** da migration. `monitor_users` passa a incluir quem tem um foco ligado do mês corrente ou do anterior, mesmo com todos os vigias embutidos desligados.

### Cobrar com Pix
- **BR Code estático** (`core/pix/brcode.ts`), pelo Manual de Padrões para Iniciação do Pix do Banco Central, sem dependência nova: campos EMV, valor a partir de centavos inteiros, nome até 25 e cidade até 15 caracteres sem acento, `***` no identificador e CRC16-CCITT-FALSE. O teste confere o exemplo do manual (CRC `1D3D`). **Só texto:** sem imagem de QR, que traria dependência.
- A pessoa escolhe o tipo da chave (CPF, CNPJ, celular, e-mail, aleatória). Adivinhar confunde CPF com celular de 11 dígitos. A chave é guardada normalizada, e o tipo sai dela de volta (`pixKeyTypeOf`).
- **A chave fica no perfil** (`profiles.pix_key`, `pix_name`, `pix_city`, tudo ou nada, grant de update por coluna). No aparelho ela sumiria ao limpar o navegador, não entraria no export e ficaria fora da exclusão da conta. As Edge Functions e o bot não leem essas colunas, e `monitor_snapshot` não as manda. Trocar a chave grava o evento `pix_key_changed` em `security_events`, só o evento, nunca o valor: quem roubasse uma sessão poderia trocar a chave para desviar cobranças.
- O formulário sugere a chave aleatória ou o e-mail e avisa que a chave, o nome e a cidade vão dentro do código para quem receber.
- "Cobrar" abre uma prévia editável da mensagem com o código numa linha à parte. "Enviar" usa o compartilhar do Android (`navigator.share`, só `text`, nunca URL); sem ele, "Copiar mensagem". "Copiar código" manda só o código. Nada da mensagem é gravado.

### Baixa sugerida do reembolso
- `settlementSuggestions` (`core/dashboard/settlement.ts`): valor exatamente igual, entrada comum entre o dia do gasto e 60 dias depois, entrada que ainda não quitou nada. O primeiro nome de quem deve na descrição do Pix escolhe a pessoa. Sem nome, com duas pessoas no mesmo valor, a pergunta é "De quem é esse Pix?" e nada vem marcado. Uma entrada por pergunta, um reembolso por pergunta.
- Aparece só em "Te devem", no app. O "Sim, dar baixa" usa a quitação que já existe, com as travas do banco (soma até o valor da entrada, só entrada comum). O "Não é" fica no aparelho (`localStorage`, por par de ids). Perder a recusa em outro aparelho só repete a pergunta, sem mexer em dado.
- **O nome de quem deve não vai ao Telegram** (a migration dos reembolsos e a política proíbem). Por isso o lembrete do bot depois de 7 dias ficou de fora.

## Consequências
- `export_my_data` vai para a versão 10, com `goals` e `goal_allocations`. A chave Pix já sai no perfil.
- A política de privacidade ganha a chave Pix, as metas, o foco (o nome da categoria vai ao Telegram no aviso) e o compartilhar do Android, que entrega a mensagem a um app fora do controle do Finanças. Fica na versão `2026-12-13`, que ainda não foi publicada e já pede o aceite de novo.
- **Ordem de publicação:** primeiro as Edge Functions, depois a migration `20261220120000_fechamento_e_pix.sql`.
- Ficam para depois: o "Cobrado em 13/12" no reembolso, o lembrete de cobrança pelo bot (sem nome), o "Cobrar" pelo bot, várias metas no mesmo mês, metas com prazo, o foco por descrição ou tag, a baixa somando vários reembolsos numa entrada só e o botão de link no Telegram.
