// Draws every picture in media/ with an installed Chrome, Edge or Brave.
//
//   npm install
//   node media/src/render.mjs "<path to the browser>" [picture.png ...]
//
// The path can also come from the BROWSER_PATH environment variable.
// It runs hidden, with a temporary profile that is deleted afterwards.
// The pictures in the repo were drawn on Windows, for the Segoe UI, Consolas and Bahnschrift fonts.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { buildPages } from './pages.mjs';

const media = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const browser = args[0] && !args[0].endsWith('.png') ? args.shift() : process.env.BROWSER_PATH;
if (!browser || !existsSync(browser)) {
  console.error('Give the path of Chrome, Edge or Brave, or set BROWSER_PATH.');
  process.exit(1);
}

const work = mkdtempSync(path.join(tmpdir(), 'ai-usage-media-'));
try {
  // Use the real text functions, so the pictures cannot drift from the extension.
  const bundle = path.join(work, 'format.mjs');
  buildSync({ entryPoints: [path.join(media, '../src/format.ts')], bundle: true, format: 'esm', outfile: bundle });
  const format = await import(pathToFileURL(bundle).href);

  for (const page of buildPages(format, readFileSync(path.join(media, 'icon.svg'), 'utf8'))) {
    if (args.length > 0 && !args.includes(page.file)) continue;
    const html = path.join(work, 'page.html');
    const png = path.join(media, page.file);
    writeFileSync(html, page.html);
    const before = Date.now();
    const run = spawnSync(browser, [
      '--headless=new',
      `--user-data-dir=${path.join(work, 'profile')}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-lcd-text',
      '--hide-scrollbars',
      '--default-background-color=00000000',
      `--force-device-scale-factor=${page.scale}`,
      `--window-size=${page.width},${page.height}`,
      `--screenshot=${png}`,
      pathToFileURL(html).href,
    ], { timeout: 60_000, windowsHide: true, encoding: 'utf8' });
    if (run.error || !existsSync(png) || statSync(png).mtimeMs < before - 2_000) {
      throw run.error ?? new Error(`${page.file} was not drawn.\n${run.stderr}`);
    }
    const data = readFileSync(png);
    const size = `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`;
    const wanted = `${page.width * page.scale}x${page.height * page.scale}`;
    if (size !== wanted) throw new Error(`${page.file} is ${size}, not ${wanted}.`);
    console.log(`${page.file}  ${size}  ${Math.round(data.length / 1024)} KB`);
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
