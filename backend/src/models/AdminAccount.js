const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: String,
  username: { type: String, required: true, unique: true },
  role: { type: String, enum: ['owner', 'admin'], required: true },
  disabled: { type: Boolean, default: false },
  activationHash: String,
  activationExpires: Date,
  passwordHash: String,
  factor: String,
  lastStep: Number,
  backups: [String],
  revision: { type: Number, default: 0 },
  lastLogin: Date,
}, { timestamps: true, versionKey: false });

module.exports = mongoose.model('AdminAccount', schema);
