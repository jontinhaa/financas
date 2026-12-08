import type { ReactNode } from 'react'

import { Card, CardContent, CardDescription, CardHeader } from '../../components/ui/card.tsx'

export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <Card aria-labelledby={id}>
      <CardHeader>
        <h2 id={id} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {description !== undefined && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-6">{children}</CardContent>
    </Card>
  )
}

export function SettingsItem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t pt-5 first:border-t-0 first:pt-0">
      <h3 className="font-medium">{title}</h3>
      {children}
    </div>
  )
}
