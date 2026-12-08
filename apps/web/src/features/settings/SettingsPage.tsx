import { AboutSection } from './AboutSection.tsx'
import { PrivacySection } from './PrivacySection.tsx'
import { SecuritySection } from './SecuritySection.tsx'

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Configurações</h1>
      <SecuritySection />
      <PrivacySection />
      <AboutSection />
    </div>
  )
}
