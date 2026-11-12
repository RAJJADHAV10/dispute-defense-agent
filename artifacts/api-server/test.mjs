import { createRequire } from "node:module";
import { build } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

globalThis.require = createRequire(import.meta.url);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function run() {
  const testFiles = [
    path.join(__dirname, "src/lib/grok-dispute-analysis.test.ts"),
    path.join(__dirname, "src/lib/gemini-dispute-analysis.test.ts"),
    path.join(__dirname, "src/lib/evidence-store.test.ts"),
    path.join(__dirname, "src/routes/evidence.test.ts"),
    path.join(__dirname, "src/lib/paypal-disputes.test.ts"),
    path.join(__dirname, "src/lib/worth-fighting-engine.test.ts"),
    path.join(__dirname, "src/routes/submission.test.ts"),
    path.join(__dirname, "src/routes/health.test.ts"),
  ];

  await build({
    entryPoints: testFiles,
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: path.join(__dirname, "dist"),
    entryNames: "[name]",
    outExtension: { ".js": ".mjs" },
    external: ["node:*"],
    plugins: [esbuildPluginPino({ transports: ["pino-pretty"] })],
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
`,
    },
  });

  const bundledFiles = testFiles.map((f) =>
    path.join(__dirname, "dist", path.basename(f).replace(/\.ts$/, ".mjs")),
  );

  const result = spawnSync(process.execPath, ["--test", ...bundledFiles], {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "test" },
  });

  for (const b of bundledFiles) {
    await rm(b, { force: true });
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
