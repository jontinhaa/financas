# Harness — quem faz o quê e quando

O harness é o conjunto de agentes, skills e ganchos que o Claude Code usa neste projeto. A regra de ouro: **especialistas desenham antes, o escritório revisa depois, e a sessão principal escreve o código.**

## O loop de uma fatia

Disparado pela skill `/fatia` (`.claude/skills/fatia/SKILL.md`).

```
 gancho SessionStart ─► sincroniza com o GitHub (scripts/escritorio/sincronizar.mjs)
        │
 1 RETOMAR    escritorio:passagem (retomar) + docs/roadmap.md + ADRs da fatia
        │
 2 PLANEJAR   ┌─ engenheiro-dados  (banco, ingestão, cálculo)  ─┐  em paralelo,
              └─ designer-ux       (tela, Financin, bot)        ─┘  só os que a fatia pede
                         │ pareceres
              sessão principal consolida → modo de planejamento → OK do usuário
        │
 3 CONSTRUIR  sessão principal: core (teste antes) → migration + RLS + pgTAP
              → db:types → Edge Functions → UI e bot
              ajudante-rapido: só tarefa mecânica em muitos arquivos
        │
 4 VERIFICAR  lint → typecheck → test → build (+ test:db, test:integration)
        ↺     falhou: corrige e repete; 3 voltas sem melhora: para e relata
        │
 5 REVISAR    escritorio:pente-fino ─► revisor-codigo, revisor-visual, auditor-dados,
        ↺                              auditor-pagamentos (quando toca Pix ou dinheiro
                                       que se move), segunda opinião do Codex
              "aplica" do usuário → volta ao 4
        │
 6 FECHAR     definição de pronto → ADR aceito → status no checklist do AGENTS.md
              → escritorio:passagem → commit e deploy só com OK do usuário
```

## Quem é quem

| Peça | Onde mora | Quando entra | O que entrega |
|---|---|---|---|
| Sessão principal | — | Sempre | Plano, código, testes, decisões e relatório final |
| `engenheiro-dados` | `.claude/agents/` (projeto) | Planejar, se a fatia mexe em banco ou ingestão | Parecer: o que reaproveitar, modelo, riscos e o que medir |
| `designer-ux` | `.claude/agents/` (projeto) | Planejar, se a fatia mexe em tela ou bot | Parecer: fluxo, estados e textos prontos na voz dos personagens |
| `ajudante-rapido` | `~/.claude/agents/` (global) | Construir, tarefa mecânica em muitos arquivos | Ajuste mínimo pedido |
| `Plan` (embutido) | Claude Code | Revisão de plano ou de documento com olhos frescos | Contradições e lacunas |
| Pente-fino e revisores | Plugin escritório | Revisar, pelo gatilho ou a pedido | Relatório único de achados para aprovar |
| `escritorio:passagem` | Plugin escritório | Início (retomar) e fim de sessão | `.escritorio/estado.md` atualizado |
| `escritorio:retro` | Plugin escritório | Quando achados se repetem; **só o usuário dispara** (`/escritorio:retro`) | Regra nova no `AGENTS.md` |
| `/fatia` | `.claude/skills/` (projeto) | Início de cada fatia do roadmap | O loop acima |
| `product-brainstorming` | `~/.claude/skills/` (global) | Ideias novas para o roadmap | Ideias com tese e critérios |
| `impeccable` | `~/.claude/skills/` (global) | Redesenho visual de tela | Direção visual |
| Gancho `SessionStart` | `.claude/settings.json` | Abertura de sessão | Branch atualizada por avanço rápido, ou um aviso |

## Fronteiras (para não haver trabalho duplicado)

- `engenheiro-dados` desenha modelagem, ingestão e desempenho. Segurança, RLS e LGPD ficam com o `auditor-dados`.
- `designer-ux` desenha fluxo e texto antes. O `revisor-visual` confere o implementado depois.
- Os especialistas são só leitura: quem escreve código é a sessão principal (regra do `CLAUDE.md` global).
- O Codex não lê skills. Por isso, o resumo do loop também está em "Como trabalhar", no `AGENTS.md`.

## Onde cada coisa é registrada

| Informação | Lugar único |
|---|---|
| Regras, Postura, comandos e status das fatias | `AGENTS.md` (o status só existe lá) |
| Escopo do produto | `docs/produto.md` |
| Ideias aprovadas, ordem e porquê | `docs/roadmap.md` |
| Decisões de arquitetura | `docs/adr/` |
| Onde o trabalho parou | `.escritorio/estado.md` (local, fora do git) |
| Preferências pessoais do usuário | Memória do Claude Code (fora do repositório) |
| Retrato visual do projeto para o portfólio | `docs/status-do-projeto.html`: foto de um momento, não acompanha as fatias; o status vale o do `AGENTS.md` |

## Como evoluir o harness

- Um especialista novo só entra quando uma fatia precisar de um olhar que nenhum dos atuais cobre. Registre o motivo aqui.
- Os agentes de projeto usam `model: inherit` (o modelo da sessão), porque influenciam decisões de desenho. Os revisores do escritório definem o próprio modelo: a maioria usa sonnet; o `auditor-pagamentos` usa opus.
- O "só leitura" dos especialistas vem do papel deles, e as ferramentas têm Bash. O `deny` do `.claude/settings.json` bloqueia a leitura de `.env`, chaves e das pastas de dados reais (`dados-reais/`, `extratos/`, `backups/`, desde 2026-12-12). Um `cat` pelo Bash ainda passaria, então a regra de não ler dado real também vale no texto de cada agente.
- Uma skill nova só entra quando o mesmo procedimento se repetir em pelo menos duas fatias. Candidata: uma skill de integração com a Pluggy, se a fatia 12 mostrar que se repete.
