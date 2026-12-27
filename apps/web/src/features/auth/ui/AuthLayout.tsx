import type { ReactNode, Ref } from 'react'
import { Link } from 'react-router'

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card.tsx'
import { Wordmark } from '../../../components/wordmark.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'

/** Moldura das telas de entrada: marca, um cartão com o passo e links de rodapé. */
export function AuthLayout({
  title,
  description,
  children,
  footer,
  titleRef,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** Para a tela levar o foco ao título quando muda de estado. */
  titleRef?: Ref<HTMLHeadingElement>
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <main className="w-full max-w-md">
        <p className="mb-6 flex justify-center text-foreground">
          <Wordmark className="h-7" />
        </p>
        <Card>
          <CardHeader>
            <CardTitle
              ref={titleRef}
              tabIndex={titleRef === undefined ? undefined : -1}
              className={titleRef === undefined ? undefined : 'outline-none'}
            >
              {title}
            </CardTitle>
            {description !== undefined && <CardDescription>{description}</CardDescription>}
          </CardHeader>
          <CardContent className="flex flex-col gap-5">{children}</CardContent>
        </Card>
        {footer !== undefined && (
          <div className="mt-5 flex flex-col items-center gap-2 text-sm">{footer}</div>
        )}
        <p className="mt-8 text-center text-xs text-muted-foreground">
          <Link className="underline-offset-4 hover:underline" to={PATHS.privacy}>
            Política de privacidade
          </Link>
        </p>
      </main>
    </div>
  )
}
