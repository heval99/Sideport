// Phase 1b (1.3.0): provider set, back-off, watchdog, cookie-less lookups and Morphe cache validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, wait, json, createStore, detailsPage } from './harness.mjs';

const isMorphe = url => /morphe|patches-list/.test(url);
const emptyMorphe = { status: 200, text: '{"bundles":[],"patches":[]}', headers: 'etag: "E"\r\n' };
const challenge = { status: 403, text: '<title>Just a moment...</title>' };
const fdroidOk = pkg => json({ packageName: pkg, suggestedVersionCode: 3, packages: [{ versionName: '1.0', versionCode: 3 }] });
const sourceRequests = t => t.requests.filter(r => !isMorphe(r.details.url));
const hostOf = url => new URL(url).hostname;

// ---------------------------------------------------------------- I3: provider set

test('I3: only F-Droid-format repos are checked in the background; nothing goes to APKPure, APKCombo, Aptoide or Uptodown', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.saveSettings(s => { s.sources['fdroid-archive'] = true; });
    t.sp.openMenu('sources', false);
    await wait(200);
    const hosts = new Set(sourceRequests(t).map(r => hostOf(r.details.url)));
    assert.deepEqual([...hosts].sort(), ['apt.izzysoft.de', 'f-droid.org']);
    assert.deepEqual([...t.sp.autoCheckedSources(t.sp.state.mount.ctx).map(s => s.id)].sort(), ['fdroid', 'fdroid-archive', 'guardian', 'izzy']);
    t.window.close();
});

test('I3: APKCombo and Aptoide are link rows; the APKPure APK row opens the file link without asking first', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('sources', false);
    await wait(100);
    for (const id of ['apkcombo', 'aptoide']) {
        const row = t.document.querySelector(`.pas-item[data-id="${id}"] a.pas-row`);
        assert.ok(row, `${id} is a link`);
        assert.match(row.href, id === 'apkcombo' ? /^https:\/\/apkcombo\.com\// : /^https:\/\/en\.aptoide\.com\//);
    }
    const uptodown = t.document.querySelector('.pas-item[data-id="uptodown"] a.pas-row');
    assert.match(uptodown.href, /^https:\/\/en\.uptodown\.com\/android\/search\?query=com\.example\.app$/);
    const before = t.requests.length;
    await t.sp.startDownload(t.sp.SOURCE_BY_ID.get('apkpure'), t.sp.state.mount.ctx);
    assert.equal(t.requests.length, before, 'no lookup before opening');
    assert.ok(t.harness.opened.includes('https://d.apkpure.com/b/APK/com.example.app?version=latest'));
    t.window.close();
});

test('I3: the XAPK row is checked once, on click, with cookies; Re-check does not ask it', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : d.url.includes('apkpure') ? { status: 404 } : { status: 404 }) });
    t.sp.openMenu('sources', false);
    await wait(100);
    t.document.querySelector('.pas-footer [title="Re-check availability"]').click();
    await wait(100);
    assert.equal(t.requests.filter(r => r.details.url.includes('apkpure')).length, 0);
    await t.sp.startDownload(t.sp.SOURCE_BY_ID.get('apkpure-xapk'), t.sp.state.mount.ctx);
    const heads = t.requests.filter(r => r.details.url.includes('d.apkpure.com/b/XAPK/'));
    assert.equal(heads.length, 1);
    assert.equal(heads[0].details.method, 'HEAD');
    assert.equal(heads[0].details.anonymous, false, 'the one request on the cookie list');
    assert.match(t.document.querySelector('.pas-item[data-id="apkpure-xapk"] .pas-row-sub').textContent, /Not found/);
    t.window.close();
});

test('I5: every other request (source checks and Morphe) goes without cookies', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : d.url.includes('f-droid.org/api') ? fdroidOk('com.example.app') : { status: 404 }) });
    t.sp.openMenu('sources', false);
    await wait(200);
    await t.sp.startDownload(t.sp.SOURCE_BY_ID.get('izzy'), t.sp.state.mount.ctx);
    await t.sp.refreshPatchIndex({ force: true });
    const others = t.requests.filter(r => !r.details.url.includes('d.apkpure.com'));
    assert.ok(others.length >= 5, `${others.length} requests`);
    assert.ok(others.every(r => r.details.anonymous === true), others.filter(r => r.details.anonymous !== true).map(r => r.details.url).join(', '));
    t.window.close();
});

test('I3: a paid app shows no direct rows at all, link rows included', async () => {
    const html = detailsPage('com.example.app', 'Paid', { price: '4.99' });
    const t = await boot({ html, route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('sources', false);
    await wait(100);
    for (const id of ['apkpure', 'apkpure-xapk', 'apkcombo', 'aptoide', 'fdroid']) {
        assert.equal(t.document.querySelector(`.pas-item[data-id="${id}"]`), null, id);
    }
    assert.ok(t.document.querySelector('.pas-item[data-id="apkmirror"]'), 'store links stay');
    assert.equal(sourceRequests(t).length, 0, 'no checks for a paid app');
    t.window.close();
});

test('X1: the modded-APK section is gone, and an old "showMods" setting is ignored', async () => {
    const store = createStore();
    store.set('sideport-settings-v1', { showMods: true, showPatches: true, autoCheck: true, openInNewTab: true, sources: {} });
    const t = await boot({ store, route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('sources', false);
    assert.equal(t.document.querySelector('[data-group="mods"]'), null);
    assert.equal('showMods' in t.sp.getSettings(), false);
    assert.equal(t.sp.SOURCES.some(s => s.group === 'mods'), false);
    t.sp.openMenu('settings', false);
    assert.ok(![...t.document.querySelectorAll('.pas-switch')].some(l => /modded/i.test(l.textContent)));
    t.window.close();
});

// ---------------------------------------------------------------- I1 / CA-01: back-off

test('CA-01 (TEST-06): 10 menu opens against a Cloudflare 403 send one request per site, not 80', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : challenge) });
    for (let i = 0; i < 10; i += 1) {
        t.sp.openMenu('sources', false);
        await wait(60);
        t.sp.closeMenu(false);
    }
    const perUrl = new Map();
    for (const r of sourceRequests(t)) perUrl.set(r.details.url, (perUrl.get(r.details.url) || 0) + 1);
    console.log(`# requests after 10 opens: ${sourceRequests(t).length}`, JSON.stringify([...perUrl]));
    // F-Droid once, IzzyOnDroid once; Guardian shares IzzyOnDroid's host, which is paused by then.
    assert.equal(sourceRequests(t).length, 2);
    assert.deepEqual([...new Set(sourceRequests(t).map(r => hostOf(r.details.url)))].sort(), ['apt.izzysoft.de', 'f-droid.org']);
    assert.match(t.document.querySelector('.pas-item[data-id="guardian"] .pas-row-sub').textContent, /^Paused after an error/);
    t.window.close();
});

test('I1: pause lengths: challenge 5 min, 403 1 h, 429 with Retry-After as asked (capped at 1 h), errors double', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    const { sp } = t;
    // userAction: a paused site is only asked again on a click, which is how a second failure in a row happens.
    const pauseAfter = async (reply, userAction = false) => {
        t.harness.route = d => (isMorphe(d.url) ? emptyMorphe : reply);
        sp.probeCache.clear();
        await sp.getProbe(sp.state.mount.ctx, sp.SOURCE_BY_ID.get('fdroid'), { userAction });
        return Math.round((sp.hostBackoff.get('f-droid.org').until - Date.now()) / 60000);
    };
    sp.hostBackoff.clear();
    assert.equal(await pauseAfter(challenge), 5);
    sp.hostBackoff.clear();
    assert.equal(await pauseAfter({ status: 403, text: 'Forbidden' }), 60);
    sp.hostBackoff.clear();
    assert.equal(await pauseAfter({ status: 429, headers: 'retry-after: 1200\r\n' }), 20);
    sp.hostBackoff.clear();
    assert.equal(await pauseAfter({ status: 503, headers: 'retry-after: 999999\r\n' }), 60, 'capped');
    sp.hostBackoff.clear();
    const date = new Date(Date.now() + 7 * 60e3).toUTCString();
    assert.equal(await pauseAfter({ status: 429, headers: `retry-after: ${date}\r\n` }), 7, 'HTTP-date form');
    sp.hostBackoff.clear();
    assert.equal(await pauseAfter({ status: 500 }), 2);
    assert.equal(await pauseAfter({ status: 500 }), 2, 'a background check while paused sends nothing and changes nothing');
    assert.equal(await pauseAfter({ status: 500 }, true), 4, 'a second failure in a row doubles');
    assert.equal(await pauseAfter({ error: 'net::ERR_TIMED_OUT timeout' }, true), 8);
    for (let i = 0; i < 5; i += 1) await pauseAfter({ status: 502 }, true);
    assert.equal(await pauseAfter({ status: 502 }, true), 30, 'up to 30 minutes');
    t.window.close();
});

test('I1: a click asks a paused site anyway and clears the pause when it answers', async () => {
    let blocked = true;
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : d.url.includes('f-droid.org/api') ? (blocked ? challenge : fdroidOk('com.example.app')) : { status: 404 }) });
    t.sp.openMenu('sources', false);
    await wait(100);
    assert.ok(t.sp.hostBackoff.has('f-droid.org'));
    blocked = false;
    await t.sp.startDownload(t.sp.SOURCE_BY_ID.get('fdroid'), t.sp.state.mount.ctx);
    assert.ok(t.harness.opened.includes('https://f-droid.org/repo/com.example.app_3.apk'));
    assert.equal(t.sp.hostBackoff.has('f-droid.org'), false);
    t.window.close();
});

test('I1: the pause ends on its own', async () => {
    // Waits on the recorded pause rather than fixed sleeps, so a slow machine can't make it flaky.
    const t = await boot({
        replace: [['const BACKOFF_CHALLENGE_MS = 5 * 60 * 1000;', 'const BACKOFF_CHALLENGE_MS = 1000;']],
        route: d => (isMorphe(d.url) ? emptyMorphe : challenge)
    });
    const until = async (check, ms = 3000) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await wait(10); return check(); };
    t.sp.openMenu('sources', false);
    assert.ok(await until(() => t.sp.hostBackoff.has('f-droid.org') && t.sp.hostBackoff.has('apt.izzysoft.de')), 'both sites paused');
    const after1 = sourceRequests(t).length;
    const pausedUntil = Math.min(...[...t.sp.hostBackoff.values()].map(entry => entry.until));
    t.sp.closeMenu(false);
    t.sp.openMenu('sources', false);
    await wait(30);
    if (Date.now() < pausedUntil) assert.equal(sourceRequests(t).length, after1, 'still paused');
    t.sp.closeMenu(false);
    await until(() => Date.now() > pausedUntil + 20, 2000);
    t.sp.openMenu('sources', false);
    assert.ok(await until(() => sourceRequests(t).length > after1), 'asked again after the pause');
    t.window.close();
});

test('I1: one request at a time to IzzyOnDroid\'s host', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404, delay: 80 }) });
    t.sp.saveSettings(s => { s.sources['fdroid-archive'] = true; });
    t.sp.openMenu('sources', false);
    await wait(20);
    const izzyInFlight = () => t.requests.filter(r => hostOf(r.details.url) === 'apt.izzysoft.de' && !r.settled && !r.aborted).length;
    let most = 0;
    for (let i = 0; i < 30; i += 1) {
        most = Math.max(most, izzyInFlight());
        await wait(10);
    }
    assert.equal(most, 1);
    assert.equal(t.requests.filter(r => hostOf(r.details.url) === 'apt.izzysoft.de').length, 3, 'all three still run, one after another');
    t.window.close();
});

// ---------------------------------------------------------------- CA-10: watchdog

test('CA-10 (TEST-07): a request the manager never finishes times out anyway and frees its slot', async () => {
    const t = await boot({
        replace: [['const REQUEST_TIMEOUT_MS = 12000;', 'const REQUEST_TIMEOUT_MS = 100;'], ['const WATCHDOG_MARGIN_MS = 2000;', 'const WATCHDOG_MARGIN_MS = 50;']],
        route: d => (isMorphe(d.url) ? emptyMorphe : 'hang')
    });
    t.sp.openMenu('sources', false);
    await wait(400);
    const row = t.document.querySelector('.pas-item[data-id="fdroid"] .pas-row-sub').textContent;
    assert.equal(row, 'Couldn’t check · Timed out');
    assert.equal(t.sp.activeProbes(), 0);
    assert.ok(t.requests.filter(r => !isMorphe(r.details.url)).every(r => r.aborted), 'the hung requests were aborted');
    t.window.close();
});

// ---------------------------------------------------------------- I7 / CA-03: damaged Morphe cache

const BAD_PARTS = {
    'app without bundles': { apps: { 'com.example.app': { name: 'X' } } },
    'bundles not an array': { apps: { 'com.example.app': { name: 'X', bundles: 'nope' } } },
    'apps an array': { apps: [1, 2] },
    'bundle without versions': { apps: { 'com.example.app': { name: 'X', bundles: [{ bundle: 'B', patches: 2 }] } } },
    'string entries': { apps: { 'com.example.app': 'x' } },
    'null entry': { apps: { 'com.example.app': null } },
    'too many apps': { apps: Object.fromEntries(Array.from({ length: 20001 }, (_, i) => [`p.a${i}`, { bundles: [] }])) }
};

for (const [name, community] of Object.entries(BAD_PARTS)) {
    test(`CA-03 (TEST-08): a stored patch list with ${name} never stops the menu; the next check is unconditional`, async () => {
        const store = createStore();
        store.set('sideport-patch-meta-v4', { fetchedAt: Date.now(), communityEtag: '"A"', officialEtag: '"B"' });
        store.set('sideport-patch-data-v4', { community: { etag: '"A"', ...community }, official: { etag: '"B"', apps: {} } });
        const t = await boot({ store, route: d => (d.headers?.['If-None-Match'] ? { status: 304 } : isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
        await wait(150);
        t.sp.openMenu('sources', false);
        assert.equal(t.sp.state.menu.open, true);
        assert.deepEqual(t.errors, []);
        const morphe = t.requests.filter(r => isMorphe(r.details.url));
        assert.ok(morphe.length >= 2, 'the list was downloaded again');
        assert.ok(morphe.every(r => !r.details.headers?.['If-None-Match']), 'without the stored ETags');
        assert.equal(store.get('sideport-patch-data-v4').community.apps['com.example.app'], undefined);
        t.window.close();
    });
}

test('I7: a damaged entry in memory means "no patches", not an exception', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.setPatchIndex({ fetchedAt: Date.now(), community: { apps: { 'com.example.app': { get bundles() { throw new Error('boom'); } } } }, official: { apps: {} } });
    assert.equal(t.sp.patchInfo('com.example.app'), null);
    assert.equal(t.sp.patchInfo('__proto__'), null);
    t.window.close();
});

// ---------------------------------------------------------------- I4 / I5: wording and disclosure

test('I5: the auto-check setting says what it sends and to whom', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('settings', false);
    const row = [...t.document.querySelectorAll('.pas-switch')].find(l => l.textContent.startsWith('Check availability automatically'));
    assert.match(row.textContent, /F-Droid and IzzyOnDroid/);
    assert.match(row.textContent, /package ID, your IP address and the time/);
    assert.match(row.textContent, /only contacted when you click/);
    t.window.close();
});

test('I4: the direct section carries the honesty line', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('sources', false);
    const note = t.document.querySelector('[data-group="direct"] .pas-note');
    assert.equal(note.textContent, 'Sideport checks what each site lists, not the files themselves.');
    t.window.close();
});

// ---------------------------------------------------------------- CA-02 (fixed in phase 1c)

test('CA-02 (TEST-04/05): a price that renders after the menu opened hides direct rows and stops a download', { todo: 'phase 1c price model' }, async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('sources', false);
    t.document.querySelector('[data-item-id] button').textContent = '€4.99';
    await t.sp.startDownload(t.sp.SOURCE_BY_ID.get('apkpure'), t.sp.state.mount.ctx);
    const opened = t.harness.opened.length;
    t.window.close();
    assert.equal(opened, 0);
});

test('CA-03: a damaged list written by another tab mid-session is dropped on "Update patch list"; the next check has no ETag', async () => {
    const store = createStore();
    const route = d => (d.headers?.['If-None-Match'] ? { status: 304 } : isMorphe(d.url) ? emptyMorphe : { status: 404 });
    const t = await boot({ store, route });
    await wait(150);
    assert.ok(t.sp.getPatchIndexVar(), 'a good list is loaded');
    store.set('sideport-patch-meta-v4', { fetchedAt: Date.now() + 1000, communityEtag: '"X"', officialEtag: '"Y"' });
    store.set('sideport-patch-data-v4', { community: { etag: '"X"', apps: { 'com.example.app': { name: 'X' } } }, official: { etag: '"Y"', apps: {} } });
    await t.sp.refreshPatchIndex({ force: true });
    t.sp.openMenu('sources', false);
    assert.equal(t.sp.state.menu.open, true);
    assert.deepEqual(t.errors, []);
    assert.equal(store.get('sideport-patch-data-v4')?.community?.apps?.['com.example.app'], undefined, 'the bad record is gone');
    t.window.close();
});
