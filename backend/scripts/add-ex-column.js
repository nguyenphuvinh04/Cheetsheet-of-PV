/**
 * Chèn cột EX (App 10.000đ) vào các file Excel mẫu có sẵn.
 *
 * Dùng: node scripts/add-ex-column.js <file1.xlsx> [file2.xlsx ...]
 * File gốc luôn được sao lưu vào uploads/excel-backups/ex-migration/ trước khi ghi.
 */
const fs = require('fs');
const path = require('path');
const { ensureExColumn } = require('../src/services/exColumn.service');

(async () => {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Cần truyền đường dẫn file .xlsx');
    process.exit(1);
  }

  const backupDir = path.resolve(__dirname, '..', '..', 'uploads', 'excel-backups', 'ex-migration');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  for (const file of files) {
    const resolved = path.resolve(file);
    try {
      fs.copyFileSync(resolved, path.join(backupDir, `${stamp}-${path.basename(resolved)}`));
      const sheets = await ensureExColumn(resolved);
      console.log(sheets ? `DONE  ${resolved} (${sheets} sheet)` : `SKIP  ${resolved}`);
    } catch (error) {
      console.error(`ERROR ${resolved}: ${error.message}`);
    }
  }
})();
