# Handover: Part 06 → Part 07 — Pure Fronts Engine API (`Doors` & `StrongBox`/`StrongRoll` Drawers)

## Overview
Part 06 implemented the pure TypeScript fronts engine (`src/engine/fronts.ts`, zero React/DOM imports) wired into `calculateCabinet`, `calculateProject`, `validateCabinet`, and `buildProjectBom`. Fronts attach per leaf `LayoutZoneNode` via `zone.front?: ZoneFrontConfig`, keeping zero-front cabinets 100% backward compatible.

---

## 1. Exact TypeScript Types (`src/types/cabinet.ts`)

### Part Roles & Config Additions
- `CabinetPartRole`: added `'dno-zasuvky' | 'zada-zasuvky'` (alongside existing `'dvirka'` and `'celo-zasuvky'`).
- `LayoutZoneNode`: added `front?: ZoneFrontConfig`.
- `CabinetConfig`: added `drawerMaterialId?: number` (optional 16 mm DTDL material ID for `Dno zásuvky` & `Záda zásuvky`; defaults to `profile.defaultDrawerMaterialId = 32` — `DTDL 16 Egger W960 SM Bílá`).

### Front Configuration Types
```ts
export type DoorMountType = 'naložená' | 'polonaložená' | 'vložená';
export type DoorOpeningSide = 'levá' | 'pravá' | 'dvoukřídlá';

export interface FourSideOverlay {
  top: DoorMountType;
  bottom: DoorMountType;
  left: DoorMountType;
  right: DoorMountType;
}

export type HandleOrientation = 'svisle' | 'vodorovne';
export type HandlePositionPreset = 'horni-roh' | 'dolni-roh' | 'stred-hrany' | 'stred';

export interface HandlePlacement {
  handleCode: string | null;
  orientation?: HandleOrientation; // default: 'svisle' on doors, 'vodorovne' on drawer fronts
  position?: HandlePositionPreset; // default: 'horni-roh' on doors, 'stred' on drawer fronts
  edgeOffsetXMm?: number;          // default: 40 mm from opening edge
  edgeOffsetYMm?: number;          // default: 50 mm from top/bottom edge
}

export interface ZoneDoorConfig {
  kind: 'doors';
  openingSide: DoorOpeningSide;
  overlays: FourSideOverlay;
  gapMm?: number;                  // default: 2 mm
  hingeCode?: string;              // auto-selected from hinged-side overlay; 'M0900565' Entry includes H0 plate
  mountingPlateCode?: string;      // auto-selected ('M0900297' H0 or 'M0900272' H2)
  hingeCount?: number;             // auto: <=900 -> 2, <=1600 -> 3, <=2000 -> 4, >2000 -> 5
  includeHingeCaps?: boolean;      // M0900298 + M0900299 (defaults to profile.includeHingeCaps = false)
  handle?: HandlePlacement;
  materialId?: number;             // overrides cabinet.frontMaterialId for this zone
}

export type DrawerSystemKind = 'strongbox' | 'strongroll';
export type StrongBoxSideHeightMm = 86 | 140 | 204;
export type StrongRollSideHeightMm = 54 | 86 | 118 | 150;
export type DrawerSideHeightMm = StrongBoxSideHeightMm | StrongRollSideHeightMm;

export interface ZoneDrawerItem {
  id: string;
  heightValue: number;             // ratio weight ('ratio') or fixed outer front height in mm ('fixed-mm')
  sideHeightMm: DrawerSideHeightMm;
  nominalLengthMm?: number;        // optional explicit NL (300–550); defaults to auto-deepest catalog fit
  slideCode?: string;              // optional explicit hardware.json SKU override
  handle?: HandlePlacement;        // overrides parent ZoneDrawersConfig.handle
  label?: string;
}

export interface ZoneDrawersConfig {
  kind: 'drawers';
  system: DrawerSystemKind;
  overlays: FourSideOverlay;       // inset Z applies when overlays.left === 'vložená' && overlays.right === 'vložená'
  gapMm?: number;                  // default: 2 mm (perimeter + vertical gap between stacked fronts)
  sizingMode?: SplitSizingMode;    // 'ratio' (default) | 'fixed-mm'
  items: ZoneDrawerItem[];         // ordered bottom-to-top (matches LayoutSplitHorizontalNode)
  handle?: HandlePlacement;
  frontMaterialId?: number;        // overrides cabinet.frontMaterialId for Čelo zásuvky
  drawerMaterialId?: number;       // overrides cabinet.drawerMaterialId for Dno & Záda zásuvky
}

export type ZoneFrontConfig = ZoneDoorConfig | ZoneDrawersConfig;
```

### `HardwareProfile` Additions (`src/types/cabinet.ts` & `src/data/hardwareProfiles.ts`)
- Hinge / plate / cap SKUs: `hingeOverlayCode` (`'M0900296'`), `hingeHalfOverlayCode` (`'M0900136'`), `hingeInsetCode` (`'M0900275'`), `hingeEntryCode` (`'M0900565'`), `hingePlateH0Code` (`'M0900297'`), `hingePlateH2Code` (`'M0900272'`), `hingeCupCapCode` (`'M0900298'`), `hingeArmCapCode` (`'M0900299'`), `includeHingeCaps` (`false`).
- Hinge CNC dimensions: `hingeCupDiameterMm` (`35`), `hingeCupDepthMm` (`12.5`), `hingeCupEdgeDistanceMm` (`21.5`), `hingePlateSetbackMm` (`37`), `hingePlateHoleDiameterMm` (`5`), `hingePlateHoleDepthMm` (`11`), `hingeEdgeOffsetMm` (`100`).
- Drawer defaults: `defaultDrawerSystem` (`'strongbox'`), `defaultDrawerMaterialId` (`32`), `strongBoxBackHeightsMm` (`{ 86: 68, 140: 122, 204: 186 }`).

---

## 2. Exported Helper Functions (`src/engine/fronts.ts` & `src/engine/index.ts`)

### Immutable Zone-Front Tree Mutators (for React UI state updates)
- `createDefaultFourSideOverlay(mode?: DoorMountType): FourSideOverlay`
- `createDefaultZoneDoorConfig(overrides?: Partial<ZoneDoorConfig>): ZoneDoorConfig`
- `createDefaultZoneDrawersConfig(overrides?: Partial<ZoneDrawersConfig>): ZoneDrawersConfig`
- `setZoneFront(root: LayoutNode, targetZoneId: string, front: ZoneFrontConfig | undefined): LayoutNode`
- `updateZoneDoorConfig(root: LayoutNode, targetZoneId: string, patch: Partial<ZoneDoorConfig>): LayoutNode`
- `updateZoneDrawersConfig(root: LayoutNode, targetZoneId: string, patch: Partial<ZoneDrawersConfig>): LayoutNode`
- `addDrawerToZone(root: LayoutNode, targetZoneId: string, item?: Partial<ZoneDrawerItem>): LayoutNode`
- `updateDrawerInZone(root: LayoutNode, targetZoneId: string, drawerId: string, patch: Partial<ZoneDrawerItem>): LayoutNode`
- `removeDrawerFromZone(root: LayoutNode, targetZoneId: string, drawerId: string): LayoutNode`

### Catalog Query & Sizing Helpers
- `listDrawerSlideOptions(system: DrawerSystemKind, hardwareCatalog: HardwareItem[]): DrawerSlideOption[]`
- `getAvailableDrawerSideHeights(system: DrawerSystemKind, hardwareCatalog: HardwareItem[]): number[]`
  - StrongBox catalog heights: `[86, 140, 204]`
  - StrongRoll catalog heights: `[54, 86, 118, 150]`
- `getAvailableDrawerLengths(system: DrawerSystemKind, sideHeightMm: number, hardwareCatalog: HardwareItem[]): number[]`
- `selectBestDrawerSlide({ system, sideHeightMm, availableDepthMm, nominalLengthMm?, slideCode?, hardwareCatalog }): DrawerSlideOption | null`
- `listHandleOptions(hardwareCatalog: HardwareItem[]): HardwareItem[]`
- `listHingeOptions(hardwareCatalog: HardwareItem[]): HardwareItem[]`
- `computeHingeCountForHeight(doorHeightMm: number): number`
- `computeEdgeOverlayExtensionMm(mode: DoorMountType, adjacentWallThicknessMm: number, gapMm: number): number`

---

## 3. Panel Key Naming & Edge/Grain Conventions
All panel IDs follow `${cabinet.id}:${panelKey}` and honor `cabinet.panelKeyGrainOverrides[panelKey]` and `cabinet.panelEdgeOverrides[panelKey]` (falling back to `role`):
- **Single door** (zone counter `k = 1, 2, ...`):
  - `panelKey`: `dvirka-${k}` (`name`: `'Dvířka'` when 1 door zone, `'Dvířka 1'`, `'Dvířka 2'` when >1)
  - Role: `'dvirka'`; default ABS: `2 mm` all 4 sides; `Horní` faces interior (`-Z`) for single-face `Ø 35 × 12.5 mm` cups.
- **Double door (`dvoukřídlá`)**:
  - `panelKey`: `dvirka-${k}-leva` / `dvirka-${k}-prava` (`name`: `'Dvířka levá'` / `'Dvířka pravá'`, numbered when >1 door zone)
- **Drawers** (global drawer counter `n = 1, 2, ...` across cabinet):
  - Outer front: `panelKey = celo-zasuvky-${n}`, role `'celo-zasuvky'`, `name = 'Čelo zásuvky'` (or `'Čelo zásuvky 1'`, ... when >1), default `2 mm` ABS all 4 sides, `Horní` faces interior (`-Z`).
  - Bottom: `panelKey = dno-zasuvky-${n}`, role `'dno-zasuvky'`, `name = 'Dno zásuvky'` (or numbered), `lengthMm = NL - 7` (StrongBox) / `NL - 2` (StrongRoll), `widthMm = LW - 75` / `LW - 31`, default `0 mm` ABS.
  - Back: `panelKey = zada-zasuvky-${n}`, role `'zada-zasuvky'`, `name = 'Záda zásuvky'` (or numbered), `lengthMm = LW - 89` / `LW - 31`, `widthMm = 68 | 122 | 186` (StrongBox) / `H - 15` (StrongRoll), default `0.45 mm` ABS on exposed top edge (`Hrana 3`).

---

## 4. `CabinetCalculationResult` Additions (`src/engine/index.ts`)
- `frontMaterial: MaterialItem`
- `drawerMaterial: MaterialItem`
- `frontHardwareCountsByCode: Record<string, number>` (aggregated into `bom.hardware` in both `calculateCabinet` and `calculateProject`)
- `frontVisuals: FrontVisualsSummary`:
  - `hinges: FrontHingeVisual[]` (`id`, `zoneId`, `doorPanelId`, `wallPanelId`, `hingeCode`, `mountingPlateCode`, `mountType`, `side`, `cupCenterWorld`, `plateCenterWorld`, `cupDiameterMm`, `cupOperationId`, `plateOperationIds`)
  - `handles: FrontHandleVisual[]` (`id`, `zoneId`, `panelId`, `handleCode`, `handleName`, `orientation`, `centerWorld`, `holePointsWorld`, `mountingSpacingMm`)
  - `drawerSlides: FrontDrawerSlideVisual[]` (`id`, `zoneId`, `drawerIndex`, `system`, `slideCode`, `slideName`, `nominalLengthMm`, `sideHeightMm`, `leftRailWorld`, `rightRailWorld`)

---

## 5. Validator Codes (`src/engine/validator.ts`)
- `HINGE_SHELF_COLLISION` (`warning`): door hinge mounting plate vertical band (`hingeY ± 24 mm`) intersects a shelf in the same zone.
- `DRAWER_SLIDE_NO_FIT` (`error`): no catalog slide SKU fits `(system, sideHeightMm)` within `availableDepthMm` (`NL + 10 mm <= availableDepthMm`, accounting for `frontThickness + 2 mm` on inset drawers).
- `DRAWER_HEIGHT_TOO_TALL` (`error`): `sideHeightMm + 20 mm` exceeds the drawer's internal vertical slot clearance.
- `DRAWER_BOARD_NOT_16MM` (`warning`): `strongbox` drawer system configured with `drawerMaterial.thicknessMm !== 16`.

---

## 6. Verified Fast Gate Output
Command: `npm run typecheck && npm run lint && npm test`
- `tsc --noEmit`: passed (0 errors)
- `eslint .`: passed (0 errors, 0 warnings)
- `vitest run`: **7 passed (7)** test files, **46 passed (46)** tests (including all 6 new test suites in `src/engine/__tests__/fronts.test.ts` and all 40 existing Stage 1–2 tests).
