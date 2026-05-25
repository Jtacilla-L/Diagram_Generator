class User {
  static async findOne(query) { return null; }
  static async create(data) { return { id: 1, ...data }; }
}

module.exports = User;
