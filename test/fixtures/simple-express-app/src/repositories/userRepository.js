const User = require('../models/User');

async function findOne(query) {
  return User.findOne(query);
}

async function save(data) {
  return User.create(data);
}

module.exports = { findOne, save };
