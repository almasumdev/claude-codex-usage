// Prints one version's section of CHANGELOG.md. The release notes come from here.
//   node scripts/changelog.js 0.2.0
const fs = require('node:fs');
const path = require('node:path');

function section(changelog, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Version "${version}" must be three numbers, like 1.2.3.`);
  }
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => /^## \[?([^\]\s]+)/.exec(line)?.[1] === version);
  if (start < 0) throw new Error(`CHANGELOG.md has no "## [${version}]" section. Add one before releasing.`);
  let end = start + 1;
  // Stops at the next version, or at the list of links at the bottom.
  while (end < lines.length && !/^## |^\[[^\]]+\]: /.test(lines[end])) end++;
  const body = lines.slice(start + 1, end).join('\n').trim();
  if (!body) throw new Error(`The "## [${version}]" section in CHANGELOG.md is empty.`);
  return `${body}\n`;
}

module.exports = { section };

if (require.main === module) {
  try {
    const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
    process.stdout.write(section(changelog, process.argv[2] ?? ''));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
