const { findOne, save } = require('../repositories/userRepository');

async function findById(id) {
  return findOne({ id });
}

async function createUser(data) {
  return save(data);
}

module.exports = { findById, createUser };
