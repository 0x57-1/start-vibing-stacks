# Security Policy

## Supported versions

Only the latest npm release receives fixes. Versions below `3.2.0` are
deprecated and must not be used; some legacy tarballs contained material that
was not intended for public distribution. Upgrade with:

```bash
npx --yes start-vibing-stacks@latest migrate --apply
npx --yes start-vibing-stacks@latest doctor
```

## Reporting a vulnerability

Do not open a public issue for suspected secrets, private data, auth bypasses,
or exploitable vulnerabilities. Use
[GitHub private vulnerability reporting](https://github.com/0x57-1/start-vibing-stacks/security/advisories/new).

Include the affected version, file/path or behavior, reproduction steps,
impact, and whether credentials or personal data may be exposed. Do not include
live credentials; revoke them first and provide redacted evidence.

## Response process

1. Triage severity and confirm the affected published tarball.
2. Revoke exposed credentials and preserve minimal audit evidence.
3. Patch the source and add a regression test.
4. Publish a new version with npm provenance.
5. Deprecate or request removal of affected historical versions.
6. Publish an advisory when disclosure no longer increases user risk.

## Release controls

Every release must pass the offline test suite, dependency/CVE checks, and
`scripts/check-npm-package.mjs`, which inspects the exact npm pack manifest for
forbidden paths, secrets, private keys, credential URLs, absolute user paths,
and unexpected package growth.
