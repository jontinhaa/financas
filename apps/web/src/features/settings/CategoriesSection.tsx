import { Shapes } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '../../components/ui/button.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { SettingsSection } from './SettingsSection.tsx'

/**
 * Categorias saiu da barra de baixo para dar lugar aos Painéis (ADR 0036);
 * a tela continua igual e se abre daqui e de Lançamentos.
 */
export function CategoriesSection() {
  return (
    <SettingsSection
      id="categorias"
      title="Categorias"
      description="Crie, renomeie e arrume as categorias dos seus lançamentos."
    >
      <div>
        <Button asChild variant="secondary">
          <Link to={PATHS.categories}>
            <Shapes aria-hidden="true" />
            Abrir categorias
          </Link>
        </Button>
      </div>
    </SettingsSection>
  )
}
