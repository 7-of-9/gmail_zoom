# gmail_zoom (Pane Zoom for Gmail and Outlook): agent rules

- **Build = `./build.mjs`, after every change.** It bumps the patch version in `manifest.json` (shown in
  the toolbar icon's right-click menu and its hover title), reloads the unpacked
  extension in Chrome through the local CDP bridge (`~/.claude/tools/cdp.mjs`) and reloads Gmail tabs
  that have no draft open. Never hand over a change without building it.
- **Never install or reload the extension with CDP `Extensions.loadUnpacked`.** Chrome flags those
  installs `INSTALLED_VIA_CDP` and deletes them at its next start (it vanished twice, on Chrome
  updates). The install is the user's own Load unpacked in `chrome://extensions`; `build.mjs` reloads it
  with `chrome.developerPrivate.reload` from a background `chrome://extensions` tab (that reload
  re-installs it the normal way, which also clears the CDP flag) and warns if the flag is still there. If it's missing, the user does Load unpacked once (native folder
  picker: Cmd+Shift+G, paste the repo path).
- **Tests before landing**: `node test/fit.test.mjs`, `node test/sha256.test.mjs`, `node --test server/`.
  A fit or text-size bug seen in real mail gets a fake-content case in `test/fit.html` first.
- **Verify on live Gmail through the bridge**, not only on mock pages. Read structure, zoom values,
  font sizes, counts and sender domains; don't dump mail content and don't change saved zoom settings
  while testing. To look at a specific thread, open it in a temporary background tab
  (`Target.createTarget` + `Emulation.setFocusEmulationEnabled`, search `from:<domain>` in the right
  `/u/N/` account), measure, close it. Don't navigate the user's own tabs.
- **Never click or type in a real draft** (the Send button sits right under the text). Type only in a
  throwaway draft with no recipients (an inline Forward or a blank compose), then discard it and check
  Drafts. In real drafts use JS focus, arrow keys and wheel scrolling only.
- **Gmail selectors** the extension depends on: `.a3s` (message body), `h2.hP` (subject),
  `[g_editable="true"]` (draft editor; zoom its parent, never the editor), `[role="dialog"]` + its
  shown `h2` (compose window and its title: the bar goes there for a full-screen compose or when no
  conversation is open), and the tab title `<view> - <address> - <Gmail or org name>` (account).
  Check them live before changing any.
- **Outlook on the web selectors** (`SITE` in `content.js`; hosts in the manifest's matches and
  `build.mjs`): `[id^="UniqueMessageBody"]` (message body; its aria-label "Message body" is also the
  editor's, so never select by label), `[role="heading"][id$="_SUBJECT"]` (subject: the bar goes at
  its start and it gets `padding-left` divided by its zoom), `[id^="editorParent_"] >
  [contenteditable="true"]` (editor; zoom `editorParent_N`), the nearest text input just above the
  editor (Subject field: the bar's spot for a new message on its own, clear of Send), and
  `[id^="primaryMailboxRoot_"][title]` (account address; the tab title has only the name). Test:
  `test/outlook.html`. Outlook scales wide tables down itself (inline `transform: scale` on the table,
  fixed height on its wrapper div); `content.css` turns that off in zoomed bodies so our fit works at
  full text size.
- **Fit must settle in one tick**: `fitBody` loops `shrinkWide` until nothing changes (no visible
  step-by-step shrinking), and a box that sticks out only by its padding gets `.gpz-box`
  (border-box) instead of a shrink. A fit bug seen in real mail gets a fake-content replica first.
- **Outlook test drafts**: closing a tab with a reply or forward open saves it as a draft, so press the
  compose's Discard button (then the confirm dialog's Discard) before closing, and check Drafts by
  list rows (`[role=option]` text, e.g. an `FW:` marker), never by opening a row: opening one of the
  user's drafts in a second tab can race their own edits. Use Sent Items for reading tests (nothing
  gets marked read). Screenshots of background tabs don't match the page layout there: verify
  placement with `getBoundingClientRect`.
- **One size, one level**: every message's text, the subject and drafts render at `BASE` (14px) times
  one reading level per account. No per-sender levels (removed in 1.4 at the user's direction:
  uniform size across all mail beats per-sender tuning); don't reintroduce per-message variation.
- **Speed (Gmail's `:has()` rules)**: lag in long threads with big drafts is Gmail's CSS, not our
  tick: non-subject `:has()` rules make Chrome restyle the whole conversation on focus/class/attribute
  changes. `content.js` (`speedUp`) sets aside only selectors whose anchor class/id is on no element
  (so they can't match), restores them in the `MutationObserver` before the next frame, re-parks after
  a minute gone, and never rewrites more often than that (each selector change re-reads Gmail's 34k-rule
  sheet). Never park a selector that could match. Test: `test/has.html`. To A/B on live Gmail, add
  hidden decoy elements with the parked anchor classes (restores everything) in a temp tab.
- **No forced layout in idle ticks**: `tick` runs every 300 ms; read sizes (`offsetWidth`,
  `getBoundingClientRect`) only when there's something to place or zoom.
- **Sync**: the server only ever sees a SHA-256 hash of `gpz1|<address>` (the account key) and the
  level. Never send or log a plaintext address, and don't read sender addresses.
  The merge rules exist twice (`content.js` `mergeInto`, `server/zoom/merge.js`): change both together.
  Deploy the server with `server/deploy.sh` (Azure: resource group `panezoom`, app `panezoom-sync`,
  storage `panezoomsync`, Southeast Asia). Test against throwaway account keys and delete their blobs.
- **Release**: `./build.mjs --zip` makes `dist/pane-zoom-for-gmail-<version>.zip`; upload it on the store
  item `egpapgddflnnnhokjchhinhokpgchmnf` (Package tab), then Submit for review. Every store field
  lives in `store/listing.md`; store images in `store/img/`. The name is "Pane Zoom for Gmail and Outlook" (renamed
  from "Pane Zoom for Gmail" in 1.4.11, when Outlook support landed): keep the form "… for <product>"
  (Google and Microsoft trademark rules).
- **Site and media**: `docs/` is the GitHub Pages site (main branch, `/docs`). All screenshots, store
  images and the demo video come from `docs/demo/` (fake mail, running the real `content.js`) via
  `node tools/media.mjs`. Re-run it when the UI changes. Never use real Gmail for media.
- **Public repo.** No secrets and no personal data (addresses, mail content, screenshots of mail) in
  code, tests, docs or commit messages.
