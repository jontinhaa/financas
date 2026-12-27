import { AboutSection } from './AboutSection.tsx'
import { AiSection } from './AiSection.tsx'
import { CategoriesSection } from './CategoriesSection.tsx'
import { ConnectedAppsSection } from './ConnectedAppsSection.tsx'
import { MonitorsSection } from './MonitorsSection.tsx'
import { PixSection } from './PixSection.tsx'
import { PrivacySection } from './PrivacySection.tsx'
import { SecuritySection } from './SecuritySection.tsx'
import { TelegramSection } from './TelegramSection.tsx'

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-bold tracking-tight">Ajustes</h1>
      <CategoriesSection />
      <SecuritySection />
      <TelegramSection />
      <ConnectedAppsSection />
      <MonitorsSection />
      <PixSection />
      <AiSection />
      <PrivacySection />
      <AboutSection />
    </div>
  )
}
