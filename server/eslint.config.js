module.exports = [{
  files: ['**/*.js'],
  languageOptions: {
    sourceType: 'commonjs',
    globals: { AbortSignal: 'readonly', __dirname: 'readonly', __filename: 'readonly', console: 'readonly', process: 'readonly', URL: 'readonly', fetch: 'readonly' }
  },
  rules: { 'no-unused-vars': 'error', 'no-undef': 'error', 'no-unreachable': 'error', 'no-dupe-keys': 'error' }
}]

