// Lint rules for the game, its tests and its build tools: ESLint's recommended set, with the browser and Node globals.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['web/game.js', 'web/game.js.map', 'node_modules/', 'smoke-shots/'] },
  js.configs.recommended,
  // an unused argument or caught error is kept for the reader (it says what the call passes); unused locals are not
  { rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }], 'no-useless-assignment': 'off' } },   // (a variable set to a default before it is worked out reads more plainly)
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
  },
  {
    // the check scripts run inside the game page (one function expression each), the rest in Node
    files: ['tests/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.browser } },
  },
  {
    files: ['tests/*.mjs', 'tools/*.mjs', 'build.mjs', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
  },
];
