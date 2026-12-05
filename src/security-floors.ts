import * as semver from 'semver';

export interface SecurityFloorRule {
  pkg: string;
  ecosystem: 'npm' | 'composer' | 'python';
  minVersion?: string;
  majorMin?: Record<number, string>;
  branchMin?: Record<string, string>;
  supportedBranchesOnly?: boolean;
  minSupportedMajor?: number;
  banned?: boolean;
  advisory: string;
}

export const JS_SECURITY_FLOORS: SecurityFloorRule[] = [
  { pkg: 'axios', ecosystem: 'npm', minVersion: '1.21.0', advisory: 'Axios Nov 2026 wave floor (>= 1.21.0)' },
  { pkg: 'next', ecosystem: 'npm', majorMin: { 16: '16.4.5', 15: '15.5.29' }, minSupportedMajor: 15, advisory: 'Next.js Dec 2026 security floor' },
  { pkg: 'react-router', ecosystem: 'npm', majorMin: { 7: '7.13.2' }, minSupportedMajor: 7, advisory: 'react-router 7 XSS floor (>= 7.13.2)' },
  { pkg: 'react-router-dom', ecosystem: 'npm', majorMin: { 7: '7.13.2' }, minSupportedMajor: 7, advisory: 'react-router-dom 7 XSS floor (>= 7.13.2)' },
  { pkg: '@remix-run/react', ecosystem: 'npm', minVersion: '2.17.3', advisory: 'CVE-2026-21884 SSR XSS floor (>= 2.17.3)' },
  { pkg: 'vite', ecosystem: 'npm', majorMin: { 6: '6.3.4' }, minSupportedMajor: 6, advisory: 'Vite dev-server fs.deny floor (>= 6.3.4 or 7.x)' },
  { pkg: '@fastify/jwt', ecosystem: 'npm', minVersion: '10.2.5', advisory: '@fastify/jwt GHSA-j4cx/9x4w/f5gh (>= 10.2.5)' },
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
  { pkg: 'laravel/framework', ecosystem: 'composer', majorMin: { 13: '13.43.0', 12: '12.73.0' }, minSupportedMajor: 12, advisory: 'Laravel Nov 2026 security floor' },
  { pkg: 'laravel/passport', ecosystem: 'composer', majorMin: { 13: '13.7.1' }, advisory: 'Laravel Passport CVE-2026-39976 (>= 13.7.1)' },
  { pkg: 'livewire/livewire', ecosystem: 'composer', majorMin: { 3: '3.8.3', 4: '4.3.4' }, advisory: 'Livewire CVE-2026-81887 DOM XSS floor' },
  { pkg: 'symfony/html-sanitizer', ecosystem: 'composer', branchMin: { '6.4': '6.4.40', '7.4': '7.4.12', '8.0': '8.0.12' }, supportedBranchesOnly: true, advisory: 'CVE-2026-45753 javascript URL sanitizer bypass' },
  { pkg: 'symfony/http-client', ecosystem: 'composer', branchMin: { '5.4': '5.4.53', '6.4': '6.4.41', '7.4': '7.4.13', '8.0': '8.0.13' }, supportedBranchesOnly: true, advisory: 'CVE-2026-48736 IPv6 private-IP SSRF bypass' },
];

export const PY_SECURITY_FLOORS: SecurityFloorRule[] = [
  { pkg: 'fastapi', ecosystem: 'python', minVersion: '0.163.2', advisory: 'FastAPI GHSA-f56c-v883-vx8r (>= 0.163.2)' },
  { pkg: 'starlette', ecosystem: 'python', minVersion: '1.3.1', advisory: 'Starlette floor (>= 1.3.1)' },
  { pkg: 'django', ecosystem: 'python', branchMin: { '6.1': '6.1.4', '6.0': '6.0.11', '5.2': '5.2.20' }, supportedBranchesOnly: true, minSupportedMajor: 5, advisory: 'Django Dec 2026 security floor; 4.2 is EOL' },
  { pkg: 'pyjwt', ecosystem: 'python', minVersion: '2.14.0', advisory: 'PyJWT CVE-2026-102268 (>= 2.14.0)' },
  { pkg: 'cryptography', ecosystem: 'python', minVersion: '51.0.0', advisory: 'cryptography GHSA-537c-gmf6-5ccf + PQC (>= 51.0.0)' },
  { pkg: 'python-jose', ecosystem: 'python', banned: true, advisory: 'python-jose CVE-2026-120459 (unmaintained; migrate to PyJWT >= 2.14.0)' },
];

export const ALL_SECURITY_FLOORS = [
  ...JS_SECURITY_FLOORS,
  ...PHP_SECURITY_FLOORS,
  ...PY_SECURITY_FLOORS,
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
