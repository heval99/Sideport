// TEST-35: the CI version guard, run against throwaway git repos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD = fileURLToPath(new URL('../.github/scripts/version-guard.mjs', import.meta.url));
const script = (version, body = 'x') => `// ==UserScript==\n// @version      ${version}\n// ==/UserScript==\n${body}\n`;

function repo(firstVersion, firstBody = 'x') {
    const dir = mkdtempSync(join(tmpdir(), 'sideport-guard-'));
    const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-q');
    git('config', 'user.email', 'guard@test.invalid');
    git('config', 'user.name', 'guard test');
    git('config', 'core.autocrlf', 'false');
    if (firstVersion !== null) writeFileSync(join(dir, 'sideport.user.js'), script(firstVersion, firstBody));
    else writeFileSync(join(dir, 'README.md'), 'no script yet\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    const head = git('rev-parse', 'HEAD');
    return {
        dir, head,
        write: (version, body = 'x', eol = '\n') => writeFileSync(join(dir, 'sideport.user.js'), script(version, body).replace(/\n/g, eol)),
        guard: base => spawnSync(process.execPath, [GUARD, base], { cwd: dir, encoding: 'utf8' }),
        done: () => rmSync(dir, { recursive: true, force: true })
    };
}

const cases = [
    ['a bump passes', r => r.write('1.3.0', 'y'), 0],
    ['a change without a bump fails', r => r.write('1.2.0', 'y'), 1],
    ['no change and no bump passes', () => {}, 0],
    ['a lower version fails', r => r.write('1.1.9', 'y'), 1],
    ['a pre-release suffix fails', r => r.write('1.2.0-beta', 'y'), 1],
    ['a line-ending-only change passes', r => r.write('1.2.0', 'x', '\r\n'), 0],
    ['a longer version counts as higher (1.2.0.1)', r => r.write('1.2.0.1', 'y'), 0]
];

for (const [name, change, code] of cases) {
    test(`version guard: ${name}`, () => {
        const r = repo('1.2.0');
        try {
            change(r);
            const result = r.guard(r.head);
            assert.equal(result.status, code, `${result.stdout}${result.stderr}`);
        } finally {
            r.done();
        }
    });
}

test('version guard: a base without the script is skipped', () => {
    const r = repo(null);
    try {
        r.write('1.0.0');
        const result = r.guard(r.head);
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /skipped/);
    } finally {
        r.done();
    }
});

test('version guard: a base that can\'t be found fails instead of skipping', () => {
    const r = repo('1.2.0');
    try {
        r.write('1.2.0', 'changed without a bump');
        const result = r.guard('0123456789abcdef0123456789abcdef01234567');
        assert.equal(result.status, 1);
        assert.match(result.stderr, /can't be found/);
    } finally {
        r.done();
    }
});

test('version guard: no base (first push) is skipped', () => {
    const r = repo('1.2.0');
    try {
        assert.equal(r.guard('0000000000000000000000000000000000000000').status, 0);
    } finally {
        r.done();
    }
});
