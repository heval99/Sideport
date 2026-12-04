// Metadata lint (TEST-12), source registry contract (TEST-01) and wording lint (TEST-10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot, wait, SCRIPT_PATH } from './harness.mjs';

const SOURCE = readFileSync(SCRIPT_PATH, 'utf8').replace(/\r\n/g, '\n');
const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const CHANGELOG = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const header = SOURCE.slice(0, SOURCE.indexOf('// ==/UserScript=='));
const body = SOURCE.slice(header.length);
const meta = key => [...header.matchAll(new RegExp(`^// @${key}\\s+(.+)$`, 'gm'))].map(m => m[1].trim());
const CONNECT = meta('connect');
const isMorphe = url => /morphe|patches-list/.test(url);
const covered = host => CONNECT.some(entry => host === entry || host.endsWith(`.${entry}`));

// ---------------------------------------------------------------- TEST-12: metadata

test('metadata: identity and update fields are unchanged', () => {
    assert.deepEqual(meta('name'), ['Sideport']);
    assert.deepEqual(meta('namespace'), ['https://github.com/heval99/sideport']);
    assert.deepEqual(meta('updateURL'), ['https://raw.githubusercontent.com/heval99/sideport/main/sideport.user.js']);
    assert.deepEqual(meta('downloadURL'), ['https://raw.githubusercontent.com/heval99/sideport/main/sideport.user.js']);
    assert.deepEqual(meta('match'), ['https://play.google.com/*']);
});

test('metadata: every GM API used is granted, and every grant is used', () => {
    const used = new Set([...body.matchAll(/\bGM\.(\w+)/g)].map(m => m[1]));
    const granted = new Set(meta('grant').map(g => g.replace(/^GM\./, '')));
    assert.deepEqual([...used].sort(), [...granted].sort());
});

test('metadata: every @connect host is used by the code', () => {
    for (const host of CONNECT) assert.ok(body.includes(host), `@connect ${host} is never used`);
});

test('metadata: every host the script asks is covered by @connect (all checks, a click check, Morphe)', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? { status: 200, text: '{"bundles":[],"patches":[]}' } : { status: 404 }) });
    t.sp.saveSettings(s => { for (const id of Object.keys(s.sources)) s.sources[id] = true; });
    t.sp.openMenu('sources', false);
    await wait(200);
    for (const source of t.sp.SOURCES.filter(s => s.check === 'click')) await t.sp.startDownload(source, t.sp.state.mount.ctx);
    await t.sp.refreshPatchIndex({ force: true });
    const hosts = new Set(t.requests.map(r => new URL(r.details.url).hostname));
    assert.ok(hosts.size >= 4, [...hosts].join(', '));
    for (const host of hosts) assert.ok(covered(host), `${host} is not covered by @connect`);
    // APKPure's check follows a redirect to winudf.com, which needs its own @connect entry.
    assert.ok(covered('data.winudf.com'));
    t.window.close();
});

test('metadata: the description makes no count claim and names no mod sites', () => {
    const [description] = meta('description');
    assert.doesNotMatch(description, /\d+\s+sources/);
    assert.doesNotMatch(description, /\bmod/i);
});

test('metadata: @version matches the newest CHANGELOG entry', () => {
    const [version] = meta('version');
    const top = /^## (\S+)/m.exec(CHANGELOG)?.[1];
    assert.equal(top, version);
});

// ---------------------------------------------------------------- TEST-01: registry contract

test('registry: ids are unique and every source has the fields its kind needs', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? { status: 200, text: '{}' } : { status: 404 }) });
    const { SOURCES } = t.sp;
    const ctx = { packageId: 'com.example.app', encodedPackageId: 'com.example.app', appName: 'Example', isFree: true, sessionId: t.sp.state.sessionId };
    assert.equal(new Set(SOURCES.map(s => s.id)).size, SOURCES.length);
    for (const source of SOURCES) {
        const where = `source ${source.id}`;
        assert.ok(['direct', 'stores'].includes(source.group), `${where}: group ${source.group}`);
        for (const field of ['label', 'color', 'hint']) assert.ok(source[field], `${where}: no ${field}`);
        const kinds = [Boolean(source.resolve), Boolean(source.url)];
        assert.equal(kinds.filter(Boolean).length, 1, `${where}: needs exactly one of resolve (download row) or url (link row)`);
        if (source.resolve) {
            assert.equal(source.group, 'direct', `${where}: download rows belong in Direct download`);
            assert.ok(Array.isArray(source.hosts) && source.hosts.length, `${where}: a download row needs trusted hosts`);
            assert.equal(typeof source.page, 'function', `${where}: needs a site page`);
            assert.match(source.page(ctx), /^https:\/\//, where);
        } else {
            assert.match(typeof source.url === 'function' ? source.url(ctx) : source.url, /^https:\/\//, where);
        }
        if (source.probe) {
            assert.ok(['auto', 'click'].includes(source.check), `${where}: a check needs check: 'auto' or 'click'`);
            assert.equal(typeof source.checkHost, 'string', `${where}: a check needs checkHost (for the pause and the queue)`);
            assert.ok(source.resolve, `${where}: only download rows are checked`);
        } else {
            assert.equal(source.check, undefined, `${where}: check without a probe`);
        }
        // Only an on-click check may send cookies.
        if (source.cookies) assert.equal(source.check, 'click', `${where}: cookies only on a click`);
    }
    // JSON round trip: arrays made inside jsdom's window come from another realm.
    assert.deepEqual(JSON.parse(JSON.stringify(Object.keys(t.sp.getSettings().sources).sort())), JSON.parse(JSON.stringify(SOURCES.map(s => s.id).sort())));
    t.window.close();
});

// ---------------------------------------------------------------- TEST-10: wording

const BANNED = [
    [/Available\s*(?:·|\\u00b7)/, '"Available ·" claims more than a listing: use "Listed"'],
    [/Original APK/i, 'Sideport cannot know a file is original'],
    [/Official builds?/i, 'only the developer can call a build official'],
    [/Download started/, 'Sideport only opens the link: "Opened the download"'],
    [/\b(?:verified|guaranteed)\s+(?:safe|clean|genuine)/i, 'Sideport does not verify files'],
    [/\bsafe to install\b/i, 'Sideport does not verify files']
];

test('wording: the lint also catches the escaped spelling used in the script', () => {
    const escaped = `Available ${String.fromCharCode(92)}u00b7 v1`;
    assert.ok(BANNED[0][0].test(escaped));
    assert.ok(BANNED[0][0].test(`Available ${String.fromCharCode(0xb7)} v1`), 'and the plain character');
});

test('wording: no overclaims in the script or the README', () => {
    for (const [name, text] of [['sideport.user.js', body], ['README.md', README]]) {
        for (const [pattern, why] of BANNED) {
            const hit = pattern.exec(text);
            assert.ok(!hit, `${name}: "${hit?.[0]}" near "${text.slice(Math.max(0, (hit?.index || 0) - 60), (hit?.index || 0) + 40)}" (${why})`);
        }
    }
});

// ---------------------------------------------------------------- fixtures manifest

test('fixtures: every recording is listed in manifest.json with the request it answers, and nothing else is', async () => {
    const { readdirSync } = await import('node:fs');
    const dir = new URL('./fixtures/', import.meta.url);
    const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
    const listed = manifest.fixtures.map(entry => entry.file).sort();
    const present = readdirSync(dir).filter(name => name !== 'manifest.json').sort();
    assert.deepEqual(listed, present);
    for (const entry of manifest.fixtures) {
        assert.match(entry.request, /^https:\/\//, entry.file);
        assert.match(entry.captured, /^\d{4}-\d{2}-\d{2}$/, entry.file);
        assert.ok(covered(new URL(entry.request).hostname), `${entry.file}: its host is not in @connect`);
    }
});

// ---------------------------------------------------------------- layout guards (measured in Polypane at 320/500/1280 px)

test('layout: every source description fits two lines on a 320 px phone (46 characters)', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? { status: 200, text: '{}' } : { status: 404 }) });
    const ctx = { packageId: 'com.example.app', encodedPackageId: 'com.example.app', appName: 'Example', isFree: true };
    for (const source of t.sp.SOURCES) {
        const hint = typeof source.hint === 'function' ? source.hint(ctx) : source.hint;
        assert.ok(hint.length <= 46, `${source.id}: "${hint}" is ${hint.length} characters`);
    }
    t.window.close();
});

test('layout: right-to-left pages keep English text left to right, and phones hide the plain badges but not "Recommended"', () => {
    assert.match(body, /\.pas-root:dir\(rtl\) :is\([^)]*\.pas-row-sub[^)]*\.pas-filter[^)]*\) \{ direction: ltr; text-align: right; \}/);
    assert.match(body, /@media \(max-width: 420px\) \{\s*\.pas-row \.pas-badge:not\(\.pas-badge-rec\) \{ display: none; \}/);
    assert.match(body, /bundle\.recommended \? 'pas-badge-morphe pas-badge-rec'/);
});
