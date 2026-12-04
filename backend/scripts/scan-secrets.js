// Minimal, dependency-free secret scan for CI.
//
// It is deliberately narrow: it flags only high-signal credential shapes so it
// does not spray false positives across normal prose. Documentation examples and
// test fixtures are excluded by path and by placeholder detection, because a
// reference like `mongodb+srv://<db_user>:<db_password>@host` is not a secret.
//
// Usage: node backend/scripts/scan-secrets.js [repoRoot]
// Exit code 0 = clean, 1 = findings, 2 = scan error.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'coverage',
  '.vite',
  'playwright-report',
  'test-results',
]);

const SKIP_PATH = [
  // Test fixtures intentionally contain fake credentials to prove redaction.
  /(^|[\\/])test[\\/]/,
  /\.test\.jsx?$/,
  // Local environment files are gitignored and never committed; scanning them
  // would only flag the developer's own working secrets.
  /(^|[\\/])\.env(\.local|\.development|\.test|\.production)?$/,
  /\.env\.example$/,
];

const RULES = [
  {
    name: 'private-key',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/,
  },
  {
    name: 'aws-access-key-id',
    pattern: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    name: 'github-token',
    pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  },
  {
    name: 'stripe-secret-key',
    pattern: /\bsk_live_[A-Za-z0-9]{20,}\b/,
  },
  {
    name: 'mongo-uri-with-password',
    // user:password@ — but not the `<placeholder>` form used in docs.
    pattern: /mongodb(?:\+srv)?:\/\/[^:/\s]+:(?!<)[^@/\s]{3,}@/,
  },
];

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.pdf',
  '.woff',
  '.woff2',
  '.ttf',
  '.zip',
  '.gz',
]);

export function shouldSkipPath(path) {
  return SKIP_PATH.some((rule) => rule.test(path));
}

export function findSecrets(text) {
  const findings = [];

  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const rule of RULES) {
      if (rule.pattern.test(line)) findings.push({ rule: rule.name, line: index + 1 });
    }
  }

  return findings;
}

function walk(root, directory, files) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, join(directory, entry.name), files);
      continue;
    }

    const full = join(directory, entry.name);
    const extension = entry.name.slice(entry.name.lastIndexOf('.'));
    if (BINARY_EXTENSIONS.has(extension)) continue;
    if (shouldSkipPath(relative(root, full))) continue;
    files.push(full);
  }
}

function main() {
  const root = process.argv[2] ?? process.cwd();
  const files = [];
  walk(root, root, files);

  const findings = [];
  for (const file of files) {
    if (statSync(file).size > 2_000_000) continue;
    const text = readFileSync(file, 'utf8');
    for (const finding of findSecrets(text)) {
      findings.push({ file: relative(root, file).split(sep).join('/'), ...finding });
    }
  }

  if (findings.length === 0) {
    console.log(`secret scan clean (${files.length} files)`);
    return 0;
  }

  for (const finding of findings) {
    console.error(`${finding.file}:${finding.line} possible ${finding.rule}`);
  }
  console.error(`secret scan found ${findings.length} issue(s)`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`secret scan failed: ${error?.message ?? 'unknown error'}`);
    process.exitCode = 2;
  }
}
