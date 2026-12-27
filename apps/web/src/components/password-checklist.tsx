import { passwordIssues } from '@financas/core'
import { Check, Circle } from 'lucide-react'

import { PASSWORD_CHECKLIST, PASSWORD_ISSUE_TEXT } from '@financas/app-data/auth/domain/schemas.ts'
import { cn } from '../lib/utils.ts'

/** Lista da regra da senha, marcando o que já foi cumprido enquanto a pessoa digita. */
export function PasswordChecklist({ password }: { password: string }) {
  const issues = new Set(passwordIssues(password))
  return (
    <ul className="mt-1 grid gap-1 text-sm" aria-label="Regra da senha">
      {PASSWORD_CHECKLIST.map((rule) => {
        const done = password !== '' && !issues.has(rule)
        return (
          <li
            key={rule}
            className={cn(
              'flex items-center gap-2',
              done ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {done ? (
              <Check className="size-4 text-primary" aria-hidden />
            ) : (
              <Circle className="size-4" aria-hidden />
            )}
            <span>
              {PASSWORD_ISSUE_TEXT[rule]}
              <span className="sr-only">{done ? ' (feito)' : ' (falta)'}</span>
            </span>
          </li>
        )
      })}
      {issues.has('too_long') && (
        <li className="font-medium text-destructive">{PASSWORD_ISSUE_TEXT.too_long}</li>
      )}
    </ul>
  )
}
