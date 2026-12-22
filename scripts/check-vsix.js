// Fails unless the packaged .vsix holds exactly these files, no more and no less.
const path = require('node:path');
const { entries } = require('./vsix.js');

const ALLOWED = [
  '[Content_Types].xml',
  'extension.vsixmanifest',
  'extension/LICENSE.txt',
  'extension/dist/extension.js',
  'extension/media/icon.png',
  'extension/package.json',
  'extension/readme.md',
];

const root = path.join(__dirname, '..');
const { name, version } = require('../package.json');
const names = entries(path.join(root, `${name}-${version}.vsix`)).map((entry) => entry.name);
console.log(names.join('\n'));

const extra = names.filter((file) => !ALLOWED.includes(file));
const missing = ALLOWED.filter((file) => !names.includes(file));
if (extra.length > 0) console.error(`Not on the allow list: ${extra.join(', ')}`);
if (missing.length > 0) console.error(`Missing from the vsix: ${missing.join(', ')}`);
if (extra.length > 0 || missing.length > 0) process.exit(1);
console.log('The vsix holds exactly the allowed files.');
