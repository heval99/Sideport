// Phase 1a (1.2.1) quick wins from docs/sideport-research/12-implementation-roadmap.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot, wait, fixture, createStore, widgetHtml, SCRIPT_PATH } from './harness.mjs';

const SOURCE = readFileSync(SCRIPT_PATH, 'utf8');
const isMorphe = url => /morphe|patches-list/.test(url);
const emptyMorphe = { status: 200, text: '{"bundles":[],"patches":[]}' };
const PKG = 'com.example.app';
// Values made inside jsdom's window come from another realm; deepEqual compares them as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value ?? null));

// A small bundles.json in Morphe's current shape: compatibilities indexed by compatiblePackagesKey.
function communityJson({ targets, bundles }) {
    return JSON.stringify({
        compatibilities: [[{ packageName: PKG, name: 'Example', targets }]],
        bundles: bundles.map(b => ({ patches: [{ name: 'A', compatiblePackagesKey: 0 }, { name: 'B', compatiblePackagesKey: 0 }], ...b }))
    });
}
const officialJson = targets => JSON.stringify({ patches: [{ name: 'X', compatiblePackages: [{ packageName: PKG, name: 'Example', targets }] }] });

// ---------------------------------------------------------------- PR-03: Guardian's S3 bucket

test('PR-03: the Guardian Signal build on S3 is trusted, other S3 buckets are not', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    const { sp } = t;
    const html = fixture('izr_guardian_org.thoughtcrime.securesms.html');
    const found = sp.scanRepoPage(html, 'https://apt.izzysoft.de/fdroid/index/apk/org.thoughtcrime.securesms?repo=guardian');
    const hosts = sp.SOURCE_BY_ID.get('guardian').hosts;
    assert.match(found.apk.href, /^https:\/\/s3\.amazonaws\.com\/guardianproject\//);
    assert.equal(sp.isAllowedHost(found.apk.href, hosts), true);
    const ok = url => sp.isAllowedHost(url, hosts);
    assert.equal(ok('https://s3.dualstack.us-east-1.amazonaws.com/guardianproject/fdroid/repo/x.apk'), true);
    assert.equal(ok('https://s3.amazonaws.com/evil/x.apk'), false);
    assert.equal(ok('https://s3.amazonaws.com/guardianprojectevil/x.apk'), false);
    // Virtual-hosted buckets: a path-prefix entry must match the host exactly, not as a suffix.
    assert.equal(ok('https://evil.s3.amazonaws.com/guardianproject/x.apk'), false);
    assert.equal(ok('https://evil.s3.dualstack.us-east-1.amazonaws.com/guardianproject/x.apk'), false);
    assert.equal(ok('https://s3.amazonaws.com/guardianproject/../evil/x.apk'), false);
    t.window.close();
});

// ---------------------------------------------------------------- VI-01: one "v"

test('VI-01: a version that already starts with "v" is shown with one', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 200, text: fixture('iz_in.sunilpaulmathew.izzyondroid.json') }) });
    const { sp } = t;
    assert.equal(sp.displayVersion('v0.14'), 'v0.14');
    assert.equal(sp.displayVersion('V2.0'), 'v2.0');
    assert.equal(sp.displayVersion('0.14'), 'v0.14');
    assert.equal(sp.displayVersion('vanilla-1'), 'vvanilla-1', 'only a "v" before a digit is a prefix');
    const pkg = 'in.sunilpaulmathew.izzyondroid';
    const result = await sp.SOURCE_BY_ID.get('izzy').probe({ packageId: pkg, encodedPackageId: pkg, sessionId: sp.state.sessionId, isFree: true });
    assert.equal(result.version, 'v0.14', 'the stored value stays as the source gave it');
    assert.equal(result.data.files[0].label, 'APK · v0.14');
    t.window.close();
});

// ---------------------------------------------------------------- MO-01/MO-02: stable versions, "up to N"

test('MO-01: the newest stable version is named, experimental ones are kept apart', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    const { sp } = t;
    const community = sp.buildCommunityIndex(JSON.parse(communityJson({
        targets: [{ version: '20.1', isExperimental: true }, { version: '19.5' }, { version: '19.4' }],
        bundles: [{ source: 'github', repo: 'someone/patches', name: 'Some patches', author: 'someone' }]
    })));
    const entry = community[PKG].bundles[0];
    assert.deepEqual(plain(entry.versions), ['19.5', '19.4']);
    assert.deepEqual(plain(entry.experimental), ['20.1']);
    assert.equal(sp.targetVersions(entry), 'for v19.5');
    assert.equal(sp.targetVersions(entry, true), 'for v19.5 / v19.4; experimental: v20.1');

    // Only experimental targets: name the newest and say so (never "any version").
    const onlyExperimental = sp.buildOfficialIndex(JSON.parse(officialJson([{ version: '21.0', isExperimental: true }])))[PKG];
    assert.deepEqual(plain(onlyExperimental.versions), []);
    assert.equal(sp.targetVersions(onlyExperimental), 'for v21.0 (experimental)');

    // A version one patch calls stable and another experimental counts as stable.
    const mixed = sp.buildCommunityIndex({
        compatibilities: [[{ packageName: PKG, targets: [{ version: '3.0', isExperimental: true }] }], [{ packageName: PKG, targets: [{ version: '3.0' }] }]],
        bundles: [{ source: 'github', repo: 'a/b', patches: [{ name: 'A', compatiblePackagesKey: 0 }, { name: 'B', compatiblePackagesKey: 1 }] }]
    })[PKG].bundles[0];
    assert.deepEqual(plain([mixed.versions, mixed.experimental]), [['3.0'], null]);

    // The older {pkg: [versions]} shape has no experimental flag.
    const legacy = sp.buildCommunityIndex({ compatibilities: [{ [PKG]: ['1.0'] }], bundles: [{ repo: 'a/b', patches: [{ name: 'A', compatibilityKey: 0 }] }] })[PKG].bundles[0];
    assert.deepEqual(plain([legacy.versions, legacy.experimental]), [['1.0'], null]);
    t.window.close();
});

test('MO-02: the chip, the rows and the tooltip say "up to N"', async () => {
    const route = d => (d.url.includes('bundles')
        ? { status: 200, text: communityJson({ targets: [{ version: '19.5' }], bundles: [{ source: 'github', repo: 'someone/patches', name: 'Some patches', author: 'someone' }] }) }
        : d.url.includes('patches-list') ? { status: 200, text: officialJson([{ version: '19.5' }]) } : { status: 404 });
    const t = await boot({ route });
    await wait(200);
    const chip = t.document.querySelector('.pas-chip');
    assert.equal(chip.querySelector('span').textContent, 'Morphe · up to 2 patches');
    assert.match(chip.title, /up to 1 patch, for v19\.5/);
    assert.match(chip.title, /up to 2 patches, for v19\.5/);
    const rows = t.sp.patchSources({ packageId: PKG, encodedPackageId: PKG });
    assert.deepEqual(plain(rows.map(r => r.hint)), ['up to 1 patch · for v19.5', 'by someone · up to 2 patches · for v19.5']);
    t.window.close();
});

// ---------------------------------------------------------------- RK-13: storage key bump

test('RK-13: a warm v3 cache answered with 304 does not survive the update; the v3 keys are emptied', async () => {
    const store = createStore();
    // What 1.2.0 stored: an experimental version mixed into `versions`, and ETags that would get a 304.
    store.set('sideport-patch-meta-v3', { fetchedAt: Date.now(), communityEtag: '"A"', officialEtag: '"B"' });
    store.set('sideport-patch-data-v3', {
        community: { etag: '"A"', apps: { [PKG]: { name: 'Example', inStore: false, bundles: [{ bundle: 'Old', author: '', repo: 'x/y', patches: 2, versions: ['20.1', '19.5'] }] } } },
        official: { etag: '"B"', apps: {} }
    });
    const route = d => {
        if (d.headers?.['If-None-Match']) return { status: 304 };
        if (d.url.includes('bundles')) return { status: 200, headers: 'etag: "A"\r\n', text: communityJson({ targets: [{ version: '20.1', isExperimental: true }, { version: '19.5' }], bundles: [{ source: 'github', repo: 'x/y', name: 'New' }] }) };
        if (d.url.includes('patches-list')) return { status: 200, headers: 'etag: "B"\r\n', text: officialJson([]) };
        return { status: 404 };
    };
    const t = await boot({ store, route });
    await wait(200);
    assert.equal(t.sp.PATCH_META_KEY, 'sideport-patch-meta-v4');
    assert.equal(t.requests.filter(r => r.details.headers?.['If-None-Match']).length, 0, 'the first v4 check is unconditional');
    assert.equal(store.get('sideport-patch-meta-v3'), null);
    assert.equal(store.get('sideport-patch-data-v3'), null);
    const row = t.sp.patchSources({ packageId: PKG, encodedPackageId: PKG }).find(r => r.id.startsWith('morphe-') && r.id !== 'morphe-official');
    assert.equal(row.label, 'New');
    assert.match(row.hint, /for v19\.5$/);
    assert.deepEqual(plain(store.get('sideport-patch-data-v4').community.apps[PKG].bundles[0].experimental), ['20.1']);
    t.window.close();
});

test('RK-13: v3 keys rewritten by a tab still on 1.2.0 are emptied on the next load, even with a warm v4 cache', async () => {
    const store = createStore();
    store.set('sideport-patch-meta-v4', { fetchedAt: Date.now(), communityEtag: '"A"', officialEtag: '"B"' });
    store.set('sideport-patch-data-v4', { community: { etag: '"A"', apps: {} }, official: { etag: '"B"', apps: {} } });
    store.set('sideport-patch-meta-v3', { fetchedAt: Date.now(), communityEtag: '"A"', officialEtag: '"B"' });
    store.set('sideport-patch-data-v3', { community: { etag: '"A"', apps: {} }, official: { etag: '"B"', apps: {} } });
    const t = await boot({ store, route: () => ({ status: 304 }) });
    await wait(100);
    assert.equal(store.get('sideport-patch-meta-v3'), null);
    assert.equal(store.get('sideport-patch-data-v3'), null);
    assert.ok(store.get('sideport-patch-data-v4'), 'the current list is kept');
    t.window.close();
});

// ---------------------------------------------------------------- SEC: spoof-proof "Recommended"

test('Recommended: only the GitHub repo earns the badge, and the row shows that repo', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    const { sp } = t;
    assert.equal(sp.isRecommendedBundle({ source: 'github', repo: 'crimera/piko' }), true);
    assert.equal(sp.isRecommendedBundle({ source: 'github', repo: 'SysAdminDoc/HushGram' }), true, 'owner wildcard kept');
    assert.equal(sp.isRecommendedBundle({ source: 'codeberg', repo: 'crimera/piko' }), false);
    assert.equal(sp.isRecommendedBundle({ source: null, repo: 'crimera/piko' }), false);
    assert.equal(sp.isRecommendedBundle({ source: 'github', repo: 'evil/piko' }), false);

    const community = sp.buildCommunityIndex(JSON.parse(communityJson({
        targets: [{ version: '1.0' }],
        bundles: [
            { source: 'codeberg', repo: 'crimera/piko', name: 'Piko', author: 'crimera' },
            { source: 'github', repo: 'evil/fake', name: 'Piko', author: 'crimera' },
            { source: 'github', repo: 'crimera/piko', name: 'Piko', author: 'crimera' }
        ]
    })));
    sp.setPatchIndex({ fetchedAt: Date.now(), community: { apps: community }, official: { apps: {} } });
    const rows = sp.patchSources({ packageId: PKG, encodedPackageId: PKG });
    const recommended = rows.filter(r => r.badge === 'Recommended');
    assert.equal(recommended.length, 1);
    assert.equal(recommended[0].url, 'https://github.com/crimera/piko');
    assert.match(recommended[0].hint, /^crimera\/piko · /);
    assert.ok(rows.filter(r => r.badge === 'Patch').every(r => r.hint.startsWith('by crimera · ')));
    t.window.close();
});

// ---------------------------------------------------------------- UX: Escape, lang

test('UX: Escape clears a typed filter first, then closes the menu', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.sp.openMenu('sources', false);
    const menu = t.sp.state.menu;
    menu.filter.value = 'fdroid';
    menu.filter.dispatchEvent(new t.window.Event('input'));
    assert.ok([...menu.body.querySelectorAll('.pas-item')].some(item => item.hidden));
    const escape = () => menu.filter.dispatchEvent(new t.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    escape();
    assert.equal(menu.filter.value, '');
    assert.equal(menu.open, true);
    assert.ok([...menu.body.querySelectorAll('.pas-item')].every(item => !item.hidden));
    escape();
    assert.equal(menu.open, false);
    t.window.close();
});

test('UX: Sideport\'s English UI is marked lang="en" on Play pages in other languages', async () => {
    const t = await boot({ route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    t.document.documentElement.lang = 'de';
    t.sp.openMenu('sources', false);
    const roots = [...t.document.querySelectorAll('.pas-root')];
    assert.ok(roots.length >= 2);
    assert.ok(roots.every(root => root.getAttribute('lang') === 'en'), roots.map(r => r.className).join(', '));
    t.window.close();
});

// ---------------------------------------------------------------- Reset clears the patch list

test('Reset also forgets the stored patch list, and the next check is unconditional', async () => {
    const store = createStore();
    const route = d => {
        if (d.headers?.['If-None-Match']) return { status: 304 };
        if (d.url.includes('bundles')) return { status: 200, headers: 'etag: "A"\r\n', text: communityJson({ targets: [{ version: '1.0' }], bundles: [{ source: 'github', repo: 'a/b', name: 'B' }] }) };
        if (d.url.includes('patches-list')) return { status: 200, headers: 'etag: "B"\r\n', text: officialJson([]) };
        return { status: 404 };
    };
    const t = await boot({ store, route });
    await wait(200);
    assert.ok(store.get('sideport-patch-data-v4'));
    const before = t.requests.length;
    t.sp.openMenu('settings', false);
    const reset = [...t.document.querySelectorAll('.pas-footer .pas-text-btn')].find(b => b.textContent === 'Reset');
    reset.click();
    reset.click();
    await wait(200);
    const after = t.requests.slice(before).filter(r => isMorphe(r.details.url));
    assert.equal(after.length, 2, 'both parts downloaded again');
    assert.ok(after.every(r => !r.details.headers?.['If-None-Match']), 'no ETag sent, so no 304 can keep a missing data record');
    assert.ok(store.get('sideport-patch-data-v4')?.community?.apps?.[PKG], 'the data record is written again');
    assert.ok(t.document.querySelector('.pas-chip'), 'the chip comes back');
    t.window.close();
});

// ---------------------------------------------------------------- SEC-16: diagnostics without other apps' ids

test('SEC-16: diagnostics on a search page name no app and copy no page text', async () => {
    const ids = ['com.secret.one', 'com.secret.two', 'com.secret.three'];
    const html = `<!doctype html><html><body><main>${ids.map(id => `<div>${widgetHtml(id, `Install ${id} for you@example.com`)}</div>`).join('')}</main></body></html>`;
    const t = await boot({ url: 'https://play.google.com/store/search?q=private+words&c=apps', html, route: d => (isMorphe(d.url) ? emptyMorphe : { status: 404 }) });
    const info = t.sp.collectDiagnostics();
    const text = JSON.stringify(info);
    for (const id of ids) assert.ok(!text.includes(id), `${id} leaked`);
    assert.ok(!text.includes('example.com') && !text.includes('private'), text);
    assert.deepEqual(plain(Object.keys(info.widgets).sort()), ['found', 'hidden']);
    assert.equal(info.widgets.found, 3);
    assert.equal(info.package, null);
    t.window.close();

    const d = await boot({ route: r => (isMorphe(r.url) ? emptyMorphe : { status: 404 }) });
    assert.equal(d.sp.collectDiagnostics().package, PKG, 'on an app page the app itself is still reported');
    d.window.close();
});

// ---------------------------------------------------------------- contrast tokens

test('contrast: controls use the 3:1 outline token, Ko-fi uses dark text, the chip hover darkens', () => {
    assert.match(SOURCE, /--pas-control-outline: #747775;/);
    assert.match(SOURCE, /--pas-control-outline: #8e918f;/);
    assert.match(SOURCE, /\.pas-filter \{[^}]*border: 1px solid var\(--pas-control-outline\)/);
    assert.match(SOURCE, /\.pas-switch input \{[^}]*border: 2px solid var\(--pas-control-outline\)/);
    assert.match(SOURCE, /\.pas-support-filled \{[^}]*color: #1f1f1f;/);
    assert.match(SOURCE, /\.pas-chip::after \{[^}]*background: #000;/);
});
