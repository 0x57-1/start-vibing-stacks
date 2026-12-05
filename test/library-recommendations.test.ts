import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanLibraryRecommendations } from '../scripts/check-library-recommendations.js';

console.log('library-recommendations.test.ts');

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'svs-library-recommendations-'));
try {
  fs.mkdirSync(path.join(fixture, 'skills'), { recursive: true });
  fs.writeFileSync(
    path.join(fixture, 'skills', 'SKILL.md'),
    [
      '# Recommendations',
      'uv add django>=5.2 djangorestframework',
      'npm install react@19.2.3 axios@^1.21.0',
      'This advisory says react@19.2.3 is vulnerable, but is not an install command.',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(fixture, 'package.json'),
    JSON.stringify({
      dependencies: {
        expo: '~57.0.28',
        'react-native': '0.86.3',
      },
    }),
  );

  const findings = scanLibraryRecommendations(fixture);
  assert.equal(findings.length, 4);
  assert.ok(findings.some((finding) => finding.detail.includes('django@5.2.0 < 5.2.20')));
  assert.ok(findings.some((finding) => finding.detail.includes('react@19.2.3 < 19.3.1')));
  assert.ok(findings.some((finding) => finding.detail.includes('expo@57.0.28 < 58.0.0')));
  assert.ok(findings.some((finding) => finding.detail.includes('react-native@0.86.3 < 0.88.1')));
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

const root = path.resolve(import.meta.dirname, '..');
assert.deepEqual(scanLibraryRecommendations(root), []);

console.log('  ok   rejects stale recommendations and accepts repository recommendations');
