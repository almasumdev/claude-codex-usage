import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';

const { section } = require('../scripts/changelog.js') as {
  section: (changelog: string, version: string) => string;
};

const text = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '## [1.10.0] - 2027-01-02',
  '',
  '### Added',
  '',
  '1. A thing.',
  '',
  '## 1.1.0',
  'Older.',
  '',
  '## [1.0.0]',
  '',
  '[1.10.0]: https://example.com/1.10.0',
].join('\r\n');

test('changelog: the section of one version, up to the next one', () => {
  assert.equal(section(text, '1.10.0'), '### Added\n\n1. A thing.\n');
  assert.equal(section(text, '1.1.0'), 'Older.\n');
});

test('changelog: a missing, empty or odd version fails with a reason', () => {
  assert.throws(() => section(text, '2.0.0'), /no "## \[2\.0\.0\]" section/);
  assert.throws(() => section(text, '1.0.0'), /is empty/);
  assert.throws(() => section(text, '1.1'), /three numbers/);
});

test('changelog: the version in package.json has its section', () => {
  const root = path.join(__dirname, '..');
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(section(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version));
});
