const express = require('express');
const { createManyCitizens, listCitizens, removeCitizen } = require('../controllers/citizen.controller');

const router = express.Router();

router.get('/', listCitizens);
router.post('/bulk', createManyCitizens);
router.delete('/:id', removeCitizen);

module.exports = router;
