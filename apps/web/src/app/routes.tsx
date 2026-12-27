import type { RouteObject } from 'react-router'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { AppShell } from './AppShell.tsx'
import { FullPageLoading } from './FullPageLoading.tsx'
import { RouteError } from './RouteError.tsx'
import { StepGate } from './StepGate.tsx'

/**
 * Toda tela carrega sob demanda (lazy): quem já está logado não baixa o
 * código do login, e quem vai entrar não baixa o das telas logadas. Isso
 * também tira o Zod (só usado nos formulários) da carga inicial (ADR 0013).
 * Todas as rotas ficam sob o StepGate, que decide o que cada passo da
 * autenticação pode ver. Rota desconhecida cai no "*" e o guard redireciona.
 * Enquanto a primeira tela chega, vale o HydrateFallback; se uma tela quebrar,
 * o RouteError (em vez da tela branca).
 */
export const routes: RouteObject[] = [
  {
    element: <StepGate />,
    HydrateFallback: FullPageLoading,
    errorElement: <RouteError />,
    children: [
      {
        path: PATHS.signIn,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/SignInPage.tsx')).SignInPage,
        }),
      },
      {
        path: PATHS.signUp,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/SignUpPage.tsx')).SignUpPage,
        }),
      },
      {
        path: PATHS.checkEmail,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/CheckEmailPage.tsx')).CheckEmailPage,
        }),
      },
      {
        path: PATHS.forgotPassword,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/ForgotPasswordPage.tsx'))
            .ForgotPasswordPage,
        }),
      },
      {
        path: PATHS.confirm,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/ConfirmPage.tsx')).ConfirmPage,
        }),
      },
      {
        path: PATHS.privacy,
        lazy: async () => ({
          Component: (await import('../features/legal/PrivacyPolicyPage.tsx')).PrivacyPolicyPage,
        }),
      },
      {
        path: PATHS.challenge,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/ChallengeMfaPage.tsx')).ChallengeMfaPage,
        }),
      },
      {
        path: PATHS.useRecoveryCode,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/UseRecoveryCodePage.tsx'))
            .UseRecoveryCodePage,
        }),
      },
      {
        path: PATHS.enroll,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/EnrollMfaPage.tsx')).EnrollMfaPage,
        }),
      },
      {
        path: PATHS.recoveryCodes,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/RecoveryCodesPage.tsx')).RecoveryCodesPage,
        }),
      },
      {
        path: PATHS.resetPassword,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/ResetPasswordPage.tsx')).ResetPasswordPage,
        }),
      },
      {
        path: PATHS.acceptPolicy,
        lazy: async () => ({
          Component: (await import('../features/auth/ui/AcceptPolicyPage.tsx')).AcceptPolicyPage,
        }),
      },
      {
        path: PATHS.oauthConsent,
        lazy: async () => ({
          Component: (await import('../features/connect/ui/ConsentPage.tsx')).ConsentPage,
        }),
      },
      {
        element: <AppShell />,
        children: [
          {
            path: PATHS.home,
            lazy: async () => ({
              Component: (await import('../features/home/HomePage.tsx')).HomePage,
            }),
          },
          {
            path: PATHS.panels,
            lazy: async () => ({
              Component: (await import('../features/insights/ui/PanelsPage.tsx')).PanelsPage,
            }),
          },
          {
            path: PATHS.wrapped,
            lazy: async () => ({
              Component: (await import('../features/wrapped/ui/WrappedPage.tsx')).WrappedPage,
            }),
          },
          {
            path: PATHS.settings,
            lazy: async () => ({
              Component: (await import('../features/settings/SettingsPage.tsx')).SettingsPage,
            }),
          },
          {
            path: PATHS.transactions,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/TransactionsPage.tsx'))
                .TransactionsPage,
            }),
          },
          {
            path: PATHS.newTransaction,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/TransactionFormPage.tsx'))
                .NewTransactionPage,
            }),
          },
          {
            path: PATHS.transaction,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/TransactionFormPage.tsx'))
                .EditTransactionPage,
            }),
          },
          {
            path: PATHS.accounts,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/AccountsPage.tsx')).AccountsPage,
            }),
          },
          {
            path: PATHS.categories,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/CategoriesPage.tsx')).CategoriesPage,
            }),
          },
          {
            path: PATHS.rules,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/RulesPage.tsx')).RulesPage,
            }),
          },
          {
            path: PATHS.tags,
            lazy: async () => ({
              Component: (await import('../features/ledger/ui/TagsPage.tsx')).TagsPage,
            }),
          },
          {
            path: PATHS.importStatement,
            lazy: async () => ({
              Component: (await import('../features/import/ui/ImportPage.tsx')).ImportPage,
            }),
          },
          {
            path: PATHS.cardStatement,
            lazy: async () => ({
              Component: (await import('../features/card/ui/CardStatementPage.tsx'))
                .CardStatementPage,
            }),
          },
          {
            path: PATHS.budget,
            lazy: async () => ({
              Component: (await import('../features/dashboard/ui/BudgetPage.tsx')).BudgetPage,
            }),
          },
          {
            path: PATHS.receivables,
            lazy: async () => ({
              Component: (await import('../features/dashboard/ui/ReceivablesPage.tsx'))
                .ReceivablesPage,
            }),
          },
          {
            path: PATHS.beforeBuying,
            lazy: async () => ({
              Component: (await import('../features/beforeBuying/ui/BeforeBuyingPage.tsx'))
                .BeforeBuyingPage,
            }),
          },
          {
            path: PATHS.recurring,
            lazy: async () => ({
              Component: (await import('../features/recurring/ui/RecurringPage.tsx')).RecurringPage,
            }),
          },
          {
            path: PATHS.xray,
            lazy: async () => ({
              Component: (await import('../features/recurring/ui/XrayPage.tsx')).XrayPage,
            }),
          },
          {
            path: PATHS.closing,
            lazy: async () => ({
              Component: (await import('../features/closing/ui/ClosingPage.tsx')).ClosingPage,
            }),
          },
          {
            path: PATHS.alerts,
            lazy: async () => ({
              Component: (await import('../features/alerts/ui/AlertsPage.tsx')).AlertsPage,
            }),
          },
          {
            path: PATHS.review,
            lazy: async () => ({
              Component: (await import('../features/review/ui/ReviewPage.tsx')).ReviewPage,
            }),
          },
        ],
      },
      { path: '*', element: null },
    ],
  },
]
