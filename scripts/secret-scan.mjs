#!/usr/bin/env node
// Lightweight secret scan for the local gate (replaces retired Gitleaks/CodeQL).
// Scans git-tracked source/config files for high-confidence secret patterns.
// Exit 0 = clean, 1 = findings.

import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PATTERNS = [
  { name: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-pat', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'stripe-live-secret', re: /\bsk_live_[A-Za-z0-9]{20,}\b/ },
  {
    name: 'generic-secret-assignment',
    re: /\b(password|secret|token|api[_-]?key)\b\s*[:=]\s*['"][^'"\n]{12,}['"]/i,
  },
];

const SCAN_ROOTS = ['src/', 'scripts/'];
const EXCLUDE = /\.(test|spec)\.[cm]?[jt]sx?$|\.md$|\.lock$|package-lock\.json$/;

let files;
try {
  files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean);
} catch {
  console.error('secret-scan: unable to list git files');
  process.exit(1);
}

const targets = files.filter(f => SCAN_ROOTS.some(r => f.startsWith(r)) && !EXCLUDE.test(f));

let findings = 0;
for (const file of targets) {
  let content;
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    for (const { name, re } of PATTERNS) {
      if (re.test(line)) {
        // allow obvious placeholders / test fixtures
        if (
          /example|placeholder|your_|<.*>|process\.env|import |require\(|QaPassword|verification_only/i.test(
            line,
          )
        ) {
          continue;
        }
        console.error(`${file}:${idx + 1}: [${name}] ${line.trim().slice(0, 120)}`);
        findings++;
      }
    }
  });
}

if (findings > 0) {
  console.error(`secret-scan: ${findings} potential secret(s) found`);
  process.exit(1);
}
console.log(`secret-scan: clean (${targets.length} files scanned)`);
