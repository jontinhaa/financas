# 0027 — Contas que voltam e Raio-X do dinheiro perdido

Status: aceito (2026-12-13). Fatia 15 do roadmap (ideias 3 e 10). Reaproveita a chave das regras (ADR 0014), a agenda e a rodada dos vigias (ADR 0017), o catálogo dos personagens (ADR 0009) e os grants por coluna com `aal2` (ADR 0012). A regra 5 do AGENTS.md não muda: nada disso passa pela IA.

## Contexto
O histórico que já existe (OFX, CSV, lançamento manual e bot) tem o que se repete e o que foi perdido, mas o app não mostra nenhum dos dois. Uma assinatura que sobe R$ 2 passa despercebida. O IPVA chega de surpresa todo janeiro. A tarifa do pacote, a anuidade e os juros do rotativo somam centenas de reais no ano sem ninguém ver o total.

## Decisão

### Séries (`core/recurring/series.ts`)
`detectSeries` acha séries só por regras, sem IA.
- **Chave:** `seriesKeyOf` usa as palavras da chave das regras (`operationWords`, ADR 0014) e tira também o prefixo do adquirente (`PG *`, `MP *`, `PAYPAL *`, `IFD*`, `EBANX`, `DL*`). A lista de adquirentes vale **só aqui**: a Coruja e as regras de categoria não mudam.
- **Mensal:**
  - Intervalo: 25 a 35 dias entre as cobranças da cadeia que termina na mais nova. Se aparece um intervalo abaixo de 20 dias na mesma chave, não é série (é hábito: Uber, iFood). Um intervalo acima de 35 dias encerra a cadeia.
  - Ocorrências: são precisas 3. A série com 2 é "nova", a pergunta do "foi teste grátis?".
  - Valor: até 15% da mediana, sem contar a última cobrança. Assim o próprio aumento não desfaz a série.
  - Fim da série: se a próxima cobrança atrasa mais de 10 dias, a série parou.
- **Pix e TED para pessoa** (aluguel, diarista) não são cortados, porque o aluguel é a conta que mais volta. A regra é mais dura: 3 ocorrências, até 5% de variação, e nunca vira "nova" nem anual.
- **Parcela sem grupo** ("LOJA 02/10" no extrato do cartão) fica de fora: `looksLikeInstallment` só vale em conta de cartão, porque no Pix "05/11" é data.
- **Anual:** duas cobranças com 330 a 400 dias entre elas e até 30% de diferença. Também vale **uma** cobrança com palavra de conta anual (ipva, iptu, licenciamento, seguro, anuidade, matricula) nos últimos 400 dias, só como sugestão. Sem esse atalho, a conta anual só apareceria depois de 1 ou 2 anos de uso.
- **Aumento:** a última cobrança subiu pelo menos 5% **e** pelo menos R$ 1,00 em relação à anterior.

### A pessoa decide (tabela `recurring_series`)
O app sugere e a pessoa decide, como nas regras que aprendem (ADR 0014): "É conta fixa" ou "Ignorar". A tabela guarda só a decisão.
- `series_key` é o **sha-256 de `series-v1|<id da pessoa>|<chave>`**, nunca o texto. A chave de um Pix é o nome de outra pessoa. Com o hash, esse nome não sobrevive numa tabela nova depois que o lançamento é apagado (LGPD), e o id da pessoa no hash impede comparar a mesma chave entre contas. O nome continua só no lançamento e é lido na hora de mostrar.
- O hash é **pseudonimização, não anonimização**: sem um segredo (pepper), quem tem acesso ao banco pode testar nomes comuns. Fechar essa brecha exigiria um HMAC com segredo no servidor, e o app deixaria de calcular o hash no aparelho. Para o uso pessoal, o risco foi aceito. A política de privacidade diz que o código continua sendo dado da pessoa.
- A conta do ano confirmada guarda a **âncora**: o dia (`anchor_on`), o valor (`amount_cents`) e o lançamento (`transaction_id`, que vira `null` se o lançamento for apagado). O dia e o valor ficam até a pessoa tirar a conta da lista ou excluir a conta (o `cascade` por `user_id`); a política diz isso. O vencimento é a âncora mais 1, 2… anos, o primeiro a partir de hoje (`nextYearlyDue`).
- Grants e regras de dados:
  - Grants por coluna: a pessoa não grava `user_id`, e a chave não muda depois de gravada.
  - O "Desfazer" e o "Tirar da lista" apagam a linha.
  - Há `unique (user_id, series_key, cadence)` e checks de formato do hash, da âncora da anual confirmada e da ausência de âncora na mensal.
  - RLS por dono, restrictive `aal2` e pgTAP.
  - Nenhum índice novo além do FK do lançamento: o unique começa por `user_id`.

### Três vigias, três personagens
Todos rodam na rodada de 15 em 15 minutos (ADR 0017). O payload só tem ids, valores e datas.

| Vigia | Personagem | Quando fala | Chave do aviso |
|---|---|---|---|
| `recurring_change` | Boto 🐬 | Assinatura que subiu, ou a segunda cobrança de algo novo | `rprice:<id da cobrança nova>` / `rnew:<id da primeira>` |
| `annual_bill` | Formiga 🐜 | 30 dias antes da conta do ano confirmada, depois das 9h | `annual:<id da série>:<vencimento>` |
| `fee_spotted` | Morcego 🦇 | Juros, multa, tarifa, anuidade ou encargos nos últimos 7 dias | `fee:<id do lançamento>` |

- **O cron não lê 400 dias.** O Boto usa a janela que os vigias já leem (uns 4 meses, `monitorWindow`), que basta para 3 cobranças mensais. A Formiga lê só a âncora gravada. O retrato (`monitor_snapshot`) ganha `cardAccountIds` e `recurringSeries`, com dezenas de linhas.
- O hash é assíncrono e os vigias são síncronos. Por isso a função `monitors` casa as séries com as decisões antes de rodar (`withSeriesStatus`). Série ignorada não avisa. Série confirmada não é "nova", mas avisa se subir.
- Só cobrança recente avisa: aumento até 35 dias depois, tarifa até 7 dias. Importar um ano de extrato não acorda dezenas de avisos.
- **IOF não vira aviso**: aparece em quase toda compra internacional e viraria ruído. Ele só entra na soma do Raio-X.
- As falas estão no catálogo, com as regras de voz testadas: até um emoji, sempre um número e nunca bronca. "Assinatura nova?" diz "pela segunda vez", e não "de novo", porque o teste de bronca recusa essa expressão.

### Raio-X (`core/recurring/fees.ts`)
- `feeKind` reconhece o tipo pela **primeira palavra**, depois de prefixos do banco como "deb" ou "cobranca". Assim, "Padaria Tarifa Zero" continua sendo padaria. "Juros sobre capital próprio" é receita e não entra, porque só saída conta.
- `lostMoney` soma no ano e no mês por tipo, **já tirando o estorno do mesmo tipo** ("Estorno de tarifa"), sem deixar nenhum tipo negativo. A multa de trânsito conta como multa.
- O plano de saída (`payoffPlan`) usa a avalanche: a dívida de juros mais altos primeiro.
  - A taxa é digitada ("12,99") e vira pontos-base inteiros (`parseMonthlyRateBp`).
  - Os juros do mês são `floor((saldo × bp + 5000) / 10000)`.
  - Se a parcela não vence os juros, a resposta é "não acaba", com os juros do primeiro mês como piso.
  - O teto é de 50 anos. Nada é gravado.

### No app
- No Início entra o cartão "Contas e taxas", com os botões "Contas que voltam" e "Raio-X".
- A tela **Contas que voltam** tem três partes:
  - "Para conferir", com o selo "Subiu R$ X" ou "Nova", os botões "É conta fixa" e "Ignorar" e o "Desfazer" no aviso.
  - "Contas do ano", com quanto guardar por mês.
  - "Fixas do mês", com o total por mês.
- A tela lê 26 meses de lançamentos (`SERIES_LOOKBACK_DAYS`, paginado), para achar duas cobranças anuais em qualquer ponto do ano.
- A tela **Raio-X** mostra o total do mês ou do ano (com `aria-pressed`), a lista por tipo, uma frase de ação (anuidade, depois tarifa, depois multa) e o plano para sair, com até 3 dívidas.
- Os avisos levam a "Ver contas que voltam" e "Ver o Raio-X".
- `export_my_data` passou para a versão 9, com as decisões. A política de privacidade ganhou o item, na mesma versão `2026-12-13` da fatia 14, que ainda não foi publicada.

## Consequências
- **Ordem de publicação: as Edge Functions sobem antes da migration**, como na fatia 14. A função nova aceita o retrato com e sem os campos novos (`.default([])`); a antiga recusaria campo a mais.
- Quem já tinha conta ganha os 3 vigias pelo backfill da migration; quem se cadastrar ganha pelo `handle_new_user`.
- **A reserva das contas do ano não entra na previsão do mês (ADR 0016).** Isso diverge do roadmap ("reserva na previsão"). Ela só aparece na tela, como "guarde R$ X por mês". Pôr a reserva na previsão mudaria um número que a pessoa já usa todo dia, e merece decisão própria.
- O mesmo texto de chave dá hashes diferentes para pessoas diferentes. Isso é de propósito. Mudar a regra da chave (`series-v1`) exige uma migração das decisões.
- Conta variável (luz, água) que muda mais de 15% fica de fora na v1.

## Fica para depois
- Cadastro manual de conta anual. Sem ele, a anual depende da palavra-chave ou de 2 anos de histórico.
- Juntar chaves em que uma é prefixo da outra ("NETFLIX.COM SAO PAULO" × "NETFLIX.COM") e separar a mesma chave por faixa de valor (Google One × YouTube).
- Aviso de "assinatura sumiu", botões de confirmar no Telegram, restaurar série ignorada fora do "Desfazer" e o comando /fixas no bot.
- Conferir os encargos da fatura pelo Open Finance (fatia 12).
- Medir no extrato real, fora do repositório, quantas sugestões são falsas por tipo. A meta é menos de 1 em 5.

## Alternativas recusadas
- **Guardar a chave em texto**: copiaria o nome de terceiros (Pix) para uma tabela que sobrevive ao lançamento.
- **Ler 400 dias a cada rodada do cron**: 96 rodadas por dia multiplicariam o egress do plano Free. A âncora da anual resolve com dezenas de linhas.
- **IA para reconhecer assinatura**: as regras resolvem os casos comuns, e a regra 5 pede o mínimo para a IA.
- **Aviso de IOF**: ruído em toda compra internacional.
