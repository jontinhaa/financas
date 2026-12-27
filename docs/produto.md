# Produto — o que o app faz

Documentos de origem (Claude Docs):
- Dossiê de concorrentes: https://claude.ai/artifact/Rnm1G8Qop5y7J3Brspec93
- Stack e arquitetura: https://claude.ai/artifact/WQquvYHaSQF96j3X9wTxeW

## Decisões do debate

| # | Tema | Decisão |
|---|------|---------|
| 1 | Onde usar | PC e celular, integrados (servidor central + PWA) |
| 2 | Ritual | Revisar sempre que der → fila de revisão no centro da tela inicial |
| 3 | Orçamento | Flexível: teto por categoria com alerta. Modelo de dados preparado para base zero no futuro |
| 4 | Entrada de dados | OFX/CSV no MVP; Open Finance via MeuPluggy só como prova de conceito depois |
| 5 | IA | Modelo aberto via API barata (Groq; reserva gpt-oss no Amazon Bedrock, ADR 0019). Nada de DeepSeek (dados na China) |
| 6 | Gastos fora do extrato | Lançar por frase no Telegram e no chat do app |
| 7 | Repositório | Público com dados fictícios; instância pessoal separada |
| 8 | Extras | Reembolsos a receber, receitas por origem, divisão de conta (v2) |
| 9 | Inspiração Pierre | Vigias automáticos, perguntas em linguagem natural, confirmação por botões, rotinas próprias e personagens com nome (ADR 0009) |

## MVP

- Dados criptografados + backup sob controle do usuário
- Sincronização PC ↔ celular
- Importar OFX/CSV (Itaú, Inter) com deduplicação
- Cartão de crédito: fechamento, vencimento, parcelas nas faturas futuras, limite
- Categorias + tags
- Regras de categorização que aprendem com as correções
- Fila de revisão dos lançamentos novos
- Lançamento por frase no Telegram e no chat do app ("almoço 32 inter")
- Painel do mês com linha de ritmo
- Orçamento flexível por categoria com alerta (80% do teto)
- Previsão de saldo do fim do mês
- Comparativo mês a mês por categoria
- Reembolsos a receber ("Fulano me deve R$ 40") — não contam como gasto
- Receitas por origem (salário, freela, Pix recebido)
- Vigias automáticos com personagens: diário (cobrança duplicada, gasto fora do padrão, teto do orçamento), quinzenal (tendências) e mensal (fechamento e previsão), com horário de silêncio
- Perguntas em linguagem natural no app e no bot ("quanto gastei com mercado esse mês?"); a IA só traduz a pergunta e nunca vê valores
- Financin: botão flutuante que abre um chat com as perguntas e os lançamentos do app, com continuações ("e no mês passado?") e "onde mais gastei" (ADR 0021)
- Financin que conversa: acha o assunto por categoria, tag, conta ou nome na descrição ("quanto gastei com a Bia?"), pergunta de volta com botões quando não tem certeza, responde previsão, "quanto ainda posso gastar", lista e maiores gastos, e abre com um destaque do mês (ADR 0023)
- Confirmar, editar ou desfazer lançamento por botões no Telegram; fila de revisão também pelo bot
- Lupa: botão de busca no topo que leva direto à tela ou ao gráfico certo ("qual o gráfico do meu dia mais gastão?"). A busca roda no aparelho, com sinônimos e tolerância a erro de digitação; quando ela não basta, a pessoa toca em Perguntar à IA, que só escolhe entre as telas que a busca achou. Se o app não tem aquilo, a lupa diz que não tem, explica quando é algo fora do app e mostra as telas mais parecidas. Todo texto da lupa vem do catálogo de telas, nunca da IA (ADR 0037)

## Próximas fatias

As ideias aprovadas, a ordem e o porquê ficam só em [`docs/roadmap.md`](roadmap.md).

## v2 (o que ainda não entrou no roadmap)

- Divisão de conta entre pessoas (o "cobrar com Pix" do roadmap é o primeiro passo)
- Objetivos com prazo e valor mensal (a fatia 16 do roadmap entrega só metas simples, "para onde vai a sobra")
- Diagrama Sankey do mês
- Patrimônio líquido e investimentos
- Rotinas próprias ("toda segunda, quanto gastei com delivery"), com a tabela de regras já preparada na fatia 2. O motor que avalia essas regras nasce no "fechamento em 5 minutos" do roadmap

## Avaliar depois

- Simulação de cenário ("e se eu cortar X?"); a parte de compras parceladas virou o "Cabe no bolso?" do roadmap
- Idade do Dinheiro (só faz sentido no modo base zero)

## Fora do escopo

- Pagar boletos ou executar compras, inclusive por agente de IA. Reavaliado em 2026-12-12: exige autorização do Banco Central como Iniciador de Transação de Pagamento (ITP), ou um cartão próprio; uma IA que move dinheiro vira alvo; o ganho é pequeno (ver roadmap)
- Multiusuário (casal/família): dividir os mesmos dados entre pessoas. Cada conta é isolada (ADR 0012), então várias pessoas podem usar a mesma instância, cada uma só com os próprios dados, mas ninguém compartilha nada

## Inspiração Pierre — o que fica de fora

- Open Finance como única entrada (custo; ADR 0007)
- Agente que faz compras e pagamentos (fora do escopo)
- Pedir CPF e telefone no cadastro: aqui só e-mail, e a pessoa revela o resto se e quando quiser
- Limites de mensagens e de agentes por plano

Vantagem sobre o Pierre (crítica da loja dele): planejamento de receitas e despesas previstas, coberto pela previsão de saldo do fim do mês.

## Pendências

- ~~Celular do usuário: iPhone ou Android?~~ Android (2026-12-12): Web Share Target, leitura de QR pelo Chrome e push do PWA funcionam
- ~~Conferir limites atuais do plano grátis da Groq antes da fatia 8~~ (fatia 8 concluída; o roteador do ADR 0019 cobre a falta de cota)
- Confirmar se a fatura do cartão Inter exporta OFX/CSV ou só PDF: hoje só entra fatura em OFX (ADR 0015). A prova do Open Finance (roadmap, fatia 12) pode tornar isso desnecessário
- Conferir a data das parcelas numa fatura real: se o banco datar a parcela 3/10 com o dia da compra original, ela cai numa fatura antiga (ADR 0015). A prova do Open Finance mede isso
- Testar a importação com um extrato real do Itaú e do Inter: as fixtures da fatia 4 são inventadas a partir do layout conhecido (ADR 0014)
- ~~Nomes e falas dos personagens dos vigias~~: bichos da Amazônia (Coruja, Onça, Jabuti, Arara e Pirarucu), definidos em 2026-12-08 (ADR 0009)
