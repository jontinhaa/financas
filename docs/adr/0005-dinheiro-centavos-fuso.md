# 0005 — Dinheiro em centavos inteiros e fuso fixo

Status: aceito (2026-12-05)

## Contexto
Ponto flutuante gera erro de arredondamento (0,1 + 0,2 = 0,30000000000000004). Datas em UTC podem jogar uma compra das 23h para o dia seguinte e errar a fatura.

## Decisão
- Valores monetários como inteiros em centavos: `bigint` no Postgres, inteiro no TypeScript. Conversão para "R$ 12,34" só na UI.
- Fuso fixo `America/Belem` para datas de lançamento, fechamento e vencimento.

## Consequências
- Toda função de cálculo no `core` recebe e devolve centavos.
- Parcelas: a divisão que não fecha (ex.: R$ 100 em 3x) joga o centavo restante na primeira parcela.
