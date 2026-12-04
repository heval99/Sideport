// Fails when @version goes down, or when sideport.user.js changed without a version bump: userscript managers only
// install an update when the version goes up, so either mistake strands installed copies.
// Usage: node .github/scripts/version-guard.mjs <base git ref or commit>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const base = process.argv[2];
const versionOf = text => /^\/\/ @version\s+(\S+)/m.exec(text)?.[1];
// Plain dotted numbers only. Managers order suffixes such as "-beta" differently (and Number('0-beta') is NaN, which
// would make 1.2.0-beta compare equal to 1.2.0), so a suffix is refused rather than guessed at.
const VERSION_FORMAT = /^\d+(?:\.\d+)*$/;
const compare = (a, b) => {
    const [left, right] = [a, b].map(version => version.split('.').map(Number));
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        if ((left[i] || 0) !== (right[i] || 0)) return (left[i] || 0) - (right[i] || 0);
    }
    return 0;
};
const fail = message => {
    console.error(`::error file=sideport.user.js::${message}`);
    process.exit(1);
};
const git = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

if (!base || /^0+$/.test(base)) {
    console.log('No earlier commit to compare with; skipped.');
    process.exit(0);
}
// A base that can't be found is an error (a shallow clone, a typo), not a reason to skip the check.
try {
    git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
} catch {
    fail(`Base ${base} can't be found in this checkout (fetch it, or use fetch-depth: 0).`);
}
let previous;
try {
    previous = git(['show', `${base}:sideport.user.js`]);
} catch {
    console.log(`sideport.user.js doesn't exist at ${base}; skipped.`);
    process.exit(0);
}
// Line endings can differ between the checkout and git's copy (core.autocrlf on Windows); they aren't a change.
const lf = text => text.replace(/\r\n/g, '\n');
previous = lf(previous);
const current = lf(readFileSync('sideport.user.js', 'utf8'));
const [was, now] = [versionOf(previous), versionOf(current)];
if (!now) fail('No // @version line found.');
if (!VERSION_FORMAT.test(now)) fail(`@version ${now} isn't plain dotted numbers (like 1.3.0).`);
const order = was && VERSION_FORMAT.test(was) ? compare(now, was) : 1;
if (order < 0) fail(`@version went down (${was} → ${now}): installed copies would never update.`);
if (order === 0 && previous !== current) fail(`sideport.user.js changed but @version is still ${now}: bump it so installed copies get the change.`);
console.log(`@version ${was} → ${now}: ok`);
