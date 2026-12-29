# Part 03: Barebone Configurator UI, 2D Elevation, CNC SVG Viewer & Order/BOM View

## Execution Settings
- **Recommended Model Tier:** Balanced
- **Reasoning Effort:** Medium
- **Reason:** Standard React + Tailwind UI implementation wiring existing pure engine APIs, SVG diagrams, clipboard workflows, and `localStorage` persistence.
- **Telemetry Prompt on Exit:** Auto-null (skip prompt)

## Scope & Ownership
- **Project Slug:** `cabinet-configurator`
- **Subplan Path:** `None (flat)`
- **Target Branch & Protected Default:** `feat/cabinet-configurator` (never auto-commit directly on `main`)
- **Objective:** Build the interactive Czech-language barebone web UI wired to `src/engine/`, including multi-cabinet project management, carcass/back/base/joinery configuration, searchable material selection, editable hardware profiles, per-panel grain orientation and ABS edge overrides, 2D front + side cross-section preview, `truhlarske-prirezy.cz`-style CNC SVG part viewer, order entry & hardware BOM copy views, and `localStorage` + `.json` project export/import.
- **Depends On:** `part-02`
- **Est. Human Hours (Assumed Hand Baseline):** `12`h
- **Baked-In Repo Rules & Overrides:**
  - **Language Policy:** Code, filenames, tests, and commit messages strictly in English; all UI labels, operation names, table headers, validation notices, and export rows strictly in Czech matching `truhlarske-prirezy.cz`.
  - **Engine Separation:** Keep calculation logic inside `src/engine/`; UI components consume engine outputs cleanly without duplicating geometry math.
  - **CNC SVG & Order Table Exactness:**
    - `Horní` view places `[0, 0]` at bottom-left (`+X` right, `+Y` up); `Spodní` view flips around X (`[0, 0]` at top-left, `y_spodni = width - y_horni`), matching `truhlarske-prirezy.cz`.
    - Color-code ABS edge strips around the part: green (`2 mm`), blue (`1 mm`), red (`0.45 mm`), none (`0 mm`); show grain arrow and pink drilling/grooving markers with exact coordinate hover tooltips.
    - Order table columns match 1:1: `Plocha | Typ | Ø | X | Y | Z | Šířka | d / hl | Hrana`.
- **Owned / New Files:**
  - `src/components/CabinetList.tsx`
  - `src/components/CarcassConfigForm.tsx`
  - `src/components/MaterialPicker.tsx`
  - `src/components/HardwareSettingsModal.tsx`
  - `src/components/CabinetPreview2D.tsx`
  - `src/components/CncPartViewerSvg.tsx`
  - `src/components/OrderEntryTab.tsx`
  - `src/components/HardwareBomTab.tsx`
  - `src/components/ValidationBanner.tsx`
  - `src/utils/storage.ts`
  - `src/utils/clipboard.ts`
  - `src/__tests__/app.test.tsx`
- **Prior-Part Files Touched (Planned Wiring Only):**
  - `src/App.tsx` (wire multi-cabinet workspace, tabs, previews, and persistence)
  - `src/index.css` (add clean layout/SVG styling utilities if needed)
  - `src/data/__tests__/catalog.test.ts` (remove obsolete Part 01 `Czech catalog verification App` placeholder UI test and unused App/RTL imports now superseded by `src/__tests__/app.test.tsx`, preserving all 6 catalog/profile data tests)
- **Read-Only Reference Files:**
  - `src/types/cabinet.ts`
  - `src/data/hardwareProfiles.ts`
  - `src/data/materials.json`
  - `src/data/hardware.json`
  - `src/engine/index.ts`
  - `src/engine/carcass.ts`
  - `src/engine/cnc.ts`
  - `src/engine/joinery.ts`
  - `src/engine/validator.ts`
  - `src/engine/bom.ts`
  - `package.json`
  - `tsconfig.json`
  - `vite.config.ts`
  - `vitest.config.ts`
  - `eslint.config.js`
- **Planned Dependencies:** None
- **Non-Goals / Out-of-Scope:**
  - Do not implement internal dividers/shelves, doors/hinges, StrongBox/StrongRoll drawers, persistent `"Zadáno"` portal tracking checkboxes, or full `@media print` workshop sheets (reserved for subsequent staged Parts).
- **Part Assets & Scripts:** None
- **Incoming Handovers:**
  - `HO-P02-to-P03-engine-api.md` (in `./handovers/` or handed into chat)

## Acceptance Criteria (EARS / Behavioral)
1. When the user creates, selects, duplicates, or edits cabinets in a project (dimensions, top/bottom/back modes, floor-sides vs legs/plinth, joinery visibility, `kolik-installed` vs `kolik-separate`, materials, hardware profiles, per-panel grain orientation, and ABS edge overrides), the UI shall update the 2D front + side cross-section preview, cut list, CNC table, validation alerts, and BOM live in Czech.
2. When the user opens the Material Picker, they shall be able to search by name/decor/manufacturer, filter by thickness (`18`, `18.6`, `16`, `12`, `3`, etc.) and category, and toggle hiding `NEDOSTUPNÉ` materials.
3. When the user selects a panel in the CNC SVG viewer, it shall render the `truhlarske-prirezy.cz`-style diagram (`Horní` and `Spodní` views with correct `[0,0]` corners, 4 surrounding edge strips with green/blue/red ABS colors, grain direction indicator, and pink hole/groove markers with coordinate tooltips) alongside inline validator alerts.
4. When the user opens `„Zadání do truhlarske-prirezy.cz“` and `„Seznam kování“`, panels shall be grouped by material with 1-click copy buttons (Name, Length, Width, Edges) and expandable `Plocha | Typ | Ø | X | Y | Z | Šířka | d / hl | Hrana` CNC rows, hardware BOM shall display exact catalog codes with 1-click copy plus excl./incl. 21% VAT and rough `m²`/`bm` material estimates, and project state shall persist automatically in `localStorage` and export/import cleanly via `.json`.

## Verification Gates
- **Baseline Check (Before Edits):** `git status --short --branch && npm run typecheck && npm run lint && npm test`
- **Fast Gate (Automated — Required):** `npm run typecheck && npm run lint && npm test && npm run build` (Vitest + React Testing Library smoke tests must render `App`, verify Czech UI labels, non-empty panel & CNC table output, material filtering, SVG rendering, and JSON serialization round-trip; `vite build` must succeed)
- **Human / Bench Gate (Optional Physical / Visual Gate):** Visual browser review via temporary `npm run dev` (stop server cleanly after inspection): verify Czech UI clarity, 2D front/side elevation dimensions, CNC SVG `Horní` vs `Spodní` layout and tooltips, clipboard copy buttons, and `localStorage`/`.json` import/export.
- **Full CI Gate (If Required Here):** None
- **Refresh Progress Command (Root):** `sh .ai/cabinet-configurator/scripts/refresh_progress.sh`
- **Refresh Check Command (Root):** `sh .ai/cabinet-configurator/scripts/refresh_progress.sh --check`

## Handover Out
- **Required:** No
- **Must Document:** N/A

---

## Execution Guardrails (Self-Contained — Follow Strictly)

* **Concise Replies:** Keep all answers and reports condensed and precise; if the user needs more detail, they will ask.
* **Data Analysis vs. Project Code:** Agent-side dataset inspection uses inline stdin heredocs (`python3 - <<'PY'`) or standalone ad-hoc CLI scripts in an OS temp dir (outside app source and never left untracked in the repo; delete any temp script after summarizing; read schema + 3–5 sample rows only, pass summary results back to chat). Any data-processing feature built *for the project itself* must use the repository's own language and stack.

1. **Strict Context Isolation (Zero-Exception No Repo Browsing):**
   - Read **ONLY** files inside this `[<subplan>/]part-XX/` folder (`part-XX.md`, `status.json`, plus `./scripts/`, `./assets/`, `./handovers/` if present), any handover/resource files explicitly handed into this chat by the user, the exact target files listed in `Owned / New Files`, `Prior-Part Files Touched`, and `Read-Only Reference Files` above, and tool auto-injected instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursor/rules/`, `.agents/`, `.github/copilot-instructions.md`, if present — obeying Part XX's strict isolation over any generic repo-scan rule).
   - **FORBIDDEN:** Zero-exception rule — never browse, search, or read unlisted files anywhere in the repository (even if a test traceback mentions an unlisted file), ignore `AI_WORKFLOW.md` if accidentally attached (never follow Mode 1/3 or read it from disk), and never read any `plan.md`, `project.json`, root `.ai/<project-slug>/status.json`, `.ai/<project-slug>/progress-data.js`, or any other `part-YY/` or sibling subplan folder. (Within `.ai/<project-slug>/`, access outside this `part-XX/` is limited strictly to writing declared `Handover Out` files — plus listing/deleting only stale matching `HO-*` files inside target `[<dst-subplan>/]part-YY/handovers/` without reading `part-YY.md` or `status.json` — and running the root **Refresh Progress** / **Refresh Check** commands above; if `--check`/`-Check` fails on another Part or subplan, stop and report its verbatim output instead of inspecting other folders.)
2. **Branch, Upstream Readiness & Pre-Edit Baseline Check:**
   - First inspect `git status --short --branch` (ignoring untracked `AI_WORKFLOW.md` and `CHECKS_OK.md`) and verify the active branch is not unborn `HEAD` (`git rev-parse --verify HEAD`), not detached `HEAD` (`git symbolic-ref -q HEAD`), and has no in-progress merge, rebase, cherry-pick, bisect, or revert (via `git status` and `git rev-parse --git-path` for `MERGE_HEAD`, `REBASE_HEAD`, `rebase-merge`, `rebase-apply`, `CHERRY_PICK_HEAD`, `BISECT_LOG`, `REVERT_HEAD`); if any is present, **STOP** and report before proceeding. If currently on a different branch than `Target Branch` (`feat/<project-slug>`, e.g., opened on `main`/`master` while prior Parts committed on `feat/<project-slug>`), check branch status before failing on missing upstream files (and propose switching/creating `feat/<project-slug>` in Step 3 if greenfield, or stop and ask to switch to `feat/<project-slug>` before checking upstream artifacts if prior Parts already exist there).
   - If `part-XX/status.json` has `status: "needs_amendment"` or an unresolved `UPSTREAM_FIX-*.md` file exists in `part-XX/`, **STOP** immediately and instruct the user to run **Mode 1 (Plan Amendment)** with `AI_WORKFLOW.md` + `UPSTREAM_FIX-*.md` first.
   - If `part-XX/status.json` has `status: "awaiting_human"`, do **not** treat it as completed or re-implement from scratch: report prior automated check results and the pending **Human / Bench Gate** checklist, ask for the user's bench/review result (and any incremental steering telemetry, or whether an issue requires fixing within Scope), and upon user confirmation proceed to Step 6 (`passed`) or fix & re-verify within Scope.
   - If `part-XX/status.json` already has `status: "passed"`, **STOP** and ask the user to confirm before re-running an already-passed Part (or advise checking `progress.html` for the next Ready Part).
   - Before Step 3, verify that every expected `Incoming Handovers` file (in `./handovers/` or handed into chat), every listed `Part Assets & Scripts` file (in `./assets/` / `./scripts/` or handed into chat), every `Prior-Part Files Touched` file, and every listed `Read-Only Reference Files` entry exists. If any are missing on the expected branch, **STOP** immediately and tell the user which upstream Part/subplan/handover/asset/reference is missing.
   - Run the **Baseline Check** above (for greenfield repos with no test suite yet, run `git status` only). If resuming a previously `"blocked"` / `"in_progress"` Part, note existing workspace state and prior `attempts` in `part-XX/status.json` (and note any pre-existing uncommitted review edits if present). If pre-existing upstream behavior is broken, follow the **Upstream Fix Handoff** procedure below before editing.
3. **One-Shot Whole-Part Approval Gate (+ Branch Check & `in_progress`):**
   - Inspect this spec, any `./handovers/`, `./assets/`, `./scripts/` (if present) or handed-in files, active Git branch, and listed target files, then present **one consolidated proposal** listing: (a) Branch action if on detached `HEAD`, on the protected default branch (e.g., `main` / `master`), or on a branch different from `Target Branch` above (propose switching to / creating `feat/<project-slug>` inside this same prompt), (b) Files to create/modify (highlighting `Prior-Part Files Touched`, `Read-Only Reference Files`, and `Planned Dependencies`), (c) Implementation approach, (d) Verification commands (both Automated Fast Gate and any Human / Bench Gate), (e) Expected Git outcome.
   - Ask **once** for approval. Once approved, create/switch branch first if proposed, update this Part's `status.json` (`status: "in_progress"`, `branch`, `updated_at` in `YYYY-MM-DDTHH:MM:SSZ`), run the root OS **Refresh Progress Command**, and execute the entire Part autonomously unless blocked or hitting a Red Line / Fix Cap.
4. **Hard Red Lines (STOP & Ask Before):**
   - Installing, upgrading, or removing **unplanned** packages/dependencies (only `Planned Dependencies` approved in Step 3 are permitted)
   - Touching `.env*` (excluding `.env.example` / `.env.template` when scoped), `*.pem`, `*.key`, secrets, credentials, host/prod auth or infra configs, or running destructive Git/DB commands (`push --force`, `reset --hard`, `clean -fd`, `rm -rf`, destructive migrations)
   - Running `git push`, `git commit --no-verify`, or editing CI/workflow files, linters, typecheck strictness, pre-commit hooks, or tool/agent permission configs (`.vscode/settings.json`, `.claude/`, `.github/workflows/`) unless explicitly listed in Scope and approved in Step 3
   - Mutating external/production APIs, cloud resources, non-local databases, or any non-test/shared local database, or flashing/energizing physical hardware/actuators without explicit Step 3 / Human Bench Gate approval (always use isolated test DBs/fixtures for verification, and terminate any background servers, workers, or watchers started during checks)
   - Storing large binary EDA/CAD/CAM/compiled dumps (Gerbers, STEP/STL, `.elf`/`.bin`/`.uf2`, raw oscilloscope captures) inside `.ai/<project-slug>/`
   - Modifying files outside Scope or encountering an upstream defect (**Upstream Fix Handoff**): STOP and ask **before** editing any unlisted file. If the user confirms a minor in-scope tweak, proceed (leaving code edits uncommitted for review if any unlisted file is touched, per Step 7). If a `plan.md` assumption, upstream `passed` Part (in this subplan or a sibling subplan), or shared upstream module outside Scope is broken, **do NOT browse or edit out-of-scope files**:
     1. Write `./UPSTREAM_FIX-PXX-<short-slug>.md` inside this Part folder documenting: failing command/verbatim error/traceback, exact contract/behavior defect (citing only allowed context & command output), suspected upstream subplan/Part/files (e.g. `hardware/hardware:part-01`), required upstream fix, and post-fix re-run prep needed for `part-XX`.
     2. Append an attempt entry `{ "attempt": <n>, "outcome": "needs_amendment", "ai_credits": null, "tokens_in": null, "tokens_out": null, "tokens_total": null, "ai_minutes": null, "human_minutes": null, "note": "<short summary>", "timestamp": "<YYYY-MM-DDTHH:MM:SSZ>" }` (`attempt` = `(max existing attempt) + 1` or `1`, recording any visible telemetry and `null` for unavailable fields — do **not** prompt here), recompute `totals` across `attempts`, set `status.json` (`status: "needs_amendment"`, `branch`, `updated_at`), and run the root OS **Refresh Progress Command**.
     3. On `feat/<project-slug>` (never auto-commit directly on `main` / `master` or the repo's default protected branch — hold uncommitted with warning if on a protected branch), stage this Part's `UPSTREAM_FIX-PXX-<short-slug>.md`, this Part's `status.json`, root `.ai/<project-slug>/status.json`, and root `.ai/<project-slug>/progress-data.js` and **auto-commit `.ai/<project-slug>/`** (`track(part-XX): needs upstream fix`, verifying via `git status --short` that no unexpected non-`.ai/` files are staged and `AI_WORKFLOW.md`, `CHECKS_OK.md`, `.DS_Store`, and `Thumbs.db` are never staged) independently of source changes, advise cleaning failed non-`.ai/` edits if needed via scoped `git restore --staged --worktree -- <explicit tracked/staged broken/modified paths>` (or `git rm --cached --ignore-unmatch -- <paths>` on unborn `HEAD`) plus removing listed failed untracked files separately without wiping unrelated dirty files or `AI_WORKFLOW.md`, and output a ready-to-paste prompt telling the user to start a **Mode 1 (Plan Amendment)** window with `AI_WORKFLOW.md` + `UPSTREAM_FIX-PXX-<short-slug>.md` to fix upstream and reset `part-XX` to run again cleanly.
   - Weakening/skipping/mocking away assertions, fabricating paths/results/metrics/bench outcomes, or accepting silent empty/`0`-row passes
5. **Mandatory Verification, Human/Bench Gate & 2–3 Self-Fix Cap:**
   - After your final edit, run **Fast Gate (Automated)** (and **Full CI Gate** if listed), verifying **non-empty, real output** against every Acceptance Criterion, and ensure any temporary servers/watchers started for checks are cleanly terminated.
   - If failing due to an upstream defect outside Scope, follow Step 4's **Upstream Fix Handoff** above. Otherwise debug and fix within Scope for at most **2–3 cycles**. If still failing, **STOP immediately**: record visible telemetry (`null` for unavailable metrics — do **not** pause for telemetry here), append an attempt entry (`outcome: "blocked"`, `attempt` = `(max existing attempt) + 1` or `1`, `note`, `timestamp` in UTC `YYYY-MM-DDTHH:MM:SSZ` format matching Step 4) to `status.json`, recompute `totals` across `attempts`, set `status: "blocked"`, `branch`, and `updated_at`, run the root OS **Refresh Progress Command**, auto-commit `.ai/<project-slug>/` on `feat/<project-slug>` (`track(part-XX): record blocked`, holding uncommitted with warning if on `main` / `master` or the repo's default protected branch, staging this Part's `status.json`, root `status.json`, and root `progress-data.js` explicitly and verifying via `git status --short` that no unexpected non-`.ai/` files are staged and `AI_WORKFLOW.md`, `CHECKS_OK.md`, `.DS_Store`, and `Thumbs.db` are never staged) independently of broken source edits, show exact error output + root-cause hypothesis, and ask whether to allow **2–3 more cycles** in this window (if approved, set `status: "in_progress"` + `updated_at`, re-run `refresh_progress`, record only **incremental delta** telemetry on the subsequent attempt — or leave unknown fields `null` — and note stats can be edited later in `progress.html`) or **restart cleanly in a fresh window** (cleaning failed non-`.ai/` edits via scoped `git restore --staged --worktree -- <explicit tracked/staged broken/modified paths>` — or `git rm --cached --ignore-unmatch -- <paths>` on unborn `HEAD` — plus removing listed failed untracked files separately without wiping unrelated dirty files or `AI_WORKFLOW.md`).
   - **If `Human / Bench Gate` is NOT `None` (only after Automated Gate passes):** Present the automated verification evidence and the exact **Human / Bench Gate** checklist, and ask whether the user can confirm bench/review pass now (proceed to Step 6) OR is waiting on PCB fab / physical hardware / manual review (**`awaiting_human`** pause: record visible telemetry [`null` if unavailable — do **not** prompt], append `{ "attempt": <n>, "outcome": "awaiting_human", ... }`, set `status: "awaiting_human"`, `branch`, `updated_at`, run root `refresh_progress` + `--check`/`-Check`, and auto-commit `.ai/<project-slug>/` [`track(part-XX): awaiting human verification`] plus approved in-scope code edits if ready or leave code uncommitted if still pending).
6. **Handover Out, Telemetry & Status Refresh (Only After All Required Gates Pass):**
   - Remove any temporary debug scripts or temporary test artifacts/screenshots; create `./scripts/` inside this Part folder only if keeping permanent helper/verification scripts.
   - If `Handover Out` is required, create target `.ai/<project-slug>/[<dst-subplan>/]part-YY/handovers/` directory on demand, delete any stale prior matching `HO-*` file with an older slug in that folder, and write/replace `HO-PXX-to-PYY-<short-slug>.md` (or `HO-<src_tok>-PXX-to-<dst_tok>-PYY-<short-slug>.md` for cross-subplan — keep strictly technical: **no** Model Tier, Effort, or credits/telemetry).
   - Capture credits, tokens & time (`ai_credits`, `tokens_in`, `tokens_out`, `tokens_total`, `ai_minutes`, `human_minutes`): use exact visible tool telemetry if available (recording **incremental delta** if retrying/resuming in the same window after a `blocked` / `awaiting_human` stop); otherwise, if `Telemetry Prompt on Exit` is `Ask once on Pass`, ask the user once before finalizing `status.json` (they can paste stats or reply `"skip"` for `null`); if `Auto-null (skip prompt)`, leave unknown metrics `null`. **Never fabricate numbers.**
   - Update **only** this Part's `status.json`: append `{ "attempt": <n>, "outcome": "passed", "ai_credits": ..., "tokens_in": ..., "tokens_out": ..., "tokens_total": ..., "ai_minutes": ..., "human_minutes": ..., "note": "<short summary>", "timestamp": "<YYYY-MM-DDTHH:MM:SSZ>" }` (`attempt` = `(max existing attempt) + 1` or `1`) to `attempts`, recompute `totals` across attempts (rounding `ai_credits`, `ai_minutes`, `human_minutes` to 2 decimal places; summing each attempt's effective `tokens_total ?? ((tokens_in ?? 0) + (tokens_out ?? 0))` when any token count on that attempt is non-null; keeping `null` when no non-null values exist across attempts), set `status: "passed"`, `branch`, `handover_ids` (ID strings without `.md`), `verified_cmd` (exact passing command(s), joined with ` && ` when multiple gates pass, appending ` && human bench/review verified` if applicable), `updated_at` (`YYYY-MM-DDTHH:MM:SSZ`).
   - Run the root OS **Refresh Progress Command** to regenerate `.ai/<project-slug>/status.json` and `.ai/<project-slug>/progress-data.js`, then run the root **Refresh Check Command** (`--check` / `-Check`) and confirm exit code `0` with zero warnings before committing.
7. **Scoped Git Commit Rule (Always Auto-Commit `.ai/` on `feat/<project-slug>`):**
   - Never `git push`. Never auto-commit directly on `main` / `master` or the repo's default protected branch (hold uncommitted with warning if on a protected branch).
   - On `feat/<project-slug>`, stage this Part's `status.json`, permanent `./scripts/` / `./assets/` files in this Part folder, generated target `[<dst-subplan>/]part-YY/handovers/` directories (use `git add -- ...` when that directory exists, plus `git add -u -- ".ai/<project-slug>/"` if stale handovers were deleted and removed a folder), and regenerated root `.ai/<project-slug>/status.json` + `.ai/<project-slug>/progress-data.js` (verifying via `git status --short` that no unexpected non-`.ai/` files are staged and `AI_WORKFLOW.md`, `CHECKS_OK.md`, `.DS_Store`, and `Thumbs.db` are never staged).
   - If all code edits stayed inside `Owned / New Files` + explicitly listed `Prior-Part Files Touched` + listed `Part Assets & Scripts` + approved dependency manifests/lockfiles, stage those code files alongside `.ai/<project-slug>/` and auto-commit (`part-XX: <short summary>` or `<subplan>/part-XX: <short summary>`).
   - If any user-confirmed unlisted source file was touched (or unrelated dirty source files exist, ignoring untracked `AI_WORKFLOW.md`, `CHECKS_OK.md`, and gitignored OS files), auto-commit **only `.ai/<project-slug>/`** (`track(part-XX): record passed status`) and leave the code edits uncommitted for user review.
   - If a pre-commit hook rejects or auto-formats files, **never** use `--no-verify`; fix within scope and re-run the verification gate before committing, or leave code uncommitted for review (unstaging any non-`.ai/` code edits first if already staged, and still auto-committing `.ai/<project-slug>/` if pre-commit allows).
8. **Exit Report Format:** End with: (1) Exact verification commands + observed pass/output summary (plus any pending Human / Bench Gate if `awaiting_human`), (2) Git status (`Committed <hash>` from `git rev-parse --short HEAD` if Step 7 created a commit — or `Uncommitted (held on protected branch / blocked by hook)` if not — plus `Uncommitted code for review: <files>` reminding the user to review & commit uncommitted code before starting the next Part if any source edits remain uncommitted), (3) Handover IDs & paths created (if any) + recorded credits/token/time summary (noting any `null` metrics can be edited in `progress.html`), (4) Next-step reminder pointing to `.ai/<project-slug>/progress.html` (**Copy Prompt** button for Ready / `awaiting_human` Parts) or `plan.md` for the next Part's launch prompt and Tier/Effort (noting if the current phase/subplan is finished while the project is still **staged**, keep `feat/<project-slug>` open and return to Mode 1 to decompose remaining subplans or append the next phase; only recommend Final Project Wrap-Up when root `progress_pct === 100.00%` and `summary.is_staged === false`).
