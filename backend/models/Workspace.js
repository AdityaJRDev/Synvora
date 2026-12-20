const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema({
  tenantId: { type: ObjectId, ref: 'User', required: true, index: true },
  members: [{ type: ObjectId, ref: 'User' }],
  name: { type: String, required: true },
  layout: { type: mongoose.Schema.Types.Mixed, default: {} },
  code: { type: String, default: '' },
  revision: { type: Number, default: 0 },
  project: mongoose.Schema.Types.Mixed,
  history: [mongoose.Schema.Types.Mixed],
  createdAt: { type: Date, default: Date.now },
});
schema.index({ members: 1 });
module.exports = mongoose.model('Workspace', schema);
