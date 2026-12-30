# UPSTREAM_FIX-P10-panel-and-front-material-isolation

## Trigger / Observation
- **Context:** During the Part 10 Human / Bench Gate visual inspection on `npm run dev` (`http://localhost:5173/`), the user reported:
  > "I found bug, When I want to change material just on one panel it wil change the material everywhere, the same is material korpus vs material of front panels"
- **Automated Gate Status Prior to Pause:** `npm run typecheck && npm run lint && npm test && npm run build` passed (`9` test files, `66` tests passed) for the in-scope Part 10 deliverables (`OrderEntryTab`, `HardwareBomTab`, `WorkshopPrintSheet`, `CncPartViewerSvg` printMode, `storage.ts` `OrderEntryProgress`).

## Exact Contract / Behavior Defects (From Allowed Context)
1. **Carcass vs. Front Material Coupling in `src/App.tsx` (`handleSelectMaterial`):**
   - In `src/App.tsx` (lines 240–249), when `materialPickerTarget === 'carcass'`, `handleSelectMaterial` updates `carcassMaterialId` **and** overwrites `frontMaterialId`:
     ```ts
     frontMaterialId:
       activeCabinet.frontMaterialId === activeCabinet.carcassMaterialId
         ? material.id
         : activeCabinet.frontMaterialId,
     ```
   - Because `createDefaultCabinet` in `src/utils/storage.ts` sets `frontMaterialId: carcassMaterialId` (`33`), changing the carcass material (`Materiál korpusu`) automatically changes `frontMaterialId` (all front panels / doors / drawer fronts) whenever they initially share the same decor.
2. **Missing Per-Panel Material Override Support Across Schema, Engine, and Inspector:**
   - `CabinetConfig` in `src/types/cabinet.ts` (Read-Only in Part 10) only defines cabinet-level material IDs (`carcassMaterialId`, `frontMaterialId`, `backMaterialId`, `drawerMaterialId`) and optional per-zone front material IDs (`ZoneDoorConfig.materialId`, `ZoneDrawersConfig.frontMaterialId`, `ZoneDrawersConfig.drawerMaterialId`). There is no per-panel / per-`panelKey` material override map (e.g., `panelMaterialOverrides?: Partial<Record<string, number>>`).
   - In `src/App.tsx`, `<CarcassConfigForm />` is only wired with 4 cabinet-level material picker callbacks (`onOpenCarcassMaterialPicker`, `onOpenFrontMaterialPicker`, `onOpenBackMaterialPicker`, `onOpenDrawerMaterialPicker`), with no per-panel material target or override handler.
   - `src/engine/` (`index.ts`, `bom.ts`, `cnc.ts`, and internal carcass/interior/fronts/validator modules) is Read-Only in Part 10 and resolves `CalculatedPanel.materialId` from cabinet/zone material settings rather than individual panel overrides.

## Suspected Upstream Scope / Files to Inspect in Mode 1
- `src/types/cabinet.ts` (`CabinetConfig` schema for per-panel material overrides)
- `src/engine/` (carcass, interior, fronts, joinery/validator thickness checks, BOM aggregation, and `mergeCutList` signatures when individual panels override material/thickness)
- `src/utils/storage.ts` (normalization, export/import round-trip, and default cabinet creation)
- `src/App.tsx` (`handleSelectMaterial` decoupling of `carcassMaterialId` vs. `frontMaterialId`, plus per-panel material picker targeting)
- Unlisted UI components wired from `src/App.tsx`: cabinet inspector / selected-panel inspector (`CarcassConfigForm`), zone front editor, and 2D/3D texture/material rendering (`CabinetPreview2D`)

## Required Upstream Fix
1. **Decouple Carcass & Front Materials:** Remove automatic `frontMaterialId` overwriting when `carcassMaterialId` changes in `src/App.tsx` (`handleSelectMaterial`), so changing carcass material never alters front panel materials (optionally provide an explicit user button if syncing all materials is desired).
2. **Add Per-Panel Material Override Support:**
   - Add a per-panel / per-panelKey material override field on `CabinetConfig` (persisted & normalized in `src/utils/storage.ts`).
   - Resolve per-panel material overrides cleanly in `src/engine/` (updating `CalculatedPanel.materialId`, `materialName`, `thicknessMm`, `materialMaxX`, `materialMaxY`, affected joinery/validation/BOM, and `MergedCutListItem.signature`).
   - Wire a per-panel material picker in the selected-panel inspector (`CarcassConfigForm`) and `App.tsx`, and render per-panel materials accurately in 2D/3D previews.
3. **Verify Integration with Part 10:** Ensure Part 10's `MergedCutListItem.signature`-keyed `"Zadáno"` auto-staling, `OrderEntryTab` material grouping, and `WorkshopPrintSheet` automatically reflect per-panel material overrides.

## Post-Fix Re-Run Prep for `part-10`
- Uncommitted Part 10 source edits (`src/App.tsx`, `src/utils/storage.ts`, `src/components/OrderEntryTab.tsx`, `src/components/HardwareBomTab.tsx`, `src/components/CncPartViewerSvg.tsx`, `src/components/WorkshopPrintSheet.tsx`, `src/index.css`, `src/__tests__/app.test.tsx`) are currently present in the working tree on `feat/cabinet-configurator` and pass `npm run typecheck && npm run lint && npm test && npm run build`.
- After Mode 1 Plan Amendment fixes the upstream material coupling and adds per-panel material override support (and resets `part-10` to `pending` / `ready` as appropriate), re-run Part 10's Fast Gate and Human / Bench Gate (confirming per-panel material changes, independent carcass vs. front materials, `"Zadáno"` auto-staling when a single panel's material changes, and `@media print` A4 output).
