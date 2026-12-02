import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const srcDir = path.join(root, 'node_modules', 'occt-import-js', 'dist');
const dstDir = path.join(root, 'public', 'wasm');

if (!fs.existsSync(srcDir)) {
  console.log('[copy-wasm] occt-import-js/dist not found yet, skipping.');
  process.exit(0);
}

fs.mkdirSync(dstDir, { recursive: true });

for (const file of ['occt-import-js.js', 'occt-import-js.wasm']) {
  const src = path.join(srcDir, file);
  const dst = path.join(dstDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
    console.log(`[copy-wasm] Copied ${file} -> public/wasm/${file}`);
  } else {
    console.warn(`[copy-wasm] Missing ${src}`);
  }
}
