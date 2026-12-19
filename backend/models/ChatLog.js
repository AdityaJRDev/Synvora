const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true },
  sender: { type: String, required: true },
  message: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
});
schema.index({ workspaceId: 1, timestamp: -1, _id: -1 });
module.exports = mongoose.model('ChatLog', schema);
