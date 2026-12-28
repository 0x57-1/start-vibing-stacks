import * as semver from 'semver';

export interface SecurityFloorRule {
  pkg: string;
  ecosystem: 'npm' | 'composer' | 'python' | 'cargo';
  minVersion?: string;
  majorMin?: Record<number, string>;
  branchMin?: Record<string, string>;
  supportedBranchesOnly?: boolean;
  minSupportedMajor?: number;
  banned?: boolean;
  advisory: string;
}

export const JS_SECURITY_FLOORS: SecurityFloorRule[] = [
  { pkg: 'axios', ecosystem: 'npm', minVersion: '1.20.0', advisory: 'Axios Sep 2026 combined HIGH floor (>= 1.20.0)' },
  { pkg: 'next', ecosystem: 'npm', majorMin: { 16: '16.4.5', 15: '15.5.29' }, minSupportedMajor: 15, advisory: 'Next.js Dec 2026 security floor' },
  { pkg: 'react-router', ecosystem: 'npm', majorMin: { 7: '7.18.5', 8: '8.5.1' }, minSupportedMajor: 7, advisory: 'React Router Dec 2026 DoS/prototype-pollution/ReDoS floor' },
  { pkg: 'react-router-dom', ecosystem: 'npm', majorMin: { 7: '7.18.5', 8: '8.5.1' }, minSupportedMajor: 7, advisory: 'React Router Dec 2026 DoS/prototype-pollution/ReDoS floor' },
  { pkg: '@remix-run/react', ecosystem: 'npm', minVersion: '2.17.3', advisory: 'CVE-2026-21884 SSR XSS floor (>= 2.17.3)' },
  { pkg: 'vite', ecosystem: 'npm', majorMin: { 6: '6.4.5', 7: '7.3.7', 8: '8.3.3' }, minSupportedMajor: 6, advisory: 'Vite CVE-2026-112942 combined floor' },
  { pkg: 'fastify', ecosystem: 'npm', minVersion: '5.12.2', advisory: 'Fastify 2026 auth/validation bypass floor' },
  { pkg: 'hono', ecosystem: 'npm', minVersion: '4.12.25', advisory: 'CVE-2026-54290 credentialed CORS floor' },
  { pkg: '@hono/node-server', ecosystem: 'npm', minVersion: '1.19.10', advisory: 'CVE-2026-29087 static-path authorization floor' },
  { pkg: 'drizzle-orm', ecosystem: 'npm', minVersion: '0.45.2', advisory: 'CVE-2026-39356 SQL injection floor' },
  { pkg: '@angular/core', ecosystem: 'npm', branchMin: { '20.3': '20.3.25', '21.2': '21.2.17', '22.0': '22.0.1' }, supportedBranchesOnly: true, minSupportedMajor: 20, advisory: 'CVE-2026-54267 hydration DOM-clobbering floor' },
  { pkg: '@angular/compiler', ecosystem: 'npm', branchMin: { '20.3': '20.3.27', '21.2': '21.2.19', '22.0': '22.0.1' }, supportedBranchesOnly: true, minSupportedMajor: 20, advisory: 'CVE-2026-69151 i18n XSS floor' },
  { pkg: '@angular/platform-server', ecosystem: 'npm', branchMin: { '20.3': '20.3.31', '21.2': '21.2.23', '22.1': '22.1.6' }, supportedBranchesOnly: true, minSupportedMajor: 20, advisory: 'Angular SSR XSS/SSRF/DoS combined floor' },
  { pkg: '@angular/ssr', ecosystem: 'npm', branchMin: { '20.3': '20.3.17', '21.1': '21.1.5', '21.2': '21.2.0' }, supportedBranchesOnly: true, minSupportedMajor: 20, advisory: 'CVE-2026-27739 critical SSRF/header-injection floor' },
  { pkg: 'nuxt', ecosystem: 'npm', majorMin: { 3: '3.21.10', 4: '4.5.1' }, minSupportedMajor: 3, advisory: 'Nuxt 2026 RCE/DoS/cache-disclosure floor' },
  { pkg: '@sveltejs/kit', ecosystem: 'npm', majorMin: { 2: '2.57.1', 3: '3.1.1' }, minSupportedMajor: 2, advisory: 'SvelteKit 2026 server guard/DoS floor' },
  { pkg: '@react-native-community/cli', ecosystem: 'npm', majorMin: { 18: '18.0.1', 19: '19.1.2', 20: '20.0.0' }, minSupportedMajor: 18, advisory: 'CVE-2025-11953 command-injection floor' },
  { pkg: 'expo-jwt', ecosystem: 'npm', minVersion: '1.8.3', advisory: 'expo-jwt CVE-2026-143977 (>= 1.8.3; never enforce authz client-side)' },
  ...['webpack', 'turbopack', 'parcel'].map(
    (renderer): SecurityFloorRule => ({
      pkg: `react-server-dom-${renderer}`,
      ecosystem: 'npm',
      branchMin: {
        '19.0': '19.0.9',
        '19.1': '19.1.10',
        '19.2': '19.2.9',
        '19.3': '19.3.1',
      },
      minSupportedMajor: 19,
      advisory: 'CVE-2026-126187 React Flight RCE combined floor',
    }),
  ),
];

export const PHP_SECURITY_FLOORS: SecurityFloorRule[] = [
  { pkg: 'laravel/framework', ecosystem: 'composer', majorMin: { 13: '13.44.1', 12: '12.74.0' }, minSupportedMajor: 12, advisory: 'Laravel Dec 2026 validation/JSON DoS floor' },
  { pkg: 'laravel/passport', ecosystem: 'composer', majorMin: { 13: '13.7.1' }, advisory: 'Laravel Passport CVE-2026-39976 (>= 13.7.1)' },
  { pkg: 'livewire/livewire', ecosystem: 'composer', majorMin: { 3: '3.8.3', 4: '4.3.4' }, advisory: 'Livewire CVE-2026-81887 DOM XSS floor' },
  { pkg: 'symfony/html-sanitizer', ecosystem: 'composer', branchMin: { '6.4': '6.4.40', '7.4': '7.4.12', '8.0': '8.0.12' }, supportedBranchesOnly: true, advisory: 'CVE-2026-45753 javascript URL sanitizer bypass' },
  { pkg: 'symfony/http-client', ecosystem: 'composer', branchMin: { '5.4': '5.4.56', '6.4': '6.4.50', '7.4': '7.4.23', '8.0': '8.0.13' }, supportedBranchesOnly: true, advisory: 'CVE-2026-121971 credential-leak floor' },
  { pkg: 'symfony/http-foundation', ecosystem: 'composer', branchMin: { '6.4': '6.4.46', '7.4': '7.4.19', '8.1': '8.1.7' }, supportedBranchesOnly: true, advisory: 'CVE-2026-108082 HeaderUtils ReDoS floor' },
  { pkg: 'guzzlehttp/guzzle', ecosystem: 'composer', majorMin: { 7: '7.15.2', 8: '8.0.1' }, minSupportedMajor: 7, advisory: 'CVE-2026-69246 floor' },
  { pkg: 'league/commonmark', ecosystem: 'composer', minVersion: '2.10.2', advisory: 'CommonMark 2026 DoS/XSS floor' },
];

export const PY_SECURITY_FLOORS: SecurityFloorRule[] = [
  { pkg: 'starlette', ecosystem: 'python', minVersion: '1.3.1', advisory: 'Starlette floor (>= 1.3.1)' },
  { pkg: 'django', ecosystem: 'python', branchMin: { '6.1': '6.1.4', '6.0': '6.0.11', '5.2': '5.2.20' }, supportedBranchesOnly: true, minSupportedMajor: 5, advisory: 'Django Dec 2026 security floor; 4.2 is EOL' },
  { pkg: 'pyjwt', ecosystem: 'python', minVersion: '2.14.0', advisory: 'PyJWT CVE-2026-102268 (>= 2.14.0)' },
  { pkg: 'cryptography', ecosystem: 'python', minVersion: '50.0.0', advisory: 'cryptography 2026 oracle/path/OpenSSL combined floor (prefer 51+ for PQC)' },
  { pkg: 'urllib3', ecosystem: 'python', minVersion: '2.8.0', advisory: 'urllib3 CVE-2026-97687/97689 floor' },
  { pkg: 'aiohttp', ecosystem: 'python', minVersion: '3.14.4', advisory: 'aiohttp Dec 2026 HIGH DoS floor' },
  { pkg: 'python-jose', ecosystem: 'python', banned: true, advisory: 'python-jose CVE-2026-85394/120459 (unmaintained; migrate to PyJWT >= 2.14.0)' },
];

export const CARGO_SECURITY_FLOORS: SecurityFloorRule[] = [
  { pkg: 'hickory-proto', ecosystem: 'cargo', minVersion: '0.26.2', advisory: 'hickory-proto DNS security floor (>= 0.26.2)' },
  { pkg: 'hickory-resolver', ecosystem: 'cargo', minVersion: '0.26.2', advisory: 'hickory-resolver DNS security floor (>= 0.26.2)' },
  { pkg: 'rustls', ecosystem: 'cargo', minVersion: '0.23.23', advisory: 'rustls TLS 1.3 security floor (>= 0.23.23; pair with aws-lc-rs)' },
  { pkg: 'ring', ecosystem: 'cargo', minVersion: '0.17.14', advisory: 'ring RUSTSEC-2025-0009 AES panic / crypto floor (>= 0.17.14)' },
];

export const ALL_SECURITY_FLOORS = [
  ...JS_SECURITY_FLOORS,
  ...PHP_SECURITY_FLOORS,
  ...PY_SECURITY_FLOORS,
  ...CARGO_SECURITY_FLOORS,
];

export function evaluateVersionAgainstRule(
  versionRaw: string,
  rule: SecurityFloorRule,
): string | null {
  if (rule.banned) return `${rule.pkg}@${versionRaw} — ${rule.advisory}`;
  const coerced = semver.coerce(versionRaw);
  if (!coerced) return null;
  if (rule.minSupportedMajor && coerced.major < rule.minSupportedMajor) {
    return `${rule.pkg}@${coerced.version} uses unsupported major < ${rule.minSupportedMajor} (${rule.advisory})`;
  }
  if (rule.branchMin) {
    const branch = `${coerced.major}.${coerced.minor}`;
    const floor = rule.branchMin[branch];
    if (floor && semver.lt(coerced, floor)) {
      return `${rule.pkg}@${coerced.version} < ${floor} (${rule.advisory})`;
    }
    if (!floor && rule.supportedBranchesOnly) {
      const sameMajorFloors = Object.values(rule.branchMin).filter(
        (knownFloor) => semver.major(knownFloor) === coerced.major,
      );
      const newestKnownFloor = semver.rsort(sameMajorFloors)[0];
      if (newestKnownFloor && semver.gte(coerced, newestKnownFloor)) {
        return null;
      }
      const highestKnownMajor = Math.max(
        ...Object.keys(rule.branchMin).map((known) => Number(known.split('.')[0])),
      );
      if (coerced.major <= highestKnownMajor) {
        return `${rule.pkg}@${coerced.version} uses an unsupported release branch (${rule.advisory})`;
      }
    }
    return null;
  }
  if (rule.majorMin) {
    const floor = rule.majorMin[coerced.major];
    if (floor && semver.lt(coerced, floor)) {
      return `${rule.pkg}@${coerced.version} < ${floor} (${rule.advisory})`;
    }
    return null;
  }
  if (rule.minVersion && semver.lt(coerced, rule.minVersion)) {
    return `${rule.pkg}@${coerced.version} < ${rule.minVersion} (${rule.advisory})`;
  }
  return null;
}
