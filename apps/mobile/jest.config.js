/** Os cálculos e as regras puras são testados em packages/; aqui, só o que é do app. */
module.exports = {
  preset: 'jest-expo/android',
  testMatch: ['<rootDir>/src/**/*.test.{js,ts,tsx}'],
  resolver: 'react-native-reanimated/jest/resolver.js',
  // Uma cópia só do React, como no metro.config.js.
  moduleNameMapper: {
    '^lucide-react-native/icons/': '<rootDir>/jest.icon.js',
    '^react$': '<rootDir>/node_modules/react',
    '^react/jsx-runtime$': '<rootDir>/node_modules/react/jsx-runtime.js',
    '^react/jsx-dev-runtime$': '<rootDir>/node_modules/react/jsx-dev-runtime.js',
  },
  // Sem cache (no CI), o Babel compila o app inteiro dentro do primeiro teste de cada arquivo.
  testTimeout: 60_000,
  setupFiles: ['<rootDir>/jest.setup.js'],
  transformIgnorePatterns: [
    '/node_modules/(?!(\\.pnpm|(jest-)?react-native|@react-native|expo|@expo|lucide-react-native|react-native-svg|standard-navigation))',
  ],
}
