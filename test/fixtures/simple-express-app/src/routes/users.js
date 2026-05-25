const express = require('express');
const router = express.Router();
const { getUser, createUser } = require('../controllers/userController');

router.get('/api/users/:id', getUser);
router.post('/api/users', createUser);

module.exports = router;
