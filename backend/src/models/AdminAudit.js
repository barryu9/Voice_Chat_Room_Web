const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  at: { type: Date, default: Date.now, expires: 90 * 86400 },
  actor: { type: String, required: true },
  action: { type: String, required: true },
  room: String,
  target: String,
  outcome: { type: String, enum: ['pending', 'ok', 'denied', 'failed', 'limited'], required: true },
}, { versionKey: false });
schema.index({ _id: -1, action: 1 });

module.exports = mongoose.model('AdminAudit', schema);
