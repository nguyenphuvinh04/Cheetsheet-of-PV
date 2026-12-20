const dayjs = require('dayjs');
const CitizenRecord = require('../models/CitizenRecord');
const { isDbConnected } = require('../utils/dbState');
const localStore = require('../services/localStore.service');

async function createManyCitizens(req, res, next) {
  try {
    const { workDate, location = '', sourceType = 'manual', rows = [] } = req.body;
    if (!workDate) return res.status(400).json({ message: 'workDate is required' });
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: 'rows is required and must be non-empty array' });
    }

    const normalizedRows = rows.map((row) => ({
      workDate: dayjs(workDate).toDate(),
      location,
      fullName: row.fullName || '',
      dateOfBirth: row.dateOfBirth || '',
      phone: row.phone || '',
      notes: row.notes || '',
      giftNotes: row.giftNotes || '',
      partnerName: row.partnerName || '',
      appUsage: row.appUsage || {},
      uncertainFields: row.uncertainFields || [],
      sourceType,
      sourceImages: row.sourceImages || [],
    }));

    let created;
    if (isDbConnected()) {
      created = await CitizenRecord.insertMany(normalizedRows);
    } else {
      created = localStore.insertMany('citizens', normalizedRows);
    }

    return res.status(201).json({ items: created });
  } catch (error) {
    return next(error);
  }
}

async function listCitizens(req, res, next) {
  try {
    const { month, year, workDate, excelSourceId } = req.query;
    const query = {};
    if (excelSourceId) {
      query['excelMeta.excelFileId'] = excelSourceId;
    }

    if (workDate) {
      const start = dayjs(workDate).startOf('day').toDate();
      const end = dayjs(workDate).endOf('day').toDate();
      query.workDate = { $gte: start, $lte: end };
    } else if (month && year) {
      const start = dayjs(`${year}-${month}-01`).startOf('month').toDate();
      const end = dayjs(`${year}-${month}-01`).endOf('month').toDate();
      query.workDate = { $gte: start, $lte: end };
    }

    let items;
    if (isDbConnected()) {
      items = await CitizenRecord.find(query).sort({ workDate: -1, createdAt: -1 }).limit(1000);
    } else {
      const all = localStore.findAll('citizens');
      items = all.filter((item) => {
        if (excelSourceId && item.excelMeta?.excelFileId !== excelSourceId) return false;
        if (!query.workDate) return true;
        const d = new Date(item.workDate);
        return d >= query.workDate.$gte && d <= query.workDate.$lte;
      });
      items.sort((a, b) => new Date(b.workDate) - new Date(a.workDate));
      items = items.slice(0, 1000);
    }

    return res.json({ items });
  } catch (error) {
    return next(error);
  }
}

async function removeCitizen(req, res, next) {
  try {
    const { id } = req.params;
    if (isDbConnected()) {
      await CitizenRecord.findByIdAndDelete(id);
    } else {
      localStore.removeById('citizens', id);
    }

    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
}

module.exports = { createManyCitizens, listCitizens, removeCitizen };
