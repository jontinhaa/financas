// @ts-check
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      'koraki-marca-final/**',
      'apps/mobile/android/**', // gerado por expo prebuild
      'supabase/**', // Edge Functions em Deno: deno lint + deno check (ver package.json)
      '.escritorio/**',
      'packages/app-data/src/lib/database.types.ts', // gerado por supabase gen types
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: globals.node,
    },
  },
  {
    // Regra 1 do AGENTS.md: dinheiro é inteiro em centavos. No core, nada de
    // converter texto para float nem arredondar com toFixed.
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'parseFloat', message: 'Dinheiro é inteiro em centavos: use parseBRL.' },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Number',
          property: 'parseFloat',
          message: 'Dinheiro é inteiro em centavos: use parseBRL.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='toFixed']",
          message: 'toFixed arredonda em float. Trabalhe em centavos e formate só na UI.',
        },
      ],
    },
  },
  {
    // Dividido entre o site e o app: nada de DOM (o app roda em Hermes, sem navegador).
    files: ['packages/app-data/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'caches'].map(
          (name) => ({
            name,
            message: 'Só existe no navegador: injete pela tela ou pelo provedor.',
          }),
        ),
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // O app roda em Hermes: sem DOM, e nada escrito no registro do aparelho.
    files: ['apps/mobile/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-console': 'error',
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'alert'].map(
          (name) => ({ name, message: 'Não existe no app: use o módulo do React Native ou Expo.' }),
        ),
      ],
    },
  },
  {
    // Metro e Babel leem estes arquivos com require.
    files: ['apps/mobile/*.js', 'apps/mobile/plugins/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
)
