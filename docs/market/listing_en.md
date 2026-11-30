# Listing copy (English, ready to paste)

> **Stand**: R133 (2026-11-30). Numbers are measured, and `node scripts/check_listing.mjs` re-checks them
> against the repo (version, DSH range, evidence paths, and the README upgrade card). Chinese counterpart: `docs/market/listing_zh.md`.
> Channel status lives in `docs/market/submissions/README.md`; long-form posts in `docs/posts/`.

## One line

**Before you take the next rc, see what it does to *your* set.**

## Front door: upgrade day

Every DSH release asks one concrete question: **I have two dozen plugins installed — how many still work after the bump?**

```sh
dsh-triage upgrade --to next
```

The answer is a table computed against **your installed set**, partitioned four ways: `would-be-denied`, `cannot-tell`,
`improved`, `likely-fine`. Every row that would be dropped comes with the reason and the fix command, plus a summary
you can paste straight into the issue thread (`--card --out card.md` lands the same bytes on disk). `next` / `latest`
are resolved from npm `dist-tags` with one read; an exact version never touches the network. With no `--to` it judges
nothing and tells you your current version plus the targets that exist.

**That is the question nobody else can answer.** A marketplace says whether a package installs; a registry says whether
it runs in a clean sandbox; only your machine says which of *your* rows breaks on the way up.

## Short description (for form fields)

The judgment layer for DeepSeek Harness plugins: name the loader row that was silently dropped and why, judge a candidate before installing it, and list what a target DSH build would deny.

## Body

### The four symptoms

- you install a plugin and **nothing happens**;
- MCP tools **quietly disappear**, restart changes nothing;
- after a DSH upgrade **half the profile will not start**;
- the page is **completely blank** while `curl` still returns 200.

None of these are mysterious: a package without `dsh.bundle` never joins the profile layer, admission drops a row whose declared range excludes your runtime, a loader entry id collision takes the whole profile down, and a crashed browser half is invisible to a health check.

### What it does (shipped, not a roadmap)

```sh
dsh-triage why                     # who got dropped, why, and the exact fix
dsh-triage check <pkg[@version]>   # go / blocked / unknown before you install
dsh-triage                         # the answer first: is it broken, which row, what to run next (= status)
dsh-triage audit                   # the installed set: summary by default, full ledger behind --all
dsh-triage probe <pkg> --execute --dsh-main <...>   # isolated boot / http / render / inventory, always cleaned up
dsh-triage upgrade --to <version|next|latest>  # which rows a target DSH build would deny (exact versions stay offline)
dsh-triage badge <pkg>             # shields-style SVG rendered from recorded evidence
dsh-triage index --out <file>      # format-1 market index of versions measured "go", validated by the upstream validator
dsh-triage serve                   # read-only local evidence panel, 127.0.0.1 only, token + HttpOnly cookie
dsh-triage outcomes                # local outcome store, off by default, no network, --purge leaves nothing
dsh-triage env                     # environment fingerprint
```

Installed as a profile bundle it also adds a **settings tab whose numbers come from the same read-only route the CLI
uses**, and a **`compat_verdict` agent tool** so an agent can ask "does this candidate fit this runtime?" before
touching anything.

### What it does not do

- **no security endorsement** (use a scanner for that);
- no install / remove / rollback (upstream `plugin_manager` owns that);
- **nothing is written by default** — check, audit, status, why, serve, probe (dry-run) and upgrade all leave
  `~/.dsh` untouched; an explicit `--apply` is the only thing that writes: `fix --apply` touches only
  `<profile>/compatibility.json` and `rescue --apply` only the `dsh.profile.bundles` lines, both with a backup,
  a journal and a byte-exact `--undo`;
- no score when the evidence is missing — the answer is `unknown`, never a plausible-looking number.

### Why you can check it

Every conclusion carries an evidence tier: `declared` / `scanned` / `measured-registry` / `measured-local` /
`inferred`. The admission rules are a line-by-line parity implementation of upstream's, locked by **27 gold cases**
including real npm declaration snapshots; every `probe` assertion has a negative control.

**Honest boundaries (read these too)**

- real-candidate pass rate is **12/13 = 0.923** (Wilson 95% **0.667–0.986**): a hand-picked convenience sample on
  one machine and one runtime;
- `boot→sample` median is **4.9s idle / 12.3s under load** (p90 16.0s), both under the 20s budget — but the budget
  is a *waiting* budget for the first judgeable sample, not "one probe takes 20 seconds";
- in the upgrade list, `improved` (denied today, admitted at the target) is only witnessed in the **downgrade**
  geometry: the scan covers the **1584 packages npm keyword search returns** (`dsh-plugin-catalog` advertises 7,557
  entries; we have not verified that independently, so this is not a census), and **0** of the 202 denied today are
  admitted by a *newer* build. We say "the target admits it", never "upgrading fixes it".

## Current status

`0.3.15` is published on npm (four packages together; 0.3.14's behaviour fix is unchanged — **0.3.15 only corrects the `DSH_TRIAGE_ASAR` sentence on the npm page that still said automatic discovery was unimplemented**). On Windows, when neither documented desktop location exists, the probe now finds a custom install's `resources\app.asar` through the uninstall registry (`DisplayName` containing `DeepSeek Harness`) and up to three parent directories above a `dsh` / `dsh.cmd` that `where` finds — so `E:\deepseekharness` no longer needs `DSH_TRIAGE_ASAR`. An explicit path still wins, the two standard locations stay first, discovery runs only for the real account home, a missing candidate is ignored and a broken archive stays `unreadable`. The badge is **1026 tests**; N1–N7 and 38/38 mutation controls pin the branch; the reporter's custom-install default run remains `unmeasured`. Build side covers M0–M6. Distribution, as of 2026-11-17: **merged** into `dsh-community-plugins` (#65), `awesome-deepseek-harness` (#193) and `awesome-dsh-plugin` (#14880, plus the shorter functional description #15458); only `walkinglabs/awesome-deepseek-harness-plugins` (#140) is still open; dsh.so lists it (`L5 · Run tested`).

**The public sample failed (2026-11-16).** In the fourteen-day window `#11813` collected **0/10** reactions and **0/1** external references, with **1212** weekly downloads (`steady`, above the 20 floor) — so the frozen rule returns **`fail`**. The honest reading: this shape of the product was not wanted. The repository moves to the D line (portfolio plus upstream contributions) and stops adding features (`docs/11-d-path.md`).
security tier `low` (0 critical / 0 warning), first indexed 2026-10-29. That L5 is dsh.so's own clean-sandbox run, not a promise about your
machine; a listing is not usage. Its own install line still names `0.3.5`; it re-indexes on its own schedule, and that is
its fact about us, not ours about it.

- format-1 index source (public URL, byte-verified): `https://raw.githubusercontent.com/jjjjjjjjnnjnn/dsh-triage/main/docs/market/index.json`
- Badge: `dsh-triage badge <pkg>` renders an SVG from recorded measurements; no measurement renders `not measured`.

## Keywords

`dsh` `dsh-plugin` `deepseek-harness` `compat` `diagnostics` `plugin-health` `triage`

## Install

```sh
npm i -g dsh-triage                       # CLI only
dsh plugin --profile web add dsh-triage   # into a profile: settings tab + agent tool
```

Requires Node ≥ 22.19 and DSH `>=0.2.0-rc.1 <0.3.0-0` (measured on 0.2.2-rc.5).

## Licence and data attribution

MIT. `@dsh-triage/signals` ships a **dsh.so adapter** (`packages/signals/src/dshso.ts`); dsh.so data is
CC BY 4.0 and `dshSoEvidence()` attaches the required attribution wherever such a record is displayed.
Nothing displayed today does: the format-1 index source and every default path read npm registry
metadata only, so no CC BY obligation is in force — if that changes, attribution ships with it first.
