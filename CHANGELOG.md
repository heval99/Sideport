# Changelog

Small fixes and new recommendations bump the last number (1.0.1, 1.0.2…), and big features bump the middle one (1.1.0). Your userscript manager only offers an update when the version goes up.

## 1.3.0 — unreleased

Fewer requests, fewer cookies and more honest wording. The IDs in brackets refer to findings from an independent review.

- **Background checks only where the site's rules allow them (I3).** Only F-Droid and IzzyOnDroid (with the Guardian Project and F-Droid archive repos it hosts) are checked when the menu opens.
  - **APKPure:** its robots.txt disallows automated lookups of download links, so the APK row now opens the file link directly, and the XAPK row asks APKPure once, when you click it.
  - **APKCombo and Aptoide:** their lookups stopped working, so they are now links to the site. The APKCombo check-in, which sent APKCombo's own `Origin`/`Referer`, is gone (X2).
  - **Uptodown:** its search may not be read automatically, so it's a plain search link.
  - Sideport no longer asks to connect to `apkcombo.com`, `web-api.aptoide.com` or `en.uptodown.com`.
- **Modded-APK sites removed (X1).** The section and its setting are gone. An old "show mod sites" setting is ignored.
- **Without cookies (I5).** Background checks and the Morphe check are sent with `anonymous` (documented for Tampermonkey and Violentmonkey). Only the APKPure XAPK check on click sends that site's cookies. The *Check availability automatically* setting now says which sites it asks and what they see.
- **Polite back-off (I1, CA-01).** A site that answered with a browser check, a refusal, "too many requests" or an error is paused instead of being asked again on every menu open (10 opens used to send 80 requests; now one per site):
  - 5 minutes after a browser check, an hour after 401/403;
  - `Retry-After` for 429/503, capped at an hour;
  - 2 to 30 minutes for other errors.
  - Clicking the row or *Re-check* asks right away. IzzyOnDroid gets one request at a time.
- **Timeouts always fire (CA-10).** A request the userscript manager never finishes is given up after its timeout, so it can't hold up other checks.
- **A damaged stored patch list can't break the menu (I7, CA-03).** Every entry is checked when the list is read. A bad list is dropped together with its ETags, so the next check downloads it in full, and the list has size limits.
- **Wording (I4):**
  - rows say *Listed* (the site lists the app) instead of *Available*;
  - APKPure's file is *the site's latest*;
  - a started download says *Opened the download*;
  - the Guardian Project is described as its repo, not as "official builds";
  - the Direct download section says that Sideport checks listings, not files.
  - The README's Safety, Privacy and site-owner sections were rewritten to match.
- **Layout:**
  - On right-to-left Play pages (Arabic, Hebrew…) the menu still mirrors, but its English text now runs left to right, so punctuation no longer lands at the wrong end (".themselves", "…Filter sources").
  - On phones the plain *Download*/*Link* labels are hidden to give the text room (*Recommended* stays), the footer buttons no longer wrap, and source descriptions are shortened to fit two lines.
- **Tests:** a metadata lint (`@connect`, `@grant`, description, version), a source registry contract, a wording lint and a manifest of the recorded responses. The tests and recordings for the removed lookups were deleted.
- **CI:** tests run on Node 22 and the current Node, with a time limit; Dependabot proposes weekly updates for the test tooling and the pinned actions. The version guard now fails when it can't find the base commit (it used to skip), and refuses suffixes like `1.2.0-beta` (they compared equal to `1.2.0`). The guard has its own tests.

## 1.2.1 — unreleased

Small fixes from an independent review.

- **Guardian Project:** Signal downloads start again. The repo serves Signal from its own Amazon S3 folder, which Sideport now trusts. Only that folder is trusted, not the rest of S3.
- **Versions** that a source already writes with a "v" no longer show as "vv0.14".
- **Morphe patches:** the badge, the rows and the tooltip now say *up to N patches*, because a given app version may get fewer. Rows name the newest *stable* version a bundle supports, as Morphe Manager does. When a bundle only supports experimental versions, the row says so. The stored patch list is rebuilt once after the update, and the older copy is cleared.
- **Recommended bundles** are matched on their GitHub repo, and the row shows that repo. A bundle with the same name on another site, or a look-alike name, no longer gets the badge.
- **Reset** now also forgets the stored patch list and downloads it fresh.
- **Copy diagnostics** no longer includes the package IDs or text of Play's buttons. On search pages it no longer names the top result either. It keeps only counts.
- **Keyboard:** Escape clears a typed filter first, and a second Escape closes the menu.
- **Accessibility:** Sideport's menu is marked as English, so screen readers pronounce it correctly on Play pages in other languages. The filter box and the switches have a stronger outline. The Ko-fi button uses dark text. The Morphe badge darkens on hover instead of fading.
- **README:** the Chrome *Allow User Scripts* step is documented. The Privacy section now says plainly which sites learn which app you're viewing, and when. The size of the stored patch list is corrected (about 570 KB).

## 1.2.0 — 2026-10-11

Fixes from a code review and testing pass. (The version jumps from 1.0.0 to 1.2.0 because test builds numbered 1.1.0–1.1.2 were briefly published before 1.0.0; this makes sure every install gets the update.)

- **APKPure XAPK** no longer says *Available* for apps that have no XAPK (APKPure quietly sends the plain APK instead), and an error at the end of APKPure's redirect is no longer counted as available.
- **Guardian Project** downloads start again instead of always stopping at "Unrecognised download host": the repo now serves files from GitLab Pages and its own GitHub repo.
- **Aptoide:** a listing that Aptoide's own malware check ranks as trusted is preferred, and anything else is shown with that rank instead of opening straight away.
- **Paid apps:** after moving between apps inside Play, the previous app's price no longer decides whether the next one counts as paid. When Play shows its Install button late, Sideport moves next to it and reads its price.
- **Availability results:** a failed check (for example a Cloudflare check you have since passed) is tried again the next time you open the menu, *Available* answers are refreshed after 30 minutes, and download links older than 10 minutes are fetched again before use.
- **Morphe patches:** the badge shows the largest single bundle instead of adding up bundles that repackage the same patches, rows say which app version a bundle was made for (or *any version*), pre-releases no longer rank above releases, and YouTube's "full APK only" requirement is shown.
- "Not found" now only appears when a source clearly says so; an unexpected page shows *Couldn't check*.
- Settings changed in one Play tab are no longer undone by another tab.
- **Faster:** the button appears as soon as Play's page is ready (no fixed 150 ms wait), all availability checks run at once, and the F-Droid archive's 1 MB page is read without building a whole page in memory.
- Two installed copies of Sideport no longer add two buttons; the script starts even if the userscript manager provides no `GM` object.
- "Open APK sources" from the userscript manager's menu works when the button is scrolled out of view, and brings the button back after you dismissed the banner.
- **Accessibility and layout:** better contrast on the Morphe badge and on *Not found* rows, a screen-reader summary when the checks finish, the button follows Play's own theme switch, and right-to-left pages are laid out correctly.
- **Looks right on the real Play page:** the Get APK button and the menu's footer buttons keep their intended weight and colour (a style rule was overriding them), and the button matches the height of Play's own.
- **Right app name:** after moving between apps inside Play, the menu (and mod-site searches) no longer use the previous app's name, and on search pages they use the top result's name instead of your search words.
- **Clearer menu:** status lines wrap instead of being cut off (so "Cloudflare check — open the site" is readable), the filter ignores punctuation ("fdroid" finds F-Droid) and tells screen readers how many sources match, *Not found* rows no longer show a Download badge, Reset asks once more before wiping your settings, and the banner says when Google Play doesn't list an app at all.
- **Hardening:** responses from source sites are parsed in time proportional to their size (crafted ones could freeze the tab), oversized answers are refused, shared cloud storage is trusted only when the source itself links there, and *Copy diagnostics* keeps only the app id from the Play URL.

## 1.0.0 — 2026-10-07

First public release.

- **Get APK** button next to Install on every Google Play app page, plus top results on search pages. It stays visible on signed-in pages ("Install on more devices") and when Play redraws its button row.
- **Direct downloads** from APKPure (APK and XAPK), APKCombo, Aptoide (including split APKs and OBB files), F-Droid, IzzyOnDroid, the Guardian Project repo and the F-Droid archive (off by default), with background availability and version checks.
- **Store links:** APKMirror, Uptodown (checked, links the exact app page), Evozi, APKFab and GitHub.
- **Morphe patches:** a badge and a menu section when community or official Morphe patches exist for the app. Re-checked every 30 minutes and applied to the open page without a reload. Recommended bundles are listed first and link to their repos:
  - piko (X, Instagram);
  - the Hush bundles by SysAdminDoc (Facebook, Messenger, Instagram, TikTok, Threads, Telegram, Pinterest);
  - Gboard patches by jasonwu1994;
  - Heval.
- **Open-source alternatives** for selected apps (e.g. NewPipe for YouTube).
- **Opt-in modded-APK search links** with a malware warning (off by default). Searches use a readable name even on non-English Play pages.
- **Material 3 menu** that follows Play's light and dark theme, with keyboard navigation, a filter box, copy package ID and a banner for region-locked apps.
- **Copy diagnostics** command in the userscript manager menu, for bug reports.
- Settings for every section and source.
