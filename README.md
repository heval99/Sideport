<p align="center">
  <img src="docs/logo.svg" width="96" height="96" alt="Sideport logo">
</p>

<h1 align="center">Sideport</h1>

<p align="center">
  <b>Get any Google Play app as an APK, with one button on every app page.</b><br>
  Open-source repo checks · one-click downloads · Morphe patch finder · no tracking
</p>

<p align="center">
  <a href="https://github.com/heval99/sideport/raw/main/sideport.user.js"><img alt="Version" src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fheval99%2FSideport%2Fmain%2Fsideport.user.js&amp;search=%40version%5Cs%2B(%5CS%2B)&amp;replace=v%241&amp;label=version&amp;color=0b57d0"></a>
  <a href="LICENSE.md"><img alt="License: PolyForm Noncommercial" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-555"></a>
  <a href="https://github.com/heval99/Sideport/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/heval99/Sideport?style=flat&amp;color=e3b341&amp;logo=github"></a>
  <a href="https://ko-fi.com/heval99"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Ko--fi-support-ff5e5b?logo=ko-fi&amp;logoColor=white"></a>
</p>

<p align="center">
  <a href="https://github.com/heval99/sideport/raw/main/sideport.user.js"><img alt="Install Sideport" src="https://img.shields.io/badge/%E2%AC%87%EF%B8%8F%20Install%20Sideport-0b57d0?style=for-the-badge"></a>
</p>

<p align="center">
  <img src="docs/buttons.png" width="557" alt="Sideport on a Google Play app page: the Get APK button and a Morphe · 9 patches badge next to Install">
</p>

<p align="center">
  <img src="docs/menus.png" width="736" alt="The Get APK menu: direct-download sources with live availability and versions, stores and mirrors, and the Morphe patches section">
  <br>
  <sub>The open-source repos (F-Droid, IzzyOnDroid, Guardian Project) are checked in the background, so you see whether they list the app (and which version) before clicking. Screenshots are from an earlier version.</sub>
</p>

---

## 📦 Install

1. Install a userscript manager: <img src="https://www.google.com/s2/favicons?domain=tampermonkey.net&amp;sz=32" width="16" height="16" alt=""> [Tampermonkey](https://www.tampermonkey.net/), <img src="https://www.google.com/s2/favicons?domain=violentmonkey.github.io&amp;sz=32" width="16" height="16" alt=""> [Violentmonkey](https://violentmonkey.github.io/) or <img src="https://www.google.com/s2/favicons?domain=greasespot.net&amp;sz=32" width="16" height="16" alt=""> [Greasemonkey](https://www.greasespot.net/) (Chrome, Edge, Firefox).
2. **Chrome and Edge only:** let the manager run userscripts. Open `chrome://extensions` (or `edge://extensions`), click **Details** on the manager and turn on **Allow User Scripts**. On browser versions before 138 that switch doesn't exist; turn on **Developer mode** at the top right of the extensions page instead.
3. **[Click here to install Sideport](https://github.com/heval99/sideport/raw/main/sideport.user.js)** and confirm in the manager.
4. Open any app on [play.google.com](https://play.google.com/store/apps). 🎉

> [!TIP]
> The first time Sideport contacts a site (F-Droid, IzzyOnDroid, Morphe, or APKPure when you click its XAPK row), your userscript manager asks whether the script may connect to it. Choose **Always allow**, or allow each domain once.

🔄 **Updates** install automatically. Tampermonkey checks once a day; to update right away, use **Dashboard → Utilities → Check for userscript updates**.

## ✨ What it does

A **Get APK** menu next to Play's Install button, with everything in one place:

### 📥 Direct downloads

| Source | What you get |
|---|---|
| <img src="https://www.google.com/s2/favicons?domain=apkpure.com&amp;sz=32" width="16" height="16" alt=""> **APKPure** | The site's latest APK, opened directly (not checked first), plus an XAPK row that's checked when you click it |
| <img src="https://www.google.com/s2/favicons?domain=apkcombo.com&amp;sz=32" width="16" height="16" alt=""> **APKCombo** | Opens APKCombo's download page, with its variants (APK / XAPK / architecture) |
| <img src="https://www.google.com/s2/favicons?domain=aptoide.com&amp;sz=32" width="16" height="16" alt=""> **Aptoide** | Opens Aptoide's search; check the file's malware rank there |
| <img src="https://www.google.com/s2/favicons?domain=f-droid.org&amp;sz=32" width="16" height="16" alt=""> **F-Droid** | Open-source builds; the archive of older builds is off by default |
| <img src="https://www.google.com/s2/favicons?domain=izzysoft.de&amp;sz=32" width="16" height="16" alt=""> **IzzyOnDroid** | Open-source builds |
| <img src="https://www.google.com/s2/favicons?domain=guardianproject.info&amp;sz=32" width="16" height="16" alt=""> **Guardian Project** | The Guardian Project's repo of privacy apps (Signal, Orbot…) |

### 🏬 Stores & mirrors

| Source | What you get |
|---|---|
| <img src="https://www.google.com/s2/favicons?domain=apkmirror.com&amp;sz=32" width="16" height="16" alt=""> **APKMirror** | Search by package ID |
| <img src="https://www.google.com/s2/favicons?domain=uptodown.com&amp;sz=32" width="16" height="16" alt=""> **Uptodown** | Search by package ID |
| <img src="https://www.google.com/s2/favicons?domain=evozi.com&amp;sz=32" width="16" height="16" alt=""> **Evozi** | Generates a download from Google Play |
| <img src="https://www.google.com/s2/favicons?domain=apkfab.com&amp;sz=32" width="16" height="16" alt=""> **APKFab** | Search by package ID |
| <img src="https://www.google.com/s2/favicons?domain=github.com&amp;sz=32" width="16" height="16" alt=""> **GitHub** | Repositories mentioning the app (off by default) |

### 🧩 Morphe patches

<img src="https://www.google.com/s2/favicons?domain=morphe.software&amp;sz=32" width="16" height="16" alt=""> If [Morphe](https://morphe-patches.software/#apps) patches exist for the app, a **Morphe · up to N patches** button appears next to Get APK (N is the most patches any single bundle has for the app, counted across every version it supports, so a given version may get fewer; hover it to see every source), and the menu lists the official patches and every community bundle, with the newest stable app version each one was made for (or the newest experimental one, marked as such, when that's all there is). **Recommended bundles come first**, show the GitHub repo they were matched on, and link to it:

- 🐦 [**piko**](https://github.com/crimera/piko): X and Instagram
- 🤫 [**Hush** bundles by SysAdminDoc](https://github.com/SysAdminDoc): Facebook, Messenger, Instagram, TikTok, Threads, Telegram, Pinterest
- ⌨️ [**Gboard patches**](https://github.com/jasonwu1994/Gboard-patches) by jasonwu1994: Gboard
- ⚽ [**Heval**](https://github.com/heval99/Heval-Morphe-Patches): Sofascore, BeSoccer, BoxBox and more

The patch list stays fresh: whenever you're on a Play app or search page, Sideport checks Morphe for changes every 30 minutes (every 5 minutes while you browse apps that have no patches yet). When nothing changed, Sideport only asks whether it changed (how much that saves depends on your userscript manager); when something did, the whole list is downloaded again (about 6.6 MB uncompressed). The whole list is always fetched, so Morphe doesn't learn which app you're viewing.

### ⚡ And also

- ✅ **Repo check:** F-Droid, IzzyOnDroid, the Guardian Project (and the F-Droid archive, if you turn it on) show *Listed · v1.2.3* or *Not found* before you click. Sideport checks what each site lists, not the files themselves.
- 🖱️ **One-click downloads:** the file link opens in a new tab.
- 🌱 **Open-source alternatives** where they exist (e.g. NewPipe for YouTube).
- 🌗 Follows Play's **light and dark theme**, with full **keyboard navigation**, a filter box and copy package ID.
- 🌍 Works for apps that **aren't available in your country**.
- 💳 **Paid apps** get store links only: direct downloads are hidden.

## ⚙️ Settings

Open the menu → **Settings**:

- Show Morphe patches
- Check availability automatically
- Open downloads in a new tab
- Turn individual sources on or off
- Refresh the Morphe patch list now

Your userscript manager's menu (click its icon on a Play page) also has **Open APK sources**, **Copy package ID**, **Copy diagnostics (for bug reports)** and **Support Sideport on Ko-fi**.

## 🧭 Compatibility and known limitations

- 💻 **Browsers:** made for desktop Chrome, Edge and Firefox with Tampermonkey, Violentmonkey or Greasemonkey. Play's mobile website hasn't been tested.
- 🗣️ **Language:** the menu is in English, but it works on Play pages in any language.
- ☁️ **Cloudflare:** APKPure and APKCombo sometimes show a browser check on their own pages; pass it there. Background checks are sent without cookies, so a check you passed doesn't carry over to them: when F-Droid or IzzyOnDroid says *Cloudflare check*, open the site with the ↗ icon.
- ⏸️ **Paused sources:** after a site fails (a browser check, an error or "too many requests"), Sideport doesn't ask it again in the background for a while: 5 minutes after a browser check, an hour after a refusal, as long as the site asks after "too many requests", and 2 to 30 minutes after other errors. Clicking the row, or **Re-check**, asks right away.
- 🧾 **Paid apps you've bought** still count as paid, so only store links are shown for them.

## 🔒 Privacy

- 🚫 No analytics, no tracking, no accounts, no servers of its own. Sideport never reads or sends your Google account details.
- 🧩 **On every Play app or search page**, Sideport checks Morphe's public patch list (on morphe-patches.software and GitHub) as described [above](#-morphe-patches). It downloads the whole list, so those sites don't learn which app you're viewing.
- 🔎 **When you open the Get APK menu** with **Check availability automatically** on (the default), Sideport asks F-Droid and IzzyOnDroid (which also hosts the Guardian Project and F-Droid archive repos) whether they list the app. Nothing is checked for paid apps. Those two sites learn the app's package ID, your IP address and the time, like a normal visit. Turn the setting off and these sites are only contacted when you click them (the Morphe check above happens either way).
- 🖱️ **When you click** the APKPure XAPK row, Sideport asks APKPure once whether it has an XAPK. The APKPure APK row and the other links just open the site.
- 🍪 Background checks and the Morphe check are sent **without cookies** (the `anonymous` request option, which Tampermonkey and Violentmonkey document; Greasemonkey 4 doesn't, so it may still send them). The APKPure XAPK check sends APKPure's cookies, because a browser check you passed there may be needed.
- 🔗 Clicking a download or a link opens that site directly, and it sees the visit as usual.
- 💾 Sideport stores your settings and a summary of Morphe's patch list (about 570 KB) in your userscript manager. It doesn't store which apps you looked at; availability answers are kept only in memory for that tab. **Reset** in Settings clears both.
- 📋 **Copy diagnostics** copies the app ID (on app pages), your userscript manager's name and version, and Sideport's own state, with no search words or other apps' IDs. Read it before you paste it anywhere public.
- 👀 Like anything an extension adds to a page, Sideport's button is part of the Play page, so Google Play's own scripts could notice that you use it.

## 🛡️ Safety

- APK files come from third-party sites, not from Google. Sideport checks what each site lists, not the files themselves: it can't tell whether a file is genuine or unmodified. Check signatures or scan files when in doubt.
- *Listed* means the site lists the app; *Site's latest* is whatever that site currently serves, which may not match Play's version.
- Sideport only opens `https://` links, and for direct downloads it checks that the file comes from the source's own domains.
- Sideport doesn't link to modded-APK sites.

## 🌐 For site owners

Sideport is a link helper, not a mirror. It never hosts, re-uploads or modifies files. Here is how it uses each source:

- **Background checks only where the rules allow them.** Only F-Droid-format repos (F-Droid and IzzyOnDroid) are asked in the background, through their documented API and repo pages that their `robots.txt` doesn't disallow, and only when someone opens the Sideport menu on a free app's Play page, for that one app. Nothing is crawled or prefetched in bulk. Every other site is contacted only when the user clicks it: APKPure's XAPK row sends one `HEAD` request on click, and the rest are plain links.
- **From the user's own browser.** Requests come straight from the visitor's browser through their userscript manager (no Sideport server in between). Background checks are sent without cookies.
- **Polite.** One request at a time per site. After a browser check, a refusal, "too many requests" (`Retry-After` is honoured, up to an hour) or another error, Sideport leaves the site alone for a while unless the user clicks. Answers are kept in that browser tab (*Listed* for 30 minutes, *Not found* for 10), so reopening the menu doesn't ask again.
- **Direct downloads skip your download page.** For download rows (APKPure, F-Droid, IzzyOnDroid, Guardian Project), Sideport opens your file URL itself. APKCombo and Aptoide rows open your own pages.
- **Your links stay yours.** Downloads open your own URLs, never a copy; for store links, users land on your site.

📮 **Want your site removed, or changed** (for example link-only, no background checks)? [Open a removal request](https://github.com/heval99/sideport/issues/new?template=source-removal.yml&labels=source-removal) and it will be handled promptly. Sideport respects every request, no questions asked. The change ships in the next update, which installed copies receive automatically.

## ❓ FAQ

<details>
<summary><b>A source says "Couldn't check · Cloudflare check".</b></summary>

The site is asking for a browser check. Click the ↗ icon to open the site. Background checks are sent without cookies, so passing the check in your browser may not help them; Sideport pauses that site for 5 minutes, and clicking the row (or **Re-check**) asks again right away.
</details>

<details>
<summary><b>The button doesn't appear, or a source fails.</b></summary>

Open your userscript manager's menu on that Play page and choose **Copy diagnostics (for bug reports)**, then paste the result into a [new issue](https://github.com/heval99/sideport/issues) together with the app link. If Play hides or keeps redrawing its button row (this happens on some pages when you're signed in), Sideport moves its button next to the app title instead of disappearing.
</details>

<details>
<summary><b>Can I add a source?</b></summary>

Yes, [open an issue](https://github.com/heval99/sideport/issues) or a pull request. See [Contributing](#-contributing).
</details>

## 🤝 Contributing

- 💡 **Suggest a source:** [open an issue](https://github.com/heval99/sideport/issues) with the site and an example app link. Sources that work by package ID, serve the developer's own signed APKs and allow automated lookups (or work as plain links) are preferred.
- 🧩 **Recommend a Morphe bundle:** if it's listed on [morphe-patches.software](https://morphe-patches.software/#apps), send the GitHub repo. Adding it to the recommended list is a one-line change.
- 🐞 **Report a bug:** include the output of **Copy diagnostics** (see the [FAQ](#-faq)).
- 🔧 **Pull requests** are welcome. Please keep the script dependency-free and test it on a few app pages, both free and paid.
- 🧪 **Automated tests:** `npm install` then `npm test` (Node 22+). They run the script in a simulated Play page with recorded source responses, so they need no browser or network. Every change to `sideport.user.js` also needs a higher `@version`; CI checks that.

## ☕ Support

Sideport is free, with no ads or tracking. If it saves you time, you can support development on **[Ko-fi ♥](https://ko-fi.com/heval99)**. You'll also find a *Support* link in the menu and your userscript manager's menu.

<a href="https://ko-fi.com/heval99"><img alt="Support me on Ko-fi" src="https://img.shields.io/badge/Support%20me%20on-Ko--fi-ff5e5b?style=for-the-badge&amp;logo=ko-fi&amp;logoColor=white"></a>

## 🧩 More from heval99

**[Heval Morphe Patches](https://github.com/heval99/Heval-Morphe-Patches)**: my own Morphe patch bundle for apps like Sofascore, BeSoccer and BoxBox, covering ad and telemetry removal and more. If Sideport shows a *Morphe* badge on one of those apps, my bundle is among the results.

## 🙏 Credits

- Google Play install-button detection and the price-tag check are adapted from [Direct download from Google Play](https://greasyfork.org/scripts/33005) by **StephenP**, the userscript that inspired Sideport.
- Patch data comes from [Morphe](https://morphe.software/) and its community bundle index at [morphe-patches.software](https://morphe-patches.software/).
- Source logos are each site's own favicon, shown for recognition only.

## 📄 License

Sideport is **source-available** under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You may use, modify and share it for any **non-commercial** purpose. Selling it or using it commercially is not allowed. (This is not an OSI "open source" license.)

<sub>Sideport is not affiliated with Google, Morphe, or any of the listed sources. Google Play is a trademark of Google LLC.</sub>
