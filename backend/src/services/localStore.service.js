const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const baseDir = path.resolve(process.cwd(), '..', 'database');

function ensureDir() {
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
}

function filePathFor(collection) {
  ensureDir();
  return path.join(baseDir, `${collection}.json`);
}

function readCollection(collection) {
  const filePath = filePathFor(collection);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, '[]', 'utf8');
    return [];
  }

  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    // Never silently treat corrupt data as empty — that would let the next
    // write overwrite the user's records. Keep a backup and fail loudly.
    const backupPath = `${filePath}.corrupt-${Date.now()}.bak`;
    fs.copyFileSync(filePath, backupPath);
    throw new Error(
      `Dữ liệu ${collection}.json bị hỏng. Đã sao lưu sang ${path.basename(backupPath)}. `
      + 'Vui lòng khôi phục file trước khi tiếp tục.',
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Dữ liệu ${collection}.json không đúng định dạng mảng.`);
  }
  return parsed;
}

function writeCollection(collection, items) {
  const filePath = filePathFor(collection);
  fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf8');
}

function insertMany(collection, docs) {
  const current = readCollection(collection);
  const now = new Date().toISOString();
  const created = docs.map((doc) => ({
    ...doc,
    _id: randomUUID(),
    createdAt: doc.createdAt || now,
    updatedAt: now,
  }));
  const next = [...current, ...created];
  writeCollection(collection, next);
  return created;
}

function insertOne(collection, doc) {
  return insertMany(collection, [doc])[0];
}

function findAll(collection) {
  return readCollection(collection);
}

function findById(collection, id) {
  return readCollection(collection).find((item) => item._id === id) || null;
}

function updateById(collection, id, updater) {
  const current = readCollection(collection);
  const index = current.findIndex((item) => item._id === id);
  if (index < 0) return null;

  const existing = current[index];
  const nextDoc = {
    ...existing,
    ...updater,
    updatedAt: new Date().toISOString(),
  };

  current[index] = nextDoc;
  writeCollection(collection, current);
  return nextDoc;
}

function removeById(collection, id) {
  const current = readCollection(collection);
  const next = current.filter((item) => item._id !== id);
  writeCollection(collection, next);
  return next.length !== current.length;
}

function removeWhere(collection, predicate) {
  const current = readCollection(collection);
  const next = current.filter((item) => !predicate(item));
  const removed = current.length - next.length;
  if (removed > 0) writeCollection(collection, next);
  return removed;
}

module.exports = {
  insertMany,
  insertOne,
  findAll,
  findById,
  updateById,
  removeById,
  removeWhere,
};
