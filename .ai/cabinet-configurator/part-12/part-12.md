# Part 12: Embedded `truhlarske-prirezy.cz` Auto-Upload & 1:1 Verification Bridge

## Execution Settings
- **Recommended Model Tier:** Heavy
- **Reasoning Effort:** Max
- **Reason:** End-to-end portal protocol integration (exact `truhlarske-prirezy.cz` AJAX/HTML payload mapping, groove normalization, HTML parsers, 1:1 verification diff engine, local Playwright Chromium bridge via Vite dev middleware, and embedded Czech UI synced with `OrderEntryProgress`).
- **Telemetry Prompt on Exit:** Auto-null (skip prompt)

## Scope & Ownership
- **Project Slug:** `cabinet-configurator`
- **Subplan Path:** `None (flat)`
- **Target Branch & Protected Default:** `feat/cabinet-configurator` (never auto-commit directly on `main`)
- **Objective:** Embed a safe, local-first automated portal uploader and 1:1 order verifier directly inside `Zadání do truhlarske-prirezy.cz` (`OrderEntryTab`), backed by a local Playwright Chromium bridge (`scripts/portal-bridge.mjs` + dev-only `/__portal/*` Vite middleware) so Safari users can log in manually in a visible Chromium window, automatically enter all materials, panels, ABS edges, CNC operations, and hardware SKUs into a draft `Zakázka`, read back the saved portal state for strict 1:1 verification, and auto-check verified `Zadáno` items — without ever storing credentials or submitting/paying orders.
- **Depends On:** `part-14`
- **Est. Human Hours (Assumed Hand Baseline):** `12`h
- **Baked-In Repo Rules & Overrides:**
  - **Language Policy:** Code, filenames, scripts, tests, and commit messages strictly in English; all UI labels, Czech progress messages, diff reasons, and tooltips strictly in Czech matching `truhlarske-prirezy.cz`.
  - **Security, Privacy & Non-Submission Hard Invariants (CRITICAL):**
    - **NEVER** store passwords, session cookies, or credentials in source code, `localStorage`, JSON exports, or Git.
    - **NEVER** bypass login/CAPTCHA/anti-bot checks — the user logs in manually inside the visible Playwright Chromium browser window (optional persistent local profile stored ONLY in gitignored `.portal-profile/`).
    - **NEVER** click „Objednat“ / finalize / pay an order — stop strictly at populating & verifying the draft `Zakázka`.
    - Add `*.har` and `.portal-profile/` to `.gitignore`.
  - **Verified `truhlarske-prirezy.cz` Protocol Contract (Sanitized Reference — Follow Exactly):**
    - **1. Create / Open Draft `Zakázka`:**
      - `POST /jquery/scripts/zakazka/add-edit.php` (`application/x-www-form-urlencoded`)
      - Fields: `name=<orderName>`, `id=<"" for new, or existing idZakazka>`
      - Response JSON: `{ status: "OK", idObj: "<idZakazka>" }`
    - **2. Resolve Matching Hranipex ABS Edge IDs per Material:**
      - `POST /jquery/scripts/zakazka/hrany-for-search.php` with `searchString=""`, `m1=<materialId>`
      - Response JSON `{ hrany: "<html ...>" }` containing `<div class="item" data-hrana-id="<id>" data-hrana-thck="0.45"|"1.00"|"2.00" data-hrana-name="...">`
      - Map `0` → `'0'`; `0.4` / `0.45` → matching `data-hrana-thck ≈ 0.45`; `1` → `1.00`; `2` → `2.00` (warn clearly if a material lacks a matching edge thickness and fall back gracefully without crashing).
    - **3. Add Panel (`Dílec`):**
      - `POST /jquery/scripts/zakazka/dilec-add.php`
      - **CRITICAL FIELD MAPPING:** Portal calls X (`Délka`) **`sirka`** and Y (`Šířka`) **`vyska`**!
      - Fields:
        - `material-add-search`: `""`
        - `hlavni-material`: `String(materialId)`
        - `sizeX`: `String(maxX)`
        - `sizeY`: `String(maxY)`
        - `nazevDilce`: `panel.name`
        - `sirka`: `String(panel.lengthMm)` *(Délka X)*
        - `vyska`: `String(panel.widthMm)` *(Šířka Y)*
        - `pocet`: `String(panel.quantity)`
        - `letaDekoru`: `panel.grainOrientation === 'libovolne' ? '2' : '1'` (`1` = Po délce, `2` = Libovolně)
        - `hrana-add-search`: `""`
        - `hrana-spodni`: `<hranaId for Hrana 1 or '0'>`
        - `hrana-prava`: `<hranaId for Hrana 2 or '0'>`
        - `hrana-horni`: `<hranaId for Hrana 3 or '0'>`
        - `hrana-leva`: `<hranaId for Hrana 4 or '0'>`
        - `nameZakazka`: `<orderName>`
        - `idZakazka`: `<idZakazka>`
      - Response JSON: `{ status: "OK", idObj: "<idZakazka>", ... }`.
    - **4. Read Back All Panels (to resolve newly created `idDilec` AND for 1:1 Verification):**
      - `POST /jquery/scripts/zakazka/dilce-list.php` with `idZakazky=<idZakazka>`, `filterName=""`, `filterMaterial=""`
      - Response JSON `{ status: "OK", html: "<form id=\"dilec-121459\">..." }` containing per-panel `<input name="idDilec">`, `<input name="hlavni-material">`, `<input name="nazevDilce">`, `<input name="sirka">`, `<input name="vyska">`, `<input name="pocet">`, `<select name="letaDekoru">`, `<input name="hrana-spodni/prava/horni/leva">` + edge thicknesses (`.rowHrana-<id>.spodni/prava/horni/leva` or `ABS <thck>x...` text), and `.cncEditor` count.
    - **5. Add CNC Operations & Read Back CNC List:**
      - Read back: `POST /jquery/scripts/zakazka/cnc-operation-list.php` with `id_dilec=<idDilec>`, `readOnly="false"` → JSON `{ status: "OK", html: "<div class=\"prgItem\">..." }` with columns `.side`, `.type`, `.prumer`, `.x`, `.y`, `.z`, `.sirka`, `.delka`, `.hrana`.
      - Add face drilling (`boring`) & edge drilling (`boringEdge` `Jen vrtání`):
        - `POST /jquery/scripts/zakazka/cnc-operation-actions.php` with `action: 'add'`, `id_dilec`, `side: '1'` (`Horní`) or `'2'` (`Spodní`):
          - `Průchozí`: `operation: 'boring'`, `type: 'Průchozí'`, `prumer: '<Ø> mm'`, `x: '<X.1f> mm'`, `y: '<Y.1f> mm'`, `z: '0'`, `hrana: '0'`, `sirka: '0'`, `delka: '0'`
          - `Neprůchozí`: `operation: 'boring'`, `type: 'Neprůchozí'`, `prumer: '<Ø> mm'`, `x: '<X.1f> mm'`, `y: '<Y.1f> mm'`, `z: '0'`, `hrana: '0'`, `sirka: '0'`, `delka: '<hl.1f> mm'`
          - `Jen vrtání`: `operation: 'boringEdge'`, `type: 'Jen vrtání'`, `prumer: '<Ø> mm'`, `x: '<X.1f> mm'` (for Hrana 1/3, else `'0'`), `y: '<Y.1f> mm'` (for Hrana 2/4, else `'0'`), `z: '<Z.1f> mm'`, `hrana: '1'|'2'|'3'|'4'`, `sirka: '0'`, `delka: '<hl.1f> mm'`
      - **Factory Dowels (`Kolík 8x35` → portal `Vrtání + kolík`) & Grooving (`Řezání drážky`):**
        - **CRITICAL NORMALIZATION:** Portal's grooving form (`select[name="smer_drazky"]`) accepts ONLY `X+` and `Y+`. Normalize any `X-` groove (`startX`, `length`) to `X+` at `startX - length`, and any `Y-` groove (`startY`, `length`) to `Y+` at `startY - length`!
        - For `grooving` and `Vrtání + kolík`, drive either the exact portal `.operationForm.grooving` / `.operationForm.boringEdge` UI form inside `cnc.php` (opening `cnc.php` for `idDilec` and filling `smer_drazky`, `sirka_drazky`, `hloubka_drazky`, `start_x`, `start_y`, `delka_drazky` / `typ_vrtani='Vrtání + kolík'`, `prumer_vrtani`, `hrana`, `pozice_xy`, `pozice_z`, clicking `Přidat operaci` and waiting for `cnc-operation-actions.php` `status === "OK"`) OR call `cnc-operation-actions.php` directly if inspected from the live page JS, ALWAYS verifying `status === "OK"` and checking `error_message`!
    - **6. Hardware Cart (`Kování`):**
      - Lookup (if needed): `POST /jquery/scripts/zakazka/fittings-list.php` (`searchWord=<code>`, `zakazkaId`, `readOnly="false"`) → `.fittingItem[rel="<fittingId>"]`. (Most SKUs already have `HardwareItem.id` matching `fittingId`; prefer live lookup by `code` with fallback to `HardwareItem.id` so IDs never drift!)
      - Add to cart: `POST /jquery/scripts/zakazka/fittings-cart.php` with `action: 'add'`, `fittingId: '<id>'`, `ammount: '<qty>'` *(exact double-`m` spelling!)*, `zakazkaId: '<idZakazka>'`.
      - Read back cart: `POST /jquery/scripts/zakazka/fittings-cart.php` with `action: ''`, `fittingId: '0'`, `ammount: '0'`, `zakazkaId: '<idZakazka>'`, `readOnly: 'false'` → `.cartItem` rows containing `.code`, `.name`, `.ammount`.
  - **Follow the Existing Created UX Experience Strictly:**
    - Embed `<PortalSyncPanel />` cleanly at the top of `OrderEntryTab.tsx` matching existing emerald/slate card aesthetics (collapsible/compact when idle so it doesn't clutter manual entry).
    - Provide a clear 3-step workflow in Czech:
      1. **„1. Otevřít portál a přihlásit se“** (shows live browser session status + detected open `Zakázka` ID/name)
      2. **„2. Nahrát zakázku na portál“** (radio/select: *Vytvořit novou zakázku* vs *Nahrát do otevřené zakázky*; live progress bar + scrollable step log; polite 100–150 ms pacing; reloads portal order page on completion)
      3. **„3. Ověřit shodu 1:1 s portálem“** (runs automatically after upload AND callable standalone anytime; displays clear inline diff summary + expandable per-panel/CNC/hardware discrepancy list + 1-click button **„Označit ověřené položky jako Zadáno“** wired directly into `OrderEntryProgress`)
    - When `/__portal/status` is unavailable (e.g. static `dist/` preview), show a calm informational notice with a 1-click **„Exportovat balíček (.json) pro portál“** button for CLI execution (`npm run portal-upload -- <order.json>`).
- **Owned / New Files:**
  - `src/utils/portalSync.ts`
  - `src/utils/__tests__/portalSync.test.ts`
  - `scripts/portal-bridge.mjs`
  - `src/components/PortalSyncPanel.tsx`
- **Prior-Part Files Touched (Planned Wiring Only):**
  - `.gitignore` (add `*.har` and `.portal-profile/`)
  - `package.json` (add `playwright` in `devDependencies` and `"portal-upload": "node scripts/portal-bridge.mjs"` script)
  - `vite.config.ts` (add lightweight dev-only Vite middleware plugin exposing `/__portal/status`, `/__portal/launch`, `/__portal/upload`, `/__portal/verify`, `/__portal/close` backed by `scripts/portal-bridge.mjs`)
  - `src/components/OrderEntryTab.tsx` (mount `<PortalSyncPanel />` cleanly inside `Zadání do truhlarske-prirezy.cz` and pass batch `onApplyVerifiedProgress` callback)
  - `src/App.tsx` (pass `project`, `materials`, `hardwareCatalog`, and `onApplyVerifiedProgress` into `OrderEntryTab` to batch-check verified panels, CNC ops, and hardware SKUs in `workspace.orderEntryProgress`)
  - `src/__tests__/app.test.tsx` (add UI tests for `PortalSyncPanel`: bridge status detection, mocked upload progress + 1:1 verification diff rendering, clicking `Označit ověřené položky jako Zadáno` updates checkboxes, and graceful static-mode JSON export fallback)
- **Read-Only Reference Files:**
  - `src/types/cabinet.ts`
  - `src/data/materials.json`
  - `src/data/hardware.json`
  - `src/engine/index.ts`
  - `src/engine/bom.ts`
  - `src/utils/storage.ts`
  - `src/utils/clipboard.ts`
  - `src/components/HardwareBomTab.tsx`
  - `tsconfig.json`
  - `vitest.config.ts`
  - `eslint.config.js`
- **Planned Dependencies:**
  - `playwright` (`devDependency`, installed with `npm install -D playwright && npx playwright install chromium`)
- **Non-Goals / Out-of-Scope:**
  - Never automate login credentials, bypass CAPTCHAs, or submit/pay orders on `truhlarske-prirezy.cz`; do not modify `src/engine/` geometry/CNC/BOM math.
- **Part Assets & Scripts:** None
- **Incoming Handovers:** None

## Acceptance Criteria (EARS / Behavioral)
1. When `buildPortalOrderPayload(project, calculation)` runs on a multi-cabinet project with doors, drawers, grooves, and hardware, it shall accurately map `lengthMm`→`sirka`, `widthMm`→`vyska`, `grainOrientation`→`letaDekoru` (`1`/`2`), H1–H4 edges, normalize `X-`/`Y-` grooves to geometrically identical `X+`/`Y+` coordinates, map `Kolík 8x35`→`Vrtání + kolík`, and attach hardware SKUs with quantities.
2. When `parsePortalDilceListHtml`, `parsePortalCncListHtml`, `parsePortalFittingsCartHtml`, and `comparePortalOrderWithProject` process portal HTML responses, they shall detect exact 1:1 matches (`±0.1 mm`) as well as missing panels, dimension/edge/grain mismatches, missing/mismatched CNC rows, and hardware quantity differences, returning exact Czech diff messages and verified `OrderEntryProgress` keys.
3. When running locally via `npm run dev`, the `/__portal/*` Vite middleware + `scripts/portal-bridge.mjs` shall launch a visible Playwright Chromium browser at `https://www.truhlarske-prirezy.cz/` for manual user login, upload all panels/ABS edges/CNC operations/hardware into a draft `Zakázka` without ever submitting the order, stream progress back to `PortalSyncPanel`, and run 1:1 read-back verification against the live portal order.
4. When the user clicks **„Označit ověřené položky jako Zadáno“** after verification in `OrderEntryTab`, all verified panels, CNC operations, and hardware SKUs shall be marked `Zadáno` in `OrderEntryProgress` (persisted to `localStorage`); when `/__portal/status` is absent, `PortalSyncPanel` shall gracefully offer JSON payload export for CLI usage without errors.

- **Prior WIP Context & Post-Amendment Updates (Preserved in Git `7a1c838`):**
  - The core Part 12 implementation (`src/utils/portalSync.ts`, `src/utils/__tests__/portalSync.test.ts`, `scripts/portal-bridge.mjs`, `src/components/PortalSyncPanel.tsx`, `vite.config.ts`, `OrderEntryTab.tsx`, `App.tsx`, `package.json`, `package-lock.json`, `.gitignore`, and UI tests) was already implemented and saved in `wip(part-12)` (`7a1c838`) before pausing for upstream `part-13` (portal CNC `max × min` machine frame when `sirka < vyska`) and `part-14` (accurate portal pricing & labor BOM).
  - After `part-13` and `part-14` pass, finalize Part 12 by: (a) adding `/moje-zakazky/<id>` URL parsing to `inspectPortalPageState` in `scripts/portal-bridge.mjs`, (b) verifying `buildPortalOrderPayload` and `comparePortalOrderWithProject` align 1:1 with `part-13`'s `cncLengthMm`/`cncWidthMm`/`cncOperations` on `sirka < vyska` panels (while keeping cut-list `lengthMm`→`sirka`, `widthMm`→`vyska`, and `edges` on `dilec-add.php`), (c) adding a `sirka < vyska` rotated-CNC test case to `src/utils/__tests__/portalSync.test.ts`, and (d) completing both Automated Fast Gate and live Human / Bench Gate on a dummy draft `Zakázka` confirming 100% 1:1 match, accurate hinge placement on wide doors, and realistic BOM total vs. live portal quote.

## Verification Gates
- **Baseline Check (Before Edits):** `git status --short --branch && npm run typecheck && npm run lint && npm test`
- **Fast Gate (Automated — Required):** `npm run typecheck && npm run lint && npm test && npm run build` (all existing Stage 1–4 tests plus `src/utils/__tests__/portalSync.test.ts` and new `PortalSyncPanel` UI tests passing; production Vite build passes cleanly without bundling Playwright into browser client assets)
- **Human / Bench Gate (Optional Physical / Visual Gate):** Live end-to-end test via temporary `npm run dev` opened in Safari (`http://localhost:5173/`): click „1. Otevřít portál a přihlásit se“, log into `truhlarske-prirezy.cz` in the visible Chromium window, upload a sample test cabinet into a dummy draft `Zakázka`, inspect the populated panels/ABS edges/CNC drawings/hardware cart in Chromium, run „3. Ověřit shodu 1:1 s portálem“ confirming 100% match + auto-ticking `Zadáno` in Safari, and delete the dummy draft `Zakázka` afterward. (Stop `npm run dev` cleanly after inspection.)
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
