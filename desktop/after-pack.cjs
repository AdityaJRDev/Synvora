const path = require('node:path');
const { record } = require('./installation.cjs');
const { populate } = require('../backend/python-cache');

module.exports = async function afterPack({ appOutDir, packager }) {
  const resources = path.join(appOutDir, 'resources');
  // Copy only the verified wheels in this version's catalog, never stale cache files.
  await populate({
    directory: path.join(resources, 'hub/backend/runtime/wheels'),
    source: path.resolve(__dirname, '../backend/runtime/wheels'),
  });
  await record(resources, packager.appInfo.version, path.resolve(__dirname, '..'));
};
