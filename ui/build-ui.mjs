import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const result = await esbuild.build({
  entryPoints: [path.join(__dirname, 'panel.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: ['es2022'],
});

const jsBundle = result.outputFiles[0].text;
const template = fs.readFileSync(path.join(__dirname, 'panel.html'), 'utf8');
const finalHtml = template.replace('/*__INLINE_JS__*/', () => jsBundle);

const distDir = path.join(rootDir, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, 'panel.html');
fs.writeFileSync(outPath, finalHtml, 'utf8');

const sizeKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built ${outPath} (${sizeKb} KB)`);
