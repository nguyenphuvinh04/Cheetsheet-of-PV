/**
 * Patch THU NHẬP (col R) formulas in existing Excel files so gifts
 * (column O: BHĐ / BHX / quà) are SUBTRACTED (15,000đ per marker)
 * instead of being ignored:
 *
 *   R = COUNT(B:E)*15000 + COUNT(F)*30000 + COUNT(G:J)*15000
 *       + COUNT(K:M)*10000
 *       − (COUNTIF(O,"*BHĐ*")+COUNTIF(O,"*BHX*")+COUNTIF(O,"*quà*"))*15000
 *
 * Backs up every file to uploads/excel-backups/ before writing.
 * Usage: node scripts/update-gift-formula.js <file1.xlsx> [file2.xlsx ...]
 */
const fs = require('fs');
const path = require('path');
const XlsxPopulate = require('xlsx-populate');

const BACKUP_DIR = path.join(__dirname, '..', 'uploads', 'excel-backups');

const GIFT_TERM = (s) =>
  `-(COUNTIF(O${s}:O20,"*BHĐ*")+COUNTIF(O${s}:O20,"*BHX*")+COUNTIF(O${s}:O20,"*quà*"))*15000`;

async function patchFile(filePath) {
  const wb = await XlsxPopulate.fromFileAsync(filePath);
  let patched = 0;

  for (const sheet of wb.sheets()) {
    for (let r = 4; r <= 20; r += 1) {
      const cell = sheet.cell(`R${r}`);
      const formula = cell.formula();
      if (!formula) continue;
      if (!formula.includes('15000') || !formula.includes('10000')) continue;
      if (formula.includes('COUNTIF')) continue; // already patched

      // Reuse the formula's own start row (e.g. COUNT(B4:E20) → 4)
      const startRow = parseInt((formula.match(/\d+/) || [])[0], 10) || r;
      cell.formula(formula + GIFT_TERM(startRow));
      patched += 1;
    }
  }

  // Backup then save
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const base = path.basename(filePath, '.xlsx');
  const backupPath = path.join(BACKUP_DIR, `backup-${base}-before-gift-formula.xlsx`);
  fs.copyFileSync(filePath, backupPath);
  await wb.toFileAsync(filePath);

  console.log(`✔ ${path.basename(filePath)}: patched ${patched} formula(s)`);
  console.log(`  backup: ${backupPath}`);
}

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: node scripts/update-gift-formula.js <file.xlsx> [...]');
    process.exit(1);
  }
  for (const f of files) {
    if (!fs.existsSync(f)) {
      console.error(`✖ not found: ${f}`);
      continue;
    }
    await patchFile(f);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
