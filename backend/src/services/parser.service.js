const { APP_ALIASES, APP_COLUMN_MAP } = require('../utils/constants');
const { normalizeDob } = require('../utils/date');

const APP_KEYS = Object.keys(APP_COLUMN_MAP);

// All tokens that can be recognized as app names (canonical + aliases)
const ALL_TOKENS = [
  ...APP_KEYS,
  ...Object.keys(APP_ALIASES),
].sort((a, b) => b.length - a.length); // longest first for regex alternation

const APP_TOKEN_REGEX = ALL_TOKENS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

// Tokens must be standalone words: prevents "Tech" matching TE, "Vikk" being
// swallowed by longer aliases, etc. Lookarounds avoid \b issues with Đ.
const APP_TOKEN_SOURCE = `(?<![A-Za-zÀ-ỹ])(${APP_TOKEN_REGEX})(?![A-Za-zÀ-ỹ])`;

function normalizeAppToken(rawToken) {
  if (!rawToken) return '';
  const upper = rawToken.toUpperCase().trim();
  if (APP_KEYS.includes(upper)) return upper;
  return APP_ALIASES[upper] || upper;
}

function extractAppsFromText(text) {
  const appUsage = Object.fromEntries(APP_KEYS.map((k) => [k, '']));
  const uncertain = [];

  const appRegex = new RegExp(`${APP_TOKEN_SOURCE}\\s*[:\\-]?\\s*(\\d+)?`, 'giu');
  let match = appRegex.exec(text);
  while (match) {
    const rawToken = match[1];
    const value = match[2] || '1';
    const key = normalizeAppToken(rawToken);
    if (APP_KEYS.includes(key)) {
      appUsage[key] = value;
    } else {
      uncertain.push(`Khong ro app: ${rawToken}`);
    }
    match = appRegex.exec(text);
  }

  return { appUsage, uncertain };
}

function parseCitizenBlock(block) {
  // If block is a single line with "Name - App:count, App:count" format
  const singleLine = block.includes('\n') ? null : block.trim();
  const lines = block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const raw = lines.join(' | ');
  const dobMatch = raw.match(/\b(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})\b/);
  const phoneMatch = raw.match(/\b0\d{8,10}\b/);
  const flags = [];

  const appPattern = new RegExp(`${APP_TOKEN_SOURCE}|BH[ĐD]|BHX`, 'iu');

  let nameLine = '';

  if (singleLine) {
    // Single-line format: "Name - MB:2, VP:1" or "Name - 12/05/1990 - 0912345678 - MB:1"
    // Extract name = everything before the first app token / date / phone
    let namePart = singleLine;
    const stopMatch = singleLine.match(
      new RegExp(`(.*?)(?:\\s*[-–|]\\s*|\\s+)(${APP_TOKEN_REGEX}|\\d{1,2}[\\/\\-.]\\d{1,2}[\\/\\-.]\\d{2,4}|0\\d{8,10})`, 'iu'),
    );
    if (stopMatch && stopMatch[1]) {
      namePart = stopMatch[1];
    }
    nameLine = namePart.trim().replace(/[-–|,]+$/, '').trim();
  } else {
    // Multi-line format: find a line that has no digits and no app tokens
    nameLine = lines.find((line) => {
      return !/\d/.test(line) && !appPattern.test(line);
    }) || '';
  }

  if (!nameLine) {
    flags.push('Khong chac chan ho ten');
  }

  const { appUsage, uncertain } = extractAppsFromText(raw);
  flags.push(...uncertain);

  const hasBhd = /BH[ĐD]/iu.test(raw);
  const hasBhx = /BHX/iu.test(raw);

  // Gifts (BHĐ/BHX/quà) go to giftNotes → Excel M.
  // Date of birth & phone stay in their own fields (DB only, never Excel).
  const giftParts = [];
  if (hasBhd) giftParts.push('BHĐ');
  if (hasBhx) giftParts.push('BHX');

  // A "phối hợp"/"kết hợp"/"người phối hợp" phrase goes to partnerName → Excel N
  const partnerMatch = raw.match(/(?:ng[ưà]?i\s*)?(?:ph[ố]i\s*h[ợ]p|k[ế]t\s*h[ợ]p)\s*[:]\s*([^|]+)/iu);

  return {
    fullName: nameLine,
    dateOfBirth: dobMatch?.[1] ? normalizeDob(dobMatch[1]) : '',
    phone: phoneMatch?.[0] || '',
    notes: '', // kept for legacy display; no longer written to Excel
    giftNotes: giftParts.join(' | '),
    partnerName: partnerMatch?.[1] ? partnerMatch[1].trim() : '',
    appUsage,
    uncertainFields: flags,
  };
}

function splitIntoBlocks(inputText) {
  const normalized = String(inputText || '').replace(/\r/g, '').trim();
  if (!normalized) return [];

  // Split by blank lines (double newline) — most reliable separator
  if (/\n\s*\n/.test(normalized)) {
    return normalized.split(/\n\s*\n/g).map((item) => item.trim()).filter(Boolean);
  }

  const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);

  // Detect if each line contains app tokens inline (e.g., "Nguyễn Văn A - MB:2, VP:1")
  // If so, each line is its own citizen block
  const appTokenPattern = new RegExp(`(${APP_TOKEN_REGEX})`, 'iu');
  const linesWithApps = lines.filter((line) => appTokenPattern.test(line));
  const linesCount = lines.length;

  // If most lines contain app tokens, treat each line as a separate citizen
  if (linesCount > 1 && linesWithApps.length >= linesCount - 1) {
    return lines;
  }

  // Otherwise, use name-line detection (name on its own line, followed by app lines)
  const blocks = [];
  let current = [];
  const appPattern = new RegExp(`${APP_TOKEN_SOURCE}|BH[ĐD]|BHX`, 'iu');

  for (const line of lines) {
    const isNameLine = !/\d/.test(line) && !appPattern.test(line);
    if (isNameLine && current.length > 0) {
      blocks.push(current.join('\n'));
      current = [line];
      continue;
    }
    current.push(line);
  }

  if (current.length > 0) blocks.push(current.join('\n'));
  return blocks;
}

function parseNaturalInput(inputText) {
  const blocks = splitIntoBlocks(inputText);
  return blocks.map(parseCitizenBlock).filter((item) => item.fullName || item.notes || Object.values(item.appUsage).some(Boolean));
}

module.exports = { parseNaturalInput };
