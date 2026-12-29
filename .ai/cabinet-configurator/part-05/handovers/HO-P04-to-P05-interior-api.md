# Handover: Part 04 → Part 05 — Pure Interior Layout Engine API

## Overview
Part 04 implemented the pure TypeScript interior layout engine (`src/engine/interior.ts`) and wired it into `calculateCabinet`, `calculateProject`, `buildProjectBom`, and `validateCabinet`. All engine modules under `src/engine/` have zero React/DOM dependencies.

When `cabinet.interior` is `undefined` or an empty root `LayoutZoneNode`, `calculateCabinet` produces the exact same carcass panels, CNC operations, hardware counts, and BOM totals as Stage 1 while exposing the single root `CalculatedZone`.

---

## 1. TypeScript Schemas (`src/types/cabinet.ts` & `src/engine/interior.ts`)

### `CabinetPartRole`
Extended with `'pricka'` (used for vertical dividers `Příčka` and horizontal structural dividers `Pevná přepážka`; shelves use `'police'`).

### `LayoutNode`, `ZoneShelfItem`, `System32Config`, `InteriorJointOverride`
```ts
export type SharedDividerPinMode = 'shallow-8mm' | 'through' | 'stagger-z';
export type System32RangeMode = 'around-shelf' | 'full-zone';
export type SplitSizingMode = 'ratio' | 'fixed-mm';
export type ShelfPositionMode = 'auto-even' | 'from-bottom-mm' | 'ratio';

export interface System32Config {
  enabled?: boolean;                    // default true when adjustable shelves exist or rangeMode === 'full-zone'
  pitchMm?: number;                     // default 32
  frontOffsetMm?: number;               // default 50 (from zone maxZ / cabinet front)
  rearOffsetMm?: number;                // default 50 (from zone minZ / clear rear boundary)
  holeDiameterMm?: number;              // default 5 (profile.shelfPinHoleDiameterMm)
  holeDepthMm?: number;                 // default 10 (profile.shelfPinHoleDepthMm)
  rangeMode?: System32RangeMode;        // default 'around-shelf'
  aroundShelfCount?: number;            // default 3 (±3 holes around each adjustable shelf)
  sharedDividerPinMode?: SharedDividerPinMode; // default profile.sharedDividerPinMode ('shallow-8mm')
  edgeClearanceMm?: number;             // default 32
}

export interface InteriorJointOverride {
  visibility?: JointVisibility;         // 'Skrytá' | 'Viditelná'
  method?: JoineryMethod;               // 'excentr-kolik' | 'kolik' | 'konfirmat'
  dowelMode?: DowelMode;                // 'kolik-installed' | 'kolik-separate'
  camHousingFace?: 'auto' | CncFace;    // 'auto' | 'Horní' | 'Spodní'
}

export interface ZoneShelfItem {
  id: string;
  kind: 'fixed' | 'adjustable';
  positionMode: ShelfPositionMode;      // 'auto-even' | 'from-bottom-mm' | 'ratio'
  positionMm?: number;                  // from zone minY to shelf underside when 'from-bottom-mm'
  ratio?: number;                       // (0..1) inside zone when 'ratio'
  sideClearanceMm?: number;             // adjustable default 1 mm/side (2 mm total narrower)
  setbackFrontMm?: number;              // adjustable default 2 mm
  shelfPinCode?: string;                // default profile.shelfPinCode ('M0100121'), supports 'M0100203'
  jointOverride?: InteriorJointOverride;
  label?: string;
}

export interface LayoutZoneNode {
  id: string;
  kind: 'zone';
  shelves: ZoneShelfItem[];
  system32?: System32Config;
  label?: string;
}

export interface LayoutSplitVerticalNode {
  id: string;
  kind: 'split-vertical';
  sizingMode: SplitSizingMode;
  sizes: number[];                      // left-to-right weights ('ratio') or clear widths in mm ('fixed-mm'; last child absorbs remainder)
  children: LayoutNode[];
  dividerJointOverrides?: Record<number, InteriorJointOverride>;
  label?: string;
}

export interface LayoutSplitHorizontalNode {
  id: string;
  kind: 'split-horizontal';
  sizingMode: SplitSizingMode;
  sizes: number[];                      // bottom-to-top weights ('ratio') or clear heights in mm ('fixed-mm'; last child absorbs remainder)
  children: LayoutNode[];
  dividerJointOverrides?: Record<number, InteriorJointOverride>;
  label?: string;
}

export type LayoutNode =
  | LayoutZoneNode
  | LayoutSplitVerticalNode
  | LayoutSplitHorizontalNode;
```

### `CabinetConfig` Additions
- `interior?: LayoutNode` — optional recursive 2D interior layout tree.
- `panelKeyGrainOverrides?: Partial<Record<string, PanelGrainOrientation>>` — optional per-panel-key grain override (takes precedence over `panelGrainOverrides[role]`).

### `HardwareProfile` Additions (`src/data/hardwareProfiles.ts`)
All default profiles (`standard-100-screw`, `standard-120-slide`, `standard-150-screw`) include:
- `shelfPinCode: 'M0100121'` (`DEFAULT_HARDWARE_CODES.shelfPin`; locking pin is `DEFAULT_HARDWARE_CODES.shelfPinLocking = 'M0100203'`)
- `shelfPinHoleDiameterMm: 5`
- `shelfPinHoleDepthMm: 10`
- `sharedDividerPinMode: 'shallow-8mm'`
- `resolveProfileHardwareItems` also returns `shelfPin?: HardwareItem`.

### `CalculatedZone` (`src/engine/interior.ts`, re-exported from `src/engine/index.ts`)
```ts
export interface CalculatedZone {
  id: string;
  label?: string;
  bounds3D: Box3D;                      // clear interior 3D box in front of back panel & back groove/rabbet
  clearWidthMm: number;
  clearHeightMm: number;
  clearDepthMm: number;
  parentDividerPanelIds: string[];      // panel IDs of enclosing interior dividers
  leftWallPanelId: string | null;       // e.g. 'cab-1:bok-levy' or 'cab-1:pricka-1'
  rightWallPanelId: string | null;
  bottomWallPanelId: string | null;
  topWallPanelId: string | null;
  shelfPanelIds: string[];
  adjustableShelfCount: number;
  fixedShelfCount: number;
}
```

---

## 2. Immutable Tree Helper Factories (`src/engine/index.ts`)
All helpers return a new `LayoutNode` tree without mutating input state:
- `createEmptyInteriorZone(id = 'zone-root', label?: string): LayoutZoneNode`
- `findLayoutNodeById(root, nodeId): LayoutNode | null`
- `splitZoneNode(root, targetZoneId, direction: 'vertical' | 'horizontal', options?: { count?: number; sizingMode?: SplitSizingMode; sizes?: number[]; splitId?: string }): LayoutNode`
- `removeSplitNode(root, targetSplitId, keepChildIndex = 0): LayoutNode`
- `updateSplitSizes(root, targetSplitId, sizes, sizingMode?): LayoutNode`
- `updateDividerJointOverride(root, targetSplitId, dividerIndex, override): LayoutNode`
- `addShelfToZone(root, targetZoneId, shelf): LayoutNode`
- `updateShelfInZone(root, targetZoneId, shelfId, patch): LayoutNode`
- `removeShelfFromZone(root, targetZoneId, shelfId): LayoutNode`
- `updateZoneSystem32(root, targetZoneId, patch): LayoutNode`

---

## 3. Panel Key Naming Conventions & Per-Panel Overrides
Panel IDs follow `${cabinet.id}:${panelKey}` with sequential 1-based depth-first counters per category:

| Component | `panelKey` | Czech Panel `name` | `role` | Default ABS Edging |
|---|---|---|---|---|
| Vertical divider | `pricka-1`, `pricka-2`, … | `Příčka 1`, `Příčka 2`, … | `'pricka'` | Front `defaultEdgeBanding.frontMm`, other sides `0` |
| Horizontal fixed divider | `pevna-prepazka-1`, … | `Pevná přepážka 1`, … | `'pricka'` | Front `defaultEdgeBanding.frontMm`, other sides `0` |
| Fixed shelf | `pevna-police-1`, … | `Pevná police 1`, … | `'police'` | Front `defaultEdgeBanding.frontMm`, other sides `0` |
| Adjustable shelf | `prestavitelna-police-1`, … | `Přestavitelná police 1`, … | `'police'` | Front `frontMm`, rear `backMm`, sides `topOrLeftMm / bottomOrRightMm` (fallback `0.45 mm`) |

- **Per-panel ABS overrides:** `cabinet.panelEdgeOverrides?.[panelKey]` (falls back to `cabinet.panelEdgeOverrides?.[role]`).
- **Per-panel grain overrides:** `cabinet.panelKeyGrainOverrides?.[panelKey]` (falls back to `cabinet.panelGrainOverrides[role]`).
- **Per-divider / per-shelf joinery overrides:** `splitNode.dividerJointOverrides?.[dividerIndex]` and `shelfItem.jointOverride`.
- **Shared-divider safety:** Opposing fixed shelves or vertical dividers meeting opposite faces of the same divider within `±16 mm` automatically force Excentr (never opposing through-Confirmats) and stagger the right/upper side's Z-stations so `validateCabinet` produces `0` `OVERLAPPING_HOLES` errors.

---

## 4. `CabinetCalculationResult` & BOM Additions (`src/engine/index.ts`, `src/engine/bom.ts`)
- `CabinetCalculationResult` now exposes:
  - `zones: CalculatedZone[]` — computed leaf zones with 3D world bounds and surrounding wall panel IDs (ready for Part 05 3D/2D zone highlighting and Stage 3 doors/drawers).
  - `shelfPinCountsByCode: Record<string, number>` — per-cabinet shelf-pin counts (`4` per adjustable shelf, grouped by SKU code e.g. `M0100121` / `M0100203`).
- `panels`, `cncOperations`, `matingPairs`, `hardwareCounts`, `validation`, and `bom` automatically include all generated interior panels, System 32 pin rows, interior joinery fasteners, and shelf pins (`4 × adjustableShelfCount × cabinet.quantity`).
- `CabinetBomContribution` accepts optional `shelfPinCountsByCode?: Record<string, number>`, automatically wired in both `calculateCabinet` and `calculateProject`.
- `projectSeamJoinery`, `createEmptyJoineryHardwareCounts`, `mergeJoineryHardwareCounts`, and `resolveMatingFaceOnPanel` are exported from `src/engine/joinery.ts` and `src/engine/index.ts`.

---

## 5. Verified Fast Gate Results
- Command: `npm run typecheck && npm run lint && npm test`
- Result: **PASS** (exit code `0`)
  - `tsc --noEmit`: 0 errors
  - `eslint .`: 0 errors / 0 warnings
  - `vitest run`: 6 test files passed, 37/37 tests passed (`src/engine/__tests__/interior.test.ts`: 8/8 passed; all 29 Stage 1 tests unchanged and passing)
