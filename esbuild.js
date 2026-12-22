const fs = require('node:fs');
const esbuild = require('esbuild');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vscode'],
  logLevel: 'warning',
};

function options() {
  if (process.argv.includes('--integration')) {
    // Built apart from the unit tests: these two run in and around a real VS Code.
    return {
      ...common,
      entryPoints: ['test/integration/run.ts', 'test/integration/suite.ts'],
      outdir: 'out-test/integration',
      external: ['vscode', '@vscode/test-electron'],
    };
  }
  if (!process.argv.includes('--tests')) {
    return { ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', minify: true };
  }
  fs.rmSync('out-test', { recursive: true, force: true });
  const entryPoints = fs.readdirSync('test').filter((f) => f.endsWith('.test.ts')).map((f) => `test/${f}`);
  return { ...common, entryPoints, outdir: 'out-test' };
}

esbuild.build(options()).catch(() => process.exit(1));
