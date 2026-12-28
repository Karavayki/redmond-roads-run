// Bundles src/ into web/game.js (three.js included, nothing loaded from other sites at runtime).
import * as esbuild from 'esbuild';
const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  minify: !watch && !process.env.DEV,
  sourcemap: watch,
  target: ['es2020'],
  outfile: 'web/game.js',
  nodePaths: process.env.NODE_PATH ? [process.env.NODE_PATH] : [],
  legalComments: 'eof',
  logLevel: 'info',
};
if (watch) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
} else await esbuild.build(opts);
