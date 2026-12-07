# 0007 — Entrada de dados: OFX/CSV primeiro, Open Finance depois

Status: aceito (2026-12-05)

## Contexto
Agregadores de Open Finance comerciais custam milhares de reais por mês. O Inter exporta extrato em OFX/CSV; o Itaú exporta OFX pelo internet banking. A Pluggy oferece o MeuPluggy, gratuito para projetos pessoais.

## Decisão
- MVP: importação de OFX/CSV + lançamento manual e por frase.
- Depois: prova de conceito do MeuPluggy como módulo opcional. O app nunca depende dele para funcionar.

## Consequências
- Passo manual de ~2 min por banco por mês.
- Deduplicação por hash (data + valor + descrição + conta).
