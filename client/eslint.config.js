const globals = Object.fromEntries([
  'AbortController', 'Buffer', 'console', 'document', 'DOMParser', 'fetch', 'FormData',
  'localStorage', 'navigator', 'process', 'setTimeout', 'clearTimeout', 'setInterval',
  'clearInterval', 'URL', 'URLSearchParams', 'window', 'Blob',
].map(name => [name, 'readonly']))

export default [
  { ignores: ['dist/**'] },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: { globals, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: {
      local: {
        rules: {
          'jsx-vars': {
            create(context) {
              return {
                JSXOpeningElement(node) {
                  let tag = node.name
                  while (tag.type === 'JSXMemberExpression') tag = tag.object
                  if (tag.type === 'JSXIdentifier' && /^[A-Z]/.test(tag.name)) {
                    context.sourceCode.markVariableAsUsed(tag.name, node)
                  }
                },
              }
            },
          },
        },
      },
    },
    rules: {
      'local/jsx-vars': 'error',
      'no-unused-vars': ['error', { args: 'after-used' }],
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
    },
  },
]
