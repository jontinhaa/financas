# Roadmap — próximas fatias

Fonte única das ideias aprovadas e da ordem de execução. O status de cada fatia fica só no checklist do `AGENTS.md`; o `produto.md` guarda o escopo. Decidido em 2026-12-12, a partir de pesquisa sobre o Pierre, Monarch, Copilot, Cleo, Rocket Money, YNAB e apps brasileiros (o dossiê de concorrentes está no link do topo do `docs/produto.md`). As ideias mantêm a numeração da rodada de ideias daquele dia; as que não entraram estão em "Fora, ou não agora".

## Tese

O Pierre responde sobre o passado e aposta num agente que compra. Nossa vantagem é **prever o futuro do dinheiro** (faturas, parcelas, previsão de saldo, que o `core` já calcula) e **tirar o trabalho de lançar**, uma das causas de abandono de apps de finanças mais citadas na pesquisa (um estudo de caso brasileiro aponta o esforço de registrar cada gasto como mais decisivo que a falta de funções: [Túlio Careli](https://tuliocareli.com/portfolio/purso/), conferido em 2026-12-12). Toda ideia aqui resolve uma dor que volta sozinha (a cada compra, todo mês ou todo ano) ou elimina trabalho.

## Ordem das fatias

A ordem é tentativa: a fatia 12 depende da prova de conceito do Open Finance (porta de decisão abaixo).

| Fatia | Tema | Ideias | Por que nesta posição |
|---|---|---|---|
| 12 | Open Finance (MeuPluggy) | conexão com os bancos | É a base: as ideias 1, 3 e 10 ficam muito melhores com dados completos e automáticos. Só entra se a prova aprovar |
| 13 | Entrada na hora | 6 (voz e compartilhar) | Ataca o atrito de lançar; base pronta (parser de frase e bot) |
| 14 | Antes de comprar | 1 (Cabe no bolso?) e 4 (Geladeira de desejos) | Uso diário; o `core` já tem parcelas e previsão |
| 15 | Detectores | 3 (Contas que voltam) e 10 (Raio-X do dinheiro perdido) | Trabalham sozinhos; precisam de histórico, que a fatia 12 traz |
| 16 | Ritual e cobrança | 8 (Fechamento em 5 minutos) e 7 (Cobrar com Pix) | Dependem de metas e reembolsos mais maduros |
| 17 | Nota fiscal | 5 (NFC-e item por item) | Maior risco técnico; começa por prova de conceito na SEFAZ-PA |

Os números das fatias são fixos, porque outros documentos os citam. Se a prova do Open Finance reprovar, a fatia 12 fica marcada como "adiada" (com o motivo registrado aqui), a 13 passa a ser a próxima, e a 15 usa o histórico que vier do OFX e do lançamento manual.

## Fatia 12 — Open Finance via MeuPluggy

**Problema:** lançar à mão dá preguiça e erra. Exemplo real: a fatura do cartão lançada à mão não batia com o banco porque faltavam os encargos (juros e multa de atraso, IOF).

**Hipótese:** o MeuPluggy (gratuito para uso pessoal, até 5 conexões, atualiza a cada 24 h, consentimento de 1 ano, só leitura) traz transações, faturas com encargos separados e parcelas marcadas. Fontes, conferidas em 2026-12-12 (a prova confirma o que vale na prática): [uso pessoal](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use), [faturas](https://docs.pluggy.ai/pt/docs/products/credit-card-bills), [transações](https://docs.pluggy.ai/pt/docs/products/transactions) e [autenticação](https://docs.pluggy.ai/pt/docs/authentication). O ADR 0007 continua valendo: o app nunca depende dele; OFX e lançamento manual seguem como reserva.

### Porta de decisão (prova de conceito)

Passo a passo: [`docs/open-finance-poc.md`](open-finance-poc.md). Script: `pnpm poc:pluggy` (`scripts/open-finance/`).

Cada critério vale **por banco**: Inter com 100% e Itaú com 95% não somam um 98% aprovado. A prova aprova se:

| Pergunta | Critério |
|---|---|
| Conecta? | Itaú e Inter com status `UPDATED` e `consentExpiresAt` visível |
| Vê o mesmo que o extrato? | ≥ 98% dos lançamentos de um OFX encontrados (mesmo valor com sinal, data a até 3 dias, só POSTED), no período que a Pluggy já cobre (até a última atualização − 1 dia), uma conta por OFX |
| A amostra basta? | OFX com pelo menos 1 mês e 100 lançamentos |
| As sobras pesam? | Soma das sobras ≤ 1% do volume do período (98% das linhas pode deixar o salário de fora) |
| O casamento é por acaso? | Controle com as datas da Pluggy deslocadas +30 dias casa < 10% (precisa de Pluggy 30 dias antes do OFX; sem esse histórico, "não testado") |
| A fatura fecha? | Em pelo menos 1 fatura fechada: total do banco = soma de **todas** as transações do `billId` (a soma "sem créditos" só explica). Os encargos chegam como transação; os `financeCharges` só conferem |
| E com encargo? | Pelo menos 1 fatura fechada com IOF, juros ou multa de atraso que fecha, por cartão |
| Parcelas? | `installmentNumber` e `totalInstallments` presentes; anotar a % em que a fatura calculada pelo app (`statementOf`) é a mesma do `billId` |
| Ids estáveis? | ≥ 99% dos ids iguais entre duas rodadas com **pelo menos 24 h** de intervalo **e `lastUpdatedAt` diferente** (sem atualização no meio, a estabilidade dá 100% sem testar nada) |
| PENDING → POSTED? | Com pelo menos 1 PENDING na primeira rodada: vira POSTED sem trocar de id. Sem PENDING, fica "não testado" |
| Datas do cartão | Fechamento e vencimento do banco × os calculados pelo app (`card/cycle.ts`): anotar a diferença |

Viram observação para o ADR 0024, sem reprovar a prova:
- **Sincronização:** a % de mudanças de status com `createdAt` alterado. Perto de 0, buscar por `createdAtFrom` perde o PENDING → POSTED, e a fatia 12 precisa de uma janela de releitura.
- **Regra de data:** dia escrito no texto × conversão para o fuso. Hoje a Pluggy manda instante UTC, e `T00:00:00Z` vira o dia anterior em Belém.
- **Unidade do `amount`:** a documentação tem exemplos em reais e em centavos; o relatório mostra qual veio.

Toda saída com dado real da prova fica em `dados-reais/` (já no `.gitignore`); o que vem para a conversa é só o relatório agregado. Aprovando, o ADR 0024 é escrito com o resultado (não antes).

### Já decidido (não muda com a prova)

- **O app avisa; a pessoa decide.** Lançamento vindo do banco entra na fila de revisão e nunca se funde sozinho com um manual (ADR 0014).
- **Transações são a fonte; a fatura só confere.** Os `financeCharges` da fatura são informativos e nunca viram lançamento (a documentação da Pluggy avisa que isso duplicaria, porque os encargos também chegam como transação).
- **Segredos** via `supabase secrets set`, nunca com prefixo `VITE_`. O client secret vale 180 dias e o consentimento 1 ano (documentação da Pluggy, conferida em 2026-12-12): um vigia avisa antes de cada vencimento.

### O que o ADR 0024 precisa resolver (com o `engenheiro-dados` e o `auditor-dados` no planejamento)

O caminho atual do OFX **não serve como está** para uma fonte que sincroniza sozinha. Por isso a fatia 12 pede aditivos à regra 8 do `AGENTS.md` e ao ADR 0014.

1. **Perda silenciosa no hash:** o hash de importação é data + valor + descrição + conta, com um número de ordem dentro do lote (`packages/core/src/import/hash.ts`). Em sincronização incremental, um segundo café igual que chegue em outra rodada também recebe `|0` e é descartado pelo `on conflict do nothing`. Isso é perda, não duplicação. A identidade precisa ser o id externo da Pluggy. Hoje não existe coluna `external_id`, e o `check` de `transactions.source` só aceita `manual`, `import`, `telegram` e `app_chat`.
2. **Troca OFX → Pluggy:** a descrição da Pluggy difere da do OFX, e o `merge_manual_duplicate` recusa importado × importado. Sem regra, o mesmo período pelas duas fontes duplica. Opções a avaliar: fonte ativa por conta com data de corte, ou um detector importado × importado.
3. **Leitura sem a pessoa logada:** o ADR 0014 diz que o extrato nunca sai do aparelho e que `import_transactions` roda como a pessoa (RLS e `aal2`). Uma sincronização agendada não tem o login da pessoa, então precisa de um caminho com `service_role` fora da RLS, e o dado passa pela Edge Function. Isso é uma exceção explícita, para o `auditor-dados` desenhar junto.
4. **Uma instância, várias pessoas:** o MeuPluggy é credencial pessoal do dono da instância, mas o ADR 0012 deixa outras pessoas usarem a mesma instância. Se outra pessoa conectar o banco, os dados dela iriam para a conta Pluggy do dono. Proposta: o Open Finance fica liberado só para o dono, por configuração; outras pessoas seguem com OFX.
5. **Reconexão:** reconectar cria um item novo com ids novos. Conciliar por `providerId` e atributos.
6. **Fatura do banco × ciclo calculado:** o app usa dia fixo de fechamento por conta (`card_closing_day`); o banco muda a data com fim de semana e feriado. Qual manda quando os dois existem?
7. **Sincronização:** leitura diária agendada e incremental (`createdAtFrom`) primeiro; webhook depois.
8. **LGPD:** registrar o consentimento na tabela `consents` pede uma migration com um `kind` novo (hoje só `privacy_policy` e `ai_processing`), e a política de privacidade passa a citar a Pluggy como operadora.
9. **Dado mínimo:** guardar só os campos usados; nada de payload bruto.

## Fatia 13 — Entrada na hora (ideia 6)

**O que é:** lançar por áudio no Telegram ("gastei quarenta no açaí, no débito") e pelo botão "compartilhar" do Android (comprovante do Pix direto para o app).

**No dia a dia:** o lançamento mais rápido possível, na fila do caixa ou dirigindo.

**Como faríamos:** o áudio vai ao Whisper da Groq (US$ 0,04 por hora de áudio, com cobrança mínima de 10 s por pedido; centavos por mês nesse uso. [Fonte](https://console.groq.com/docs/model/whisper-large-v3-turbo), conferida em 2026-12-12) e o texto transcrito passa pelo parser de frase que já existe. O compartilhar usa o Web Share Target do PWA (funciona no Android) e aceita **só texto**, que vai para o parser local. Imagem ou PDF de comprovante ficam de fora: trazem nome e CPF parcial, e mandar isso à IA fere a regra 5 (OCR local fica para avaliar depois).

**Exceções que o aditivo ao ADR 0019 precisa registrar:**
- O áudio vai inteiro ao provedor antes de qualquer filtro: o `redactForAi` não roda sobre som, e o parser local (regra 6) só entra depois da transcrição.
- O roteador de IA só fala `chat/completions`, e a reserva no Bedrock não transcreve áudio. A transcrição precisa de um caminho próprio, com opt-in por pessoa.

**Esforço:** baixo para o compartilhar texto; médio para o áudio (caminho novo de transcrição, opt-in e aditivo ao ADR 0019).

**A validar com o Jhonatan:** captura das notificações do banco no Android ("Compra aprovada R$ 32,00 PADARIA X") por um app de automação (MacroDroid ou Tasker) que repassa a um endpoint nosso. Dá lançamento em tempo real, mas abre um endpoint público novo: se entrar, ganha ADR próprio (segredo por pessoa, rate limit, idempotência).

## Fatia 14 — Antes de comprar (ideias 1 e 4)

### Ideia 1 — "Cabe no bolso?": simulador de compra parcelada

**O que é:** antes de comprar, você pergunta e o app mostra como ficam as próximas faturas com a compra.

**No dia a dia:** no bot, "posso comprar um celular de 2.400 em 10x no inter?" → "Cabe, mas aperta: em março a fatura vai a R$ 2.130. Se esperar até abril, quando acaba a parcela da TV, sobra R$ 380 de folga." Também responde "à vista com 8% de desconto ou 10x sem juros?".

**Como faríamos:** função no `core` que encaixa uma compra hipotética nas faturas futuras sem gravar nada, reaproveitando as parcelas e a previsão. O parser local tenta entender a frase primeiro (regra 6); só se ele não entender, a IA traduz a frase em `{valor, parcelas, cartão}` (regra 5 intacta). Junto vem a "linha das parcelas": quando cada parcela acaba e quanto sobra depois.

**Por que dura:** toda vontade de comprar parcelado é motivo para abrir o app. Contexto: 82% das famílias estão endividadas ([CNC, jul/2026](https://www.folhape.com.br/economia/percentual-de-brasileiros-endividados-atinge-82-em-julho-novo/505052/)) e parcelar é o principal motivo de 41% das pessoas para usar cartão ([Serasa](https://www.serasaexperian.com.br/conteudos/estudo-inedito-revela-detalhes-sobre-comportamento-dos-brasileiros-no-uso-do-cartao-de-credito/)); fontes conferidas em 2026-12-12.

**Esforço:** baixo a médio.

### Ideia 4 — Geladeira de desejos

**O que é:** em vez de comprar por impulso, você guarda o desejo; dias depois o app pergunta se ainda quer.

**No dia a dia:** "quero um fone de 300" → uma semana depois, botões [Ainda quero] [Desisti] [Comprei]. "Ainda quero" roda o "Cabe no bolso?". As desistências viram placar: "Este ano você deixou de gastar R$ 1.240 por impulso."

**Como faríamos:** tabela de desejos com RLS, lembrete agendado pelo mesmo mecanismo dos vigias, intenção "quero" no parser de frase, botões do Telegram que já existem.

**Esforço:** baixo.

## Fatia 15 — Detectores (ideias 3 e 10)

### Ideia 3 — Contas que voltam

**O que é:** o app descobre o que se repete, por mês (assinaturas, academia) e por ano (IPVA, IPTU, seguro, matrícula, Natal), avisa antes e reserva o dinheiro na previsão.

**No dia a dia:** "O Spotify subiu de R$ 21,90 para R$ 23,90." · "Apareceu uma cobrança mensal nova na Max. Foi um teste grátis?" · Em julho: "Ano passado o IPVA veio em janeiro: R$ 1.260. Guardando R$ 210 por mês, você chega lá."

**Como faríamos:** o `core` acha séries por estabelecimento, valor parecido e intervalo regular; tabela de séries; calendário de vencimentos; um vigia novo ou a Coruja ganha o trabalho. Junta dois itens do antigo v2 (recorrentes e despesas anuais). Contas anuais precisam de 12 meses de histórico ou cadastro manual.

**Esforço:** médio a alto.

### Ideia 10 — Raio-X do dinheiro perdido

**O que é:** soma o que você pagou sem receber nada: juros, multa, IOF, tarifas, anuidade.

**No dia a dia:** "Este ano foram R$ 612 entre juros, IOF e multa de atraso." · "A anuidade do cartão X custou R$ 480: vale pedir isenção." · Com rotativo ou cheque especial: "Quer um plano para sair? Pagando R$ 400 por mês, começando pela dívida mais cara, ela acaba em cerca de 5 meses, se não entrar compra nova no rotativo."

**Como faríamos:** regras no `core` reconhecem as descrições (IOF, JUROS, MULTA, TARIFA, ANUIDADE, ENCARGOS); com o Open Finance, os encargos da fatura entram como conferência. A Onça (ou um vigia novo) avisa na hora. O plano de saída começa pela dívida mais cara.

**Esforço:** baixo a médio.

## Fatia 16 — Ritual e cobrança (ideias 8 e 7)

### Ideia 8 — Fechamento do mês em 5 minutos

**O que é:** no dia 1, o Pirarucu conduz uma conversa curta com botões em vez de só mandar um resumo.

**No dia a dia:** três cartões (o que deu certo, o que fugiu, previsto × real) e três decisões de um toque: ajustar os tetos ao gasto real, escolher para onde vai a sobra (uma meta) e escolher um foco para o mês ("delivery no máximo 4 vezes"), que vira um vigia.

**Por que entra mesmo sendo mensal:** é o ritual que segura o hábito. Hoje o fechamento informa, mas não pede decisão, então não muda o mês seguinte. Absorve a "revisão do mês em cartões" do antigo v2 e traz uma versão simples de metas; objetivos com prazo e valor mensal continuam no v2 do `produto.md`.

**O que precisa ser construído:** o Financin e os botões já existem. Duas peças ainda não existem e entram nesta fatia:
- O **motor de regras próprias**: a tabela `alert_rules` aceita `kind = 'custom'`, mas nada avalia essas regras hoje. É o mesmo motor que as "rotinas próprias" do v2 vão usar.
- O **modelo de metas** ("para onde vai a sobra"): não existe tabela de metas.

**Esforço:** médio.

### Ideia 7 — Cobrar sem constrangimento

**O que é:** o reembolso a receber ("a Bia me deve R$ 40") ganha um botão que gera um Pix copia-e-cola com o valor; quando um Pix de mesmo valor entra, o app sugere dar baixa e você confirma com um toque.

**No dia a dia:** dividiu a pizza, toca em "cobrar", manda pelo WhatsApp. Quando o extrato traz os R$ 40, a revisão pergunta "É o Pix da Bia?" e o reembolso fecha com o seu sim. Passou uma semana, o bot pergunta se quer lembrar.

**Como faríamos:** o BR Code estático do Pix segue especificação pública do Banco Central, gerado no `core` sem dependência nova. A chave Pix fica no perfil, com RLS. A baixa segue o padrão do ADR 0014: o app sugere o par pelo valor e pela data, e a pessoa decide. É o primeiro passo da divisão de conta. Toca em Pix, então o pente-fino deve chamar o `auditor-pagamentos`.

**Esforço:** baixo a médio.

## Fatia 17 — Nota fiscal item por item (ideia 5)

**O que é:** apontar a câmera para o QR do cupom do mercado e trazer cada item, com preço e loja.

**No dia a dia:** os R$ 412 do mercado se dividem em comida, limpeza e higiene sem digitar. Com o tempo: "O café subiu 18% desde março, na sua compra" e "O arroz sai R$ 3 mais barato no mercado X".

**Como faríamos:** Edge Function consulta a página pública da SEFAZ do estado (começando pelo Pará), com lista fechada de domínios para não virar proxy aberto. Extrai os itens por regras, sem IA. O app liga a nota ao lançamento por valor e data. Leitura do QR pelo `BarcodeDetector` do Chrome no Android.

**Cuidados:** cada estado tem um layout, que pode mudar; "CPF na nota" nunca é guardado. Começa por prova de conceito.

**Esforço:** alto.

## Fatias 18 e 19 — O Claude lendo e lançando no app

Vieram de um pedido do Jhonatan, fora da rodada de ideias: usar o Fin4n pelo Claude em vez de abrir o app.

- **Fatia 18 — MCP local** (ADR 0029): o Claude Code do PC, com login próprio (senha + 2FA uma vez) e 7 ferramentas pelo core.
- **Fatia 19 — MCP remoto** (ADR 0030): as mesmas 7 ferramentas numa Edge Function com OAuth, como conector do claude.ai. Funciona no app do celular, no site, no Desktop e no Claude Code. A conexão vale até a pessoa cortar, com aviso no Telegram a cada conexão. Guia em [`mcp-remoto.md`](mcp-remoto.md).

## Fora, ou não agora

| Ideia | Decisão | Motivo |
|---|---|---|
| Agente que compra ou paga | Fora | Exige autorização do Banco Central como Iniciador de Transação de Pagamento (ITP), ou um cartão próprio; uma IA que move dinheiro vira alvo; o ganho é pequeno |
| 2 — Salário de mim mesmo (renda variável) | Não agora | Pode voltar depois da fatia 12, que traz as receitas automaticamente |
| 9 — Imposto de renda o ano inteiro | Não agora | Uso anual; pode voltar junto com a ideia 2, que usa a mesma base de receitas por origem |
| Desafios, pactos e sequências | Fora | O efeito some quando o desafio acaba; a parte boa virou o "foco do mês" da ideia 8 |
| Nota de saúde financeira | Fora | Genérica, não diz o que fazer |
| "Custa X horas de trabalho" | Detalhe | Pode virar uma linha da ideia 1 |
| Multiusuário (casal ou família) | Fora | Decidido no ADR 0012 |
