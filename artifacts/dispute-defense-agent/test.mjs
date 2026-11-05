import { build } from '../api-server/node_modules/esbuild/lib/main.js';
import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function run() {
  const testFiles = [
    path.join(__dirname, 'src/components/evidence-utils.test.ts'),
    path.join(__dirname, 'src/components/workflow.test.ts'),
    path.join(__dirname, 'src/components/worth-fighting.test.ts'),
  ];

  await build({
    entryPoints: testFiles,
    bundle: true,
    platform: 'node',
    format: 'esm',
    outdir: path.join(__dirname, 'dist-test'),
    entryNames: '[name]',
    outExtension: { '.js': '.mjs' },
    external: ['node:*'],
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
globalThis.require = __bannerCrReq(import.meta.url);
`,
    },
  });

  const bundledFiles = testFiles.map((f) =>
    path.join(__dirname, 'dist-test', path.basename(f).replace(/\.ts$/, '.mjs')),
  );

  const result = spawnSync(process.execPath, ['--test', ...bundledFiles], {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'test' },
  });

  try {
    await rm(path.join(__dirname, 'dist-test'), { recursive: true, force: true });
  } catch {
    // Ignore cleanup error
  }

  process.exit(result.status ?? 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
