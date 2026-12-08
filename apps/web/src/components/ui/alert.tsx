import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '../../lib/utils.ts'

const alertVariants = cva('rounded-lg border px-4 py-3 text-sm', {
  variants: {
    variant: {
      info: 'border-border bg-muted text-foreground',
      warning: 'border-warning/40 bg-warning-soft text-foreground',
      destructive: 'border-destructive/40 bg-destructive-soft text-foreground',
    },
  },
  defaultVariants: { variant: 'info' },
})

/**
 * Mensagem para a pessoa. Erros usam role="alert" (lidos na hora pelo leitor
 * de tela); avisos e informações usam role="status".
 */
export function Alert({
  className,
  variant,
  ...props
}: ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return (
    <div
      role={variant === 'destructive' ? 'alert' : 'status'}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}
