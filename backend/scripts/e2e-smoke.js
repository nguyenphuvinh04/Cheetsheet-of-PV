const XlsxPopulate = require('xlsx-populate');
const path = require('path');

const API = 'http://localhost:4000/api';

async function http(method, url, body) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(`${method} ${url} failed: ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  const report = [];

  const health = await http('GET', '/health');
  assert(health.status === 'ok', 'Health check failed');
  report.push('1) Health: OK');

  const inputText = [
    'Tien neo',
    '25/01/1952',
    'MBV 8',
    'LP 3',
    'TP 6',
    'VIB 5',
    'Etax 3',
    'BHĐ',
    '',
    'Tien seo',
    '1/1/1975',
    '0706662802',
    'MBV 10',
    'BHX',
    '',
    'Thi quanh',
    '1/1/1976',
    'MBV 9',
    'BHX',
  ].join('\n');

  const parsed = await http('POST', '/ai/parse-text', { inputText });
  assert(Array.isArray(parsed.rows) && parsed.rows.length === 3, 'Parse text khong ra 3 nguoi');
  assert(parsed.rows[0].appUsage.VP === '3', 'ETAX khong map vao VP');
  assert(parsed.rows[1].phone === '0706662802', 'SDT mat so 0 dau');
  report.push('2) Parse text 3 nguoi + ETAX->VP + SDT 0 dau: OK');

  const sheetNames = [
    '01-10-2026','02-10-2026','03-10-2026','04-10-2026','05-10-2026','06-10-2026','07-10-2026','08-10-2026','09-10-2026','10-10-2026','11-10-2026','12-10-2026','13-10-2026','14-10-2026','15-10-2026','16-10-2026','17-10-2026','18-10-2026','19-10-2026','20-10-2026','21-10-2026','22-10-2026','23-10-2026','24-10-2026','25-10-2026','26-10-2026','27-10-2026','28-10-2026','29-10-2026','30-10-2026','31-10-2026',
  ];

  const sources = await http('GET', '/excel/sources');
  let source = (sources.items || []).find((x) => x.originalName === 'LUONG_THANG_10.xlsx');

  if (!source) {
    const srcPath = path.resolve(__dirname, '..', '..', 'LUONG_THANG_10.xlsx');
    const data = {
      originalName: 'LUONG_THANG_10.xlsx',
      storedPath: srcPath,
      month: 10,
      year: 2026,
      sheetNames,
      lastUpdatedAt: new Date().toISOString(),
      lastOutputPath: '',
    };

    const localDbPath = path.resolve(__dirname, '..', '..', 'database', 'excel-sources.json');
    const fs = require('fs');
    const arr = fs.existsSync(localDbPath)
      ? JSON.parse(fs.readFileSync(localDbPath, 'utf8') || '[]')
      : [];

    if (!arr.some((x) => x.originalName === 'LUONG_THANG_10.xlsx')) {
      const { randomUUID } = require('crypto');
      arr.push({ ...data, _id: randomUUID(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      fs.mkdirSync(path.dirname(localDbPath), { recursive: true });
      fs.writeFileSync(localDbPath, JSON.stringify(arr, null, 2));
    }

    const after = await http('GET', '/excel/sources');
    source = (after.items || []).find((x) => x.originalName === 'LUONG_THANG_10.xlsx');
  }

  assert(source && source._id, 'Khong tim thay Excel source');
  report.push('3) Excel source san sang: OK');

  const workDate = '2026-10-15';
  const payload = {
    excelSourceId: source._id,
    workDate,
    location: 'Test E2E',
    citizens: parsed.rows,
    allowDuplicates: false,
    saveToDb: true,
  };

  const updated = await http('POST', '/excel/update', payload);
  assert(updated.sheetName === '15-10-2026', 'Ghi sai sheet theo ngay');
  assert(Array.isArray(updated.inserted) && updated.inserted.length >= 1, 'Khong ghi du lieu vao Excel');
  report.push('4) Update Excel dung sheet theo ngay: OK');

  const outputPath = path.resolve(__dirname, '..', updated.outputPath);
  const wb = await XlsxPopulate.fromFileAsync(outputPath);
  const sh = wb.sheet('15-10-2026');
  assert(sh.cell('U4').formula() === 'COUNT(B:Q)', 'Mat cong thuc U4');
  assert(sh.cell('V4').formula() === 'COUNT(B:K)*15000+COUNT(L:Q)*10000', 'Mat cong thuc V4');
  report.push('5) Bao toan cong thuc U/V: OK');

  const insertedRows = updated.inserted.map((x) => x.row);
  const firstRow = insertedRows[0];
  assert(sh.cell(`A${firstRow}`).value(), 'Khong co ten tai dong vua ghi');
  report.push('6) Du lieu da duoc ghi vao dong trong tiep theo: OK');

  const dupRun = await http('POST', '/excel/update', payload);
  assert(Array.isArray(dupRun.warnings) && dupRun.warnings.some((w) => w.type === 'duplicate'), 'Khong canh bao trung lap');
  report.push('7) Canh bao trung lap: OK');

  const citizens = await http('GET', '/citizens?workDate=2026-10-15');
  const hasPhone = (citizens.items || []).some((x) => x.phone === '0706662802');
  assert(hasPhone, 'Khong luu/tra ve SDT dung dinh dang');
  report.push('8) Luu va truy xuat SDT dang text: OK');

  console.log('=== E2E TEST PASS ===');
  for (const line of report) console.log(line);
}

main().catch((err) => {
  console.error('=== E2E TEST FAIL ===');
  console.error(err.message);
  process.exit(1);
});
