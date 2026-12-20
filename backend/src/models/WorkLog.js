const mongoose = require('mongoose');

const workLogSchema = new mongoose.Schema(
  {
    workDate: { type: Date, required: true, index: true },
    staff: { type: String, default: '' },
    supportGroup: { type: String, default: '' },
    commune: { type: String, default: '' },
    hamlet: { type: String, default: '' },
    location: { type: String, default: '' },
    startTime: { type: String, default: '' },
    endTime: { type: String, default: '' },
    totalCitizens: { type: Number, default: 0 },
    description: { type: String, default: '' },
    proofImages: { type: [String], default: [] },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('WorkLog', workLogSchema);
