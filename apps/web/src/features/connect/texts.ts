/**
 * Textos do conector (fatia 19, ADR 0030; Muse no ADR 0031), num lugar só.
 * O que depende de qual app pediu (Claude ou Muse) recebe o TrustedApp.
 *
 * "Pode ver / Pode fazer / Não pode" descrevem as 7 ferramentas de
 * apps/mcp/src/tools.ts: mudou uma ferramenta, mude aqui e na política de
 * privacidade (features/legal/PrivacyPolicyPage.tsx) no mesmo commit.
 */
import type { ConnectErrorCode } from './data/connectGateway.ts'
import type { TrustedApp } from './domain/consent.ts'

export const CONSENT_SCOPE = {
  // O que a chave do app abre de fato (o portão do banco), não só o que as
  // ferramentas leem: reembolsos incluem o nome de quem te deve.
  canSee: [
    'Contas com saldo, categorias, regras de categoria e orçamento.',
    'Lançamentos e reembolsos, com valor, data, descrição, texto original do extrato e nome de quem te deve.',
    'O e-mail da sua conta.',
    'Resumo do mês: receitas, gastos e saldo.',
  ],
  canDo: [
    'Lançar gastos e receitas.',
    'Editar lançamentos: descrição, valor, conta, categoria e data.',
    'Excluir um lançamento, só depois de pedir uma prévia dele.',
  ],
  askFirst: (app: TrustedApp) =>
    `Se você não liberou o ${app.name} para gravar sem perguntar, ele te pede o OK antes de gravar.`,
  cannot: [
    'Mexer em contas, categorias, tetos, transferências, parcelas ou importação.',
    'Ver sua senha, seu 2FA, sua chave Pix, metas, geladeira ou avisos.',
    'Mudar ajustes, exportar dados ou excluir a sua conta.',
  ],
  whereDataGoes: (app: TrustedApp) =>
    `O que o ${app.name} ler vai para a ${app.company}, a empresa do ${app.name}, e fica na sua conta de lá, pelas regras dela. Sai só o que ele buscar para responder o que você pedir.`,
  validUntil:
    'Vale até você cortar em Ajustes › Apps conectados. Cortou, para na hora. Se o Telegram estiver vinculado, chega um aviso nele a cada conexão.',
} as const

export const CONSENT_TEXTS = {
  checkingTitle: 'Conectar um app',
  checking: 'Conferindo o pedido…',
  noneTitle: 'Nenhum pedido de conexão',
  none: 'Esta tela abre sozinha quando você conecta o Fin4n no Claude ou no Muse. O passo a passo está em Ajustes › Apps conectados.',
  noneAction: 'Ver Apps conectados',
  offlineTitle: 'Sem internet agora',
  offline: 'Quando a conexão voltar, toque em Tentar de novo. O pedido vale 10 minutos.',
  retry: 'Tentar de novo',
  expiredTitle: 'Esse pedido venceu',
  expired:
    'Pedidos de conexão valem 10 minutos. Volte ao app e toque em Conectar de novo: ele abre esta tela outra vez. Nada foi compartilhado.',
  unknownClientTitle: 'App não reconhecido',
  unknownClient:
    'Esse app não está cadastrado neste Fin4n, então não dá para conectar. Nada foi compartilhado.',
  unknownClientAdmin:
    'Se é você quem administra, confira o app em Authentication › OAuth Apps no Supabase.',
  blockedTitle: 'Pedido bloqueado',
  blocked: (host: string) =>
    `Esse pedido mandaria seus dados para ${host}, que não é o Claude nem o Muse. Por segurança, não dá para aprovar.`,
  blockedDeniedTitle: 'Pedido negado',
  blockedDenied: 'Nada foi compartilhado. Pode fechar esta aba.',
  goHome: 'Ir para o Início',
  askTitle: (app: TrustedApp) => `Conectar o ${app.name} ao Fin4n?`,
  askFrom: (host: string) => `Pedido vindo de ${host}.`,
  askAgain: (app: TrustedApp) =>
    `O ${app.name} já tinha sido conectado antes, mas o acesso foi cortado. Confira de novo o que ele pode fazer.`,
  canSeeTitle: 'Pode ver',
  canDoTitle: 'Pode fazer, sempre como você',
  cannotTitle: 'Não pode',
  whereTitle: 'Para onde vão os dados',
  validTitle: 'Vale até',
  totpHint: 'Por segurança, confirme o código do app autenticador antes de conectar.',
  approve: 'Aprovar',
  approving: 'Conectando…',
  deny: 'Negar',
  denying: 'Negando…',
  doneTitle: 'Conectado',
  done: (app: TrustedApp) =>
    `Pronto: o ${app.name} já pode usar o Fin4n. Voltando para o ${app.name}…`,
  alreadyTitle: 'Já está conectado',
  already: (app: TrustedApp) =>
    `Voltando para o ${app.name}… Para cortar o acesso, use Ajustes › Apps conectados.`,
  deniedTitle: 'Pedido negado',
  denied: (app: TrustedApp) => `Nada foi compartilhado. Voltando para o ${app.name}…`,
  fallbackHint: 'Não voltou sozinho? Toque abaixo.',
  backTo: (app: TrustedApp) => `Voltar para o ${app.name}`,
} as const

/** Erros dentro do cartão: o cartão fica e os botões voltam. */
export function consentErrorMessage(error: ConnectErrorCode, action: 'approve' | 'deny'): string {
  switch (error) {
    case 'rate_limited':
      return 'Foram muitas tentativas de conectar nesta hora. Espere um pouco e comece de novo pelo app.'
    case 'network':
      return action === 'approve'
        ? 'Sem conexão com o servidor. Confira a internet e toque em Aprovar de novo.'
        : 'Sem conexão com o servidor. Confira a internet e toque em Negar de novo.'
    case 'insufficient_aal':
      return 'Confirme o código do app autenticador para continuar.'
    case 'reauth_required':
      return 'Por segurança, confirme o código do app autenticador de novo.'
    default:
      return 'Algo deu errado do nosso lado. Tente de novo em instantes.'
  }
}

/** Aviso no login enquanto um pedido espera (ainda não se sabe qual app pediu). */
export const CLAUDE_NOTICE = {
  title: 'Um app está esperando',
  signIn: 'Entre para aprovar a conexão com o app. Nada é liberado sem o seu toque.',
  mfa: 'Confirme o código para ver o que o app está pedindo.',
  policy: 'Depois do aceite, você volta para o pedido do app.',
  expired:
    'O pedido de conexão venceu enquanto você entrava. Volte ao app e toque em Conectar de novo.',
} as const

export const CONNECTED_APPS_TEXTS = {
  title: 'Apps conectados',
  description: 'Apps que leem e lançam no Fin4n em seu nome: o Claude e o Muse, da Meta.',
  loading: 'Carregando…',
  loadError:
    'Não deu para carregar as conexões agora. Confira a internet e toque em Tentar de novo.',
  retry: 'Tentar de novo',
  fallbackName: 'app',
  connectedAt: (when: string) => `Conectado em ${when}`,
  cut: 'Cortar acesso',
  confirmCut: (name: string) =>
    `Cortar o acesso do ${name}? Ele para de ler e de lançar na hora. Para usar de novo, conecte de novo pelo ${name}.`,
  confirm: 'Cortar',
  cutting: 'Cortando…',
  cancel: 'Cancelar',
  cutDone: (name: string) =>
    `Acesso cortado. O ${name} não lê mais nada daqui. No ${name}, remova o conector para ele parar de oferecer.`,
  cutHalf: 'O acesso já está cortado. Faltou encerrar a sessão do app no login: toque em Terminar.',
  finish: 'Terminar',
  finishing: 'Terminando…',
  cutError: 'Não deu para cortar agora. Confira a internet e tente de novo.',
  signOutNote: 'Sair da conta não corta a conexão. Para cortar, use o botão acima.',
  empty: 'Nenhum app conectado ainda.',
  steps: [
    'No navegador do PC, abra claude.ai/customize/connectors e escolha Adicionar › Conector personalizado.',
    'Cole o endereço abaixo. No método de login, escolha OAuth com o seu próprio cliente e preencha o ID e o segredo. Eles ficam no painel do Supabase, em Authentication › OAuth Apps.',
    'Toque em Conectar e aprove aqui. Depois, o Fin4n aparece também no app do Claude no celular.',
  ],
  guide: 'Abrir o passo a passo completo',
  // Guia no repositório público (portfólio), que qualquer instância pode abrir.
  guideUrl: 'https://github.com/jontinhaa/financas/blob/main/docs/mcp-remoto.md',
  addressTitle: 'Endereço do conector',
  copyAddress: 'Copiar endereço',
  localNote:
    'O Claude Code do PC (pnpm mcp:entrar) não aparece aqui: ele entra com a sua própria sessão. Para cortar, rode pnpm mcp:sair ou use Sair de todos os aparelhos em Segurança.',
} as const
