import type { RouteObject } from 'react-router'

import { PATHS } from '../features/auth/domain/authStep.ts'
import { AcceptPolicyPage } from '../features/auth/ui/AcceptPolicyPage.tsx'
import { ChallengeMfaPage } from '../features/auth/ui/ChallengeMfaPage.tsx'
import { CheckEmailPage } from '../features/auth/ui/CheckEmailPage.tsx'
import { ConfirmPage } from '../features/auth/ui/ConfirmPage.tsx'
import { EnrollMfaPage } from '../features/auth/ui/EnrollMfaPage.tsx'
import { ForgotPasswordPage } from '../features/auth/ui/ForgotPasswordPage.tsx'
import { RecoveryCodesPage } from '../features/auth/ui/RecoveryCodesPage.tsx'
import { ResetPasswordPage } from '../features/auth/ui/ResetPasswordPage.tsx'
import { SignInPage } from '../features/auth/ui/SignInPage.tsx'
import { SignUpPage } from '../features/auth/ui/SignUpPage.tsx'
import { UseRecoveryCodePage } from '../features/auth/ui/UseRecoveryCodePage.tsx'
import { AppShell } from './AppShell.tsx'
import { StepGate } from './StepGate.tsx'

/**
 * Telas logadas e a política carregam sob demanda (lazy): quem só vai entrar
 * não baixa o código delas.
 * Todas as rotas ficam sob o StepGate, que decide o que cada passo da
 * autenticação pode ver. Rota desconhecida cai no "*" e o guard redireciona.
 */
export const routes: RouteObject[] = [
  {
    element: <StepGate />,
    children: [
      { path: PATHS.signIn, element: <SignInPage /> },
      { path: PATHS.signUp, element: <SignUpPage /> },
      { path: PATHS.checkEmail, element: <CheckEmailPage /> },
      { path: PATHS.forgotPassword, element: <ForgotPasswordPage /> },
      { path: PATHS.confirm, element: <ConfirmPage /> },
      {
        path: PATHS.privacy,
        lazy: async () => ({
          Component: (await import('../features/legal/PrivacyPolicyPage.tsx')).PrivacyPolicyPage,
        }),
      },
      { path: PATHS.challenge, element: <ChallengeMfaPage /> },
      { path: PATHS.useRecoveryCode, element: <UseRecoveryCodePage /> },
      { path: PATHS.enroll, element: <EnrollMfaPage /> },
      { path: PATHS.recoveryCodes, element: <RecoveryCodesPage /> },
      { path: PATHS.resetPassword, element: <ResetPasswordPage /> },
      { path: PATHS.acceptPolicy, element: <AcceptPolicyPage /> },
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
            path: PATHS.settings,
            lazy: async () => ({
              Component: (await import('../features/settings/SettingsPage.tsx')).SettingsPage,
            }),
          },
        ],
      },
      { path: '*', element: null },
    ],
  },
]
