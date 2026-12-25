export default [{
  files: ['**/*.js'],
  languageOptions: {
    sourceType: 'module',
    globals: { AbortSignal: 'readonly', console: 'readonly', process: 'readonly', URL: 'readonly', fetch: 'readonly' }
  },
  rules: { 'no-unused-vars': 'error', 'no-undef': 'error', 'no-unreachable': 'error', 'no-dupe-keys': 'error' }
}]
