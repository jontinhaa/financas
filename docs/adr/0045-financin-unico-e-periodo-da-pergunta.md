# ADR 0045: Um Financin só, frase que não vira gasto errado e período da pergunta

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa D)
- **Completa:** ADR 0018, 0019, 0021, 0023 e 0044

## Contexto

O site tem três caixas para falar com o app (Lance ou pergunte, o chat do Financin e a
lupa). O inventário achou nelas erros que passam sem aviso: "transferi 200 pro itaú" e
"paguei a fatura" viravam gasto, "ganhei 100" também, "almoço no crédito inter" ia para a
conta corrente, e "quanto gastei hoje?" recebia o total do mês.

## Decisão

1. **No app existe um Financin só**, aberto pela barra "Lance ou pergunte". Os cartões do
   Início também o abrem, com a pergunta pronta.
2. **A frase diz o que é antes de virar gasto.** O parser do core separa transferência,
   fatura paga, compra parcelada e data que ainda não chegou. Nesses casos devolve a falha
   com o que leu (`partial`), e o app abre a tela de lançar preenchida. O site, o Telegram e
   o MCP usam o mesmo parser: neles a frase é recusada com a explicação, em vez de gravar
   errado.
3. **Receita sem "recebi"**: "ganhei", "salário", "estorno", "reembolso" e o nome de uma
   categoria de receita bastam. Verbo de gasto na frente ("paguei o salário da Ana") manda.
4. **"Crédito", "débito" e "dinheiro" escolhem a conta** pelo tipo dela.
5. **No app, conta e categoria vêm do costume** (o último lançamento à mão e a última vez no
   mesmo lugar). Só aqui, porque aqui a pessoa vê o cartão e pode ajustar antes de gravar.
6. **A pergunta tem período** (`span`): hoje, ontem, semana passada, fim de semana, em 2025,
   últimos 7 dias, na sexta. Período em andamento para em hoje, então parcela futura não
   conta como gasta. A resposta sempre começa dizendo de quando é.
7. **"Quanto posso gastar" é o "livre por dia" do Início** (ADR 0044) quando a pergunta não
   cita categoria. Com teto, a subcategoria não soma de novo com a mãe.
8. **"O que vem aí"** entra como intenção nova, com a mesma lista do Início.

## Consequências

- Nada muda na regra 5: a IA continua recebendo só a frase, e o número sai do core.
- A lista de intenções que a IA conhece cresceu. App novo com função antiga funciona: ela só
  não devolve a intenção nova.
- O Telegram responde "essa eu mostro no app" para o que vem aí, porque não calcula a linha
  de saldo.
- O lançamento feito na conversa tem chave própria (ADR 0043): tocar duas vezes não grava
  dois, e "Desfazer" funciona também sem internet.
- A lupa segue só no site até os painéis entrarem no app (etapa E).
