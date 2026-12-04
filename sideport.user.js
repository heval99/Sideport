// ==UserScript==
// @name         Sideport
// @namespace    https://github.com/heval99/sideport
// @version      1.3.0
// @description  Get any Google Play app as an APK: direct downloads, APK stores and mirrors, Morphe patches and open-source alternatives — one button on every app page.
// @author       heval99
// @license      PolyForm-Noncommercial-1.0.0
// @homepageURL  https://github.com/heval99/sideport
// @supportURL   https://github.com/heval99/sideport/issues
// @contributionURL https://ko-fi.com/heval99
// @updateURL    https://raw.githubusercontent.com/heval99/sideport/main/sideport.user.js
// @downloadURL  https://raw.githubusercontent.com/heval99/sideport/main/sideport.user.js
// @icon         data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%230b57d0'/%3E%3Cpath d='M32 13v25M21 28l11 11 11-11' fill='none' stroke='%23fff' stroke-width='6' stroke-linecap='round' stroke-linejoin='round'/%3E%3Crect x='16' y='45' width='32' height='6' rx='3' fill='%23fff'/%3E%3C/svg%3E
// @match        https://play.google.com/*
// @run-at       document-idle
// @noframes
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.registerMenuCommand
// @grant        GM.setClipboard
// @grant        GM.info
// @connect      apkpure.com
// @connect      winudf.com
// @connect      f-droid.org
// @connect      apt.izzysoft.de
// @connect      morphe-patches.software
// @connect      raw.githubusercontent.com
// ==/UserScript==

// Sideport by heval99 — https://github.com/heval99/sideport
// Credits: the Google Play install-button detection and the price-tag check are adapted from
// "Direct download from Google Play" by StephenP (https://greasyfork.org/scripts/33005).

(function () {
    'use strict';

    // Two copies of the script (e.g. installed from GitHub and from Greasy Fork) would each add a button and remove
    // the other's on every navigation. The first one to run claims the page.
    if (document.documentElement.dataset.sideport) return;
    document.documentElement.dataset.sideport = 'running';

    const LOG_PREFIX = '[Sideport]';
    const REQUEST_TIMEOUT_MS = 12000;
    const RENDER_THROTTLE_MS = 150;
    const RETRY_DELAY_MS = 400;
    const RESET_CONFIRM_MS = 4000;      // how long "Reset all settings?" waits for the confirming second click
    const SETTLE_MS = 2500;        // how long to wait for Play's install button before using a fallback anchor
    const GIVE_UP_MS = 20000;
    const MOUNT_STRATEGIES = ['inline', 'row', 'heading', 'banner'];
    const CHURN_LIMIT = 5;              // removals within CHURN_WINDOW_MS before trying the next mount spot
    const CHURN_WINDOW_MS = 10000;
    const THROTTLE_AFTER_REMOUNTS = 30; // after this many removals on one page, remount at most once a second
    const PROBE_CONCURRENCY = 8;        // every check goes to a different site, so fast ones needn't queue behind slow ones
    const PROBE_CACHE_LIMIT = 400;      // availability answers kept per tab (about 45 apps' worth)
    const MISSING_RESULT_TTL_MS = 10 * 60 * 1000;   // "not found" answers are re-checked after this
    const OK_RESULT_TTL_MS = 30 * 60 * 1000;        // "available" answers (and their versions) are re-checked after this
    const DOWNLOAD_FRESH_MS = 10 * 60 * 1000;       // older file links are fetched again before a download uses them
    // Some managers ignore `timeout` (Tampermonkey documents that `anonymous` switches it to fetch mode, where the
    // timeout doesn't apply on Chrome), so Sideport gives up on a request itself this long after its timeout.
    const WATCHDOG_MARGIN_MS = 2000;
    // After a failed check, a site isn't asked again in the background for a while (a click or Re-check still asks):
    const BACKOFF_CHALLENGE_MS = 5 * 60 * 1000;     // a Cloudflare check
    const BACKOFF_DENIED_MS = 60 * 60 * 1000;       // 401 / 403
    const BACKOFF_RATE_MS = 10 * 60 * 1000;         // 429 / 503 without a usable Retry-After
    const BACKOFF_BASE_MS = 2 * 60 * 1000;          // anything else: doubles with each failure in a row…
    const BACKOFF_TRANSIENT_MAX_MS = 30 * 60 * 1000; // …up to this
    const BACKOFF_MAX_MS = 60 * 60 * 1000;          // and no pause (Retry-After included) is longer than this
    const SETTINGS_KEY = 'sideport-settings-v1';
    // The version suffix changes whenever the stored summary's shape changes. A 304 from Morphe keeps the stored
    // summary, so without a new key an update to how it is built would never reach existing installs.
    const PATCH_META_KEY = 'sideport-patch-meta-v4';   // { fetchedAt, communityEtag, officialEtag }: rewritten on every check
    const PATCH_DATA_KEY = 'sideport-patch-data-v4';   // { community, official }: rewritten only when Morphe changed
    const LEGACY_PATCH_KEYS = ['sideport-patch-meta-v3', 'sideport-patch-data-v3'];   // emptied once (no deleteValue grant)
    // Checking is cheap: Morphe answers "304 Not Modified" (no body) when its list hasn't changed since our ETag.
    const PATCH_INDEX_TTL_MS = 30 * 60 * 1000;
    const PATCH_INDEX_MISSING_RECHECK_MS = 5 * 60 * 1000;   // apps not in the list yet are re-checked sooner
    const PATCH_INDEX_RETRY_MS = 5 * 60 * 1000;             // back-off after a failed download
    const PATCH_INDEX_TIMEOUT_MS = 45000;
    const MAX_RESPONSE_CHARS = 5 * 1024 * 1024;        // largest source answer accepted (the biggest real one is ~1 MB)
    const MAX_PATCH_INDEX_CHARS = 25 * 1024 * 1024;    // Morphe's community index is ~6.6 MB today (Dec 2026)
    const MAX_PATCH_APPS = 20000;                      // apps kept per part of the index (about 2,000 today)
    const MAX_BUNDLES_PER_APP = 200;                   // community bundles kept per app
    const MORPHE_BUNDLES_URL = 'https://morphe-patches.software/data/bundles.json';
    const MORPHE_OFFICIAL_URL = 'https://raw.githubusercontent.com/MorpheApp/morphe-patches/main/patches-list.json';
    const MORPHE_OFFICIAL_PAGE = 'https://morphe.software/';
    // Morphe brand colours (from morphe.software's stylesheet): a blue → teal gradient.
    const MORPHE_BLUE = '#1E5AA8';
    const MORPHE_TEAL = '#00AFAE';
    const MORPHE_TEAL_TEXT = '#007F7E'; // darker end of the gradient behind white text (4.8:1 instead of 2.7:1)
    const DONATE_URL = 'https://ko-fi.com/heval99';
    // Morphe community bundles Sideport recommends: shown first in the Patches section, linked to their repo.
    // Entries are GitHub "owner/repo" (case-insensitive) or "owner/*" for all of an author's bundles.
    const RECOMMENDED_BUNDLES = ['crimera/piko', 'SysAdminDoc/*', 'jasonwu1994/Gboard-patches', 'heval99/Heval-Morphe-Patches'];
    const AUTHOR_PATCHES_URL = 'https://github.com/heval99/Heval-Morphe-Patches';
    const SVG_NS = 'http://www.w3.org/2000/svg';

    // Settings text for "Check availability automatically": what it sends, and to whom.
    const AUTO_CHECK_NOTE = 'When the menu opens, asks F-Droid and IzzyOnDroid (which also serves the Guardian Project and archive repos) '
        + 'whether they list the app, so those sites see its package ID, your IP address and the time. Off: they are only contacted when you click them.';
    // Sideport reads what a site lists; it can't see inside the file the site serves.
    const HONESTY_NOTE = 'Sideport checks what each site lists, not the files themselves.';

    const GROUPS = {
        direct: { label: 'Direct download' },
        stores: { label: 'Stores & mirrors' },
        patches: { label: 'Morphe patches' },
        alternatives: { label: 'Open-source alternatives' }
    };

    // When Sideport asks a source whether it lists the app (`check`):
    //   'auto'  — when the menu opens (if "Check availability automatically" is on), without cookies;
    //   'click' — only when the row is clicked, with the site's cookies (a passed Cloudflare check may be needed);
    //   none    — never: a `resolve` row opens the file link directly, a `url` row opens the site.
    // Background lookups only go to repos whose rules allow them (F-Droid, IzzyOnDroid). APKPure's robots.txt
    // disallows automated lookups of its download links, and APKCombo's and Aptoide's lookups no longer work, so
    // those rows act on a click. Direct-group rows are hidden for paid apps, link rows included.
    const SOURCES = [
        {
            id: 'apkpure', group: 'direct', label: 'APKPure', color: '#24cd77', hint: 'Site’s latest APK · not checked in advance',
            hosts: ['apkpure.com', 'winudf.com'],
            page: ctx => `https://apkpure.com/search?q=${ctx.encodedPackageId}`,
            resolve: async ctx => ({ files: [{ url: apkPureDirectUrl(ctx, 'APK'), label: 'APK · site’s latest' }] })
        },
        {
            id: 'apkpure-xapk', group: 'direct', label: 'APKPure XAPK', color: '#1fa463', hint: 'Needs an XAPK installer · checked on click',
            hosts: ['apkpure.com', 'winudf.com'], check: 'click', cookies: true, checkHost: 'd.apkpure.com',
            page: ctx => `https://apkpure.com/search?q=${ctx.encodedPackageId}`,
            probe: ctx => probeApkPure(ctx, 'XAPK'),
            resolve: async ctx => ({ files: [{ url: apkPureDirectUrl(ctx, 'XAPK'), label: 'XAPK · site’s latest' }] })
        },
        {
            id: 'apkcombo', group: 'direct', label: 'APKCombo', color: '#00875f', hint: 'APK & XAPK variants · opens the site',
            url: ctx => `https://apkcombo.com/genericApp/${ctx.encodedPackageId}/download/apk`
        },
        {
            id: 'aptoide', group: 'direct', label: 'Aptoide', color: '#fe6446', hint: 'Opens the site · check its malware rank there',
            url: ctx => `https://en.aptoide.com/search?query=${ctx.encodedPackageId}&type=apps`
        },
        fdroidRepoSource({
            id: 'fdroid', label: 'F-Droid', color: '#1976d2',
            apiBase: 'https://f-droid.org/api/v1/packages',
            repoBase: 'https://f-droid.org/repo',
            page: ctx => `https://f-droid.org/en/packages/${ctx.encodedPackageId}/`,
            hosts: ['f-droid.org']
        }),
        fdroidRepoSource({
            id: 'izzy', label: 'IzzyOnDroid', color: '#d84315',
            apiBase: 'https://apt.izzysoft.de/fdroid/api/v1/packages',
            repoBase: 'https://apt.izzysoft.de/fdroid/repo',
            page: ctx => `https://apt.izzysoft.de/fdroid/index/apk/${ctx.encodedPackageId}`,
            hosts: ['izzysoft.de']
        }),
        izzyRepoSource({
            id: 'guardian', label: 'Guardian Project', color: '#6a3d9a', repo: 'guardian',
            hint: 'Repo of privacy apps (Signal, Orbot\u2026)',
            // The repo serves files from GitLab Pages, its own GitHub repo and its own S3 bucket (Signal) — path
            // prefixes, not all of raw.githubusercontent.com or S3. Path-prefix entries match the host exactly.
            hosts: ['guardianproject.info', 'guardianproject.gitlab.io', 'raw.githubusercontent.com/guardianproject/',
                's3.amazonaws.com/guardianproject/', 's3.dualstack.us-east-1.amazonaws.com/guardianproject/']
        }),
        izzyRepoSource({
            id: 'fdroid-archive', label: 'F-Droid archive', color: '#5c6bc0', repo: 'archive',
            hint: 'Older F-Droid builds', hosts: ['f-droid.org'], defaultOn: false
        }),

        // Stores & mirrors: plain links to the site's own page.
        { id: 'apkmirror', group: 'stores', label: 'APKMirror', color: '#ff8b14', hint: 'Search by package ID', url: ctx => `https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=${ctx.encodedPackageId}` },
        { id: 'uptodown', group: 'stores', label: 'Uptodown', color: '#4a6cf7', hint: 'Search by package ID', url: ctx => `https://en.uptodown.com/android/search?query=${ctx.encodedPackageId}` },
        { id: 'evozi', group: 'stores', label: 'Evozi APK Downloader', color: '#009688', hint: 'Generates a download from Google Play', url: ctx => `https://apps.evozi.com/apk-downloader/?packagename=${ctx.encodedPackageId}` },
        { id: 'apkfab', group: 'stores', label: 'APKFab', color: '#1a73e8', hint: 'Search by package ID', url: ctx => `https://apkfab.com/search?q=${ctx.encodedPackageId}` },
        { id: 'github', group: 'stores', label: 'GitHub', color: '#6e7681', hint: 'Repositories mentioning the package', defaultOn: false, url: ctx => `https://github.com/search?q=${ctx.encodedPackageId}&type=repositories` }
    ];
    const SOURCE_BY_ID = new Map(SOURCES.map(source => [source.id, source]));

    // Safer open-source options for specific apps. Only add entries that have been verified.
    const ALTERNATIVES = {
        'com.google.android.youtube': [
            { id: 'alt-newpipe', label: 'NewPipe', color: '#cd201f', hint: 'Lightweight open-source client', url: 'https://newpipe.net/' }
        ]
    };

    const ICONS = {
        download: 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z',
        chevron: 'M7 10l5 5 5-5z',
        open: 'M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7zM19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7z',
        copy: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z',
        close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
        settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
        refresh: 'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
        back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
        extension: 'M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4a2 2 0 0 0-1.99 2v3.8H3.5a2.7 2.7 0 0 1 0 5.4H2V20a2 2 0 0 0 2 2h3.8v-1.5a2.7 2.7 0 0 1 5.4 0V22H17a2 2 0 0 0 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z',
        heart: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
    };

    /**
     * A source could not deliver; `message` is short enough to show in a menu row. `kind` decides how long the
     * site is left alone afterwards: challenge, denied, rate, server, timeout, network, manager or other.
     */
    class SourceFailure extends Error {
        constructor(message, { kind = 'other', retryAfterMs = null } = {}) {
            super(message);
            this.kind = kind;
            this.retryAfterMs = retryAfterMs;
        }

        get name() { return 'SourceFailure'; }
    }

    /** The site failed recently, so the background check was skipped (see hostBackoff). */
    class Paused extends SourceFailure {
        constructor(until) {
            super('Paused after an error');
            this.until = until;
        }

        get name() { return 'Paused'; }
    }

    /** The source answered, but doesn't carry this app. */
    class NotListed extends SourceFailure {
        constructor() { super('Not found'); }
        get name() { return 'NotListed'; }
    }

    /** The user navigated away while a request was running; its result must be discarded. */
    class PageChanged extends Error {
        get name() { return 'PageChanged'; }
    }

    const state = {
        routeKey: '',
        routeStart: 0,
        sessionId: 0,
        remounts: 0,
        removals: [],  // timestamps of recent removals by Play, for churn detection
        strategy: 0,   // index into MOUNT_STRATEGIES
        lastMountAt: 0,
        hiddenPlacements: 0, // placements skipped because Play's widget was hidden
        upgradedFallback: false, // the title fallback already moved next to a late install button
        gaveUp: false,       // a search page without a top result: stop looking until the route changes
        dismissedRoute: '',
        mount: null,   // { root, anchor, ctx, widget }
        menu: null,    // persistent menu for the current route
        renderTimer: null,
        lastRenderAt: 0,
        retryTimer: null,
        positionFrame: 0,
        filterAnnounceTimer: null,
        themeFrame: 0
    };
    const probeCache = new Map();
    const probeQueue = [];
    const inflightRequests = new Set();   // page-bound requests that teardown() cancels
    const hostBackoff = new Map();        // host → { until, strikes }: no background checks there until `until`
    const hostQueues = new Map();         // host → tail of its queue: one check at a time per site
    const recentFailures = [];            // last few source errors, for "Copy diagnostics"
    let activeProbes = 0;
    let settings = defaultSettings();
    let toastTimer = null;
    let patchIndex = null;          // last loaded Morphe index, for synchronous lookups while rendering
    let patchIndexStoragePromise = null;
    let patchRefreshPromise = null;
    let patchIndexFailedAt = 0;

    start().catch(error => console.error(`${LOG_PREFIX} Could not start`, error));

    // ---------------------------------------------------------------- lifecycle

    async function start() {
        settings = await loadSettings();
        injectStyles();
        document.addEventListener('pointerdown', handleOutsidePointer, true);
        window.addEventListener('popstate', () => scheduleRender());
        window.navigation?.addEventListener?.('navigatesuccess', () => scheduleRender());
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', refreshTheme);
        new MutationObserver(() => scheduleRender()).observe(document.documentElement, { childList: true, subtree: true });
        // Play's own theme setting restyles the page without touching the OS setting: watch just <html> and <body>.
        const themeObserver = new MutationObserver(refreshTheme);
        for (const node of [document.documentElement, document.body]) {
            if (node) themeObserver.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'dark'] });
        }
        registerMenuCommands();
        scheduleRender();
    }

    // Throttled rather than debounced: Play mutates the DOM constantly, which would starve a debounce. After a quiet
    // spell the render runs at once, so the button doesn't wait for a timer; changes within RENDER_THROTTLE_MS of
    // a render are batched into one more render at the end of that window.
    function scheduleRender() {
        if (state.renderTimer) return;
        const wait = state.lastRenderAt + RENDER_THROTTLE_MS - Date.now();
        if (wait <= 0) {
            runRender();
            return;
        }
        state.renderTimer = window.setTimeout(() => {
            state.renderTimer = null;
            runRender();
        }, wait);
    }

    function runRender() {
        state.lastRenderAt = Date.now();
        renderForCurrentPage();
    }

    function scheduleRetry(delay = RETRY_DELAY_MS) {
        window.clearTimeout(state.retryTimer);
        state.retryTimer = window.setTimeout(() => scheduleRender(), delay);
    }

    function renderForCurrentPage() {
        const route = getRoute();
        const key = route?.key || '';
        if (key !== state.routeKey) {
            teardown();
            state.routeKey = key;
            state.routeStart = Date.now();
            state.remounts = 0;
            state.removals = [];
            state.strategy = 0;
            state.hiddenPlacements = 0;
            state.upgradedFallback = false;
            state.gaveUp = false;
        }
        if (!route || state.gaveUp || state.dismissedRoute === key) return;

        if (state.mount) {
            if (state.mount.root.isConnected) {
                upgradeFallbackMount(route);
                return;
            }
            closeMenu(false);
            state.mount = null;
            noteRemoval();
        }
        // Under heavy churn, remount at most once a second instead of on every DOM mutation.
        const sinceLastMount = Date.now() - state.lastMountAt;
        if (state.remounts > THROTTLE_AFTER_REMOUNTS && sinceLastMount < 1000) {
            scheduleRetry(1000 - sinceLastMount);
            return;
        }
        tryMount(route);
    }

    // On a slow page the button can land on the title fallback before Play renders its install button. Move it next to
    // the button once that shows up: only from the timed fallback (not after escalating away from a churning or
    // hidden widget), once per page, and not while the menu is open.
    function upgradeFallbackMount(route) {
        const mount = state.mount;
        if (state.strategy !== 0 || state.upgradedFallback || !route.isDetails || state.menu?.open
            || !mount.root.matches('.pas-after-heading, .pas-banner') || Date.now() - state.routeStart > GIVE_UP_MS) return;
        if (!findActionWidget(route.packageId)) return;
        state.upgradedFallback = true;
        mount.root.remove();
        state.mount = null;
        tryMount(route);
    }

    // Play re-renders some pages' action rows (e.g. signed-in pages of apps installed on the user's devices),
    // which removes our button. Repeated removals move it to a calmer spot instead of giving up.
    function noteRemoval() {
        const now = Date.now();
        state.remounts += 1;
        state.removals = state.removals.filter(time => now - time < CHURN_WINDOW_MS).concat(now);
        if (state.removals.length > CHURN_LIMIT && state.strategy < MOUNT_STRATEGIES.length - 1) {
            state.strategy += 1;
            state.removals = [];
        }
    }

    function teardown() {
        state.sessionId += 1; // invalidates in-flight requests for the previous page
        for (const ticket of [...inflightRequests]) {
            if (ticket.sessionId !== state.sessionId) ticket.cancel();
        }
        window.clearTimeout(state.retryTimer);
        closeMenu(false);
        state.menu?.root.remove();
        state.menu = null;
        state.mount?.root.remove();
        state.mount = null;
        document.querySelectorAll('.pas-mount').forEach(node => node.remove());
    }

    function getRoute() {
        const url = new URL(location.href);
        if (url.pathname.endsWith('/apps/details')) {
            const packageId = toPackageId(url.searchParams.get('id'));
            return packageId ? { key: `details:${packageId}`, packageId, isDetails: true } : null;
        }
        if (url.pathname.endsWith('/search') && url.searchParams.get('q')) {
            return { key: `search:${url.search}`, packageId: null, isDetails: false };
        }
        return null;
    }

    function tryMount(route) {
        // App pages know the package from the URL; search pages take it from the top result's widget.
        const widget = findActionWidget(route.packageId);
        const packageId = route.packageId || packageFromWidget(widget);
        const strategy = MOUNT_STRATEGIES[state.strategy];
        const elapsed = Date.now() - state.routeStart;
        state.lastMountAt = Date.now();

        if (widget && packageId && (strategy === 'inline' || strategy === 'row')) {
            mountNearWidget(widget, createContext(packageId, widget), strategy);
            return;
        }
        // Without a widget, give Play time to render it before falling back (not needed once escalated).
        const escalated = strategy === 'heading' || strategy === 'banner';
        if (!escalated && (elapsed < SETTLE_MS || (!packageId && elapsed < GIVE_UP_MS))) {
            scheduleRetry();
            return;
        }
        if (!packageId || (!route.isDetails && !widget)) {
            // A search page with no top result after GIVE_UP_MS: stop re-scanning on every DOM change until the route
            // changes. (Not after escalating: there, Play is re-rendering a widget that will come back.)
            if (!escalated && elapsed >= GIVE_UP_MS) state.gaveUp = true;
            return;
        }

        const ctx = createContext(packageId, widget);
        // The shown heading only: Play keeps the previous app's page (and its <h1>) hidden after in-app navigation.
        const heading = route.isDetails && visibleHeading();
        if (heading && strategy !== 'banner') {
            mountAfterHeading(heading, ctx);
        } else {
            mountBanner(ctx, escalated && widget ? `Sideport for ${ctx.appName}` : null);
        }
    }

    // 'inline' sits directly after Play's install/buy widget, in the same row. 'row' sits after that whole
    // row, outside the part of the page Play keeps re-rendering.
    function mountNearWidget(widget, ctx, strategy) {
        const target = strategy === 'row' ? widget.parentElement : widget;
        if (!target?.parentElement) {
            scheduleRetry();
            return;
        }
        const anchor = createMainButton();
        const root = el('div', { className: `pas-root pas-mount ${strategy === 'row' ? 'pas-after-row' : 'pas-inline'}`, lang: 'en' }, anchor);
        target.after(root);
        setMount(root, anchor, ctx, widget);
        // If Play rendered this widget inside a hidden container, our button is invisible too: move on to the
        // next placement (after the row, then next to the title) instead of staying hidden.
        window.requestAnimationFrame(() => {
            if (state.mount?.root !== root || !root.isConnected || !hasLayout() || isRendered(root)) return;
            state.strategy = Math.max(state.strategy, MOUNT_STRATEGIES.indexOf(strategy) + 1);
            state.hiddenPlacements += 1;
            closeMenu(false);
            root.remove();
            state.mount = null;
            scheduleRender();
        });
    }

    function mountAfterHeading(heading, ctx) {
        const anchor = createMainButton();
        const root = el('div', { className: 'pas-root pas-mount pas-after-heading', lang: 'en' }, anchor);
        heading.insertAdjacentElement('afterend', root);
        setMount(root, anchor, ctx, null);
    }

    // Play shows "Not Found" for apps it doesn't list at all (removed, or a mistyped link); otherwise the app exists
    // but isn't offered here (region, device).
    function bannerMessage() {
        return /not found/i.test(document.title)
            ? 'Google Play doesn’t list this app. You can still look for its APK.'
            : 'This app isn’t available on Google Play here. You can still look for the APK.';
    }

    function mountBanner(ctx, message = null) {
        const anchor = createMainButton();
        const dismiss = el('button', {
            type: 'button', className: 'pas-icon-btn', 'aria-label': 'Dismiss', title: 'Dismiss',
            onClick: () => {
                state.dismissedRoute = state.routeKey;
                closeMenu(false);
                root.remove();
                state.mount = null;
            }
        }, icon('close'));
        const root = el('div', { className: 'pas-root pas-mount pas-banner', role: 'region', 'aria-label': 'APK sources', lang: 'en' },
            el('p', { className: 'pas-banner-text', text: message || bannerMessage() }),
            anchor,
            dismiss);
        document.body.append(root);
        setMount(root, anchor, ctx, null);
    }

    function setMount(root, anchor, ctx, widget) {
        applyTheme(root);
        anchor.addEventListener('click', toggleMenu);
        state.mount = { root, anchor, ctx, widget };
        attachPatchChip(root, anchor, ctx);
    }

    function createMainButton() {
        const chevron = icon('chevron');
        chevron.classList.add('pas-chevron');
        return el('button', {
            type: 'button', className: 'pas-main', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
            title: 'Find this app’s APK on other sources'
        }, icon('download'), el('span', { text: 'Get APK' }), chevron);
    }

    function registerMenuCommands() {
        // `typeof GM?.x` would still throw when GM isn't defined at all, so check GM itself first.
        if (typeof GM === 'undefined' || typeof GM.registerMenuCommand !== 'function') return;
        const requireApp = action => () => {
            // Asking for the menu after dismissing the banner on this page brings the button back.
            if (!state.mount && state.dismissedRoute && state.dismissedRoute === state.routeKey) {
                state.dismissedRoute = '';
                renderForCurrentPage();
            }
            return state.mount ? action() : showToast('Open an app page on Google Play first');
        };
        GM.registerMenuCommand('Open APK sources', requireApp(() => openMenu('sources', true)));
        GM.registerMenuCommand('APK source settings', requireApp(() => openMenu('settings', true)));
        GM.registerMenuCommand('Copy package ID', copyPackageId);
        GM.registerMenuCommand('Copy diagnostics (for bug reports)', copyDiagnostics);
        GM.registerMenuCommand('♥ Support Sideport on Ko-fi', () => window.open(DONATE_URL, '_blank', 'noopener'));
    }

    // ---------------------------------------------------------------- settings

    function defaultSettings() {
        return {
            showPatches: true,
            autoCheck: true,
            openInNewTab: true,
            sources: Object.fromEntries(SOURCES.map(source => [source.id, source.defaultOn !== false]))
        };
    }

    async function loadSettings() {
        try {
            return parseSettings(await GM.getValue(SETTINGS_KEY, null));
        } catch (error) {
            console.warn(`${LOG_PREFIX} Could not load settings`, error);
            return defaultSettings();
        }
    }

    function parseSettings(saved) {
        const defaults = defaultSettings();
        if (!saved || typeof saved !== 'object') return defaults;
        const sources = { ...defaults.sources };
        for (const id of Object.keys(sources)) {
            if (typeof saved.sources?.[id] === 'boolean') sources[id] = saved.sources[id];
        }
        return {
            showPatches: typeof saved.showPatches === 'boolean' ? saved.showPatches : defaults.showPatches,
            autoCheck: typeof saved.autoCheck === 'boolean' ? saved.autoCheck : defaults.autoCheck,
            openInNewTab: typeof saved.openInNewTab === 'boolean' ? saved.openInNewTab : defaults.openInNewTab,
            sources
        };
    }

    // Every Play tab keeps its own copy of the settings. A change is applied to this copy and to the freshly read
    // stored settings, so saving doesn't undo what another tab changed in the meantime. Without a change (reset),
    // this tab's copy is written as a whole. Saves run one at a time so quick toggles can't overwrite each other.
    let settingsSaves = Promise.resolve();
    function saveSettings(change = null) {
        change?.(settings);
        settingsSaves = settingsSaves.then(async () => {
            let next = settings;
            if (change) {
                next = parseSettings(await GM.getValue(SETTINGS_KEY, null));
                change(next);
            }
            await GM.setValue(SETTINGS_KEY, next);
        }).catch(error => {
            console.warn(`${LOG_PREFIX} Could not save settings`, error);
            showToast('Could not save settings');
        });
    }

    function enabledSources(group) {
        return SOURCES.filter(source => source.group === group && settings.sources[source.id] !== false);
    }

    // ---------------------------------------------------------------- page data

    function createContext(packageId, widget) {
        const ctx = { packageId, encodedPackageId: encodeURIComponent(packageId), sessionId: state.sessionId };
        refreshContext(ctx, widget);
        return ctx;
    }

    // App name and price can render after the button is mounted, so re-read them whenever the menu opens.
    function refreshContext(ctx, widget) {
        ctx.appName = readAppName(widget) || ctx.appName || ctx.packageId;
        ctx.isFree = !isPaidApp(widget, ctx.packageId);
    }

    const PACKAGE_ID_PATTERN =/^[A-Za-z]\w*(?:\.\w+)+$/;

    function toPackageId(value) {
        const candidate = typeof value === 'string' ? value.trim() : '';
        return candidate.length <= 200 && PACKAGE_ID_PATTERN.test(candidate) ? candidate : null;
    }

    // Install/buy widget detection is adapted from "Direct download from Google Play" by StephenP
    // (https://greasyfork.org/scripts/33005): Play renders the widget as an element whose data-item-id is
    // `%.@."<package>",7]`. Checked against live Play pages (2026-10): exactly one such element per app page,
    // and on search pages it belongs to the top result.
    const WIDGET_SELECTOR = "[data-item-id^='%.@.']";

    function findActionWidget(packageId) {
        const widgets = [...document.querySelectorAll(WIDGET_SELECTOR)];
        // Signed in, Play can keep a hidden Install widget next to the visible "Install on more devices" one,
        // so prefer a widget that is actually on screen.
        const pick = candidates => candidates.find(isRendered) || candidates[0] || null;
        if (!packageId) return pick(widgets);
        const exact = pick(widgets.filter(widget => packageFromWidget(widget) === packageId));
        if (exact) return exact;
        // Safety net in case Play changes the "%.@." prefix: any data-item-id carrying the quoted package
        // that wraps a button.
        const quoted = `"${packageId}"`;
        return pick([...document.querySelectorAll('[data-item-id]')].filter(element =>
            element.getAttribute('data-item-id').includes(quoted) && element.querySelector('button, [role="button"]')
            && !element.closest('.pas-root')));
    }

    // True when the browser actually lays the element out (false inside display:none / hidden containers).
    function isRendered(node) {
        return node.getClientRects().length > 0;
    }

    // jsdom-like environments have no layout at all; visibility checks only mean something with a real one.
    function hasLayout() {
        return document.documentElement.getBoundingClientRect().height > 0;
    }

    function packageFromWidget(widget) {
        const match = /^%\.@\."([^"]+)"/.exec(widget?.getAttribute('data-item-id') || '');
        return match ? toPackageId(match[1]) : null;
    }

    function readAppName(widget) {
        // Search pages have no <h1>, and their title holds the search query: the name is in the top result's card.
        if (!location.pathname.endsWith('/apps/details')) return cardName(widget);
        const heading = cleanText(visibleHeading()?.textContent);
        if (heading) return heading;
        // Page titles look like "<App name> - <store name>"; keep the part before the last separator.
        const title = cleanText(document.title);
        const separator = title.lastIndexOf(' - ');
        return separator > 0 ? title.slice(0, separator).trim() : null;
    }

    // After in-app navigation Play keeps the previous page in the DOM, hidden, so only a heading that is actually
    // shown belongs to the current app. (Without layout, as in tests, the newest page's heading comes last.)
    function visibleHeading() {
        const headings = [...document.querySelectorAll('h1')];
        return (hasLayout() ? headings.find(isRendered) : headings.at(-1)) || null;
    }

    // The first text in the result card around Play's widget is the app's name ("Spotify: Music and Podcasts").
    function cardName(widget) {
        for (let node = widget?.parentElement, depth = 0; node && depth < 6; node = node.parentElement, depth += 1) {
            const leaf = [...node.querySelectorAll('*')]
                .find(element => !element.children.length && !widget.contains(element) && !element.closest('.pas-root')
                    && cleanText(element.textContent).length > 1);
            if (leaf) return cleanText(leaf.textContent).slice(0, 100);
        }
        return null;
    }

    function isPaidApp(widget, packageId) {
        // Play can keep the previous app's price data in the page after in-app navigation. Structured data that is
        // about this package decides; the page-wide <meta> price only counts when there is none.
        const listedPrice = structuredDataPrice(packageId);
        if (listedPrice > 0 || (listedPrice === null && microdataPrice() > 0)) return true;
        const label = cleanText(`${widget?.textContent || ''} ${widget?.getAttribute?.('aria-label') || ''}`);
        // A price on the button: a currency symbol ("€4.99", "4,99 €"), an ISO code before or after the amount
        // ("USD 4.99", "4.99 PLN"), or a common local abbreviation ("4,99 zł", "25 kr", "99 Kč").
        return /\d/.test(label)
            && /\p{Sc}|\b[A-Z]{3}\s?\d|\d\s?[A-Z]{3}\b|\d\s?(?:zł|kr|Kč|Ft|lei|лв|грн|руб|R\$|Rs)/u.test(label);
    }

    // Fallback price signal, also from StephenP's script: Play's <meta itemprop="price">. Play writes it with the
    // currency symbol ("$6.99"), so strip everything but the number before parsing.
    function microdataPrice() {
        const raw = document.querySelector('meta[itemprop="price"]')?.content || '';
        return Number.parseFloat(raw.replace(/[^\d.,]/g, '').replace(',', '.')) || 0;
    }

    // Play embeds schema.org data for the app; a positive offer price means it's a paid app. Entries whose url names
    // another app are skipped. Returns the price, 0 when an entry for this exact package says it's free, or null
    // when nothing in the page is known to be about this package.
    function structuredDataPrice(packageId) {
        let free = null;
        for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
            let data;
            try {
                data = JSON.parse(script.textContent);
            } catch {
                continue;
            }
            const items = [].concat(data || []).flatMap(item => [item, ...[].concat(item?.['@graph'] || [])]);
            for (const item of items) {
                const about = schemaPackage(item);
                if (about && about !== packageId) continue;
                for (const offer of [].concat(item?.offers || [])) {
                    const price = Number.parseFloat(String(offer?.price ?? '').replace(',', '.'));
                    if (price > 0) return price;
                    if (price === 0 && about) free = 0;
                }
            }
        }
        return free;
    }

    // The package a schema.org entry is about, from its Play url (…/details?id=<package>), if it says.
    function schemaPackage(item) {
        for (const value of [item?.url, item?.['@id']]) {
            const id = typeof value === 'string' ? tryParseUrl(value, location.href)?.searchParams.get('id') : null;
            if (id) return id;
        }
        return null;
    }

    // ---------------------------------------------------------------- menu

    function ensureMenu() {
        if (state.menu) return state.menu;

        const title = el('div', { className: 'pas-title' });
        const pkg = el('code', { className: 'pas-pkg' });
        const filter = el('input', {
            type: 'search', className: 'pas-filter', placeholder: 'Filter sources…',
            'aria-label': 'Filter sources', autocomplete: 'off', spellcheck: 'false'
        });
        const filterWrap = el('div', { className: 'pas-filter-wrap' }, filter);
        const body = el('div', { className: 'pas-body' });
        const footer = el('div', { className: 'pas-footer' });
        const live = el('div', { className: 'pas-sr-only', role: 'status', 'aria-live': 'polite' });
        const root = el('div', { className: 'pas-root pas-menu', role: 'dialog', 'aria-label': 'APK sources', tabindex: '-1', hidden: true, lang: 'en' },
            el('div', { className: 'pas-header' },
                el('div', { className: 'pas-heading' },
                    title,
                    el('div', { className: 'pas-pkg-row' },
                        pkg,
                        el('button', { type: 'button', className: 'pas-icon-btn', 'aria-label': 'Copy package ID', title: 'Copy package ID', onClick: copyPackageId }, icon('copy')))),
                el('button', { type: 'button', className: 'pas-icon-btn', 'aria-label': 'Close', title: 'Close', onClick: () => closeMenu(true) }, icon('close'))),
            filterWrap,
            body,
            footer,
            live);

        filter.addEventListener('input', () => {
            const shown = applyFilter();
            // Say how many rows are left, once typing pauses (the list changes silently for screen readers).
            window.clearTimeout(state.filterAnnounceTimer);
            state.filterAnnounceTimer = window.setTimeout(() => {
                if (!state.menu?.open || !filter.value.trim()) return;
                live.textContent = shown ? `${shown} source${shown === 1 ? '' : 's'} match your filter.` : 'No sources match your filter.';
            }, 500);
        });
        root.addEventListener('keydown', handleMenuKeydown);
        // Keep Play's own click handlers away from our links and buttons.
        root.addEventListener('click', event => event.stopPropagation());
        document.body.append(root);

        state.menu = { root, title, pkg, filter, filterWrap, body, footer, live, view: 'sources', rows: new Map(), actions: new Map(), anchor: null, open: false };
        return state.menu;
    }

    function toggleMenu(event) {
        event.preventDefault();
        event.stopPropagation();
        if (state.menu?.open) {
            closeMenu(false);
        } else {
            openMenu('sources', event.detail === 0);
        }
    }

    function openMenu(view, viaKeyboard) {
        const mount = state.mount;
        if (!mount?.anchor.isConnected) return;
        // Opened from the userscript manager's menu while the button is scrolled away: bring it into view first, or
        // positionMenu() would close the menu straight away. 'instant' because Play may set smooth scrolling.
        const rect = mount.anchor.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) mount.anchor.scrollIntoView({ block: 'center', behavior: 'instant' });
        // A fallback mount has no widget yet; Play may have rendered it since, with the price on its button.
        if (!mount.widget?.isConnected) mount.widget = findActionWidget(mount.ctx.packageId);
        refreshContext(mount.ctx, mount.widget);

        const menu = ensureMenu();
        menu.anchor = mount.anchor;
        // On search pages the top result (and so the package) can change without a route change.
        if (menu.packageId !== mount.ctx.packageId) {
            menu.actions.clear();
            menu.packageId = mount.ctx.packageId;
        }
        applyTheme(menu.root, mount.root);
        menu.title.textContent = mount.ctx.appName;
        menu.pkg.textContent = mount.ctx.packageId;
        if (view === 'settings') renderSettingsView(); else renderSourcesView();

        menu.root.hidden = false;
        menu.open = true;
        // Right-to-left pages (Arabic, Hebrew…) line the menu up with the button's right edge instead.
        menu.rtl = getComputedStyle(mount.anchor).direction === 'rtl' || mount.anchor.closest('[dir]')?.getAttribute('dir') === 'rtl';
        mount.anchor.setAttribute('aria-expanded', 'true');
        positionMenu();
        window.addEventListener('scroll', onViewportChange, true);
        window.addEventListener('resize', onViewportChange);

        if (view === 'settings') {
            menu.body.querySelector('input')?.focus();
        } else if (viaKeyboard) {
            focusFirstRow();
        } else {
            menu.root.focus({ preventScroll: true });
        }
        if (view !== 'settings' && settings.autoCheck) runProbes(mount.ctx);
        // Revalidates if due; updates arrive via onPatchIndexUpdated.
        if (settings.showPatches) getPatchIndex(mount.ctx.packageId).catch(error => console.warn(`${LOG_PREFIX} Patch list check failed`, error));
    }

    function closeMenu(returnFocus) {
        const menu = state.menu;
        if (!menu?.open) return;
        menu.open = false;
        menu.root.hidden = true;
        menu.anchor?.setAttribute('aria-expanded', 'false');
        window.removeEventListener('scroll', onViewportChange, true);
        window.removeEventListener('resize', onViewportChange);
        if (returnFocus && menu.anchor?.isConnected) menu.anchor.focus();
    }

    function handleOutsidePointer(event) {
        const menu = state.menu;
        if (!menu?.open) return;
        const path = event.composedPath();
        if (path.includes(menu.root) || (menu.anchor && path.includes(menu.anchor))) return;
        closeMenu(false);
    }

    function onViewportChange(event) {
        if (event?.type === 'scroll' && state.menu?.root.contains(event.target)) return;
        if (state.positionFrame) return;
        state.positionFrame = window.requestAnimationFrame(() => {
            state.positionFrame = 0;
            positionMenu();
        });
    }

    function positionMenu() {
        const menu = state.menu;
        if (!menu?.open || !menu.anchor) return;
        if (!menu.anchor.isConnected) {
            closeMenu(false);
            return;
        }
        const rect = menu.anchor.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth;
        const viewportHeight = window.innerHeight;
        // The button scrolled out of view: close instead of leaving the menu stranded at the screen edge.
        if (rect.bottom < 0 || rect.top > viewportHeight) {
            closeMenu(false);
            return;
        }
        const gap = 6;
        const margin = 8;
        const width = Math.min(360, viewportWidth - margin * 2);
        const spaceBelow = viewportHeight - rect.bottom - gap - margin;
        const spaceAbove = rect.top - gap - margin;
        const placeBelow = spaceBelow >= 320 || spaceBelow >= spaceAbove;

        menu.root.style.width = `${width}px`;
        // Never taller than the space on the chosen side, so an upward menu can't cover its own button.
        menu.root.style.maxHeight = `${Math.max(120, Math.min(600, placeBelow ? spaceBelow : spaceAbove))}px`;
        const top = placeBelow ? rect.bottom + gap : rect.top - gap - menu.root.offsetHeight;
        const left = Math.min(Math.max(margin, menu.rtl ? rect.right - width : rect.left), viewportWidth - width - margin);
        menu.root.style.top = `${Math.max(margin, top)}px`;
        // Right-to-left pages put the scrollbar on the left, and fixed positions start after it.
        const scrollbarOnLeft = menu.rtl ? Math.max(0, window.innerWidth - viewportWidth) : 0;
        menu.root.style.left = `${Math.max(margin, left) - scrollbarOnLeft}px`;
    }

    function renderSourcesView() {
        const menu = state.menu;
        const ctx = state.mount.ctx;
        menu.view = 'sources';
        menu.root.setAttribute('aria-label', 'APK sources');
        menu.filterWrap.hidden = false;
        menu.rows = new Map();

        const sections = [];
        if (!ctx.isFree) {
            sections.push(buildSection('direct', [], 'This is a paid app, so direct downloads are hidden.'));
        } else {
            const direct = enabledSources('direct')
                .map(source => ({ source, missing: getCachedProbe(ctx, source)?.state === 'missing' }))
                .sort((a, b) => a.missing - b.missing)
                .map(({ source }) => (source.resolve ? buildDirectRow(source, ctx) : buildLinkRow(source, ctx)))
                .filter(Boolean);
            if (direct.length) sections.push(buildSection('direct', direct, HONESTY_NOTE));
        }

        const stores = enabledSources('stores').map(source => buildLinkRow(source, ctx)).filter(Boolean);
        if (stores.length) sections.push(buildSection('stores', stores));

        const patchRows = settings.showPatches ? patchSources(ctx).map(item => buildLinkRow(item, ctx)).filter(Boolean) : [];
        if (patchRows.length) sections.push(buildSection('patches', patchRows));

        const alternatives = (ALTERNATIVES[ctx.packageId] || []).map(item => buildLinkRow(item, ctx)).filter(Boolean);
        if (alternatives.length) sections.push(buildSection('alternatives', alternatives));

        const hasRows = sections.some(section => section.querySelector('.pas-item'));
        const empty = hasRows ? null : el('p', { className: 'pas-empty', text: 'All sources are turned off. Open Settings to turn some on.' });
        const noMatch = el('p', { className: 'pas-empty pas-no-match', hidden: true, text: 'No sources match your filter.' });
        menu.body.replaceChildren(...sections, empty || '', noMatch);

        const hasProbes = autoCheckedSources(ctx).length > 0;
        menu.footer.replaceChildren(
            el('div', { className: 'pas-footer-group' },
                el('button', { type: 'button', className: 'pas-text-btn', onClick: () => renderSettingsView(true) }, icon('settings'), 'Settings'),
                hasProbes ? el('button', { type: 'button', className: 'pas-text-btn', title: 'Re-check availability', onClick: recheckSources }, icon('refresh'), 'Re-check') : null),
            supportLink('Support'));
        applyFilter();
    }

    function buildSection(groupId, rows, note) {
        const group = GROUPS[groupId];
        return el('section', { className: 'pas-section', 'aria-label': group.label, dataset: { group: groupId } },
            el('h3', { className: 'pas-section-title', text: group.label }),
            note ? el('p', { className: 'pas-note', text: note }) : null,
            rows.length ? el('ul', { className: 'pas-list', role: 'list' }, rows) : null);
    }

    // Link rows open the source's site (stores, link-only direct sources, Morphe bundles, alternatives). They are
    // never checked in advance: only download rows have a check (see SOURCES).
    function buildLinkRow(source, ctx) {
        const url = safeHttpsUrl(typeof source.url === 'function' ? source.url(ctx) : source.url);
        if (!url) return null;
        const hint = typeof source.hint === 'function' ? source.hint(ctx) : source.hint;
        const sub = hint || safeHost(url);
        const link = el('a', {
            className: 'pas-row', href: url, target: '_blank', rel: 'noopener noreferrer', tabindex: '-1', title: `${source.label} · ${sub}`,
            onClick: () => closeMenu(false)
        },
        dot(source.color),
        el('span', { className: 'pas-row-text' },
            el('span', { className: 'pas-row-label', text: source.label }),
            el('span', { className: 'pas-row-sub', text: sub })),
        // Badges are visual labels; screen readers already get the row's name and status.
        el('span', { className: `pas-badge${source.badgeClass ? ` ${source.badgeClass}` : ''}`, text: source.badge || 'Link', 'aria-hidden': 'true' }),
        icon('open'));
        return el('li', {
            className: 'pas-item',
            dataset: { id: source.id, filter: filterKey(`${source.label} ${hint || ''} ${safeHost(url)}`) }
        }, link);
    }

    function buildDirectRow(source, ctx) {
        const probe = getCachedProbe(ctx, source);
        const action = state.menu.actions.get(source.id);
        const busy = Boolean(action?.busy || probe?.state === 'loading');
        let sub = source.hint;
        let tone = '';
        if (probe?.state === 'ok') {
            sub = probe.version ? `Listed · ${displayVersion(probe.version)}` : 'Listed';
            tone = 'ok';
        } else if (probe?.state === 'missing') {
            sub = 'Not found on this source';
        } else if (probe?.state === 'unknown') {
            sub = `Couldn’t check · ${probe.message}`;
        } else if (probe?.state === 'blocked') {
            // The site failed a moment ago; it isn't asked again in the background until the pause ends.
            sub = `Paused after an error · asks again in ${minutesUntil(probe.until)} min`;
            tone = 'warn';
        } else if (probe?.state === 'loading') {
            sub = 'Checking…';
        }
        if (action?.text) {
            sub = action.text;
            tone = action.tone || '';
        }

        const pageUrl = safeHttpsUrl(probe?.pageUrl) || toHttpsUrl(source.page(ctx));
        const primary = el('button', {
            type: 'button', className: 'pas-row', tabindex: '-1', title: `${source.label} · ${sub}`, 'aria-busy': busy ? 'true' : null,
            'aria-keyshortcuts': 'ArrowRight' // moves to "Open … website" (the side link is not in the Tab order)
        },
            dot(source.color),
            el('span', { className: 'pas-row-text' },
                el('span', { className: 'pas-row-label', text: source.label }),
                el('span', { className: 'pas-row-sub', text: sub, dataset: tone ? { tone } : {} })),
            busy ? el('span', { className: 'pas-spinner', 'aria-hidden': 'true' })
                // No "Download" badge on a source that doesn't have the app.
                : probe?.state === 'missing' ? null : el('span', { className: 'pas-badge', text: 'Download', 'aria-hidden': 'true' }));
        primary.addEventListener('click', () => startDownload(source, ctx));

        const side = el('a', {
            className: 'pas-row-side', href: pageUrl, target: '_blank', rel: 'noopener noreferrer', tabindex: '-1',
            title: `Open ${source.label} website`, 'aria-label': `Open ${source.label} website`
        }, icon('open'));

        const item = el('li', {
            className: `pas-item${probe?.state === 'missing' ? ' is-missing' : ''}`,
            dataset: { id: source.id, filter: filterKey(`${source.label} ${source.hint} ${safeHost(pageUrl)}`) }
        },
        el('div', { className: 'pas-row-wrap' }, primary, side),
        action?.files?.length ? buildFileList(action) : null);
        state.menu.rows.set(source.id, item);
        return item;
    }

    function buildFileList(action) {
        return el('div', { className: 'pas-files' },
            action.filesIntro ? el('p', { className: 'pas-files-intro', text: action.filesIntro }) : null,
            el('ul', { className: 'pas-list', role: 'list' }, action.files.map(file => el('li', {},
                el('a', {
                    className: 'pas-file', href: file.url, target: settings.openInNewTab ? '_blank' : null,
                    rel: 'noopener noreferrer', title: file.url
                },
                el('span', { className: 'pas-file-label', text: file.label }),
                el('span', { className: `pas-file-host${file.trusted === false ? ' is-untrusted' : ''}`, text: file.trusted === false ? `⚠ ${safeHost(file.url)}` : safeHost(file.url) }))))));
    }

    function updateRow(sourceId) {
        const menu = state.menu;
        const item = menu?.rows.get(sourceId);
        const ctx = state.mount?.ctx;
        if (!ctx || !item?.isConnected || menu.view !== 'sources') return;

        const active = document.activeElement;
        const focusSelector = item.contains(active)
            ? (active.classList.contains('pas-row-side') ? '.pas-row-side' : active.classList.contains('pas-row') ? '.pas-row' : null)
            : null;
        const wasCurrent = item.querySelector('.pas-row')?.tabIndex === 0;
        const source = SOURCE_BY_ID.get(sourceId);
        const fresh = source.resolve ? buildDirectRow(source, ctx) : buildLinkRow(source, ctx);
        if (!fresh) return;
        fresh.hidden = item.hidden;
        item.replaceWith(fresh);
        if (wasCurrent) fresh.querySelector('.pas-row').tabIndex = 0;
        if (focusSelector) fresh.querySelector(focusSelector)?.focus({ preventScroll: true });
    }

    function applyFilter() {
        const menu = state.menu;
        if (!menu || menu.view !== 'sources') return;
        const query = filterKey(menu.filter.value);
        let visibleTotal = 0;
        menu.body.querySelectorAll('.pas-section').forEach(section => {
            let visible = 0;
            section.querySelectorAll(':scope > .pas-list > .pas-item').forEach(item => {
                const show = !query || item.dataset.filter.includes(query);
                item.hidden = !show;
                if (show) visible += 1;
            });
            section.hidden = Boolean(query) && visible === 0;
            visibleTotal += visible;
        });
        const noMatch = menu.body.querySelector('.pas-no-match');
        if (noMatch) noMatch.hidden = !query || visibleTotal > 0;
        syncRoving();
        return visibleTotal;
    }

    // Filter text and row text compared without case, spaces or punctuation: "fdroid" finds "F-Droid".
    function filterKey(text) {
        return String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    }

    function recheckSources() {
        const ctx = state.mount?.ctx;
        if (!ctx) return;
        // Forget finished checks and results, but leave running checks and downloads alone (a cleared "busy"
        // flag would let a second click start a duplicate download).
        for (const [key, entry] of [...probeCache]) {
            if (key.startsWith(`${ctx.packageId}|`) && entry.result.state !== 'loading') probeCache.delete(key);
        }
        for (const [sourceId, action] of [...state.menu.actions]) {
            if (!action.busy) state.menu.actions.delete(sourceId);
        }
        // Re-check is the user asking again, so paused sites are asked too.
        autoCheckedSources(ctx).forEach(source => clearBackoff(source.checkHost));
        renderSourcesView();
        runProbes(ctx);
    }

    // ---------------------------------------------------------------- settings view

    function renderSettingsView(focus = false) {
        const menu = state.menu;
        const ctx = state.mount.ctx;
        menu.view = 'settings';
        menu.root.setAttribute('aria-label', 'APK source settings');
        menu.filterWrap.hidden = true;

        // `apply` sets one setting on the given settings object (this tab's copy, then the stored one).
        const update = (apply, after) => value => {
            saveSettings(target => apply(target, value));
            after?.();
        };
        const general = el('section', { className: 'pas-section', 'aria-label': 'General' },
            el('h3', { className: 'pas-section-title', text: 'General' }),
            switchRow('Show Morphe patches', 'Badge and menu section when patches exist for the app.', settings.showPatches,
                update((s, v) => { s.showPatches = v; }, syncPatchChip)),
            el('p', { className: 'pas-note pas-patch-status', role: 'status', text: patchStatusText() }),
            switchRow('Check availability automatically', AUTO_CHECK_NOTE, settings.autoCheck, update((s, v) => { s.autoCheck = v; })),
            switchRow('Open downloads in a new tab', 'When off, downloads start from this tab.', settings.openInNewTab, update((s, v) => { s.openInNewTab = v; })));

        const groups = ['direct', 'stores'].map(groupId => el('section', { className: 'pas-section', 'aria-label': GROUPS[groupId].label },
            el('h3', { className: 'pas-section-title', text: GROUPS[groupId].label }),
            SOURCES.filter(source => source.group === groupId).map(source => switchRow(
                source.label,
                safeHost(source.page ? source.page(ctx) : source.url(ctx)),
                settings.sources[source.id] !== false,
                update((s, v) => { s.sources[source.id] = v; })))));

        const support = el('section', { className: 'pas-section', 'aria-label': 'Support Sideport' },
            el('div', { className: 'pas-support-card' },
                el('span', { className: 'pas-row-text' },
                    el('span', { className: 'pas-row-label', text: 'Enjoying Sideport?' }),
                    el('span', { className: 'pas-row-sub pas-wrap', text: 'It’s free, with no ads or tracking. A coffee on Ko-fi keeps it maintained.' }),
                    el('a', {
                        className: 'pas-more-link', href: AUTHOR_PATCHES_URL, target: '_blank', rel: 'noopener noreferrer',
                        title: 'Morphe patches by heval99 on GitHub'
                    }, icon('extension'), 'Check out my Morphe patches →')),
                supportLink('Ko-fi', 'pas-support-filled')));

        menu.body.replaceChildren(general, support, ...groups);
        menu.footer.replaceChildren(
            el('button', { type: 'button', className: 'pas-text-btn', onClick: backToSources }, icon('back'), 'Back'),
            el('button', { type: 'button', className: 'pas-text-btn', title: 'Download the latest Morphe patch list', onClick: refreshPatchList }, icon('refresh'), 'Update patch list'),
            resetButton());
        positionMenu();
        if (focus) menu.body.querySelector('input')?.focus();
    }

    // Resetting wipes every setting, so it takes a second click within RESET_CONFIRM_MS (the button asks in place,
    // keeping focus where it is; no dialog).
    function resetButton() {
        let armed = null;
        const button = el('button', {
            type: 'button', className: 'pas-text-btn',
            onClick: () => {
                if (!armed) {
                    button.textContent = 'Reset all settings?';
                    armed = window.setTimeout(() => {
                        armed = null;
                        button.textContent = 'Reset';
                    }, RESET_CONFIRM_MS);
                    return;
                }
                window.clearTimeout(armed);
                settings = defaultSettings();
                saveSettings();
                renderSettingsView(true);
                showToast('Settings reset to defaults · reloading the patch list');
                // The chip reappears once the list has been downloaded again (syncPatchChip starts that download).
                resetPatchIndex().then(syncPatchChip);
            }
        }, 'Reset');
        return button;
    }

    function backToSources() {
        renderSourcesView();
        positionMenu();
        focusFirstRow();
        if (settings.autoCheck) runProbes(state.mount.ctx);
    }

    function supportLink(text, extraClass = '') {
        return el('a', {
            className: `pas-text-btn pas-support ${extraClass}`.trim(), href: DONATE_URL, target: '_blank', rel: 'noopener noreferrer',
            title: 'Support Sideport on Ko-fi', 'aria-label': 'Support Sideport on Ko-fi (opens in a new tab)'
        }, icon('heart'), text);
    }

    function switchRow(label, description, checked, onChange) {
        const input = el('input', { type: 'checkbox', role: 'switch', checked });
        input.addEventListener('change', () => onChange(input.checked));
        return el('label', { className: 'pas-switch' },
            el('span', { className: 'pas-row-text' },
                el('span', { className: 'pas-row-label', text: label }),
                description ? el('span', { className: 'pas-row-sub pas-wrap', text: description }) : null),
            input);
    }

    // ---------------------------------------------------------------- keyboard

    function rowElements() {
        return [...state.menu.body.querySelectorAll('.pas-item:not([hidden]) .pas-row')].filter(row => !row.closest('[hidden]'));
    }

    function syncRoving(active) {
        const rows = rowElements();
        const current = active
            || rows.find(row => row === document.activeElement)
            || rows.find(row => row.tabIndex === 0)
            || rows[0];
        state.menu.body.querySelectorAll('.pas-row').forEach(row => { row.tabIndex = row === current ? 0 : -1; });
    }

    function focusRow(row) {
        if (!row) return;
        syncRoving(row);
        row.focus();
        row.scrollIntoView({ block: 'nearest' });
    }

    function focusFirstRow() {
        const first = rowElements()[0];
        if (first) focusRow(first); else state.menu.filter.focus();
    }

    function handleMenuKeydown(event) {
        const menu = state.menu;
        event.stopPropagation(); // keep Play's keyboard shortcuts out of the filter box

        if (event.key === 'Escape') {
            event.preventDefault();
            if (menu.view === 'settings') {
                backToSources();
            } else if (menu.filter.value) {
                // First Escape clears a typed filter (and keeps the menu open); the next one closes the menu.
                menu.filter.value = '';
                applyFilter();
                menu.filter.focus();
            } else {
                closeMenu(true);
            }
            return;
        }
        if (event.key === 'Tab') {
            trapFocus(event);
            return;
        }
        if (menu.view !== 'sources') return;

        const rows = rowElements();
        const target = event.target;
        const row = target.classList?.contains('pas-row')
            ? target
            : target.classList?.contains('pas-row-side') ? target.parentElement.querySelector('.pas-row') : null;
        const index = row ? rows.indexOf(row) : -1;

        switch (event.key) {
            case 'ArrowDown':
                if (target === menu.filter || target === menu.root) focusRow(rows[0]);
                else if (index >= 0) focusRow(rows[Math.min(index + 1, rows.length - 1)]);
                else return;
                break;
            case 'ArrowUp':
                if (index === 0) menu.filter.focus();
                else if (index > 0) focusRow(rows[index - 1]);
                else return;
                break;
            case 'Home':
                if (index < 0) return;
                focusRow(rows[0]);
                break;
            case 'End':
                if (index < 0) return;
                focusRow(rows[rows.length - 1]);
                break;
            case 'ArrowRight': {
                const side = target === row && row.parentElement.querySelector('.pas-row-side');
                if (!side) return;
                side.focus();
                break;
            }
            case 'ArrowLeft':
                if (!target.classList?.contains('pas-row-side')) return;
                row.focus();
                break;
            case ' ':
                if (target.tagName !== 'A') return;
                target.click();
                break;
            default:
                return;
        }
        event.preventDefault();
    }

    function trapFocus(event) {
        const focusables = [...state.menu.root.querySelectorAll('button, a[href], input')]
            .filter(node => node.tabIndex >= 0 && !node.disabled && !node.closest('[hidden]'));
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === state.menu.root)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
    }

    // ---------------------------------------------------------------- downloads

    async function startDownload(source, ctx) {
        if (state.menu?.actions.get(source.id)?.busy) return;
        const cached = source.probe ? probeCache.get(probeKey(ctx, source)) : null;
        if (cached?.result.state === 'missing' && isReusable(cached, ctx)) {
            setAction(source.id, { text: 'Not found here — try the site ↗', tone: 'error' });
            return;
        }

        // Open the tab now, while we still have the user's click; popup blockers reject window.open after awaits.
        const pendingTab = settings.openInNewTab ? openPendingTab(source.label) : null;
        setAction(source.id, { busy: true, text: 'Finding the download…' });
        try {
            // Signed download links expire, so file lists older than DOWNLOAD_FRESH_MS are fetched again.
            const probe = source.probe ? await getProbe(ctx, source, { maxOkAge: DOWNLOAD_FRESH_MS, userAction: true }) : null;
            if (probe?.state === 'missing') throw new NotListed();
            const result = await source.resolve(ctx, probe?.state === 'ok' ? probe.data : null);
            assertCurrent(ctx);

            // Drop anything that isn't a valid https link, and mark files outside the source's own domains.
            const files = (result.files || [])
                .map(file => ({ ...file, url: safeHttpsUrl(file.url) }))
                .filter(file => file.url)
                .map(file => ({ ...file, trusted: !file.warning && isAllowedHost(file.url, source.hosts) }));
            if (!files.length) throw new SourceFailure('No download found');
            const allTrusted = files.every(file => file.trusted);
            // A source's own warning about a file explains itself better than the host check.
            const warning = files.find(file => file.warning)?.warning || 'Unrecognised download host';

            if (!allTrusted) {
                pendingTab?.close();
                setAction(source.id, { text: `${warning} — check before opening`, tone: 'warn', files });
                return;
            }

            if (!navigateTo(files[0].url, pendingTab)) {
                setAction(source.id, { text: 'Popup blocked — use the link below', tone: 'warn', files });
                return;
            }
            const version = probe?.version ? ` · ${displayVersion(probe.version)}` : '';
            setAction(source.id, files.length > 1
                ? { text: `Opened ${files[0].label} — ${files.length - 1} more below`, tone: 'ok', files, filesIntro: 'All parts are needed to install (use a split-APK installer):' }
                : { text: `Opened the download${version}`, tone: 'ok' });
        } catch (error) {
            pendingTab?.close();
            if (error instanceof PageChanged) {
                // A request from an earlier visit was cancelled; if this visit is still current, let the user retry.
                if (ctx.sessionId === state.sessionId) setAction(source.id, { text: 'Interrupted — click to retry', tone: 'warn' });
                return;
            }
            if (!(error instanceof NotListed)) {
                console.warn(`${LOG_PREFIX} ${source.label} failed`, error);
                rememberFailure(source.label, error);
            }
            setAction(source.id, {
                text: error instanceof NotListed ? 'Not found here — try the site ↗' : `${failureText(error)} — retry or open the site ↗`,
                tone: 'error'
            });
        }
    }

    function setAction(sourceId, action) {
        if (!state.menu) return;
        state.menu.actions.set(sourceId, { busy: false, ...action });
        updateRow(sourceId);
    }

    function openPendingTab(label) {
        const tab = window.open('', '_blank');
        if (!tab) return null;
        try {
            tab.opener = null;
            tab.document.title = `Preparing ${label} download…`;
            const message = tab.document.createElement('p');
            message.textContent = `Preparing the ${label} download… It will start in a moment. You can close this tab afterwards.`;
            message.style.font = '16px system-ui, sans-serif';
            message.style.margin = '48px auto';
            message.style.maxWidth = '36em';
            tab.document.body.append(message);
        } catch {
            // The tab is still usable as a navigation target.
        }
        return tab;
    }

    function navigateTo(url, tab) {
        if (!settings.openInNewTab) {
            window.location.assign(url);
            return true;
        }
        if (tab && !tab.closed) {
            tab.location.replace(url);
            return true;
        }
        const opened = window.open(url, '_blank');
        if (!opened) return false;
        try {
            opened.opener = null;
        } catch {
            // Cross-origin already; nothing to detach.
        }
        return true;
    }

    // ---------------------------------------------------------------- probes

    function probeKey(ctx, source) {
        return `${ctx.packageId}|${source.id}`;
    }

    function getCachedProbe(ctx, source) {
        return probeCache.get(probeKey(ctx, source))?.result;
    }

    // Finished results are shared across visits to the same app; an unfinished one belongs to the visit that
    // started it (navigation cancels it), so a later visit starts its own. Failed checks are never reused: checks
    // only start from user actions (opening the menu, a download), and the site may be back by then, or the user
    // just passed its Cloudflare check. "Not found" is kept for MISSING_RESULT_TTL_MS, "available" for
    // OK_RESULT_TTL_MS (or maxOkAge, before a download uses its links).
    function isReusable(entry, ctx, { maxOkAge = OK_RESULT_TTL_MS } = {}) {
        if (!entry) return false;
        const { state: status } = entry.result;
        const age = Date.now() - entry.settledAt;
        if (status === 'loading') return entry.sessionId === ctx.sessionId;
        if (status === 'unknown' || status === 'blocked') return false;
        if (status === 'missing') return age < MISSING_RESULT_TTL_MS;
        return age < maxOkAge;
    }

    // `userAction`: the user clicked the row, so a paused site is asked anyway (and un-paused if it answers).
    function getProbe(ctx, source, { maxOkAge, userAction = false } = {}) {
        const key = probeKey(ctx, source);
        const entry = probeCache.get(key);
        if (isReusable(entry, ctx, { maxOkAge })) return entry.promise;
        const host = source.checkHost;

        // Bounded by dropping the oldest finished answers; a check that's still running is never dropped (that would
        // let the next caller start the same request again).
        probeCache.delete(key); // re-inserted below, so the Map's order stays oldest-first
        for (const [oldKey, old] of probeCache) {
            if (probeCache.size < PROBE_CACHE_LIMIT) break;
            if (old.result.state !== 'loading') probeCache.delete(oldKey);
        }
        const fresh = { result: { state: 'loading' }, sessionId: ctx.sessionId, settledAt: 0 };
        // The pause is checked once the site's queue reaches this check, so checks queued behind a failing one
        // don't go out either.
        fresh.promise = withHostQueue(host, () => {
            const pause = userAction ? null : activeBackoff(host);
            if (pause) throw new Paused(pause.until);
            return withProbeSlot(() => source.probe(ctx));
        })
            .then(
                result => {
                    clearBackoff(host);
                    return { state: 'ok', ...result };
                },
                error => {
                    if (error instanceof PageChanged) throw error;
                    if (error instanceof Paused) return { state: 'blocked', until: error.until };
                    if (error instanceof NotListed) {
                        clearBackoff(host);
                        return { state: 'missing' };
                    }
                    recordBackoff(host, error);
                    rememberFailure(`${source.label} (check)`, error);
                    return { state: 'unknown', message: failureText(error) };
                })
            .then(result => {
                fresh.result = result;
                fresh.settledAt = Date.now();
                updateRow(source.id);
                return result;
            }, error => {
                if (probeCache.get(key) === fresh) probeCache.delete(key);
                throw error;
            });
        probeCache.set(key, fresh);
        updateRow(source.id);
        return fresh.promise;
    }

    // Store lookups are harmless for paid apps too; direct-download checks only run for free apps.
    // Only 'auto' sources are asked in the background; 'click' ones wait for the user.
    function autoCheckedSources(ctx) {
        return [...(ctx.isFree ? enabledSources('direct') : []), ...enabledSources('stores')]
            .filter(source => source.probe && source.check === 'auto');
    }

    function runProbes(ctx) {
        const checks = autoCheckedSources(ctx)
            .map(source => getProbe(ctx, source).then(result => result.state, () => null));
        Promise.all(checks).then(states => announceResults(ctx, states));
    }

    // Rows update silently for screen readers, so say once what the checks found (skipped if the menu closed,
    // the app changed, or a check was cancelled).
    function announceResults(ctx, states) {
        const menu = state.menu;
        if (!states.length || states.includes(null) || !menu?.open || menu.view !== 'sources' || state.mount?.ctx.packageId !== ctx.packageId) return;
        const count = status => states.filter(value => value === status).length;
        const parts = [[count('ok'), 'listed'], [count('missing'), 'not found'], [count('unknown'), 'couldn’t be checked'], [count('blocked'), 'paused']]
            .filter(([number]) => number)
            .map(([number, text]) => `${number} ${text}`);
        menu.live.textContent = `Availability checked: ${parts.join(', ')}.`;
    }

    // One check at a time per site: IzzyOnDroid's host serves three sources (IzzyOnDroid, Guardian, the archive).
    function withHostQueue(host, task) {
        const run = (hostQueues.get(host) || Promise.resolve()).then(task);
        const tail = run.then(() => {}, () => {});
        hostQueues.set(host, tail);
        tail.then(() => {
            if (hostQueues.get(host) === tail) hostQueues.delete(host);
        });
        return run;
    }

    function activeBackoff(host) {
        const pause = hostBackoff.get(host);
        return pause && pause.until > Date.now() ? pause : null;
    }

    function clearBackoff(host) {
        hostBackoff.delete(host);
    }

    // How long to leave a site alone after `error`: what the site asked for (Retry-After) when it said "too many
    // requests", fixed pauses for challenges and refusals, and a doubling pause for anything else.
    function recordBackoff(host, error) {
        if (!host || !(error instanceof SourceFailure)) return;
        const strikes = (hostBackoff.get(host)?.strikes || 0) + 1;
        let delay;
        if (error.kind === 'challenge') delay = BACKOFF_CHALLENGE_MS;
        else if (error.kind === 'denied') delay = BACKOFF_DENIED_MS;
        else if (error.kind === 'rate') delay = error.retryAfterMs ?? BACKOFF_RATE_MS;
        else delay = Math.min(BACKOFF_BASE_MS * 2 ** (strikes - 1), BACKOFF_TRANSIENT_MAX_MS);
        hostBackoff.set(host, { until: Date.now() + Math.min(Math.max(delay, 0), BACKOFF_MAX_MS), strikes });
    }

    function withProbeSlot(task) {
        return new Promise((resolve, reject) => {
            const run = () => {
                activeProbes += 1;
                Promise.resolve()
                    .then(task)
                    .then(resolve, reject)
                    .finally(() => {
                        activeProbes -= 1;
                        probeQueue.shift()?.();
                    });
            };
            if (activeProbes < PROBE_CONCURRENCY) run(); else probeQueue.push(run);
        });
    }

    // ---------------------------------------------------------------- sources

    function apkPureDirectUrl(ctx, variant) {
        return `https://d.apkpure.com/b/${variant}/${ctx.encodedPackageId}?version=latest`;
    }

    // HEAD follows the redirect to winudf.com without downloading the file.
    async function probeApkPure(ctx, variant) {
        // Only checked on a click, and with the site's cookies: a Cloudflare check the user passed may be needed.
        const result = await gmFetch(apkPureDirectUrl(ctx, variant), ctx, { method: 'HEAD', anonymous: false });
        const finalUrl = tryParseUrl(result.finalUrl);
        if (finalUrl && hostMatches(finalUrl.hostname, ['winudf.com'])) {
            expectSuccess(result);
            // winudf links carry the file name in the query (?filename=…); the path is an opaque id.
            const fileName = fileNameFromHeaders(result.headers) || finalUrl.searchParams.get('filename') || '';
            // Apps without an XAPK get redirected to the plain APK instead: that means "no XAPK", not a second APK.
            if (variant === 'XAPK' && !finalUrl.pathname.startsWith('/XAPK/') && !/\.xapk$/i.test(fileName)) throw new NotListed();
            return { version: versionFromFileName(fileName) };
        }
        expectSuccess(result);
        throw new SourceFailure('No download redirect');
    }

    // Other F-Droid-format repos, read through IzzyOnDroid's multi-repo browser. The page lists direct APK
    // links (newest first) and a "Version:" row; it answers 404 when the repo doesn't carry the app (expectSuccess
    // turns that into "not found"), so a 200 page without an APK link is one we don't recognise.
    function izzyRepoSource({ id, label, color, repo, hint, hosts, defaultOn }) {
        const page = ctx => `https://apt.izzysoft.de/fdroid/index/apk/${ctx.encodedPackageId}?repo=${repo}`;
        const probe = async ctx => {
            const result = await fetchText(page(ctx), ctx);
            // The archive's page lists every old build (about 1 MB of HTML), so a text scan finds the first APK link and
            // the version row; building a whole DOM is only the fallback for a layout the scan doesn't recognise.
            const found = scanRepoPage(result.text, result.finalUrl) || parseRepoPage(result.text, result.finalUrl);
            if (!found) throw new SourceFailure('Unexpected answer from the site');
            const { apk, version } = found;
            return { version, data: { files: [{ url: apk.href, label: `APK${version ? ` \u00b7 ${displayVersion(version)}` : ''}` }] } };
        };
        return {
            id, group: 'direct', label, color, hint, hosts, page, probe, defaultOn, check: 'auto', checkHost: 'apt.izzysoft.de',
            resolve: async (ctx, data) => ({ files: (data || (await probe(ctx)).data).files })
        };
    }

    // The first https link to an .apk file, and the "Version:" / "LastVersion:" row (<td><b>LastVersion:</b></td><td>1.2</td>).
    function scanRepoPage(text, baseUrl) {
        let apk = null;
        for (const match of text.matchAll(/href=(["'])([^"']+)\1/gi)) {
            const url = tryParseUrl(match[2].replace(/&amp;/g, '&'), baseUrl);
            if (url?.protocol === 'https:' && /\.apk$/i.test(url.pathname)) {
                apk = url;
                break;
            }
        }
        if (!apk) return null;
        // Only search near each "Version:" label: the page can be ~1 MB, and this pattern backtracks on long runs of tags.
        let cell;
        for (const label of [...text.matchAll(/Version:/gi)].slice(0, 20)) {
            const near = text.slice(Math.max(0, label.index - 300), label.index + 700);
            cell = /<td[^>]*>(?:\s|<[^>]+>)*(?:Last\s*)?Version:(?:\s|<[^>]+>)*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(near)?.[1];
            if (cell !== undefined) break;
        }
        return { apk, version: cell ? cleanText(cell.replace(/<[^>]+>/g, ' ')) || null : null };
    }

    function parseRepoPage(text, baseUrl) {
        const doc = parseMarkup(text);
        const apk = [...doc.querySelectorAll('a[href]')]
            .map(anchor => tryParseUrl(anchor.getAttribute('href'), baseUrl))
            .find(url => url?.protocol === 'https:' && /\.apk$/i.test(url.pathname));
        if (!apk) return null;
        // The row is labelled "Version:" or "Last Version:" depending on the page.
        const versionCell = [...doc.querySelectorAll('td')].find(cell => /^(?:Last\s*)?Version:$/i.test(cleanText(cell.textContent)));
        return { apk, version: cleanText(versionCell?.nextElementSibling?.textContent) || null };
    }

    function fdroidRepoSource({ id, label, color, apiBase, repoBase, page, hosts }) {
        const probe = ctx => probeFdroidRepo(ctx, apiBase, repoBase);
        return {
            id, group: 'direct', label, color, hint: 'Open-source build', hosts, page, probe, check: 'auto', checkHost: new URL(apiBase).hostname,
            resolve: async (ctx, data) => ({ files: (data || (await probe(ctx)).data).files })
        };
    }

    async function probeFdroidRepo(ctx, apiBase, repoBase) {
        const info = (await fetchJson(`${apiBase}/${ctx.encodedPackageId}`, ctx)).json;
        const builds = (Array.isArray(info?.packages) ? info.packages : [])
            .filter(build => Number.isSafeInteger(Number(build?.versionCode)));
        if (!builds.length) throw new SourceFailure('No builds listed');

        // Prefer the suggested version, but only if the repo actually has a build for it; otherwise the newest
        // build. The file name must use the version code of the build we pick, or the link 404s.
        const suggested = String(info?.suggestedVersionCode ?? '');
        const build = builds.find(candidate => String(candidate.versionCode) === suggested)
            || builds.reduce((newest, candidate) => (Number(candidate.versionCode) > Number(newest.versionCode) ? candidate : newest));
        const versionCode = Number(build.versionCode);
        const versionName = build.versionName || String(versionCode);
        return {
            version: versionName,
            data: { files: [{ url: `${repoBase}/${ctx.encodedPackageId}_${versionCode}.apk`, label: `APK · ${displayVersion(versionName)}` }] }
        };
    }

    // ---------------------------------------------------------------- Morphe patches

    // Returns the index right away (stale-while-revalidate). Checks Morphe for changes when the index is older
    // than PATCH_INDEX_TTL_MS, or sooner when the app being viewed isn't in it yet. Changes reach the open page
    // through onPatchIndexUpdated(). Only the very first load, with nothing cached, waits for the network.
    // The index has two independently revalidated parts, each { etag, apps }:
    //   community: { pkg: { name, inStore, bundles: [{ bundle, author, repo, source, patches, versions, experimental? }] } }  (bundles.json)
    //   official:  { pkg: { name, patches, versions, experimental?, apkRequired } }                                      (patches-list.json)
    // `versions` are the newest stable target versions; `experimental` is only present when some are marked so.
    // Storage is split the same way: a small meta record (fetchedAt + ETags) that is rewritten on every check,
    // and the data record, which is only rewritten when Morphe actually changed something.
    async function getPatchIndex(packageId) {
        patchIndexStoragePromise ||= readCachedPatchIndex().then(cached => {
            if (cached && (!patchIndex || cached.fetchedAt > patchIndex.fetchedAt)) patchIndex = cached;
        });
        await patchIndexStoragePromise;

        const age = patchIndex ? Date.now() - patchIndex.fetchedAt : Infinity;
        const missingApp = Boolean(packageId) && !patchInfo(packageId);
        if (age >= PATCH_INDEX_TTL_MS || (missingApp && age >= PATCH_INDEX_MISSING_RECHECK_MS)) {
            const refresh = refreshPatchIndex();
            if (!patchIndex) return refresh;
        }
        return patchIndex;
    }

    function refreshPatchIndex({ force = false } = {}) {
        if (patchRefreshPromise) return patchRefreshPromise;
        if (!force && Date.now() - patchIndexFailedAt < PATCH_INDEX_RETRY_MS) return Promise.resolve(patchIndex);

        const previous = patchIndex;
        patchRefreshPromise = (async () => {
            const base = await newestKnownIndex(previous);
            // Another tab checked moments ago: use its result instead of asking Morphe again.
            const index = !force && base && Date.now() - base.fetchedAt < PATCH_INDEX_MISSING_RECHECK_MS
                ? base
                : await fetchPatchIndex(base);
            patchIndex = index;
            patchIndexFailedAt = 0;
            // A 304 keeps the same apps objects, so only real changes redraw the page.
            if (!previous || index.community.apps !== previous.community.apps || index.official.apps !== previous.official.apps) {
                onPatchIndexUpdated();
            }
            return index;
        })()
            .catch(error => {
                console.warn(`${LOG_PREFIX} Could not load the Morphe patch list`, error);
                patchIndexFailedAt = Date.now();
                return patchIndex;
            })
            .finally(() => {
                patchRefreshPromise = null;
                updatePatchStatus();
            });
        return patchRefreshPromise;
    }

    function onPatchIndexUpdated() {
        const mount = state.mount;
        if (mount) renderPatchChip(mount.root, mount.anchor, mount.ctx);
        const menu = state.menu;
        if (menu?.open && menu.view === 'sources' && mount) {
            const hadFocus = menu.body.contains(document.activeElement);
            renderSourcesView();
            positionMenu();
            if (hadFocus) focusFirstRow();
        }
    }

    function patchAppCount(index) {
        return new Set([...Object.keys(index.community.apps), ...Object.keys(index.official.apps)]).size;
    }

    function patchStatusText() {
        if (!patchIndex) return patchRefreshPromise ? 'Downloading the Morphe patch list…' : 'Morphe patch list not downloaded yet';
        return `Morphe list: ${patchAppCount(patchIndex)} apps · checked ${relativeTime(patchIndex.fetchedAt)}`;
    }

    function updatePatchStatus() {
        const status = state.menu?.body.querySelector('.pas-patch-status');
        if (status) status.textContent = patchStatusText();
    }

    function minutesUntil(timestamp) {
        return Math.max(1, Math.ceil((timestamp - Date.now()) / 60000));
    }

    function relativeTime(timestamp) {
        const minutes = Math.round((Date.now() - timestamp) / 60000);
        if (minutes < 1) return 'just now';
        if (minutes < 60) return `${minutes} min ago`;
        const hours = Math.round(minutes / 60);
        return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
    }

    function isIndexPart(part) {
        return Boolean(part) && typeof part === 'object' && Boolean(part.apps) && typeof part.apps === 'object';
    }

    async function readPatchMeta() {
        try {
            const meta = await GM.getValue(PATCH_META_KEY, null);
            return meta && Number.isFinite(meta.fetchedAt) ? meta : null;
        } catch {
            return null;
        }
    }

    async function readCachedPatchIndex() {
        try {
            const [meta, data] = await Promise.all([readPatchMeta(), GM.getValue(PATCH_DATA_KEY, null)]);
            clearLegacyPatchKeys();
            if (!meta) return null;
            if (!isValidIndexPart(data?.community, 'community') || !isValidIndexPart(data?.official, 'official')) {
                // Damaged, or written in a shape this version doesn't know. Its ETags go too, so the next check
                // downloads the list in full instead of getting "304 Not Modified" for data it can't use.
                console.warn(`${LOG_PREFIX} Ignoring a damaged stored patch list`);
                await Promise.all([GM.setValue(PATCH_META_KEY, null), GM.setValue(PATCH_DATA_KEY, null)]);
                return null;
            }
            return { fetchedAt: meta.fetchedAt, community: data.community, official: data.official };
        } catch {
            return null;
        }
    }

    // Checks every app entry, not just the outer shape: the menu reads `bundles`, `versions` and `patches` of
    // whatever app is open, so one bad entry would otherwise break it for that app.
    function isValidIndexPart(part, kind) {
        if (!isIndexPart(part) || Array.isArray(part.apps)) return false;
        const entries = Object.values(part.apps);
        if (entries.length > MAX_PATCH_APPS) return false;
        return entries.every(app => app && typeof app === 'object' && (kind === 'community'
            ? Array.isArray(app.bundles) && app.bundles.length <= MAX_BUNDLES_PER_APP && app.bundles.every(isValidPatchEntry)
            : isValidPatchEntry(app)));
    }

    function isValidPatchEntry(entry) {
        const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string');
        return Boolean(entry) && typeof entry === 'object' && Number.isFinite(entry.patches)
            && strings(entry.versions) && (entry.experimental === undefined || strings(entry.experimental));
    }

    // An older version's summary (about 500 KB) would otherwise stay in storage for good. Runs on every load, not
    // just the first: a Play tab still running the old version rewrites the old keys until it's reloaded. Only the
    // small meta record is read to find out; the keys are overwritten with null because the script can't delete values.
    async function clearLegacyPatchKeys() {
        try {
            if ((await GM.getValue(LEGACY_PATCH_KEYS[0], null)) === null) return;
            await Promise.all(LEGACY_PATCH_KEYS.map(key => GM.setValue(key, null)));
        } catch (error) {
            console.warn(`${LOG_PREFIX} Could not clear the old patch list`, error);
        }
    }

    // Reset forgets the stored patch list as well, so a damaged copy can't outlive it. The in-memory copy and its
    // ETags go too: otherwise the next check would get "304 Not Modified" and never rewrite the data record.
    async function resetPatchIndex() {
        patchIndex = null;
        patchIndexFailedAt = 0;
        try {
            await Promise.all([GM.setValue(PATCH_META_KEY, null), GM.setValue(PATCH_DATA_KEY, null)]);
        } catch (error) {
            console.warn(`${LOG_PREFIX} Could not clear the patch list`, error);
        }
        updatePatchStatus();
    }

    // The newest index any tab has produced: the in-memory one, or a newer stored one. Only reads the
    // (large) data record when the stored ETags show its content differs from what this tab already has.
    async function newestKnownIndex(current) {
        const meta = await readPatchMeta();
        if (!meta || meta.fetchedAt <= (current?.fetchedAt || 0)) return current;
        if (current && meta.communityEtag === current.community.etag && meta.officialEtag === current.official.etag) {
            return { ...current, fetchedAt: meta.fetchedAt };
        }
        return (await readCachedPatchIndex()) || current;
    }

    async function fetchPatchIndex(base) {
        const [community, official] = await Promise.all([
            fetchIndexPart(MORPHE_BUNDLES_URL, base?.community, buildCommunityIndex),
            // The official list is optional: on failure keep what we had. With no ETag stored for it, the next
            // check downloads it in full again, so a failure can't get stuck behind a 304.
            fetchIndexPart(MORPHE_OFFICIAL_URL, base?.official, buildOfficialIndex).catch(error => {
                console.warn(`${LOG_PREFIX} Could not load official Morphe patches`, error);
                return base?.official ? { ...base.official, etag: null } : { etag: null, apps: {} };
            })
        ]);
        const index = { fetchedAt: Date.now(), community, official };
        const save = (key, value) => Promise.resolve(GM.setValue(key, value))
            .catch(error => console.warn(`${LOG_PREFIX} Could not cache the patch list`, error));
        if (community.apps !== base?.community.apps || official.apps !== base?.official.apps) {
            await save(PATCH_DATA_KEY, { community, official });
        }
        save(PATCH_META_KEY, { fetchedAt: index.fetchedAt, communityEtag: community.etag, officialEtag: official.etag });
        return index;
    }

    // Conditional GET: a 304 returns the previous part unchanged (same object), anything else is rebuilt.
    async function fetchIndexPart(url, previous, build) {
        const headers = previous?.etag ? { 'If-None-Match': previous.etag } : undefined;
        const reply = await gmFetch(url, null, { headers, timeout: PATCH_INDEX_TIMEOUT_MS, maxLength: MAX_PATCH_INDEX_CHARS });
        if (reply.status === 304 && previous) return previous;
        expectSuccess(reply);
        let json;
        try {
            json = JSON.parse(reply.text);
        } catch {
            throw new SourceFailure('Unexpected response');
        }
        const etag = headerValue(reply.headers, 'etag');
        const apps = build(json);
        // Same content without a 304 (e.g. the server sent no ETag): keep the old object so nothing redraws.
        if (previous && JSON.stringify(apps) === JSON.stringify(previous.apps)) return { etag, apps: previous.apps };
        return { etag, apps };
    }

    // Reduces the ~6.6 MB community catalog to the per-app summary the UI needs. Bundles are third-party data,
    // so one malformed bundle is skipped instead of failing the whole index.
    function buildCommunityIndex(data) {
        const apps = {};
        let appCount = 0;
        const store = data?.store && typeof data.store === 'object' ? data.store : {};
        const compatibilities = Array.isArray(data?.compatibilities) ? data.compatibilities : [];
        for (const bundle of Array.isArray(data?.bundles) ? data.bundles : []) {
            try {
                const perApp = countPatchesByPackage(bundle?.patches, patch => {
                    const key = patch.compatiblePackagesKey ?? patch.compatibilityKey;
                    return Array.isArray(patch.compatiblePackages) ? patch.compatiblePackages : compatibilities[key];
                });
                for (const [packageName, info] of perApp) {
                    if (!apps[packageName]) {
                        if (appCount >= MAX_PATCH_APPS) continue;
                        appCount += 1;
                        apps[packageName] = { name: String(store[packageName]?.name || info.name || ''), inStore: Boolean(store[packageName]), bundles: [] };
                    }
                    if (apps[packageName].bundles.length >= MAX_BUNDLES_PER_APP) continue;
                    apps[packageName].bundles.push({
                        bundle: String(bundle.name || bundle.repo || 'Patch bundle').slice(0, 60),
                        author: String(bundle.author || '').slice(0, 40),
                        repo: /^[\w.-]+\/[\w.-]+$/.test(bundle.repo || '') ? bundle.repo : null,
                        // Which site hosts the repo (github, codeberg, gitlab): "owner/name" alone doesn't say.
                        source: /^[a-z]{1,20}$/i.test(bundle.source || '') ? bundle.source.toLowerCase() : null,
                        patches: info.count,
                        ...versionSummary(info)
                    });
                }
            } catch (error) {
                console.warn(`${LOG_PREFIX} Skipped a malformed Morphe bundle`, error);
            }
        }
        for (const app of Object.values(apps)) app.bundles.sort((a, b) => b.patches - a.patches);
        return apps;
    }

    function buildOfficialIndex(data) {
        const apps = {};
        let appCount = 0;
        for (const [packageName, info] of countPatchesByPackage(data?.patches, patch => patch.compatiblePackages)) {
            if (++appCount > MAX_PATCH_APPS) break;
            apps[packageName] = {
                name: String(info.name || ''), patches: info.count, ...versionSummary(info),
                // Morphe marks apps whose patches only work on a full APK (not a split bundle such as XAPK).
                apkRequired: info.fileTypes.has('APK_REQUIRED')
            };
        }
        return apps;
    }

    // Accepts both patch-list shapes: [{packageName, targets|versions}] and {packageName: [versions]}.
    function countPatchesByPackage(patches, getCompatible) {
        const list = value => (Array.isArray(value) ? value : []);
        const perApp = new Map();
        for (const patch of list(patches)) {
            if (!patch || typeof patch !== 'object') continue;
            const compatible = getCompatible(patch);
            // Each version is { version, experimental }. Only targets can be marked experimental; plain version
            // lists (the older shape) carry no such flag.
            const plain = versions => list(versions).map(version => ({ version, experimental: false }));
            const targets = Array.isArray(compatible)
                ? compatible.map(item => ({
                    packageName: item?.packageName,
                    name: item?.name,
                    fileType: item?.apkFileType,
                    versions: list(item?.targets)
                        .map(target => ({ version: target?.version, experimental: target?.isExperimental === true }))
                        .concat(plain(item?.versions))
                }))
                : compatible && typeof compatible === 'object'
                    ? Object.entries(compatible).map(([packageName, versions]) => ({ packageName, versions: plain(versions) }))
                    : [];
            // Bundles can list a patch more than once for an app (the same package twice, or per-version copies under the
            // same name), so each app counts distinct patch names. Unnamed patches count once each.
            const name = typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().toLowerCase() : Symbol('unnamed');
            for (const target of targets) {
                if (!toPackageId(target.packageName)) continue;
                const info = perApp.get(target.packageName)
                    || { count: 0, names: new Set(), name: target.name, versions: new Set(), experimental: new Set(), fileTypes: new Set() };
                if (!info.names.has(name)) info.count += 1;
                info.names.add(name);
                target.versions.forEach(({ version, experimental }) => {
                    if (version) (experimental ? info.experimental : info.versions).add(String(version));
                });
                if (typeof target.fileType === 'string') info.fileTypes.add(target.fileType);
                perApp.set(target.packageName, info);
            }
        }
        // A version some patch declares as stable is stable, even if another patch marks it experimental.
        for (const info of perApp.values()) info.versions.forEach(version => info.experimental.delete(version));
        return perApp;
    }

    // Stable versions (newest first) and, only when there are any, experimental ones. Morphe Manager hides
    // experimental targets by default, so Sideport leads with the newest stable one too.
    function versionSummary(info) {
        const summary = { versions: latestVersions(info.versions) };
        if (info.experimental.size) summary.experimental = latestVersions(info.experimental);
        return summary;
    }

    // Newest first. Only the leading dotted number counts ("1.2.3-beta4" → 1.2.3); on a tie, a plain release
    // ranks above a pre-release (anything after the number).
    function latestVersions(versions) {
        const lead = version => version.match(/^\d+(?:\.\d+)*/)?.[0] || '';
        const numbers = version => (lead(version) || '0').split('.').map(Number);
        const isPreRelease = version => version !== lead(version);
        return [...versions]
            .sort((a, b) => {
                const left = numbers(a);
                const right = numbers(b);
                for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
                    if ((left[i] || 0) !== (right[i] || 0)) return (right[i] || 0) - (left[i] || 0);
                }
                return isPreRelease(a) - isPreRelease(b);
            })
            .slice(0, 3);
    }

    // Merged view of both index parts for one app, or null when Morphe has nothing for it.
    // Never throws: a bad entry means "no patches", not a menu that won't open.
    function patchInfo(packageId) {
        if (!patchIndex) return null;
        try {
            const own = apps => (Object.hasOwn(apps, packageId) ? apps[packageId] : undefined);
            const community = own(patchIndex.community.apps);
            const official = own(patchIndex.official.apps);
            if (!community?.bundles?.length && !official) return null;
            return {
                name: community?.name || official?.name || '',
                inStore: Boolean(community?.inStore),
                community: community?.bundles || [],
                official: official || null
            };
        } catch (error) {
            console.warn(`${LOG_PREFIX} Skipped a damaged patch entry`, error);
            return null;
        }
    }

    function pluralPatches(count) {
        return `${count} patch${count === 1 ? '' : 'es'}`;
    }

    // Which app versions a bundle's patches were made for. Sideport doesn't know the version Play would install,
    // so this says what the patches target rather than claiming they fit this download. `entry` is a stored
    // summary: { versions, experimental? }. The short form names the newest stable version; when every
    // declared version is experimental it names the newest of those and says so.
    function targetVersions(entry, all = false) {
        const stable = entry.versions || [];
        const experimental = entry.experimental || [];
        const list = versions => (all ? versions : versions.slice(0, 1)).map(displayVersion).join(' / ');
        if (!stable.length && !experimental.length) return 'any version';
        if (!stable.length) return `for ${list(experimental)} (experimental)`;
        return all && experimental.length
            ? `for ${list(stable)}; experimental: ${list(experimental)}`
            : `for ${list(stable)}`;
    }

    function morpheAppUrl(ctx, app) {
        if (!app.community.length) return MORPHE_OFFICIAL_PAGE;
        // Community bundles live on the community index, even for an app that has no store page there.
        return app.inStore ? `https://morphe-patches.software/?app=${ctx.encodedPackageId}#apps` : 'https://morphe-patches.software/#apps';
    }

    function patchSources(ctx) {
        const app = patchInfo(ctx.packageId);
        if (!app) return [];
        const appUrl = morpheAppUrl(ctx, app);
        // The count is every distinct patch across all declared versions; the version shown may support fewer of
        // them, hence "up to".
        const describe = entry => `up to ${pluralPatches(entry.patches)} · ${targetVersions(entry)}`;
        const rows = [];
        if (app.official) {
            const hint = `${describe(app.official)}${app.official.apkRequired ? ' · full APK only' : ''}`;
            rows.push({ id: 'morphe-official', label: 'Morphe (official)', color: MORPHE_BLUE, badge: 'Patch', badgeClass: 'pas-badge-morphe', url: MORPHE_OFFICIAL_PAGE, hint });
        }
        const bundles = app.community.map(bundle => ({ ...bundle, recommended: isRecommendedBundle(bundle) }));
        // Stable sort: recommended first, otherwise keep the patch-count order from the index.
        bundles.sort((a, b) => b.recommended - a.recommended);
        bundles.forEach((bundle, index) => rows.push({
            id: `morphe-${index}`, label: bundle.bundle, color: MORPHE_TEAL,
            badge: bundle.recommended ? 'Recommended' : 'Patch', badgeClass: bundle.recommended ? 'pas-badge-morphe pas-badge-rec' : 'pas-badge-morphe',
            url: bundle.recommended ? `https://github.com/${bundle.repo}` : appUrl,
            // A bundle's name and author are whatever its publisher wrote; for a recommended one the row shows the
            // GitHub repo it was matched on, so a look-alike name can't borrow the badge unnoticed.
            hint: `${bundle.recommended ? `${bundle.repo} · ` : bundle.author ? `by ${bundle.author} · ` : ''}${describe(bundle)}`
        }));
        return rows;
    }

    // Matches on the GitHub repo only: the same "owner/name" on Codeberg or GitLab is a different project.
    function isRecommendedBundle(bundle) {
        if (!bundle?.repo || bundle.source !== 'github') return false;
        const [owner, name] = bundle.repo.toLowerCase().split('/');
        return RECOMMENDED_BUNDLES.some(entry => {
            const [wantOwner, wantName] = entry.toLowerCase().split('/');
            return owner === wantOwner && (wantName === '*' || name === wantName);
        });
    }

    async function attachPatchChip(root, anchor, ctx) {
        if (!settings.showPatches) return;
        try {
            await getPatchIndex(ctx.packageId);
            renderPatchChip(root, anchor, ctx);
        } catch (error) {
            console.warn(`${LOG_PREFIX} Could not show the Morphe badge`, error);
        }
    }

    // Adds, replaces or removes the chip to match the current index.
    function renderPatchChip(root, anchor, ctx) {
        if (ctx.sessionId !== state.sessionId || !root.isConnected) return;
        const existing = root.querySelector('.pas-chip');
        const app = settings.showPatches ? patchInfo(ctx.packageId) : null;
        if (!app) {
            existing?.remove();
            return;
        }

        // Bundles often repackage the same patches (forks of the official set), so adding them up would count the same
        // patch many times. The chip shows the largest single source; the tooltip lists every source.
        const largest = Math.max(app.official?.patches || 0, ...app.community.map(bundle => bundle.patches));
        const sources = app.community.length + (app.official ? 1 : 0);
        const details = [
            app.official ? `Morphe official — up to ${pluralPatches(app.official.patches)}, ${targetVersions(app.official, true)}${app.official.apkRequired ? ', full APK only' : ''}` : null,
            ...app.community.map(bundle => `${bundle.bundle}${bundle.author ? ` (${bundle.author})` : ''} — up to ${pluralPatches(bundle.patches)}, ${targetVersions(bundle, true)}`)
        ].filter(Boolean);
        const sourceCount = `${sources} source${sources === 1 ? '' : 's'}`;
        const chip = el('a', {
            className: 'pas-chip', href: morpheAppUrl(ctx, app), target: '_blank', rel: 'noopener noreferrer',
            title: `Morphe patches for this app (${sourceCount}):\n${details.join('\n')}`,
            'aria-label': `Morphe patches available: up to ${pluralPatches(largest)} in one bundle, from ${sourceCount}`
        }, icon('extension'), el('span', { text: `Morphe · up to ${pluralPatches(largest)}` }));
        chip.addEventListener('click', event => event.stopPropagation());
        if (existing) existing.replaceWith(chip); else anchor.after(chip);
    }

    function syncPatchChip() {
        const mount = state.mount;
        if (!mount) return;
        if (settings.showPatches) {
            attachPatchChip(mount.root, mount.anchor, mount.ctx);
        } else {
            mount.root.querySelector('.pas-chip')?.remove();
        }
    }

    async function refreshPatchList() {
        showToast('Checking Morphe for changes…');
        const previous = patchIndex;
        updatePatchStatus();
        const index = await refreshPatchIndex({ force: true });
        if (!index || patchIndexFailedAt) {
            showToast('Could not reach Morphe — try again later');
            return;
        }
        const unchanged = previous && index.community.apps === previous.community.apps && index.official.apps === previous.official.apps;
        showToast(unchanged
            ? `Already up to date · ${patchAppCount(index)} apps`
            : `Patch list updated · ${patchAppCount(index)} apps`);
    }

    // ---------------------------------------------------------------- network

    // Every request goes through the userscript manager, which bypasses CORS for hosts listed under @connect.
    // ctx ties a request to the current page; pass null for page-independent work (the Morphe index).
    // Resolves to { status, finalUrl, headers, text } for any HTTP status; rejects only when nothing came back.
    // Uses the callback form of GM.xmlHttpRequest: Greasemonkey 4 returns undefined instead of a promise, while
    // Tampermonkey and Violentmonkey support callbacks too. Page-bound requests are registered so teardown()
    // can cancel them when the user navigates away.
    // Requests go without cookies (`anonymous`) unless the caller says otherwise: only the on-click APKPure check
    // needs them. Tampermonkey and Violentmonkey document `anonymous`; Greasemonkey 4 doesn't.
    function gmFetch(url, ctx, { method = 'GET', headers, body, timeout = REQUEST_TIMEOUT_MS, maxLength = MAX_RESPONSE_CHARS, anonymous = true } = {}) {
        if (ctx !== null) assertCurrent(ctx);
        return new Promise((resolve, reject) => {
            let settled = false;
            let ticket = null;
            let watchdog = 0;
            const finish = (outcome, value) => {
                if (settled) return;
                settled = true;
                window.clearTimeout(watchdog);
                if (ticket) inflightRequests.delete(ticket);
                if (ctx !== null && ctx.sessionId !== state.sessionId) reject(new PageChanged());
                else if (outcome === 'ok') resolve(value);
                else reject(value);
            };
            let control;
            try {
                control = GM.xmlHttpRequest({
                    url, method, headers, data: body, timeout, anonymous,
                    onload: reply => {
                        if (!reply?.status) return finish('fail', new SourceFailure('Network error', { kind: 'network' }));
                        // A source's answer is parsed on the page's thread; refuse one far bigger than any real one.
                        if ((reply.responseText || '').length > maxLength) return finish('fail', new SourceFailure('Response too large'));
                        return finish('ok', { status: reply.status, finalUrl: reply.finalUrl || url, headers: reply.responseHeaders || '', text: reply.responseText || '' });
                    },
                    onerror: failure => finish('fail', networkFailure(failure)),
                    ontimeout: () => finish('fail', new SourceFailure('Timed out', { kind: 'timeout' })),
                    onabort: () => finish('fail', new SourceFailure('Cancelled'))
                });
            } catch (failure) {
                finish('fail', networkFailure(failure));
                return;
            }
            // Tampermonkey also returns a promise that rejects on errors the callbacks already handle.
            if (typeof control?.then === 'function') control.then(null, () => {});
            if (!settled) {
                watchdog = window.setTimeout(() => {
                    finish('fail', new SourceFailure('Timed out', { kind: 'timeout' })); // first, so onabort can't win
                    try {
                        control?.abort?.();
                    } catch {
                        // Already finished.
                    }
                }, timeout + WATCHDOG_MARGIN_MS);
            }
            if (ctx !== null && !settled) {
                ticket = {
                    sessionId: ctx.sessionId,
                    cancel: () => {
                        try {
                            control?.abort?.();
                        } catch {
                            // Already finished.
                        }
                        finish('fail', new PageChanged()); // settle even if the manager never fires onabort
                    }
                };
                inflightRequests.add(ticket);
            }
        });
    }

    async function fetchText(url, ctx, options) {
        return expectSuccess(await gmFetch(url, ctx, options));
    }

    async function fetchJson(url, ctx, options) {
        const result = await fetchText(url, ctx, options);
        try {
            return { ...result, json: JSON.parse(result.text) };
        } catch {
            throw new SourceFailure('Unexpected response');
        }
    }

    function expectSuccess(result) {
        const { status } = result;
        if (status === 404 || status === 410) throw new NotListed();
        if (isBotCheck(result)) throw new SourceFailure('Cloudflare check — open the site', { kind: 'challenge' });
        if (status >= 200 && status < 300) return result;
        if (status === 401 || status === 403) throw new SourceFailure(`HTTP ${status}`, { kind: 'denied' });
        if (status === 429 || status === 503) {
            throw new SourceFailure(`HTTP ${status}`, { kind: 'rate', retryAfterMs: retryAfterMs(result.headers) });
        }
        throw new SourceFailure(`HTTP ${status}`, { kind: status >= 500 ? 'server' : 'other' });
    }

    // Retry-After is either seconds or an HTTP date. Null when missing or unreadable.
    function retryAfterMs(headers) {
        const value = headerValue(headers, 'retry-after');
        if (!value) return null;
        if (/^\d{1,9}$/.test(value)) return Number(value) * 1000;
        const date = Date.parse(value);
        return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
    }

    // Cloudflare answers automated requests with a 403/503 interstitial instead of the page.
    function isBotCheck({ status, headers, text }) {
        return (status === 403 || status === 503)
            && /cf-mitigated|challenge-platform|just a moment/i.test(`${headers}\n${text.slice(0, 4000)}`);
    }

    function networkFailure(failure) {
        const detail = [failure, failure?.error, failure?.message, failure?.type].filter(part => typeof part === 'string').join(' ');
        if (/timeout/i.test(detail)) return new SourceFailure('Timed out', { kind: 'timeout' });
        if (/not (?:permitted|allowed)|@connect|blacklist|denied/i.test(detail)) return new SourceFailure('Blocked by script manager', { kind: 'manager' });
        return new SourceFailure('Network error', { kind: 'network' });
    }

    function failureText(error) {
        return error instanceof SourceFailure ? error.message : 'Unexpected error';
    }

    function assertCurrent(ctx) {
        if (!ctx || ctx.sessionId !== state.sessionId) throw new PageChanged();
    }

    // ---------------------------------------------------------------- helpers

    function el(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (value == null || value === false) continue;
            if (key === 'className') node.className = value;
            else if (key === 'text') node.textContent = value;
            else if (key === 'dataset') Object.assign(node.dataset, value);
            else if (key === 'checked') node.checked = Boolean(value);
            // on* props only ever become listeners: a string would otherwise turn into an inline handler attribute.
            else if (/^on/i.test(key)) { if (typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value); }
            else node.setAttribute(key, value === true ? '' : String(value));
        }
        node.append(...children.flat().filter(child => child != null && child !== false && child !== ''));
        return node;
    }

    function icon(name) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.classList.add('pas-icon');
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', ICONS[name]);
        svg.append(path);
        return svg;
    }

    function dot(color) {
        const node = el('span', { className: 'pas-dot', 'aria-hidden': 'true' });
        node.style.setProperty('--pas-dot', color);
        return node;
    }

    function parseColor(value) {
        const match = (value || '').match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?/);
        if (!match) return null;
        const [red, green, blue] = match.slice(1, 4).map(Number);
        return { luminance: 0.2126 * red + 0.7152 * green + 0.0722 * blue, alpha: match[4] === undefined ? 1 : Number(match[4]) };
    }

    // Follows Play's own theme: the first opaque page background wins, the OS setting is only a last resort.
    function detectDarkTheme() {
        for (const element of [document.body, document.documentElement]) {
            const background = element && parseColor(getComputedStyle(element).backgroundColor);
            if (background && background.alpha > 0.5) return background.luminance < 128;
        }
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }

    // Play shows some app headers on a dark banner inside an otherwise light page, so buttons placed in the
    // page follow the text colour around them: light text means a dark backdrop.
    function detectContextDark(element) {
        const text = element ? parseColor(getComputedStyle(element).color) : null;
        return text ? text.luminance > 150 : detectDarkTheme();
    }

    function applyTheme(...nodes) {
        const pageTheme = detectDarkTheme() ? 'dark' : 'light';
        nodes.forEach(node => {
            if (!node) return;
            const inPage = ['pas-inline', 'pas-after-row', 'pas-after-heading'].some(name => node.classList.contains(name));
            node.dataset.theme = inPage ? (detectContextDark(node.parentElement) ? 'dark' : 'light') : pageTheme;
        });
    }

    function refreshTheme() {
        // Play repaints its own background first; wait a frame before sampling it (one sample per frame).
        if (state.themeFrame) return;
        state.themeFrame = window.requestAnimationFrame(() => {
            state.themeFrame = 0;
            applyTheme(state.mount?.root, state.menu?.root, document.querySelector('.pas-toast'));
        });
    }

    function showToast(message) {
        let toast = document.querySelector('.pas-toast');
        if (!toast) {
            toast = el('div', { className: 'pas-root pas-toast', role: 'status', 'aria-live': 'polite', lang: 'en' });
            document.body.append(toast);
        }
        applyTheme(toast);
        toast.textContent = message;
        toast.classList.add('is-visible');
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2600);
    }

    async function copyText(text) {
        if (typeof GM !== 'undefined' && typeof GM.setClipboard === 'function') {
            await GM.setClipboard(text, 'text');
        } else {
            await navigator.clipboard.writeText(text);
        }
    }

    async function copyPackageId() {
        const packageId = state.mount?.ctx.packageId || getRoute()?.packageId;
        if (!packageId) {
            showToast('Open an app page on Google Play first');
            return;
        }
        try {
            await copyText(packageId);
            showToast(`Copied ${packageId}`);
        } catch {
            showToast('Could not copy the package ID');
        }
    }

    function rememberFailure(sourceLabel, error) {
        recentFailures.push({ source: sourceLabel, error: failureText(error), at: new Date().toISOString() });
        if (recentFailures.length > 5) recentFailures.shift();
    }

    // Everything needed to debug "the button doesn't show up" or "a source fails" from a user report.
    function collectDiagnostics() {
        const info = typeof GM !== 'undefined' ? GM.info : null;
        const route = getRoute();
        const mount = state.mount;
        return {
            sideport: info?.script?.version || 'unknown',
            manager: info ? `${info.scriptHandler || 'unknown'} ${info.version || ''}`.trim() : 'unknown',
            // Only the app id: the rest of the Play URL (language, country, referrer tags) isn't needed for a bug report.
            url: `${location.origin}${location.pathname}${route?.packageId ? `?id=${route.packageId}` : ''}`,
            pageLanguage: document.documentElement.lang || null,
            signedIn: Boolean(document.querySelector('[aria-label*="Google Account" i], [aria-label*="account menu" i] img, a[href*="SignOutOptions"]')),
            route: route ? (route.isDetails ? route.key : 'search') : null, // not the search words themselves
            // Counts only. On a search page the widgets' ids are the top results' package ids, which hint at what was
            // searched, and their text can carry account wording; diagnostics get pasted into public issues.
            widgets: widgetCounts(),
            hiddenPlacementsSkipped: state.hiddenPlacements,
            mounted: Boolean(mount?.root.isConnected),
            mountStrategy: MOUNT_STRATEGIES[state.strategy],
            removalsByPlay: state.remounts,
            // Same reason: on a search page the mounted app is the top result.
            package: route?.isDetails ? mount?.ctx.packageId || null : null,
            paid: mount ? !mount.ctx.isFree : null,
            theme: mount?.root.dataset.theme || null,
            morpheList: patchIndex ? { apps: patchAppCount(patchIndex), checked: new Date(patchIndex.fetchedAt).toISOString() } : null,
            recentFailures
        };
    }

    function widgetCounts() {
        const widgets = [...document.querySelectorAll(WIDGET_SELECTOR)];
        return { found: widgets.length, hidden: widgets.filter(widget => !isRendered(widget)).length };
    }

    async function copyDiagnostics() {
        try {
            await copyText(JSON.stringify(collectDiagnostics(), null, 2));
            showToast('Diagnostics copied — paste them into your GitHub issue');
        } catch {
            showToast('Could not copy diagnostics');
        }
    }

    function tryParseUrl(value, base) {
        if (typeof value !== 'string' || !value) return null;
        try {
            return new URL(value, base);
        } catch {
            return null;
        }
    }

    // Everything Sideport links to or opens must be an absolute https:// URL.
    function toHttpsUrl(value) {
        const url = tryParseUrl(value, location.href);
        if (!url) throw new SourceFailure('Invalid link');
        if (url.protocol !== 'https:') throw new SourceFailure('Insecure link blocked');
        return url.toString();
    }

    // Non-throwing variant for rendering: an unusable link must not break the whole menu.
    function safeHttpsUrl(value) {
        try {
            return toHttpsUrl(value);
        } catch {
            return null;
        }
    }

    function safeHost(value) {
        try {
            return new URL(value).hostname.replace(/^www\./, '');
        } catch {
            return '';
        }
    }

    function hostMatches(host, domains) {
        return Boolean(host) && domains.some(domain => host === domain || host.endsWith(`.${domain}`));
    }

    // Entries are domains (subdomains included) or a host followed by a path prefix ("host/owner/").
    function isAllowedHost(url, domains) {
        if (!domains) return true;
        const parsed = tryParseUrl(url);
        if (!parsed) return false;
        const host = parsed.hostname.replace(/^www\./, '');
        return domains.some(entry => {
            const slash = entry.indexOf('/');
            return slash < 0
                ? hostMatches(host, [entry])
                : host === entry.slice(0, slash) && parsed.pathname.startsWith(entry.slice(slash));
        });
    }

    // Versions are stored as the source gave them; some already start with "v" ("v0.14"), so only one is shown.
    function displayVersion(version) {
        return `v${String(version).replace(/^v(?=\d)/i, '')}`;
    }

    function fileNameFromHeaders(headers) {
        const match = (headerValue(headers, 'content-disposition') || '').slice(0, 1024).match(/filename\*?=(?:UTF-8'')?"?([^";\r\n]+)/i);
        return match ? safeDecode(match[1]) : null;
    }

    // One response header's value, read line by line: headers are third-party text, and a regex across the whole
    // block can be made to backtrack for seconds on a crafted header.
    function headerValue(headers, name) {
        const prefix = `${name.toLowerCase()}:`;
        for (const line of String(headers || '').split('\n')) {
            if (line.slice(0, prefix.length).toLowerCase() === prefix) return line.slice(prefix.length).trim() || null;
        }
        return null;
    }

    function versionFromFileName(fileName) {
        // Real file names are short; the cap keeps this backtracking pattern cheap on a crafted one.
        return fileName?.slice(0, 255).match(/_v?(\d+(?:\.\d+)+[\w.-]*?)_/)?.[1] || null;
    }

    function safeDecode(value) {
        try {
            return decodeURIComponent(value);
        } catch {
            return value;
        }
    }

    function cleanText(value) {
        return (value || '').replace(/\s+/g, ' ').trim();
    }

    // Parses fetched markup into an inert document (scripts don't run, images don't load).
    // If the page enforces Trusted Types and the manager runs us in the page world, parseFromString needs a
    // TrustedHTML value. The policy only marks text that is parsed into an inert document, never inserted into Play.
    let markupPolicy;
    function parseMarkup(markup) {
        const parser = new DOMParser();
        try {
            return parser.parseFromString(markup, 'text/html');
        } catch (error) {
            if (!window.trustedTypes?.createPolicy) throw error;
            markupPolicy ||= window.trustedTypes.createPolicy('sideport-inert-parse', { createHTML: value => value });
            return parser.parseFromString(markupPolicy.createHTML(markup), 'text/html');
        }
    }

    // ---------------------------------------------------------------- styles

    function injectStyles() {
        if (document.getElementById('pas-styles')) return;
        const style = document.createElement('style');
        style.id = 'pas-styles';
        style.textContent = `
            .pas-root {
                --pas-surface: #fff; --pas-surface-2: #f0f4f9; --pas-on: #1f1f1f; --pas-muted: #5e5e5e;
                --pas-outline: #c4c7c5; --pas-divider: #e3e3e3; --pas-primary: #0b57d0;
                /* Edges that are a control's only visible boundary (switch, filter box): at least 3:1 against both surfaces. */
                --pas-control-outline: #747775;
                --pas-tonal: #d3e3fd; --pas-on-tonal: #041e49;
                --pas-hover: rgb(31 31 31 / .08); --pas-pressed: rgb(31 31 31 / .12);
                --pas-ok: #146c2e; --pas-warn: #8a5300; --pas-error: #b3261e;
                --pas-inverse: #303030; --pas-on-inverse: #f2f2f2;
                --pas-shadow: 0 2px 6px 2px rgb(0 0 0 / .15), 0 1px 2px rgb(0 0 0 / .3);
                font-family: "Google Sans", Roboto, Arial, sans-serif; color: var(--pas-on); box-sizing: border-box; color-scheme: light;
            }
            .pas-root[data-theme="dark"] {
                --pas-surface: #28292a; --pas-surface-2: #1e1f20; --pas-on: #e3e3e3; --pas-muted: #c4c7c5;
                --pas-outline: #5c5f61; --pas-divider: #3c3d3e; --pas-primary: #a8c7fa;
                --pas-control-outline: #8e918f;
                --pas-tonal: #004a77; --pas-on-tonal: #c2e7ff;
                --pas-hover: rgb(227 227 227 / .08); --pas-pressed: rgb(227 227 227 / .12);
                --pas-ok: #6dd58c; --pas-warn: #ffb951; --pas-error: #f2b8b5;
                --pas-inverse: #e3e3e3; --pas-on-inverse: #303030;
                --pas-shadow: 0 4px 8px 3px rgb(0 0 0 / .3), 0 1px 3px rgb(0 0 0 / .5);
                color-scheme: dark;
            }
            .pas-root *, .pas-root *::before, .pas-root *::after { box-sizing: inherit; }
            .pas-root [hidden], .pas-root[hidden] { display: none !important; }
            /* :where() keeps this reset at zero specificity, so component rules below (.pas-main, .pas-text-btn…) win. */
            :where(.pas-root) button, :where(.pas-root) input { font: inherit; color: inherit; }
            .pas-root :focus-visible { outline: 2px solid var(--pas-primary); outline-offset: 2px; }
            .pas-icon { width: 18px; height: 18px; fill: currentColor; flex: none; }

            .pas-inline { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-inline-start: 8px; vertical-align: middle; }
            .pas-after-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 12px 0; }
            .pas-after-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; }
            /* Morphe brand gradient with white text: readable on Play's light pages and dark app banners alike. */
            .pas-chip {
                position: relative; display: inline-flex; align-items: center; gap: 6px; height: 40px; min-height: 0; padding-block: 0; padding-inline: 10px 14px;
                border: 0; border-radius: 8px; background: linear-gradient(135deg, ${MORPHE_BLUE} 0%, ${MORPHE_TEAL_TEXT} 100%);
                box-shadow: 0 1px 2px rgb(0 0 0 / .25); color: #fff !important; text-decoration: none !important;
                font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; white-space: nowrap; text-shadow: 0 1px 1px rgb(0 0 0 / .25);
            }
            /* A dark overlay: lightening the gradient would drop the white text below 4.5:1 at the teal end. */
            .pas-chip::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: #000; opacity: 0; transition: opacity .15s; }
            .pas-chip:hover::after { opacity: .1; }
            .pas-chip:active::after { opacity: .18; }
            .pas-chip .pas-icon { color: #fff; }
            .pas-badge.pas-badge-morphe { border-color: transparent; background: linear-gradient(135deg, ${MORPHE_BLUE} 0%, ${MORPHE_TEAL_TEXT} 100%); color: #fff; }
            .pas-main {
                position: relative; display: inline-flex; align-items: center; gap: 6px; height: 40px; min-height: 0; padding-block: 0; padding-inline: 14px 12px;
                border: 0; border-radius: 8px; background: var(--pas-tonal); color: var(--pas-on-tonal);
                font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; letter-spacing: .01em; white-space: nowrap; cursor: pointer;
            }
            .pas-main::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: currentColor; opacity: 0; transition: opacity .15s; }
            .pas-main:hover::after { opacity: .08; }
            .pas-main:active::after { opacity: .12; }
            .pas-chevron { margin-inline-start: -2px; transition: transform .15s; }
            .pas-main[aria-expanded="true"] .pas-chevron { transform: rotate(180deg); }

            .pas-menu {
                position: fixed; z-index: 2147483000; display: flex; flex-direction: column; width: 360px; max-height: 600px;
                overflow: hidden; background: var(--pas-surface); border-radius: 16px; box-shadow: var(--pas-shadow);
                font-size: 14px; line-height: 20px; text-align: start;
            }
            .pas-menu:focus { outline: none; }
            .pas-header { display: flex; align-items: flex-start; gap: 8px; padding-block: 14px 6px; padding-inline: 20px 8px; }
            .pas-heading { flex: 1; min-width: 0; }
            .pas-title { font: 500 16px/24px "Google Sans", Roboto, Arial, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .pas-pkg-row { display: flex; align-items: center; gap: 2px; color: var(--pas-muted); }
            .pas-pkg { min-width: 0; padding: 0; background: none; color: inherit; font: 12px/16px "Roboto Mono", ui-monospace, monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .pas-icon-btn { flex: none; display: inline-grid; place-items: center; width: 36px; height: 36px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--pas-muted); cursor: pointer; }
            .pas-icon-btn:hover { background: var(--pas-hover); }
            .pas-pkg-row .pas-icon-btn { width: 28px; height: 28px; }
            .pas-pkg-row .pas-icon { width: 15px; height: 15px; }
            .pas-filter-wrap { padding: 4px 16px 8px; }
            .pas-filter {
                width: 100%; height: 40px; padding: 0 16px; border: 1px solid var(--pas-control-outline); border-radius: 20px;
                background: var(--pas-surface-2); color: var(--pas-on); font: 14px Roboto, Arial, sans-serif; outline: none;
            }
            .pas-filter:focus { border-color: var(--pas-primary); box-shadow: inset 0 0 0 1px var(--pas-primary); }
            .pas-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 8px 8px; scrollbar-width: thin; }
            .pas-section + .pas-section { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--pas-divider); }
            .pas-section-title { margin: 0; padding: 12px 12px 4px; color: var(--pas-muted); font: 500 12px/16px "Google Sans", Roboto, Arial, sans-serif; letter-spacing: .06em; text-transform: uppercase; }
            .pas-note { margin: 0 12px 8px; color: var(--pas-muted); font-size: 13px; }
            .pas-list { list-style: none; margin: 0; padding: 0; }
            .pas-row-wrap { display: flex; align-items: center; gap: 2px; }
            .pas-row {
                flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 6px 12px;
                border: 0; border-radius: 12px; background: transparent; color: var(--pas-on); font: inherit;
                text-align: start; text-decoration: none; cursor: pointer;
            }
            .pas-row:hover, .pas-row-side:hover, .pas-switch:hover { background: var(--pas-hover); }
            .pas-row:active { background: var(--pas-pressed); }
            .pas-row[aria-busy="true"] { cursor: progress; }
            .pas-row > .pas-icon { width: 16px; height: 16px; color: var(--pas-muted); }
            .pas-row-side { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; color: var(--pas-muted); }
            .pas-dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--pas-dot); box-shadow: 0 0 0 3px color-mix(in srgb, var(--pas-dot) 22%, transparent); }
            .pas-row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
            .pas-row-label { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .pas-row-sub { color: var(--pas-muted); font: 12px/16px Roboto, Arial, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            /* Source status can say what to do ("Cloudflare check — open the site"): two lines rather than cut off. */
            .pas-row .pas-row-sub { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; overflow-wrap: anywhere; }
            .pas-row-sub[data-tone="ok"] { color: var(--pas-ok); }
            .pas-row-sub[data-tone="warn"] { color: var(--pas-warn); }
            .pas-row-sub[data-tone="error"] { color: var(--pas-error); }
            .pas-badge { flex: none; padding: 1px 8px; border: 1px solid var(--pas-outline); border-radius: 8px; color: var(--pas-muted); font-size: 11px; font-weight: 500; line-height: 16px; }
            .pas-item.is-missing .pas-row-label { color: var(--pas-muted); }
            .pas-item.is-missing .pas-dot { opacity: .5; }
            .pas-spinner { flex: none; width: 18px; height: 18px; border: 2px solid var(--pas-outline); border-top-color: var(--pas-primary); border-radius: 50%; animation: pas-spin .8s linear infinite; }
            @keyframes pas-spin { to { transform: rotate(360deg); } }
            .pas-files { margin-block: 0 8px; margin-inline: 34px 8px; padding-block: 2px; padding-inline: 10px 0; border-inline-start: 2px solid var(--pas-divider); }
            .pas-files-intro { margin: 2px 8px; color: var(--pas-muted); font-size: 12px; line-height: 16px; }
            .pas-file { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 8px; color: var(--pas-primary); font-size: 13px; text-decoration: none; }
            .pas-file:hover { background: var(--pas-hover); }
            .pas-file-label { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .pas-file-host { flex: none; color: var(--pas-muted); font-size: 11px; }
            .pas-file-host.is-untrusted { color: var(--pas-warn); font-weight: 500; }
            .pas-empty { margin: 16px 12px; color: var(--pas-muted); text-align: center; }
            .pas-footer { display: flex; justify-content: space-between; gap: 8px; padding: 6px 8px; border-top: 1px solid var(--pas-divider); }
            .pas-text-btn {
                display: inline-flex; align-items: center; gap: 6px; height: 36px; min-height: 0; padding: 0 12px; border: 0; border-radius: 18px;
                background: transparent; color: var(--pas-primary); font: 500 14px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer;
                white-space: nowrap;
            }
            .pas-text-btn:hover { background: color-mix(in srgb, var(--pas-primary) 10%, transparent); }
            .pas-footer-group { display: flex; gap: 4px; min-width: 0; }
            a.pas-text-btn { text-decoration: none; }
            .pas-support { color: var(--pas-on); }
            .pas-support .pas-icon { color: #ff5e5b; }
            .pas-support:hover { background: color-mix(in srgb, #ff5e5b 12%, transparent); }
            .pas-support-card {
                display: flex; align-items: center; gap: 12px; margin: 4px; padding-block: 12px; padding-inline: 16px 12px; border-radius: 12px;
                background: color-mix(in srgb, #ff5e5b 9%, var(--pas-surface));
            }
            .pas-wrap { white-space: normal; }
            .pas-sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
            .pas-more-link { display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; color: var(--pas-primary); font: 500 12px/16px "Google Sans", Roboto, Arial, sans-serif; text-decoration: none; }
            .pas-more-link:hover { text-decoration: underline; }
            .pas-more-link .pas-icon { width: 14px; height: 14px; color: ${MORPHE_TEAL}; }
            /* Dark text: white on this coral is only 3:1. The hover colour is lighter, not darker, for the same reason. */
            .pas-support-filled { flex: none; background: #ff5e5b; color: #1f1f1f; }
            .pas-support-filled .pas-icon { color: #1f1f1f; }
            .pas-support-filled:hover { background: #ff7471; }

            .pas-switch { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-radius: 12px; cursor: pointer; }
            .pas-switch input {
                appearance: none; position: relative; flex: none; width: 36px; height: 20px; margin: 0; border: 2px solid var(--pas-control-outline);
                border-radius: 10px; background: var(--pas-surface-2); cursor: pointer; transition: background .15s, border-color .15s;
            }
            .pas-switch input::before {
                content: ""; position: absolute; top: 2px; inset-inline-start: 2px; width: 12px; height: 12px; border-radius: 50%;
                background: var(--pas-control-outline); transition: transform .15s, background .15s;
            }
            .pas-switch input:checked { background: var(--pas-primary); border-color: var(--pas-primary); }
            .pas-switch input:checked::before { transform: translateX(16px); background: var(--pas-surface); }
            .pas-root:dir(rtl) .pas-switch input:checked::before { transform: translateX(-16px); }
            /* The menu is in English on right-to-left pages too: the layout mirrors, but each line of text runs left to right
               so its punctuation stays at the end ("themselves.", "Filter sources…"). */
            .pas-root:dir(rtl) :is(.pas-title, .pas-pkg, .pas-row-label, .pas-row-sub, .pas-note, .pas-section-title, .pas-files-intro,
                .pas-file-label, .pas-filter, .pas-banner-text) { direction: ltr; text-align: right; }
            .pas-root:dir(rtl) .pas-empty { direction: ltr; }
            /* Phones: room for the text. The plain badges repeat what the row's icon shows; "Recommended" stays. */
            @media (max-width: 420px) {
                .pas-row .pas-badge:not(.pas-badge-rec) { display: none; }
                .pas-footer .pas-text-btn { gap: 4px; padding: 0 8px; }
                .pas-footer .pas-text-btn:not(.pas-support) .pas-icon { display: none; }
            }

            .pas-banner {
                position: fixed; inset-inline-end: 24px; bottom: 24px; z-index: 2147482000; display: flex; align-items: center; gap: 12px;
                max-width: min(460px, calc(100vw - 32px)); padding: 12px 8px 12px 16px; border-radius: 16px;
                background: var(--pas-surface); box-shadow: var(--pas-shadow); font-size: 14px; line-height: 20px;
            }
            .pas-banner-text { flex: 1; margin: 0; }
            @media (max-width: 600px) { .pas-banner { left: 16px; right: 16px; bottom: 16px; } }

            .pas-toast {
                position: fixed; left: 50%; bottom: 24px; z-index: 2147483001; max-width: calc(100vw - 32px); padding: 12px 16px;
                border-radius: 8px; background: var(--pas-inverse); color: var(--pas-on-inverse); box-shadow: var(--pas-shadow);
                font: 14px/20px Roboto, Arial, sans-serif; opacity: 0; pointer-events: none; transform: translate(-50%, 16px);
                transition: opacity .2s, transform .2s;
            }
            .pas-toast.is-visible { opacity: 1; transform: translate(-50%, 0); }

            @media (prefers-reduced-motion: reduce) {
                .pas-spinner { animation-duration: 2.4s; }
                .pas-main::after, .pas-chip::after, .pas-chevron, .pas-toast, .pas-switch input, .pas-switch input::before { transition: none; }
            }
        `;
        document.head.appendChild(style);
    }
})();
