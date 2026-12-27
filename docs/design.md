# Design — tema "Noite"

Guia curto do visual do app (decisão no ADR 0033). A fonte da verdade dos valores é `apps/web/src/index.css`; os componentes base ficam em `apps/web/src/components/ui/`. Tela nova usa só as classes desses tokens, nunca cor, raio ou sombra fixos.

## A ideia
Preto de fundo, camadas de cinza por cima, bordas finas e uma cor de destaque só. O que é importante aparece pelo contraste e pelo tamanho do texto, não por cor. Inspiração: apps da Apple no escuro e os painéis do Supabase, da Vercel e da Cloudflare.

## Superfícies (da mais funda para a mais alta)
| Token | Valor | Uso |
| --- | --- | --- |
| `background` | #000000 | fundo da página, campos de formulário |
| `card` | #0e0e10 | cartões e seções |
| `muted` | #1a1a1d | trilho de barra, chip, hover de linha, balão do Financin |
| `secondary` | #26262b | botão secundário, item ativo, segmento escolhido |
| `secondary-hover` | #303036 | hover do botão secundário |

Linhas: `border` (#262629) separa áreas; `border-strong` (#3a3a40) contorna botão "outline" e o que flutua; `input` (#6b6b74) contorna campo (3:1 contra o cartão).

## Texto e cores
| Token | Valor | Uso |
| --- | --- | --- |
| `foreground` | #f5f5f7 | texto principal |
| `muted-foreground` | #a1a1aa | texto de apoio |
| `primary` / `primary-foreground` | #f5f5f7 / #000 | botão principal (claro com texto preto), barras de progresso |
| `link` e `ring` | #4da3ff | link e contorno de foco (a única cor de destaque) |
| `income` | #32d65f | entrada de dinheiro (reservado) |
| `expense` / `destructive` | #ff5a4f | saída de dinheiro (reservado) e ação perigosa |
| `warning` | #ffa826 | aviso |

Fundos suaves para avisos: `warning-soft` (#2a1c06) e `destructive-soft` (#2c100e).

## Contraste (WCAG AA)
Conferido com a fórmula de luminância do WCAG 2.1. Texto precisa de 4,5:1; contorno de campo e foco, 3:1.

| Par | Contraste |
| --- | --- |
| `foreground` no `background` / `card` / `secondary` | 19,3 / 17,7 / 13,8 |
| `muted-foreground` no `card` / `muted` / `secondary` | 7,5 / 6,8 / 5,9 |
| `link` no `card` / `secondary` | 7,3 / 5,7 |
| `primary-foreground` no `primary` | 19,3 |
| `income` no `card` / `secondary` | 10,0 / 7,8 |
| `expense` no `card` / `muted` / `secondary` | 6,3 / 5,7 / 4,9 |
| `destructive-foreground` no `destructive` | 6,8 |
| `warning` no `warning-soft` | 8,6 |
| `input` (borda) no `card` | 3,7 |
| `ring` (foco) no `background` | 8,0 |

## Gráficos (ADR 0036)
Oito cores de categoria, `chart-1` a `chart-8`, sempre nessa ordem e presas à categoria (filtro não repinta quem sobrou); a nona em diante vira "Outras", em `chart-other`. Foram conferidas no validador da skill dataviz sobre o `card`: separação para daltonismo no pior par 11,1 e visão normal 20,1. Nenhuma é verde nem vermelha, porque essas cores são de entrada e saída de dinheiro. O calendário de calor usa um azul só, de `heat-0` (dia sem gasto) a `heat-4`.

Todo gráfico é decorativo para o leitor de tela (`aria-hidden`) e o cartão diz o mesmo em texto: frase, lista ou números. Barra com 4 px de raio na ponta, 2 px de folga entre barras e fatias, grade e eixos apagados, número só onde importa.

| Par | Contraste |
| --- | --- |
| `chart-1` a `chart-8` no `card` | 5,2 a 7,0 |
| `chart-other` no `card` | 3,7 |
| `heat-1` / `heat-2` / `heat-3` / `heat-4` no `card` | 3,1 / 3,9 / 6,7 / 11,1 |
| `foreground` no `heat-1` / `heat-2` | 5,7 / 4,5 |
| preto no `heat-3` / `heat-4` | 7,3 / 12,0 |

## Forma, espaço e movimento
- Raio: `rounded-lg` 12 px (botão, campo), `rounded-xl` 16 px, `rounded-2xl` 20 px (cartão, painel). Chip e botão flutuante: `rounded-full`.
- Espaço: escala padrão do Tailwind. Seções com `gap-6`, cartão com `p-6`, linha de lista com `px-4 py-3`.
- Alvo de toque: 44 px no mínimo (`h-11`), como já manda o AGENTS.md.
- Profundidade por camada e borda, não por sombra. Sombra (`shadow-lg shadow-black/60`) só no que flutua.
- Cabeçalho e barra de navegação de vidro fosco: `bg-background/75 backdrop-blur-xl`.
- Transição padrão: 160 ms com `--ease-out`. Toque em botão encolhe 2% só com `motion-safe`. `prefers-reduced-motion` zera tudo (regra global no `index.css`).

## Tipografia
Inter Variable. Título de página `text-3xl font-bold tracking-tight`; título de seção `text-lg font-semibold tracking-tight`; corpo `text-sm`/`text-base`; valores em reais sempre com `tabular-nums`.

## Estados
- Foco: contorno azul de 2 px com 2 px de folga (global, `:focus-visible`); campo também troca a borda para azul.
- Erro em campo: `aria-invalid` deixa a borda vermelha; a mensagem vai num `Alert`.
- Desabilitado: 50% de opacidade e sem ponteiro.
- Hover só em `(hover:hover) and (pointer:fine)` quando o hover mudaria o layout no toque.

## Marca
Nome Fin4n (ADR 0034). O ícone é o "4n" num traço só, branco sobre preto, em `apps/web/public/icon.svg`; os PNGs saem dele com `pnpm dlx @vite-pwa/assets-generator@2.0.0`. Na interface, o nome aparece pelo componente `Wordmark` (`apps/web/src/components/wordmark.tsx`), que segue a cor do texto. Não escrever o nome em texto solto no lugar do logotipo.

## Ao fazer tela nova
Use `Card` para cada bloco, `Button` com as variantes existentes e as cores dos tokens acima. Precisa de cor nova? Crie o token no `index.css`, confira o contraste e acrescente a linha nas tabelas daqui.

## App Android (ADR 0039)
Mesmas cores, outra organização. Tokens em `apps/mobile/src/theme/tokens.ts`; peças em `apps/mobile/src/ui/`.
- Vidro (`Glass`) só em aba, barra, botão do topo e folha. Nunca atrás de lista, número ou gráfico.
- Toda tela de aba usa `TabScreen` (título de 34 à esquerda); tela que entra pela direita usa `PushScreen`; ação e detalhe abrem em folha (`useSheet`).
- Bloco: `Section`, `Card`, `Group` e `Row`. Cada bloco começa pela resposta, em uma frase ou um número.
- Margem de 16, intervalo de 10, cartão com raio 26, linha de no mínimo 64, toque de no mínimo 48.
- Título grande na mesma linha do botão do topo. Tela sem título (Início) diz o que mostrar no topo rolado com `useCompactTitle`.
- Com uma folha aberta, o vidro de trás descansa (`GlassRest`): só a folha desfoca.
- Sombra do topo (`topShade`) fica fechada até a última linha do título pequeno, para nada passar por trás da letra, e termina onde o conteúdo começa; a da doca (`dockShade`) acaba com o texto antes de ele chegar nas peças. Todo degradê leva `backgroundRepeat: 'no-repeat'`, senão a primeira linha dele volta no fim.
- Texto cresce com o ajuste do aparelho: até 160% no texto corrido, menos no que já é grande. De 130% para cima (`useLargeText`), o valor desce para baixo do nome e cartões lado a lado empilham. Valor em reais encolhe antes de cortar.
- Linha e barra são uma parada só no leitor de tela. Sem dado: `Empty`, com o próximo passo. Falha: `Failure`.
- Nunca o mesmo número duas vezes na mesma tela: o segundo lugar diz outra coisa útil.
- Barra que mostra parte de um todo leva trilho (`track`); barra que compara dois valores, não.
- Lista dentro de folha usa `Group onGlass`, mais clara que o vidro.
- Ícone de categoria e cor de gráfico saem de `lookOf`, na ordem das oito cores.
- Texto: a altura da linha nunca fica abaixo de 1,2 do tamanho, senão o Android corta a perna do "g" e do "ç" (há teste). Número grande sem letra pode ser mais justo.
- Data curta sem o ponto da abreviação ("22 de dez"). Depois de verbo leva "em" (`onDay`); ao lado de um quadro com a data, diz quanto falta ou quanto passou (`daysAway`), sem repetir o dia.
- Dois botões lado a lado: o principal fica à direita. O que apaga ou desfaz de vez usa `kind="danger"`, nunca o branco de confirmar.
- Explicação longa não vai na linha da lista: vai no `footer` da seção, embaixo do cartão.
- Toda função tem um caminho fixo. Contas a pagar, Orçamento e Te devem ficam juntos nos atalhos do Início (`Shortcuts`), e só ali: os Painéis servem para entender o mês (ADR 0056). O lugar que aparece nas duas telas leva a mesma cor.
- Hora de um acontecimento sai de `momentText` ("hoje às 10:15"); depois de verbo, de `onMoment`. Nunca o dia e a hora crus.
- Passo a passo usa `Step`, com o número no círculo e o botão do passo dentro dele. O erro aparece junto do passo ou do campo que falhou.
- Resultado que nasce embaixo do botão rola até a vista (`useScrollToEnd`).
- Recado que espera a pessoa entra no cartão único do Início (`News`), uma linha para cada um, e não em mais um cartão.
- Vigia aparece pelo assunto ("Cobrança repetida"); o personagem assina embaixo, porque o mesmo cuida de mais de um.
