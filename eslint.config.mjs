import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-test/**',
      'release/**',
      'out/**',
      'build/**',
      'logs/**',
      'public/vendor/**',
    ],
  },
  {
    files: ['**/*.ts'],
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['src/host/**/*.ts', 'src/preload.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['src/window/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.browser,
        fabric: 'readonly',
        fontkit: 'readonly',
      },
    },
  },
  // 依存方向の機械的チェック: 内側 (core / usecases) にフレームワークを入れない。
  // fabric / fontkit は import 無しで参照できる UMD グローバル (allowUmdGlobalAccess) なので
  // tsc では防げない。fabric は presenter / controllers、fontkit は
  // presenter/font-provider-fontkit.ts (FontProvider port の実装) からだけ触る。
  // DOM も同様に presenter / controllers 側の責務。
  {
    files: ['src/window/core/**/*.ts', 'src/window/usecases/**/*.ts'],
    rules: {
      // no-restricted-globals は値参照しか見ないので、型位置の `fabric.Object` /
      // `fontkit.Font` は構文で塞ぐ。
      'no-restricted-syntax': [
        'error',
        {
          selector: "TSQualifiedName[left.name='fabric']",
          message:
            'core / usecases の型に fabric を出さない。ObjectHandle / PathHandle 等の抽象型を使う。',
        },
        {
          selector: "TSQualifiedName[left.name='fontkit']",
          message: 'core / usecases の型に fontkit を出さない。FontProvider port の型を使う。',
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'fabric',
          message:
            'core / usecases から fabric を参照しない。State (canvas Gateway) / CanvasPort 経由で扱う。',
        },
        {
          name: 'fontkit',
          message: 'core / usecases から fontkit を参照しない。FontProvider port 経由で扱う。',
        },
        {
          name: 'window',
          message:
            'core / usecases から window を参照しない。HostShell / UiPort 等の port 経由で扱う。',
        },
        {
          name: 'document',
          message: 'core / usecases から DOM を参照しない。Presenter / Controller 側の責務。',
        },
      ],
    },
  },
  {
    files: ['test/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.jest,
        ...globals.node,
        ...globals.browser,
        fabric: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  prettierConfig,
);
