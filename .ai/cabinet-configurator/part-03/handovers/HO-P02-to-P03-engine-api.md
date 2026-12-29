# Handover HO-P02-to-P03-engine-api: Core Geometry, CNC, Validator & BOM Engine API

## 1. Public Entrypoints & Module Layout (`src/engine/`)

All calculation modules in `src/engine/` are pure TypeScript with zero React or DOM dependencies and can be imported directly from `src/engine` (`src/engine/index.ts`).

### Primary Entrypoints
- `calculateCabinet(cabinet: CabinetConfig, catalog?: EngineCatalogContext, projectDefaultProfileId?: string): CabinetCalculationResult`
  - Resolves `carcassMaterial`, `backMaterial`, and `hardwareProfile` (defaulting to `src/data/materials.json`, `src/data/hardware.json`, and `DEFAULT_HARDWARE_PROFILES` when `catalog` is omitted).
  - Computes 3D-positioned `CalculatedPanel[]`, back groove/rabbet & joinery `CncOperation[]`, `MatingHolePair3D[]`, Czech `ValidationResult`, and single-cabinet `ProjectBomSummary` (scaled by `cabinet.quantity`).
- `calculateProject(project: Project, catalog?: EngineCatalogContext): ProjectCalculationResult`
  - Computes all `CabinetCalculationResult[]`, merges identical panels into `cutList: MergedCutListItem[]`, aggregates `allPanels`, `allCncOperations`, combined `ValidationResult`, and multi-cabinet `bom: ProjectBomSummary` (`m²`, `bm`, hardware SKUs, and excl./incl. `21%` VAT totals).
- `validateCabinet(input: ValidateCabinetInput): ValidationResult`
  - Validates `panels` and `cncOperations` independently or via `calculateCabinet`.
- Catalog & coordinate helpers:
  - `getDefaultMaterialsCatalog(): MaterialItem[]`
  - `getDefaultHardwareCatalog(): HardwareItem[]`
  - `resolveMaterialById(materialId: number, materials?: MaterialItem[]): MaterialItem`
  - `resolveHardwareProfile(cabinet: CabinetConfig, profiles?: HardwareProfile[], projectDefaultProfileId?: string): HardwareProfile`
  - `horniToSpodni(xHorni: number, yHorni: number, widthMm: number): { X: number; Y: number }`
  - `spodniToHorni(xSpodni: number, ySpodni: number, widthMm: number): { X: number; Y: number }`
  - `faceCoordsToHorni(face: CncFace, X: number, Y: number, widthMm: number): { xHorni: number; yHorni: number }`
  - `horniCoordsToFace(face: CncFace, xHorni: number, yHorni: number, widthMm: number): { X: number; Y: number }`
  - `getGrooveLocalBounds3D(panel, op): Box3D`
  - `operationToWorld3D(panel, op): WorldOperationGeometry`

---

## 2. Domain Type Refinements (`src/types/cabinet.ts`)

- `BottomMode = 'vložené' | 'naložené'` (`CabinetConfig.bottomMode?: BottomMode`, defaults to `'vložené'`).
- `JointVisibility = 'Skrytá' | 'Viditelná'` (`Skrytá` = Dowel + Confirmat `M0100070`; `Viditelná` = Dowel + Excentr `M0901956` + `M0900133`).
- `CarcassJointId = 'dno-levy' | 'dno-pravy' | 'puda-levy' | 'puda-pravy' | 'trnoz-predni-levy' | 'trnoz-predni-pravy' | 'trnoz-zadni-levy' | 'trnoz-zadni-pravy'`.
- `EdgeBandingThicknessMm = 0 | 0.4 | 0.45 | 1 | 2`.
- `PanelCncEdges = { hrana1Mm, hrana2Mm, hrana3Mm, hrana4Mm }` (all `EdgeBandingThicknessMm`).
- `CabinetConfig.panelEdgeOverrides?: Partial<Record<string, Partial<PanelCncEdges & EdgeBandingSpec>>>` (keyed by panel key such as `'bok-levy'`, `'dno'`, `'trnoz-predni'` or role `'trnoz'`, `'sokl'`).
- `JoineryConfig` optional overrides:
  - `edgeOffsetMm?: number` (default `50`)
  - `middleJointThresholdMm?: number` (default `500`, auto-adds middle joint pair when `cabinet.depthMm > 500`)
  - `fastenerDowelSpacingMm?: number` (default `32`)
  - `visibility?: JointVisibility` (default `'Viditelná'` for `'excentr-kolik'`, `'Skrytá'` for `'konfirmat'`)
  - `jointVisibilityOverrides?: Partial<Record<CarcassJointId, JointVisibility>>`
  - `camHousingFaceMode?: 'auto' | 'horni' | 'spodni'` (`'auto'` places ø15 Excentr housings on `Spodní` for raised inset `Dno` and `Horní` elsewhere).

---

## 3. Panel, Grain, Edge & CNC Operation Conventions (for 2D Front/Side Preview & Panel SVG Viewer)

### `CalculatedPanel` Shape
- `id`: `'<cabinetId>:<panelKey>'` (e.g. `'cab-1:bok-levy'`, `'cab-1:dno'`, `'cab-1:puda'`, `'cab-1:trnoz-predni'`, `'cab-1:trnoz-zadni'`, `'cab-1:zada'`, `'cab-1:sokl'`, `'cab-1:sokl-predni'`, `'cab-1:sokl-zadni'`)
- `name`: Czech display name (`'Bok levý'`, `'Bok pravý'`, `'Dno'`, `'Půda'`, `'Trnož přední'`, `'Trnož zadní'`, `'Záda'`, `'Soklová lišta'`, `'Sokl přední'`, `'Sokl zadní'`)
- `lengthMm`: Finished `Délka (X)` including ABS edges, **parallel to wood grain** (`<= materialMaxX`)
- `widthMm`: Finished `Šířka (Y)` including ABS edges, **perpendicular to wood grain** (`<= materialMaxY`)
- `thicknessMm`: Exact decimal material thickness (e.g. `18.6`, `18`, `16`, `12`, `3`)
- `cutLengthMm` / `cutWidthMm`: Raw saw dimensions (`lengthMm - hrana4Mm - hrana2Mm`, `widthMm - hrana1Mm - hrana3Mm`)
- `grainOrientation`: `'svisle' | 'vodorovne' | 'libovolne'`, `isRotated90: boolean`
- `edges: PanelCncEdges`:
  - `hrana1Mm`: **`Hrana 1`** — bottom edge (`Y = 0`, span = `lengthMm`) when viewing `Horní plocha`
  - `hrana2Mm`: **`Hrana 2`** — right edge (`X = lengthMm`, span = `widthMm`) when viewing `Horní plocha`
  - `hrana3Mm`: **`Hrana 3`** — top edge (`Y = widthMm`, span = `lengthMm`) when viewing `Horní plocha`
  - `hrana4Mm`: **`Hrana 4`** — left edge (`X = 0`, span = `widthMm`) when viewing `Horní plocha`
- `bounds3D: Box3D` (`{ minX, maxX, minY, maxY, minZ, maxZ }`) in cabinet 3D world space:
  - World `X ∈ [0, widthMm]` (left to right)
  - World `Y ∈ [0, heightMm]` (floor `0` to cabinet top `heightMm`; `plinthHeightMm` is `[0, hPlinth]`)
  - World `Z ∈ [0, depthMm]` (cabinet rear `0` to front carcass plane `depthMm`)
  - Can be projected directly to 2D Front View (`worldX` vs `worldY`) and 2D Side View (`worldZ` vs `worldY`)!
- `frame3D: PanelFrame3D` (`{ origin, axisX, axisY, axisZ }`):
  - Right-handed orthonormal basis where `+axisZ` points from `Spodní` (`z = 0`) to `Horní` (`z = thicknessMm`, always facing cabinet interior).

### `CncOperation` 9-Column Table Schema (`CNC_TABLE_HEADERS`)
Exact columns: `Plocha | Typ | Ø | X | Y | Z | Šířka | d / hl | Hrana`

| Operation Family | `Plocha` | `Typ` | `Ø` | `X`, `Y` | `Z` | `Šířka` | `'d / hl'` | `Hrana` |
|---|---|---|---|---|---|---|---|---|
| Face through-hole | `'Horní' \| 'Spodní'` | `'Průchozí'` | diameter (e.g. `7`) | center on `Plocha` | `null` | `null` | `null` | `null` |
| Face blind hole | `'Horní' \| 'Spodní'` | `'Neprůchozí'` | diameter (`8`, `15`, `5`) | center on `Plocha` | `null` | `null` | depth (`12`, `13.8`, `11`) | `null` |
| Edge predrill / pocket | `'Horní'` | `'Jen vrtání'` | diameter (`8`, `5`) | entry in `Horní` coords | `0..thicknessMm` (`t/2`) | `null` | depth (`29` default dowel pocket, `32`, `35`) | `'Hrana 1'..'Hrana 4'` |
| Factory-inserted dowel | `'Horní'` | `'Kolík 8x35'` | `8` | entry in `Horní` coords | `0..thicknessMm` (`t/2`) | `null` | `null` | `'Hrana 1'..'Hrana 4'` |
| Groove / rear-edge rabbet | `'Horní' \| 'Spodní'` | `'Řezání drážky'` | `null` | start & **centerline** on `Plocha` | milling depth into face | cutter width (`4`, `12`, etc.) | groove length `d` | `'X+' \| 'X-' \| 'Y+' \| 'Y-'` |

- **SVG Viewer Coordinate Note:**
  - `Horní plocha` origin `[0, 0]` is **bottom-left** (`+X` right, `+Y` up; for top-left SVG viewports, `svgY = widthMm - Y`).
  - `Spodní plocha` origin `[0, 0]` is **top-left** (`+X` right, `+Y` down; `x_spodni = x_horni`, `y_spodni = widthMm - y_horni`, so `svgY = Y` directly when rendering `Spodní`, or use `faceCoordsToHorni(op.Plocha, op.X, op.Y, panel.widthMm)` to overlay `Spodní` dashed holes onto `Horní` view!).
  - Use `getGrooveLocalBounds3D(panel, op)` to obtain exact `[minX, maxX] × [minY, maxY] × [minZ, maxZ]` in `Horní` coordinates for any groove or rear-edge rabbet.

---

## 4. Validator Codes (`ValidationIssueCode`)

`ValidationResult` contains `{ valid: boolean, issues: ValidationIssue[], errors: ValidationIssue[], warnings: ValidationIssue[] }` with Czech `message` strings:
- Errors (`severity: 'error'`):
  - `PANEL_INVALID_DIMENSIONS` — Non-positive length, width, or thickness.
  - `PANEL_EXCEEDS_MAX_DIMENSIONS` — `lengthMm > materialMaxX` or `widthMm > materialMaxY`.
  - `HOLE_OUT_OF_BOUNDS` — Face or edge hole cylinder extends outside panel edges or thickness.
  - `GROOVE_OUT_OF_BOUNDS` — Groove/rabbet rectangle extends outside `[0..lengthMm] × [0..widthMm]`.
  - `BLIND_HOLE_TOO_DEEP` — `Neprůchozí` depth `> thicknessMm - 2`.
  - `GROOVE_TOO_DEEP` — Groove `Z` depth `<= 0` or `> thicknessMm - 2`.
  - `OVERLAPPING_HOLES` — Same-face overlap, through-hole overlap, opposing-face blind holes with `depthA + depthB > thicknessMm`, or unmated edge-vs-face / edge-vs-edge 3D cylinder intersection (mated Excentr bolt + ø15 housing pairs sharing `jointPairId` are exempted).
  - `GROOVE_HOLE_COLLISION` — Face or edge hole intersects a back groove or rear-edge rabbet 3D volume.
- Warnings (`severity: 'warning'`):
  - `NARROW_ABS_PANEL` — Panel has at least one non-zero ABS edge and `min(lengthMm, widthMm) < 70`.
  - `BACK_THICKER_THAN_GROOVE` — Back material `thicknessMm` exceeds configured `grooveWidthMm` or `rabbetWidthMm`.

---

## 5. Multi-Cabinet BOM, Cut List & `21%` VAT Summary Shape (`ProjectBomSummary`)

- `cutList: MergedCutListItem[]`: Groups identical panels across cabinets and `cabinet.quantity` by material, thickness, finished dimensions, grain orientation, `Hrana 1..4` ABS thicknesses, and sorted CNC operation signature.
- `bom.materials: MaterialBomLine[]`: `materialId`, `name`, `category`, `thicknessMm`, `unit`, `panelCount`, `netAreaM2`, `estimatedGrossAreaM2` (`1.15` waste factor), `sheetAreaM2`, `estimatedSheetsCount`, `unitPriceExclVat`, `totalPriceExclVat`, `totalPriceInclVat`, Czech `description`.
- `bom.edges: EdgeBandingBomLine[]`: Grouped by `(materialId, boardThicknessMm, edgeThicknessMm)` with `edgedSidesCount`, `netLengthBm`, `estimatedLengthBm` (`+40 mm` trim per edged side), Czech `description`.
- `bom.hardware: HardwareBomLine[]`: Aggregated quantities and prices for `M0901956`, `M0900133`, `M0100070`, `M1200015` (only when `dowelMode === 'kolik-separate'`), `M0901147`/`M0901757`/`M0901148`, and `M0901149`/`M0901150` (when `baseMode === 'nozky'`).
- `bom.totals: BomTotals`: `vatRate` (`0.21`), `totalNetAreaM2`, `totalEstimatedGrossAreaM2`, `totalNetEdgeLengthBm`, `totalEstimatedEdgeLengthBm`, `materialsExclVat`, `materialsInclVat`, `hardwareExclVat`, `hardwareInclVat`, `totalExclVat`, `totalInclVat`.

---

## 6. Verified Fast Gate

- Command: `npm run typecheck && npm run lint && npm test`
- Result: `4` test files passed, `23/23` Vitest assertions passed (`catalog.test.ts`: 7, `carcass.test.ts`: 5, `cnc-alignment.test.ts`: 5, `validator.test.ts`: 6), `0` TypeScript or ESLint errors.
