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
      'Use vite ≥ 6.4.5 / 7.3.7 / 8.3.2 for new projects.',
      'npm install vite@8.3.2 # replaces the older 7.x line',
      'uv add cryptography>=49.0.0 # replaces older wheels',
      'Use vite >= 8.3.3 and axios >= 1.19.0.',
      'npm install react-router@7.18.4 fastify@5.12.1 hono@4.12.24',
      'npm install drizzle-orm@0.45.1 nuxt@4.5.0 @sveltejs/kit@3.1.0',
      'composer require laravel/framework:^13.44.0 guzzlehttp/guzzle:^7.10.0',
      'uv add urllib3>=2.7.0 aiohttp>=3.14.3',
      'This advisory says react@19.2.3 is vulnerable, but is not an install command.',
      'Vite 8.3.2 and older are vulnerable historical examples.',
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
  assert.equal(findings.length, 18);
  assert.ok(findings.some((finding) => finding.detail.includes('django@5.2.0 < 5.2.20')));
  assert.ok(findings.some((finding) => finding.detail.includes('react@19.2.3 < 19.3.1')));
  assert.ok(findings.some((finding) => finding.detail.includes('expo@57.0.28 < 58.0.0')));
  assert.ok(findings.some((finding) => finding.detail.includes('react-native@0.86.3 < 0.88.1')));
  assert.ok(findings.some((finding) => finding.detail.includes('vite@8.3.2 < 8.3.3')));
  assert.ok(findings.some((finding) => finding.detail.includes('react-router@7.18.4 < 7.18.5')));
  assert.ok(findings.some((finding) => finding.detail.includes('fastify@5.12.1 < 5.12.2')));
  assert.ok(findings.some((finding) => finding.detail.includes('hono@4.12.24 < 4.12.25')));
  assert.ok(findings.some((finding) => finding.detail.includes('drizzle-orm@0.45.1 < 0.45.2')));
  assert.ok(findings.some((finding) => finding.detail.includes('nuxt@4.5.0 < 4.5.1')));
  assert.ok(findings.some((finding) => finding.detail.includes('@sveltejs/kit@3.1.0 < 3.1.1')));
  assert.ok(findings.some((finding) => finding.detail.includes('laravel/framework@13.44.0 < 13.44.1')));
  assert.ok(findings.some((finding) => finding.detail.includes('guzzlehttp/guzzle@7.10.0 < 7.15.2')));
  assert.ok(findings.some((finding) => finding.detail.includes('urllib3@2.7.0 < 2.8.0')));
  assert.ok(findings.some((finding) => finding.detail.includes('aiohttp@3.14.3 < 3.14.4')));
  assert.ok(findings.some((finding) => finding.detail.includes('cryptography@49.0.0 < 50.0.0')));
  assert.ok(findings.some((finding) => finding.detail.includes('axios@1.19.0 < 1.20.0')));
  assert.ok(!findings.some((finding) => finding.detail.includes('vite@1.19.0')));
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

const root = path.resolve(import.meta.dirname, '..');
assert.deepEqual(scanLibraryRecommendations(root), []);

console.log('  ok   rejects stale recommendations and accepts repository recommendations');
