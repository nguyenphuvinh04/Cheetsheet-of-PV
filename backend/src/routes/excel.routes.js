const express = require('express');
const {
  uploadExcelSource,
  listExcelSources,
  updateExcelByDate,
  downloadUpdatedExcel,
  getSheetByDate,
  resetDay,
} = require('../controllers/excel.controller');
const { excelUpload } = require('../middleware/upload');

const router = express.Router();

router.get('/sources', listExcelSources);
router.post('/upload-source', excelUpload.single('excelFile'), uploadExcelSource);
router.post('/update', updateExcelByDate);
router.post('/reset-day', resetDay);
router.get('/download/:fileName', downloadUpdatedExcel);
router.get('/sheet-by-date', getSheetByDate);

module.exports = router;
