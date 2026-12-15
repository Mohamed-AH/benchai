// Makes every app icon PNG (and favicon.ico) from the SVG masters in assets/icons/.
// Run it only after changing one of those SVGs:
//   npm install --no-save playwright && npx playwright install chromium
//   node tools/make-icons.js
// The SVGs are drawn by a real browser, so the PNGs look exactly like the SVGs.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const icons = path.join(root, 'assets', 'icons');

// [master SVG, output file, size in pixels]
const outputs = [
  ['icon.svg', 'assets/icons/apple-touch-icon.png', 180], // iPhone and iPad home screen
  ['icon.svg', 'apple-touch-icon.png', 180],              // same, where iOS looks for it by default
  ['icon.svg', 'assets/icons/icon-192.png', 192],         // Android, desktop installs
  ['icon.svg', 'assets/icons/icon-512.png', 512],
  ['icon-maskable.svg', 'assets/icons/maskable-192.png', 192], // Android adaptive (circle, squircle...)
  ['icon-maskable.svg', 'assets/icons/maskable-512.png', 512],
];
const faviconSizes = [16, 32, 48];

async function render(page, svgFile, size) {
  const svg = fs.readFileSync(path.join(icons, svgFile), 'base64');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}img{display:block}</style>` +
    `<img src="data:image/svg+xml;base64,${svg}" width="${size}" height="${size}">`);
  await page.waitForFunction(() => document.images[0].complete);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

// favicon.ico: an ICO file holding PNG images (supported by every current browser).
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size % 256, e); header.writeUInt8(size % 256, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map(p => p.data)]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [svg, out, size] of outputs) {
    fs.writeFileSync(path.join(root, out), await render(page, svg, size));
    console.log(`${out} (${size}x${size})`);
  }
  const pngs = [];
  for (const size of faviconSizes) pngs.push({ size, data: await render(page, 'favicon.svg', size) });
  fs.writeFileSync(path.join(root, 'favicon.ico'), ico(pngs));
  console.log(`favicon.ico (${faviconSizes.join(', ')})`);
  await browser.close();
})();
