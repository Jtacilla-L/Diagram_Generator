const { findById, createUser: createUserSvc } = require('../services/userService');

async function getUser(req, res) {
  const user = await findById(req.params.id);
  res.json(user);
}

async function createUser(req, res) {
  const user = await createUserSvc(req.body);
  res.status(201).json(user);
}

module.exports = { getUser, createUser };
