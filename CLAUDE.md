@AGENTS.md

## Só para o Claude Code

- Ao abrir a sessão, o gancho `scripts/escritorio/sincronizar.mjs` traz do GitHub a versão nova da branch atual, só por avanço rápido e com o PC limpo; senão ele só avisa. Leia o aviso dele antes de começar e, se ele pedir `pnpm install`, rode. Para pular numa sessão: `ESCRITORIO_SEM_SYNC=1`.
- Sessão nova num projeto em andamento: se existir `.escritorio/estado.md`, use a skill escritorio:passagem no modo retomar antes de começar.
- Tarefa grande ou com várias partes: comece no modo de planejamento e mostre o plano antes de editar.
- Quando o gatilho do escritório pedir, rode a skill escritorio:pente-fino antes de encerrar.
- "sem pente-fino" pula a revisão daquele pedido; "desliga o pente-fino" pausa na sessão; "liga o pente-fino" volta.
- Tarefa mecânica que mexe em muitos arquivos (renomear, trocar import, padronizar formatação): delegue ao subagente ajudante-rapido, se ele estiver instalado.
