const mongoose = require('mongoose');

const excelSourceSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true },
    storedPath: { type: String, required: true },
    month: { type: Number, required: true },
    year: { type: Number, required: true },
    sheetNames: { type: [String], default: [] },
    lastUpdatedAt: { type: Date, default: Date.now },
    lastOutputPath: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ExcelSource', excelSourceSchema);
