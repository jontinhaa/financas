import type { ConfigContext, ExpoConfig } from 'expo/config'

import release from './apk-teste.json'

const environment = process.env as Record<string, string | undefined>

/**
 * Duas variantes: `dev` (APK de teste, com outro identificador e a demonstração
 * com dados inventados) e `prod`. Elas convivem no mesmo aparelho.
 */
const isProd = environment.FIN4N_VARIANT === 'prod'

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: isProd ? 'Fin4n' : 'Fin4n teste',
  slug: 'fin4n',
  scheme: isProd ? 'fin4n' : 'fin4n-dev',
  version: release.versao,
  orientation: 'portrait',
  userInterfaceStyle: 'dark',
  backgroundColor: '#000000',
  icon: './assets/brand/icon.png',
  platforms: ['android', 'ios'],
  android: {
    package: isProd ? 'com.korakitech.fin4n' : 'com.korakitech.fin4n.dev',
    versionCode: Number(environment.FIN4N_VERSION_CODE ?? '1'),
    adaptiveIcon: {
      foregroundImage: './assets/brand/adaptive-foreground.png',
      monochromeImage: './assets/brand/adaptive-foreground.png',
      backgroundColor: '#000000',
    },
    // A sessão e o cache são do aparelho: não vão para o backup do Google.
    allowBackup: false,
    permissions: [],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ],
  },
  ios: { bundleIdentifier: isProd ? 'com.korakitech.fin4n' : 'com.korakitech.fin4n.dev' },
  plugins: [
    './plugins/dark-navigation-bar.js',
    './plugins/hide-in-recents.js',
    'expo-router',
    'expo-sqlite',
    ['expo-secure-store', { configureAndroidBackup: true }],
    ['expo-local-authentication', { faceIDPermission: 'Usar o Face ID para abrir o Fin4n.' }],
    ['expo-notifications', { icon: './assets/brand/notification.png', color: '#f5f5f7' }],
    [
      'expo-splash-screen',
      { image: './assets/brand/splash.png', imageWidth: 180, backgroundColor: '#000000' },
    ],
    [
      'expo-font',
      {
        android: {
          fonts: [
            {
              fontFamily: 'Inter',
              fontDefinitions: [
                { path: './assets/fonts/Inter-Regular.ttf', weight: 400 },
                { path: './assets/fonts/Inter-Medium.ttf', weight: 500 },
                { path: './assets/fonts/Inter-SemiBold.ttf', weight: 600 },
                { path: './assets/fonts/Inter-Bold.ttf', weight: 700 },
              ],
            },
            {
              fontFamily: 'InterDisplay',
              fontDefinitions: [
                { path: './assets/fonts/InterDisplay-SemiBold.ttf', weight: 600 },
                { path: './assets/fonts/InterDisplay-Bold.ttf', weight: 700 },
              ],
            },
          ],
        },
        ios: {
          fonts: [
            './assets/fonts/Inter-Regular.ttf',
            './assets/fonts/Inter-Medium.ttf',
            './assets/fonts/Inter-SemiBold.ttf',
            './assets/fonts/Inter-Bold.ttf',
            './assets/fonts/InterDisplay-SemiBold.ttf',
            './assets/fonts/InterDisplay-Bold.ttf',
          ],
        },
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 26,
          buildArchs: (environment.FIN4N_ARCHS ?? 'arm64-v8a').split(','),
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
        },
      },
    ],
  ],
  experiments: { typedRoutes: false, reactCompiler: false },
  extra: {
    // Endereço e chave pública: os mesmos que o site já entrega ao navegador.
    // Segredo nunca entra aqui (AGENTS.md); a partida recusa a chave de serviço.
    supabaseUrl: environment.FIN4N_SUPABASE_URL ?? '',
    supabaseKey: environment.FIN4N_SUPABASE_PUBLISHABLE_KEY ?? '',
    webUrl: environment.FIN4N_WEB_URL ?? '',
    telegramBot: environment.FIN4N_TELEGRAM_BOT ?? '',
    demo: !isProd,
  },
})
