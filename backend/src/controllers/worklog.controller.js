const dayjs = require('dayjs');
const WorkLog = require('../models/WorkLog');
const { isDbConnected } = require('../utils/dbState');
const localStore = require('../services/localStore.service');

async function createWorkLog(req, res, next) {
  try {
    const payload = {
      ...req.body,
      workDate: dayjs(req.body.workDate).toDate(),
    };

    let created;
    if (isDbConnected()) {
      created = await WorkLog.create(payload);
    } else {
      created = localStore.insertOne('worklogs', payload);
    }

    return res.status(201).json({ item: created });
  } catch (error) {
    return next(error);
  }
}

async function listWorkLogs(req, res, next) {
  try {
    const { month, year } = req.query;
    const query = {};

    if (month && year) {
      const start = dayjs(`${year}-${month}-01`).startOf('month').toDate();
      const end = dayjs(`${year}-${month}-01`).endOf('month').toDate();
      query.workDate = { $gte: start, $lte: end };
    }

    let items;
    if (isDbConnected()) {
      items = await WorkLog.find(query).sort({ workDate: -1, createdAt: -1 }).limit(1000);
    } else {
      const all = localStore.findAll('worklogs');
      items = all.filter((item) => {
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

module.exports = { createWorkLog, listWorkLogs };
