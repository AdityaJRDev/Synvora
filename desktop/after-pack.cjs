const path = require('node:path');
const { record } = require('./installation.cjs');

module.exports = async function afterPack({ appOutDir, packager }) {
  await record(path.join(appOutDir, 'resources'), packager.appInfo.version);
};
