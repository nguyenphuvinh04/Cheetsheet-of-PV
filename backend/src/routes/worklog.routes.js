const express = require('express');
const { createWorkLog, listWorkLogs } = require('../controllers/worklog.controller');

const router = express.Router();

router.get('/', listWorkLogs);
router.post('/', createWorkLog);

module.exports = router;
