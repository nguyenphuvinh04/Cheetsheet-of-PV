const mongoose = require('mongoose');

const appUsageSchema = new mongoose.Schema(
  {
    MB: { type: String, default: '' },
    MSB: { type: String, default: '' },
    MBV: { type: String, default: '' },
    LP: { type: String, default: '' },
    VP: { type: String, default: '' },
    TP: { type: String, default: '' },
    VIB: { type: String, default: '' },
    TE: { type: String, default: '' },
    PV: { type: String, default: '' },
    VIKKI: { type: String, default: '' },
    SHB: { type: String, default: '' },
    VCB: { type: String, default: '' },
    BA: { type: String, default: '' },
    EX: { type: String, default: '' },
    VNEID: { type: String, default: '' },
  },
  { _id: false }
);

const citizenRecordSchema = new mongoose.Schema(
  {
    workDate: { type: Date, required: true, index: true },
    location: { type: String, default: '' },
    fullName: { type: String, required: true },
    dateOfBirth: { type: String, default: '' },
    phone: { type: String, default: '' },
    notes: { type: String, default: '' },
    // Gift markers (BHĐ/BHX/quà) → Excel column Q
    giftNotes: { type: String, default: '' },
    // Cooperating person → Excel column R
    partnerName: { type: String, default: '' },
    appUsage: { type: appUsageSchema, default: () => ({}) },
    uncertainFields: { type: [String], default: [] },
    sourceType: { type: String, enum: ['manual', 'ai-text', 'ai-image'], default: 'manual' },
    sourceImages: { type: [String], default: [] },
    excelMeta: {
      sheetName: { type: String, default: '' },
      rowNumber: { type: Number, default: null },
      excelFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExcelSource', default: null },
    },
  },
  { timestamps: true }
);

citizenRecordSchema.index({ workDate: 1, fullName: 1, dateOfBirth: 1, phone: 1 });

module.exports = mongoose.model('CitizenRecord', citizenRecordSchema);
