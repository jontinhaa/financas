import korakiDark from '../../assets/koraki/koraki-horizontal-fundo-escuro.svg'
import korakiLight from '../../assets/koraki/koraki-horizontal-fundo-claro.svg'
import { SettingsSection } from './SettingsSection.tsx'

/** Crédito Koraki (regra do AGENTS.md): "Feito por" + logo, num link só. */
export function AboutSection() {
  return (
    <SettingsSection id="sobre" title="Sobre">
      <p className="text-sm">
        Finanças é um app pessoal de código aberto. Seus dados ficam na sua instância, protegidos
        por senha, 2FA e isolamento por conta no banco.
      </p>
      <p className="text-sm text-muted-foreground">
        <a
          href="https://korakitech.com"
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-4 no-underline [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-80"
        >
          {/* O espaço explícito separa as palavras no nome acessível: "Feito por Koraki". */}
          <span>Feito por</span>{' '}
          <picture>
            <source srcSet={korakiDark} media="(prefers-color-scheme: dark)" />
            <img src={korakiLight} alt="Koraki" width={120} height={24} className="h-6 w-[120px]" />
          </picture>
        </a>
      </p>
    </SettingsSection>
  )
}
