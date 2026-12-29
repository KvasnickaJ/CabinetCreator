# Upstream Fix Request: `UPSTREAM_FIX-P03-catalog-app-test`

## Failing Command & Verbatim Error
- **Command:** `npm run typecheck && npm run lint && npm test && npm run build`
- **Passing subset before failure:**
  - `npm run typecheck` (`0` errors)
  - `npm run lint` (`0` errors)
  - `src/engine/__tests__/validator.test.ts` (`6/6` passed)
  - `src/engine/__tests__/cnc-alignment.test.ts` (`5/5` passed)
  - `src/engine/__tests__/carcass.test.ts` (`5/5` passed)
  - `src/__tests__/app.test.tsx` (`5/5` passed; also `npm run build` passed when run with scoped tests)
- **Failing Test File:** `src/data/__tests__/catalog.test.ts` (`6` passed, `1` failed)
- **Verbatim Failure & Traceback:**
```text
 ❯ src/data/__tests__/catalog.test.ts (7 tests | 1 failed) 372ms
   × Czech catalog verification App > renders Czech summary counts, CNC headers, and switches to hardware tab 369ms
     → Unable to find an accessible element with the role "heading" and name `/Konfigurátor skříněk — Katalog materiálů a kování/i`

 ❯ Object.getElementError node_modules/@testing-library/dom/dist/config.js:37:19
 ❯ node_modules/@testing-library/dom/dist/query-helpers.js:76:38
 ❯ node_modules/@testing-library/dom/dist/query-helpers.js:52:17
 ❯ node_modules/@testing-library/dom/dist/query-helpers.js:95:19
 ❯ src/data/__tests__/catalog.test.ts:200:14
    198| 
    199|     expect(
    200|       screen.getByRole('heading', { name: /Konfigurátor skříněk — Kata…
       |              ^
    201|     ).toBeInTheDocument();
    202|     expect(screen.getByRole('tab', { name: /Deskový materiál \(528\)/i…
```

## Exact Contract / Scope Conflict
- In the pre-Part-03 baseline, `src/App.tsx` rendered a temporary catalog-verification placeholder (`Konfigurátor skříněk — Katalog materiálů a kování` with tabs `Deskový materiál (528)` and `Kování (70)`).
- Part 03 (`part-03.md`) explicitly lists `src/App.tsx` under `Prior-Part Files Touched (Planned Wiring Only)` to replace that placeholder with the multi-cabinet configurator workspace (`Konfigurátor skříněk`, `Konfigurátor a 2D / CNC náhled`, `Zadání do truhlarske-prirezy.cz`, `Seznam kování`).
- However, `src/data/__tests__/catalog.test.ts` (not listed in `part-03.md` under `Owned / New Files`, `Prior-Part Files Touched`, or `Read-Only Reference Files`) still contains the test `Czech catalog verification App > renders Czech summary counts, CNC headers, and switches to hardware tab` asserting the replaced Part 01 `<App />` heading and tabs.

## Suspected Upstream Part & Files
- **Suspected Upstream Part / Files:** `part-01` -> `src/data/__tests__/catalog.test.ts` (and `part-03.md` Scope omission of `src/data/__tests__/catalog.test.ts`).

## Required Upstream Fix
1. In `part-01` (`src/data/__tests__/catalog.test.ts`), remove or migrate the obsolete Part 01 `<App />` UI test (`Czech catalog verification App`) so `catalog.test.ts` only tests the catalog JSON data and hardware profiles (or add `src/data/__tests__/catalog.test.ts` to `part-03.md` `Prior-Part Files Touched` so Part 03 can update/remove that test cleanly).

## Post-Fix Re-Run Prep Needed for `part-03`
- Part 03's in-scope implementation files remain intact on branch `feat/cabinet-configurator` (`src/App.tsx`, `src/index.css`, `src/components/*`, `src/utils/*`, `src/__tests__/app.test.tsx`).
- After the upstream fix is applied (or `part-03.md` Scope is amended to include `src/data/__tests__/catalog.test.ts`), reset `part-03/status.json` to `"pending"` (or re-verify the existing implementation in a fresh Part 03 window) and re-run `npm run typecheck && npm run lint && npm test && npm run build`.
