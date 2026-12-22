// routes/publicTraderRoutes.js
const express = require('express');
const router = express.Router();
const { getNearbyTraders, getBusinessCategories } = require('../controllers/traderController');

router.get('/nearby', getNearbyTraders);
router.get('/business-categories', getBusinessCategories);

module.exports = router;
