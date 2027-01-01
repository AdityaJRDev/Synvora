// Create an offline checklist for the exact installer staged for field trials.
const fs = require('node:fs');
const path = require('node:path');
const { saveOrMatch } = require('./release.cjs');
const { verifyFiles } = require('./verify-release.cjs');

function render({ tag, sha, installer }, size) {
  if (!/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(tag) || !/^[0-9a-f]{40}$/.test(sha) ||
      !/^[0-9a-f]{64}$/.test(installer) || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error('Missing or invalid field test metadata');
  }
  return fs.readFileSync(path.join(__dirname, 'field-sheet.html'), 'utf8')
    .replaceAll('{{tag}}', tag).replaceAll('{{sha}}', sha)
    .replaceAll('{{digest}}', installer).replaceAll('{{size}}', String(size));
}

async function build() {
  const root = path.resolve(__dirname, '..');
  const { version } = require('../package.json');
  const result = await verifyFiles(root, version);
  const dir = path.join(root, 'release', result.tag);
  const size = fs.statSync(path.join(dir, 'Synvora-Setup-' + version + '-x64.exe')).size;
  const output = path.join(dir, 'Synvora-' + version + '-field-test.html');
  saveOrMatch(output, Buffer.from(render(result, size)), true);
  console.log(output);
}
if (require.main === module) build().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { render };
