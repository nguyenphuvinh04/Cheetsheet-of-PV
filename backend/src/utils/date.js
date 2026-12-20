function pad2(value) {
  return String(value).padStart(2, '0');
}

function normalizeDob(raw) {
  if (!raw) return '';
  const cleaned = String(raw).trim().replace(/[-.]/g, '/');
  const parts = cleaned.split('/').map((item) => item.trim()).filter(Boolean);
  if (parts.length !== 3) return raw;

  const day = pad2(parts[0]);
  const month = pad2(parts[1]);
  const year = parts[2].length === 2 ? `19${parts[2]}` : parts[2];
  if (!/^\d{2}$/.test(day) || !/^\d{2}$/.test(month) || !/^\d{4}$/.test(year)) {
    return raw;
  }
  return `${day}/${month}/${year}`;
}

function sheetNameFromDate(inputDate) {
  const dateObj = new Date(inputDate);
  if (Number.isNaN(dateObj.getTime())) return '';
  const day = pad2(dateObj.getDate());
  const month = pad2(dateObj.getMonth() + 1);
  const year = dateObj.getFullYear();
  return `${day}-${month}-${year}`;
}

module.exports = { normalizeDob, sheetNameFromDate };
