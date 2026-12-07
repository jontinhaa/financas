# 0004 — IA: Groq principal, Amazon Nova reserva, dados mínimos

Status: aceito (2026-12-05)

## Contexto
A IA serve para entender frases de lançamento que o parser local não entende e para responder perguntas. O usuário não quer Claude (custo) e prefere modelo aberto, Amazon ou chinês.

## Decisão
- Principal: Groq, plano gratuito, modelo aberto (gpt-oss-20b ou Qwen3-32B). API compatível com OpenAI.
- Reserva automática: Amazon Nova Micro (Bedrock).
- Descartado: DeepSeek — a política de privacidade guarda os dados em servidores na China; aqui são dados financeiros.
- Módulo `llm/` com um adaptador por provedor e fallback automático.

## Regra de dados (inegociável)
- Lançamento: só a frase digitada vai ao modelo.
- Perguntas: o servidor calcula os totais e envia só números agregados.
- Nunca: extrato bruto, nome de banco, nome de pessoa, ID de conta.
- Teste automatizado inspeciona o payload enviado.

## Consequências
- Parser local resolve a maioria dos casos; o app funciona mesmo sem IA.
- Limites do plano grátis da Groq mudam: conferir na página Limits do console antes da fatia 8.
