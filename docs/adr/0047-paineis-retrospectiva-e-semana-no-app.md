# ADR 0047: Painéis, retrospectiva e "Tua semana" no app, e sete acertos de conta

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa E)
- **Completa:** ADR 0035, 0036 e 0044

## Contexto

O site tem 27 painéis numa grade que a pessoa arruma. No celular isso vira uma rolagem sem
fim. Além disso, o inventário de QA achou números errados que os painéis e o Início herdariam.

## Decisão

1. **Os painéis que mudam o dia vêm abertos** (sobra, para onde foi, gastinhos e compra mais
   cara, dia da semana, calendário do mês, fixo e variável, lugares). Os outros viram uma linha
   com o número de cada um, e o detalhe abre numa folha. Painel sem dado não aparece. No app não
   há grade para arrumar.
2. **Ajustes dos painéis ficam no aparelho** (limite do gastinho, rendimento, categorias de
   salário), como no site.
3. **Uma leitura do histórico por mudança nos dados** serve painéis, retrospectiva, semana e
   planos (`cachedInsights`).
4. **Retrospectiva em telas cheias**, passadas pelo dedo, sem avanço automático. A imagem do
   resumo é feita no aparelho e só sai para onde a pessoa escolher.
5. **"Tua semana"**: a semana de segunda a domingo contra a mediana das 8 anteriores, no mesmo
   trecho. Com menos de 3 semanas de histórico, não há comparação. O convite aparece no Início
   no domingo e na segunda.
6. **Sete acertos no core**, que valem também para o site:
   - a dívida do cartão que já existia antes do primeiro lançamento (saldo inicial) entra no que
     vem e na previsão;
   - o primeiro mês, quando o uso começou depois do dia 5, não entra na média;
   - comparar o mês de agora com outro vai até o mesmo dia;
   - compra parcelada lançada à mão não ganha parcelas que a pessoa não lançou;
   - cartão arquivado continua sendo cartão nos meses antigos;
   - conta de valor variável (luz, água) usa o valor típico e não avisa "subiu" a cada mês;
   - "o mês mais leve" da retrospectiva só sai de meses inteiros.

## Consequências

- Alguns números do site mudam depois do merge: ficam certos, e podem diferir do que a pessoa
  lembra. As comparações passam a dizer "até o dia N".
- `react-native-view-shot` e `expo-sharing` entram no app, já previstos no plano.
