import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import nextPlugin from '@next/eslint-plugin-next';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/.next/**', '**/generated/**'],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
      '@next/next': nextPlugin,
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...reactHooksPlugin.configs.recommended.rules,
      ...nextPlugin.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      // Turbopack cannot resolve the barrel's NodeNext `./x.js` specifiers; web imports per-domain entries.
      'no-restricted-imports': ['error', {
        paths: [{ name: '@ksiegowy/types', message: 'Import a per-domain entry such as @ksiegowy/types/auth, not the barrel.' }],
        patterns: [{ regex: 'packages/types/src(/index(\\.(js|ts))?)?$', message: 'Import a per-domain entry such as @ksiegowy/types/auth, not the barrel.' }],
      }],
    },
  },
  {
    // DTO files are consumed from source by the web app, so they must stay self-contained.
    files: ['packages/types/src/**/*.ts'],
    ignores: ['packages/types/src/index.ts', 'packages/types/src/**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: '^(?!zod$)', message: 'packages/types DTO files may import only zod (no sibling files).' }],
      }],
    },
  },
);
