const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
  },
  passwordHash: {
    type: String,
    required: true,
  },
  // Personal workspace navigation. Never include it in normal user queries.
  home: { type: Map, of: new mongoose.Schema({
    pinned: Boolean, archived: Boolean, opened: Number,
  }, { _id:false }), select:false },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('User', userSchema);
