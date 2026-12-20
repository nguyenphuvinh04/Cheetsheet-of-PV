const fs = require('fs');
const path = require('path');
const multer = require('multer');
const env = require('../config/env');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

ensureDir(env.uploadsDir);
ensureDir(path.join(env.uploadsDir, 'images'));
ensureDir(path.join(env.uploadsDir, 'excel-sources'));

const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(env.uploadsDir, 'images'));
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cb(null, `${unique}-${file.originalname}`);
  },
});

const excelStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(env.uploadsDir, 'excel-sources'));
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cb(null, `${unique}-${file.originalname}`);
  },
});

// Mixed uploads for AI data entry: images + documents (docx/doc/pdf/txt/xlsx).
ensureDir(path.join(env.uploadsDir, 'documents'));
const documentStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isImage = file.mimetype.startsWith('image/');
    cb(null, path.join(env.uploadsDir, isImage ? 'images' : 'documents'));
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cb(null, `${unique}-${file.originalname}`);
  },
});

const ALLOWED_DOCUMENT_EXTS = ['.docx', '.doc', '.pdf', '.txt', '.xlsx', '.xlsm'];

const mixedUpload = multer({
  storage: documentStorage,
  limits: { fileSize: 25 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.mimetype.startsWith('image/') || ALLOWED_DOCUMENT_EXTS.includes(ext)) {
      cb(null, true);
      return;
    }
    cb(new Error('Chỉ hỗ trợ ảnh, DOCX, DOC, PDF, TXT, XLSX, XLSM'));
  },
});

const imageUpload = multer({
  storage: imageStorage,
  limits: { fileSize: 10 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new Error('Only image files are allowed'));
      return;
    }
    cb(null, true);
  },
});

const excelUpload = multer({
  storage: excelStorage,
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!['.xlsx', '.xlsm'].includes(ext)) {
      cb(new Error('Only .xlsx or .xlsm files are allowed'));
      return;
    }
    cb(null, true);
  },
});

module.exports = { imageUpload, excelUpload, mixedUpload, ensureDir };
