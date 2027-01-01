// Renders extension/icons/*.svg to PNG with headless Chrome. Only needed after editing an icon: node scripts/icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { close, evaluate, open, root } from '../test/chrome.mjs';
const dir = path.join(root, 'extension/icons');
try {
  const page = await open('about:blank');
  for (const size of [16, 32, 48, 128]) {
    const svg = fs.readFileSync(path.join(dir, size > 32 ? 'icon.svg' : 'icon-small.svg')).toString('base64');
    const url = await evaluate(page, `const i=new Image(${size},${size});i.src='data:image/svg+xml;base64,${svg}';await i.decode();const c=document.createElement('canvas');c.width=c.height=${size};c.getContext('2d').drawImage(i,0,0,${size},${size});return c.toDataURL()`);
    fs.writeFileSync(path.join(dir, `${size}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
} finally { await close(); }
process.exit(0);
