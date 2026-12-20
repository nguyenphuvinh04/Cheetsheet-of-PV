/* Temporary accuracy probe for the local VietOCR service. */
const sharp = require('sharp');
const ocr = require('../src/services/ocr.service');
const vietocr = require('../src/services/vietocr.service');

const IMAGE = 'D:/tải xuống/checksheet/.ocr-real.jpg';
const LABELS = ['MB', 'MSB', 'MBV', 'LP', 'VP', 'TP', 'VIB', 'VIKKI', 'SHB', 'VCB'];

(async () => {
  const meta = await sharp(IMAGE).metadata();
  const width = Math.min(Math.max(meta.width || 1800, 1800), 2200);
  const base = await sharp(IMAGE)
    .resize({ width, kernel: 'lanczos3' })
    .normalize()
    .sharpen({ sigma: 0.8 })
    .jpeg({ quality: 95 })
    .toBuffer();

  const grid = await ocr.detectGridLines(base);
  const detectedRows = await ocr.detectHorizontalLines(base);
  const rowGap = detectedRows.length > 1 ? detectedRows[1] - detectedRows[0] : 60;
  const dataTop = Math.round(detectedRows[0] - rowGap);
  const rows = [dataTop, ...detectedRows];

  const columns = [];
  for (let i = 0; i < grid.length - 1; i += 1) {
    columns.push({ left: grid[i], right: grid[i + 1], width: grid[i + 1] - grid[i] });
  }
  const firstApp = columns.findIndex((col, i) => col.width <= 100 && i > 0 && columns[i - 1].width >= 200);
  const apps = columns.slice(firstApp, firstApp + LABELS.length).map((col, i) => ({ ...col, label: LABELS[i] }));

  console.log('grid', grid.map((x) => Math.round(x)));
  console.log('rows', rows.map((y) => Math.round(y)));
  console.log('apps', apps.map((a) => `${a.label}:${Math.round(a.left)}-${Math.round(a.right)}`).join(' '));

  const cells = [];
  for (let r = 0; r < Math.min(18, rows.length - 1); r += 1) {
    for (const app of apps) {
      cells.push({
        id: `${r + 1}:${app.label}`,
        left: Math.round(app.left - 2),
        top: Math.round(rows[r] + 3),
        right: Math.round(app.right + 2),
        bottom: Math.round(rows[r + 1] - 3),
      });
    }
  }

  const results = await vietocr.ocrCells(base, cells);
  const byRow = new Map();
  for (const item of results) {
    const [row, label] = item.id.split(':');
    if (!byRow.has(row)) byRow.set(row, {});
    byRow.get(row)[label] = item.text;
  }
  for (const [row, values] of [...byRow.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const text = Object.entries(values).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(', ');
    console.log(`row ${row}: ${text}`);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
