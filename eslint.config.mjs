import tsParser from '@typescript-eslint/parser'
import sonarjs from 'eslint-plugin-sonarjs'

export const maxLines = 500
export const ignoredFolders = ['node_modules', '.git', 'dist', 'coverage', '.test-results']
export const scripts = ['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx']

export default [
  { ignores: ignoredFolders.map((name) => `**/${name}/`) },
  {
    files: [`**/*.{${scripts.join(',')}}`],
    languageOptions: { parser: tsParser },
    plugins: { sonarjs },
    rules: {
      'max-lines': ['error', maxLines],
      'sonarjs/cognitive-complexity': ['error', 10],
    },
  },
]
