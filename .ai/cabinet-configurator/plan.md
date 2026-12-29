# Master Plan: Parametric Cabinet Configurator (`truhlarske-prirezy.cz`)

- **Status:** FROZEN (amend or append only via Mode 1 with user approval)
- **Project Slug:** `cabinet-configurator`
- **Plan Kind & State:** `flat` — `staged` (`est_budget_hours: 72`)
- **Subplan Path:** `None (root)`
- **Execution Model:** Strictly sequential per leaf subplan (on `feat/cabinet-configurator`)
- **Objective:** Build a 100% local-first React + TypeScript + Vite + Tailwind CSS parametric furniture cabinet configurator generating 1:1 cut lists, ABS edge banding schedules, CNC drilling/grooving operations, and hardware BOMs formatted for `truhlarske-prirezy.cz` (all UI labels and export tables in Czech; code, filenames, plans, and commits in English).

## Verified Codebase Findings
- **Git & Branch:** Initialized on `feat/cabinet-configurator` from `main` (`bf05167`); `.gitignore` excludes `.ai/*/CHECKS_OK.md`, `.ai/CHECKS_OK.md`, `.DS_Store`, `Thumbs.db`, `AI_WORKFLOW.md`, `katalog.har`, `materials.html`, `node_modules/`, `dist/`, `.vite/`, and `coverage/`.
- **Runtime Toolchain:** Node.js `v22.24.0` + npm `10.9.9` installed at `/Users/hawklake/.local/node` (symlinked into `/Users/hawklake/.local/bin`); `osascript` (JXA) and `python3` (`3.15.0`) available.
- **Raw Catalog Inputs (gitignored in repo root):**
  - `materials.html`: 528 items across 11 categories (`DTDL`: 427, `PD`: 33 [`bm`], `MDF`: 23, `ZAS`: 11, `HDF`: 7, `PT`: 7, `SPÁROVKA`: 6, `DTDS`: 4, `PV`: 4, `HPL`: 3, `MDFL`: 3), thicknesses `2.5–40 mm` (incl. `18,6`, `9,2`, `10,6`), and 109 availability/lead-time notes (`NEDOSTUPNÉ`, `NA OBJEDNÁVKU`, `6 TÝDNŮ`, `+ 2 TÝDNY DODÁNÍ`).
  - `katalog.har`: 70 `POST fittings-item.php` entries across the 9 Czech categories in alphabetical group order (`Kolečka`, `Nožky a kluzáky`, `Ostatní`, `Panty`, `Plastové komponenty`, `Spojovací kování a materiál`, `Úchytky a madla`, `Výsuvy`, `Zámky`). Contains browser request `Cookie`/session headers (must never be committed or copied into `src/data/`). `Výsuvy` contains StrongBox (`16 mm` bottom/back metal-side drawers) and `Výsuv kolečkový Strong` (metal-side roller drawers); `Panty` contains `M0900296` (naložený), `M0900136` (polonaložený) + `M0900297` (`H0` plate), and `M0900275` (vložený) + `M0900272` (`H2` plate).
- **Existing Instruction Files:** None (`AI_WORKFLOW.md` overrides are unset placeholders).

## Baked-In Repo Rules & Overrides
- **Language Policy:** Code, filenames, `.ai/` artifacts, tests, and commits strictly in English; all user-facing UI labels, operation names, and export tables strictly in Czech matching `truhlarske-prirezy.cz`.
- **Sanitized Data Only:** Keep `katalog.har` and `materials.html` gitignored; never read raw `katalog.har` directly into agent context or emit cookies/headers/zakazkaId into `src/data/hardware.json`.
- **Engine Decoupling & Linting:** Pure TypeScript geometry/CNC/BOM/validator code lives in `src/engine/` decoupled from React. Configure ESLint (`ignores: [".ai/**", "dist/**"]`), `.prettierignore`, and `tsconfig.json` (`exclude: [".ai", "dist", "node_modules"]`) so Fast Gates never lint/typecheck `.ai/` artifacts.
- **Exact `truhlarske-prirezy.cz` Domain Conventions:**
  - Finished dimensions include ABS edge thickness (`0`, `0.45`, `1`, `2` mm); `Délka (X)` parallel to grain (`<= maxX`), `Šířka (Y)` perpendicular to grain (`<= maxY`); selectable panel orientation (`svisle`, `vodorovne`, `libovolne`) and parsed material thickness/manufacturer/decor/grain.
  - `Horní plocha` `[0,0]` = bottom-left (`+X` right, `+Y` up); `Spodní plocha` `[0,0]` = top-left (`x_spodni = x_horni`, `y_spodni = width - y_horni`). Edge `Z` measured from bottom face (`0..thicknessMm`); `Hrana 1..4` = bottom/right/top/left when viewing `Horní plocha`.
  - Columns: `Plocha | Typ | Ø | X | Y | Z | Šířka | d / hl | Hrana`.
  - `Průchozí` and factory-installed `Kolík 8x35` omit `d / hl` (`null`); selectable dowel mode allows `Kolík 8x35` (factory-inserted) vs. separate `Jen vrtání` (`d / hl = 29 mm` for glue overflow pocket + adds `M1200015` to hardware BOM).
  - `Řezání drážky` `(X, Y)` = centerline; supports stopped partial `d / hl` lengths, wide widths, and rear-edge rabbets (`polodrážka`, e.g., `12 mm` back with `10 mm` overlap for screws/nails).
  - Carcass defaults: multi-cabinet project support (`cabinets[]`); default base = side panels to floor (adjustable legs `M0901147`/`M0901757`/`M0901148` + clips `M0901149`/`M0901150` + optional fascia optional); top `'vložená' | 'naložená' | 'trnože'`; bottom `'vložené' | 'naložené'`; back `'vložená' | 'naložená' | 'v-drazce'`; pair joinery `50 mm` offset + auto middle `> 500 mm` + `32 mm` dowel/fastener spacing (`Skrytá` = Dowel + Confirmat `M0100070`; `Viditelná` = Dowel + Excentr `M0901956`/`M0900133`).
  - Telemetry prompt: `Auto-null (skip prompt)` (`prompt_for_telemetry: false`).

## Parts Overview (Stages 1–2 — `50h` of `72h` Budget)
| Part | Capability | Tier & Effort | Est. Human Hours | Weight % | Depends On | Planned Prior-Part Wiring | Handover Out |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `part-01` | Catalog parser (`scripts/parse-catalog.mjs` -> `src/data/materials.json` & `hardware.json`) + React/TS/Vite/Tailwind/Vitest/ESLint scaffold + core domain types & hardware profiles + initial catalog view | `Balanced` - `Medium` | `6` | `8.33%` | None | None | No |
| `part-02` | Pure TypeScript engine (`src/engine/`): multi-cabinet carcass, base/top/back/rabbet geometry, `Horní`/`Spodní` CNC transforms, `Kolík` installed vs separate (`29 mm`), collision validator & Vitest suite | `Heavy` - `Max` | `14` | `19.44%` | `part-01` | `src/types/cabinet.ts`, `src/data/hardwareProfiles.ts` | `Yes -> part-03` |
| `part-03` | Barebone Czech UI: multi-cabinet manager, carcass/material/profile configurator, panel grain & edge overrides, 3D BSP/2D elevation & set view, `truhlarske-prirezy.cz` CNC SVG viewer, cut/CNC copy tables, hardware BOM + `m²` estimate, `localStorage` & JSON import/export | `Balanced` - `Medium` | `12` | `16.67%` | `part-02` | `src/App.tsx`, `src/index.css`, `src/data/__tests__/catalog.test.ts` | No |
| `part-04` | Pure Interior Layout Engine (`src/engine/interior.ts`): recursive 2D split tree (`Příčka` & `Pevná přepážka`), fixed shelves (`Pevná police`), adjustable shelves (`Přestavitelná police` + System 32), shared `18 mm` divider collision handling, shelf-pin BOM (`M0100121`/`M0100203`), and Vitest 3D alignment suite | `Heavy` - `Max` | `10` | `13.89%` | `part-03` | `src/types/cabinet.ts`, `src/data/hardwareProfiles.ts`, `src/engine/index.ts`, `src/engine/joinery.ts`, `src/engine/bom.ts`, `src/engine/validator.ts` | `Yes -> part-05` |
| `part-05` | Interior Layout UI (`src/components/InteriorLayoutEditor.tsx`) matching Stage 1 Fusion 360-style viewport, contextual `Vybraný dílec` inspector, 3D BSP/2D & set visuals with shelf-pin/joinery hardware, header hardware modal updates, Stage 1 storage migration, and UI tests | `Balanced` - `Medium` | `8` | `11.11%` | `part-04` | `src/App.tsx`, `src/components/CarcassConfigForm.tsx`, `src/components/CabinetPreview2D.tsx`, `src/components/HardwareSettingsModal.tsx`, `src/utils/storage.ts`, `src/__tests__/app.test.tsx` | No |

## Reserved Future Staged Features (`22h` / `30.56%` Unplanned Budget — Append via Mode 1 Later)
- **Stage 3 — Doors & Drawers:** Doors with independent 4-side `naložená`/`polonaložená`/`vložená` overlays, hinge profiles (`M0900296`/`M0900136`/`M0900275` + `H0`/`H2` plates + inset setback), optional handles; Drawers using StrongBox (`16 mm`) & `Výsuv kolečkový Strong` metal-side formulas (`auto-deepest` slide + selectable side height + outer front).
- **Stage 4 — Order Entry Polish & Print:** Persistent `"Zadáno"` checkboxes per panel/CNC operation, BOM refinements, and clean `@media print` workshop sheets.

## Amended / Appended Parts Log
- `2026-12-29` (`UPSTREAM_FIX-P03-catalog-app-test`): Added `src/data/__tests__/catalog.test.ts` to `part-03` `Prior-Part Files Touched` so `part-03` can remove the superseded Part 01 `<App />` placeholder UI test (`Czech catalog verification App`) while keeping all 6 catalog/profile tests intact; absorbed fix brief and reset `part-03` to `pending`.
- `2026-12-29` (`Stage 2 Append`): Appended `part-04` (`10h`, Pure Interior Layout Engine) and `part-05` (`8h`, Interior Layout UI matching Stage 1 Fusion 360-style viewport & contextual inspector); kept `plan_state: "staged"` with `22h` reserved for Stages 3–4.
