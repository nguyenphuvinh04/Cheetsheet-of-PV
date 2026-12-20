const express = require('express');
const {
  parseText,
  parseImages,
  parseFiles,
  getConfig,
  updateConfig,
} = require('../controllers/ai.controller');
const { imageUpload, mixedUpload } = require('../middleware/upload');

const router = express.Router();

router.get('/config', getConfig);
router.put('/config', updateConfig);
router.post('/parse-text', parseText);
router.post('/parse-images', imageUpload.array('images', 20), parseImages);
router.post('/parse-files', mixedUpload.array('files', 20), parseFiles);

module.exports = router;
