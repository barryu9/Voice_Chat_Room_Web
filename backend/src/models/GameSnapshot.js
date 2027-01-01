const mongoose = require('mongoose');

// One bounded snapshot per channel's Mongo id. Keep private moves separate
// from the Channel documents used by lobby, moderator and invitation APIs.
const schema = new mongoose.Schema({
  _id: String,
  state: { type: mongoose.Schema.Types.Mixed, required: true, select: false },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false, minimize: false });

module.exports = mongoose.model('GameSnapshot', schema);
