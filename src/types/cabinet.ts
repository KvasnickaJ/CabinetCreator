export type MaterialCategory =
  'DTDL' | 'DTDS' | 'HDF' | 'HPL' | 'MDF' | 'MDFL' | 'PD' | 'PT' | 'PV' | 'SPÁROVKA' | 'ZAS';

export type MaterialUnit = 'm2' | 'bm';

export type DefaultGrainDirection = 'po-delce' | 'libovolne';

export interface MaterialItem {
  id: number;
  name: string;
  category: MaterialCategory;
  thicknessMm: number;
  maxX: number;
  maxY: number;
  priceExclVat: number;
  unit: MaterialUnit;
  isFeatured: boolean;
  available: boolean;
  manufacturer: string | null;
  decorCode: string | null;
  defaultGrainDirection: DefaultGrainDirection;
  note?: string;
}

export type HardwareCategory =
  | 'Kolečka'
  | 'Nožky a kluzáky'
  | 'Ostatní'
  | 'Panty'
  | 'Plastové komponenty'
  | 'Spojovací kování a materiál'
  | 'Úchytky a madla'
  | 'Výsuvy'
  | 'Zámky';

export interface HardwareMillingSize {
  length: number;
  width: number;
  depth: number;
}

export interface HardwareSpecs {
  diameterMm?: number;
  lengthMm?: number;
  threadLengthMm?: number;
  threadHoleDiameterMm?: number;
  camOffsetMm?: [number, number];
  boardThicknessMm?: number[];
  mountingSpacingMm?: number;
  heightMm?: number;
  depthMm?: number;
  sideHeightMm?: number;
  railCount?: number;
  openingAngleDeg?: number;
  mountingPlateHeightMm?: number;
  millingSizeMm?: HardwareMillingSize;
  relatedCodes?: string[];
}

export interface HardwareItem {
  id: number;
  code: string;
  name: string;
  category: HardwareCategory;
  priceExclVat: number;
  unit: string;
  stockQty: number;
  description: string;
  specs: HardwareSpecs;
}

/** Selectable per-panel grain orientation in the cabinet configurator. */
export type PanelGrainOrientation = 'svisle' | 'vodorovne' | 'libovolne';

export type BaseMode = 'boky-na-zem' | 'nozky';

export type BottomMode = 'vložené' | 'naložené';

export type TopMode = 'vložená' | 'naložená' | 'trnože';

export type BackMode = 'vložená' | 'naložená' | 'v-drazce';

export type DowelMode = 'kolik-installed' | 'kolik-separate';

export type JoineryMethod = 'excentr-kolik' | 'kolik' | 'konfirmat';

export type JointVisibility = 'Skrytá' | 'Viditelná';

export type CarcassJointId =
  | 'dno-levy'
  | 'dno-pravy'
  | 'puda-levy'
  | 'puda-pravy'
  | 'trnoz-predni-levy'
  | 'trnoz-predni-pravy'
  | 'trnoz-zadni-levy'
  | 'trnoz-zadni-pravy'
  | 'sokl-predni-levy'
  | 'sokl-predni-pravy'
  | 'sokl-zadni-levy'
  | 'sokl-zadni-pravy';

export type CabinetPartRole =
  | 'bok-levy'
  | 'bok-pravy'
  | 'dno'
  | 'puda'
  | 'trnoz'
  | 'zada'
  | 'pricka'
  | 'police'
  | 'dvirka'
  | 'celo-zasuvky'
  | 'dno-zasuvky'
  | 'zada-zasuvky'
  | 'sokl';

export interface BackConstructionParams {
  mode: BackMode;
  materialId: number;
  /** Width of rabbet (polodrážka) or groove (drážka) along panel edge in mm. */
  rabbetWidthMm: number;
  /** Depth of rabbet (polodrážka) into panel face in mm. */
  rabbetDepthMm: number;
  /** Groove width when mode === 'v-drazce' in mm. */
  grooveWidthMm: number;
  /** Groove depth when mode === 'v-drazce' in mm. */
  grooveDepthMm: number;
  /** Distance from cabinet rear edge to back groove/rabbet in mm. */
  backInsetMm: number;
  /** Whether side panels receive an edge rabbet (polodrážka) for inset/grooved back. */
  useEdgeRabbet: boolean;
}

export interface JoineryConfig {
  method: JoineryMethod;
  dowelMode: DowelMode;
  /** Edge boring depth in mm for glue pocket when dowels are ordered separately or installed (default 29 mm). */
  dowelEdgeDepthMm: number;
  /** Optional override for cam + dowel hardware profile ID. */
  hardwareProfileId?: string;
  /** Offset of outer joint anchors from front/rear panel edges in mm (default 50 mm). */
  edgeOffsetMm?: number;
  /** Cabinet depth threshold in mm above which a middle joint pair is automatically added (default 500 mm). */
  middleJointThresholdMm?: number;
  /** Center-to-center spacing in mm between fastener and dowel (default 32 mm). */
  fastenerDowelSpacingMm?: number;
  /** Global joint visibility ('Skrytá' = Dowel + Confirmat; 'Viditelná' = Dowel + Excentr). */
  visibility?: JointVisibility;
  /** Per-joint visibility overrides ('Skrytá' vs 'Viditelná'). */
  jointVisibilityOverrides?: Partial<Record<CarcassJointId, JointVisibility>>;
  /** Face selection for Excentr ø15 housing ('auto' uses Spodní on raised inset Dno and Horní otherwise). */
  camHousingFaceMode?: 'auto' | 'horni' | 'spodni';
}

export type PanelGrainSettings = Partial<Record<CabinetPartRole, PanelGrainOrientation>>;

export type EdgeBandingThicknessMm = 0 | 0.4 | 0.45 | 1 | 2;

export interface PanelCncEdges {
  /** Hrana 1: spodní hrana (Y = 0) při pohledu na Horní plochu */
  hrana1Mm: EdgeBandingThicknessMm;
  /** Hrana 2: pravá hrana (X = Délka) při pohledu na Horní plochu */
  hrana2Mm: EdgeBandingThicknessMm;
  /** Hrana 3: horní hrana (Y = Šířka) při pohledu na Horní plochu */
  hrana3Mm: EdgeBandingThicknessMm;
  /** Hrana 4: levá hrana (X = 0) při pohledu na Horní plochu */
  hrana4Mm: EdgeBandingThicknessMm;
}

export type PanelEdgeOverride = Partial<PanelCncEdges & EdgeBandingSpec>;

export interface EdgeBandingSpec {
  /** Přední hrana (L1 / viditelná) */
  frontMm: EdgeBandingThicknessMm;
  /** Zadní hrana (L2) */
  backMm: EdgeBandingThicknessMm;
  /** Horní / levá hrana (P1) */
  topOrLeftMm: EdgeBandingThicknessMm;
  /** Dolní / pravá hrana (P2) */
  bottomOrRightMm: EdgeBandingThicknessMm;
}

export interface PlinthConfig {
  legHardwareCode: 'M0901147' | 'M0901757' | 'M0901148';
  clipHardwareCode: 'M0901149' | 'M0901150';
  heightMm: number;
  frontRecessMm: number;
  includeFrontPlinthBoard: boolean;
  /** Optional rear plinth rail when baseMode === 'boky-na-zem' and heightMm > 0. */
  includeRearPlinthRail?: boolean;
  /** Optional rear recess for rear plinth rail in mm (default 50 mm). */
  rearRecessMm?: number;
  /** Optional explicit adjustable leg count when baseMode === 'nozky'. */
  legCount?: number;
}

export interface ShelfConfig {
  id: string;
  count: number;
  adjustable: boolean;
  setbackFrontMm: number;
  shelfPinCode: string;
}

export type SharedDividerPinMode = 'shallow-8mm' | 'through' | 'stagger-z';

export type System32RangeMode = 'around-shelf' | 'full-zone';

export type SplitSizingMode = 'ratio' | 'fixed-mm';

export type ShelfPositionMode = 'auto-even' | 'from-bottom-mm' | 'ratio';

export interface System32Config {
  /** Whether System 32 Ø5 mm pin rows are generated for adjustable shelves in this zone (default true). */
  enabled?: boolean;
  /** Vertical center-to-center pitch in mm (default 32 mm). */
  pitchMm?: number;
  /** Front pin column offset from cabinet front edge in mm (default 50 mm). */
  frontOffsetMm?: number;
  /** Rear pin column offset from zone clear rear boundary in mm (default 50 mm). */
  rearOffsetMm?: number;
  /** Shelf pin hole diameter in mm (default 5 mm). */
  holeDiameterMm?: number;
  /** Blind shelf pin hole depth on non-colliding walls in mm (default 10 mm). */
  holeDepthMm?: number;
  /** 'around-shelf' drills ±aroundShelfCount steps around each adjustable shelf; 'full-zone' spans the entire zone height. */
  rangeMode?: System32RangeMode;
  /** Number of 32 mm steps above and below each adjustable shelf when rangeMode === 'around-shelf' (default 3). */
  aroundShelfCount?: number;
  /** Collision prevention strategy when opposing zones share an interior divider (default profile.sharedDividerPinMode). */
  sharedDividerPinMode?: SharedDividerPinMode;
  /** Minimum clearance from zone bottom/top faces to outermost pin holes in mm (default 32 mm). */
  edgeClearanceMm?: number;
}

export interface InteriorJointOverride {
  visibility?: JointVisibility;
  method?: JoineryMethod;
  dowelMode?: DowelMode;
  camHousingFace?: 'auto' | CncFace;
}

export interface ZoneShelfItem {
  id: string;
  kind: 'fixed' | 'adjustable';
  positionMode: ShelfPositionMode;
  /** Height from zone minY to shelf underside in mm when positionMode === 'from-bottom-mm'. */
  positionMm?: number;
  /** Relative vertical ratio in (0, 1) inside the zone when positionMode === 'ratio'. */
  ratio?: number;
  /** Side clearance per side for adjustable shelves in mm (default 1 mm -> 2 mm total narrower). */
  sideClearanceMm?: number;
  /** Front edge setback from cabinet front for adjustable shelves in mm (default 2 mm). */
  setbackFrontMm?: number;
  /** Hardware SKU for adjustable shelf pins (default profile.shelfPinCode = 'M0100121', or 'M0100203'). */
  shelfPinCode?: string;
  /** Optional joinery override for fixed shelves ('Pevná police'). */
  jointOverride?: InteriorJointOverride;
  /** Optional user-facing label. */
  label?: string;
}

export interface LayoutZoneNode {
  id: string;
  kind: 'zone';
  shelves: ZoneShelfItem[];
  system32?: System32Config;
  /** Optional door or drawer front configuration attached to this leaf zone. */
  front?: ZoneFrontConfig;
  label?: string;
}

export interface LayoutSplitVerticalNode {
  id: string;
  kind: 'split-vertical';
  sizingMode: SplitSizingMode;
  /** Child weights ('ratio') or clear widths in mm ('fixed-mm'), left to right. */
  sizes: number[];
  children: LayoutNode[];
  /** Optional joinery override per vertical divider index (0 = divider between child 0 and child 1). */
  dividerJointOverrides?: Record<number, InteriorJointOverride>;
  label?: string;
}

export interface LayoutSplitHorizontalNode {
  id: string;
  kind: 'split-horizontal';
  sizingMode: SplitSizingMode;
  /** Child weights ('ratio') or clear heights in mm ('fixed-mm'), bottom to top. */
  sizes: number[];
  children: LayoutNode[];
  /** Optional joinery override per horizontal divider index (0 = divider between child 0 and child 1). */
  dividerJointOverrides?: Record<number, InteriorJointOverride>;
  label?: string;
}

export type LayoutNode =
  | LayoutZoneNode
  | LayoutSplitVerticalNode
  | LayoutSplitHorizontalNode;

export type DoorMountType = 'naložená' | 'polonaložená' | 'vložená';

export type OuterCarcassFrontMode = 'naložená' | 'vložená';

export interface OuterCarcassFrontFraming {
  top: OuterCarcassFrontMode;
  bottom: OuterCarcassFrontMode;
  left: OuterCarcassFrontMode;
  right: OuterCarcassFrontMode;
}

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
  /** Hardware SKU from hardware.json ('Úchytky a madla', e.g., 'M0901623', 'M0900613', 'M0901413') or null for none. */
  handleCode: string | null;
  /** Orientation of two-hole bar handles (ignored for single-hole knobs). */
  orientation?: HandleOrientation;
  /** Placement preset on the door or drawer front face. */
  position?: HandlePositionPreset;
  /** Horizontal offset from the opening (non-hinged) edge in mm (default 40 mm). */
  edgeOffsetXMm?: number;
  /** Vertical offset from top or bottom edge in mm for corner presets (default 50 mm). */
  edgeOffsetYMm?: number;
}

export interface ZoneDoorConfig {
  kind: 'doors';
  /** 'levá' (hinged left), 'pravá' (hinged right), or 'dvoukřídlá' (double doors hinged on outer sides). */
  openingSide: DoorOpeningSide;
  /** Independent 4-side overlay modes ('naložená' | 'polonaložená' | 'vložená'). */
  overlays: FourSideOverlay;
  /** Reveal gap in mm around perimeter edges and between double-door leaves (default 2 mm). */
  gapMm?: number;
  /** Optional hinge SKU override (e.g. 'M0900565' Entry slide-on). Auto-selected from hinged-side overlay when omitted. */
  hingeCode?: string;
  /** Optional mounting plate SKU override ('M0900297' H0 or 'M0900272' H2). Auto-selected when omitted. */
  mountingPlateCode?: string;
  /** Optional explicit hinge count per door leaf (auto-computed from door height when omitted). */
  hingeCount?: number;
  /** Include hinge cup & arm caps (M0900298 + M0900299) in BOM (defaults to profile.includeHingeCaps). */
  includeHingeCaps?: boolean;
  /** Optional handle configuration. */
  handle?: HandlePlacement;
  /** Optional material override ID for this zone's doors (defaults to cabinet.frontMaterialId). */
  materialId?: number;
}

export type DrawerSystemKind = 'strongbox' | 'strongroll';

export type StrongBoxSideHeightMm = 86 | 140 | 204;

export type StrongRollSideHeightMm = 54 | 86 | 118 | 150;

export type DrawerSideHeightMm = StrongBoxSideHeightMm | StrongRollSideHeightMm;

export interface ZoneDrawerItem {
  id: string;
  /** Proportional weight ('ratio') or fixed outer front height in mm ('fixed-mm'). */
  heightValue: number;
  /** Metal drawer side height H in mm (StrongBox: 86 | 140 | 204; StrongRoll: 54 | 86 | 118 | 150). */
  sideHeightMm: DrawerSideHeightMm;
  /** Optional explicit nominal slide length NL in mm (300–550); defaults to auto-deepest catalog fit. */
  nominalLengthMm?: number;
  /** Optional explicit catalog slide SKU override (e.g. 'M0900021', 'M0900516'). */
  slideCode?: string;
  /** Optional handle override for this individual drawer front. */
  handle?: HandlePlacement;
  /** Optional user-facing label. */
  label?: string;
}

export interface ZoneDrawersConfig {
  kind: 'drawers';
  /** Démos Trade catalog drawer system: 'strongbox' (16 mm DTDL) or 'strongroll' (roller metal side). */
  system: DrawerSystemKind;
  /** Independent 4-side perimeter overlay modes for the outer drawer front stack. */
  overlays: FourSideOverlay;
  /** Reveal gap in mm around perimeter edges and vertically between stacked drawer fronts (default 2 mm). */
  gapMm?: number;
  /** Height distribution mode across drawer fronts ('ratio' default, or 'fixed-mm'). */
  sizingMode?: SplitSizingMode;
  /** Ordered bottom-to-top list of 1..N drawers in this zone. */
  items: ZoneDrawerItem[];
  /** Default handle configuration for drawer fronts in this zone unless overridden per drawer item. */
  handle?: HandlePlacement;
  /** Optional material override ID for outer Čelo zásuvky (defaults to cabinet.frontMaterialId). */
  frontMaterialId?: number;
  /** Optional material override ID for Dno zásuvky & Záda zásuvky (defaults to cabinet.drawerMaterialId or 16 mm DTDL). */
  drawerMaterialId?: number;
}

export type ZoneFrontConfig = ZoneDoorConfig | ZoneDrawersConfig;

export interface DoorConfig {
  enabled: boolean;
  mountType: DoorMountType;
  openingSide: DoorOpeningSide;
  hingeCode: string;
  mountingPlateCode: string;
  handleCode: string | null;
  gapMm: number;
}

export interface DrawerConfig {
  id: string;
  frontHeightMm: number;
  slideCode: string;
  handleCode: string | null;
}

export interface HardwareProfile {
  id: string;
  name: string;
  description: string;
  camBoltCode: string;
  camNutCode: string;
  dowelCode: string;
  confirmatCode: string;
  defaultLegCode: 'M0901147' | 'M0901757' | 'M0901148';
  defaultClipCode: 'M0901149' | 'M0901150';
  defaultDowelEdgeDepthMm: number;
  camHoleDiameterMm: number;
  camHoleDepthMm: number;
  camBoltHoleDiameterMm: number;
  camBoltEdgeDistanceMm: number;
  dowelDiameterMm: number;
  dowelLengthMm: number;
  confirmatDiameterMm: number;
  confirmatLengthMm: number;
  system32PitchMm: number;
  shelfPinCode: string;
  shelfPinHoleDiameterMm: number;
  shelfPinHoleDepthMm: number;
  sharedDividerPinMode: SharedDividerPinMode;
  hingeOverlayCode: string;
  hingeHalfOverlayCode: string;
  hingeInsetCode: string;
  hingeEntryCode: string;
  hingePlateH0Code: string;
  hingePlateH2Code: string;
  hingeCupCapCode: string;
  hingeArmCapCode: string;
  includeHingeCaps: boolean;
  hingeCupDiameterMm: number;
  hingeCupDepthMm: number;
  hingeCupEdgeDistanceMm: number;
  hingePlateSetbackMm: number;
  hingePlateHoleDiameterMm: number;
  hingePlateHoleDepthMm: number;
  hingeEdgeOffsetMm: number;
  defaultDrawerSystem: DrawerSystemKind;
  defaultDrawerMaterialId: number;
  strongBoxBackHeightsMm: Record<StrongBoxSideHeightMm, number>;
}

export interface CabinetConfig {
  id: string;
  name: string;
  quantity: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  carcassMaterialId: number;
  frontMaterialId: number;
  backMaterialId: number;
  /** Optional 16 mm DTDL material ID for Dno zásuvky & Záda zásuvky (defaults to profile.defaultDrawerMaterialId = 32). */
  drawerMaterialId?: number;
  /** Optional per-panel material overrides keyed by panelKey (e.g. 'bok-pravy', 'puda', 'pricka-1', 'dvirka-1-leva'). */
  panelMaterialOverrides?: Partial<Record<string, number>>;
  baseMode: BaseMode;
  bottomMode?: BottomMode;
  /** Independent per-side outer carcass framing ('naložená' recessed vs 'vložená' full-depth). */
  frontFraming?: OuterCarcassFrontFraming;
  plinth: PlinthConfig;
  topMode: TopMode;
  trnozWidthMm: number;
  back: BackConstructionParams;
  joinery: JoineryConfig;
  grainOrientation: PanelGrainOrientation;
  panelGrainOverrides: PanelGrainSettings;
  /** Optional per-panelKey grain overrides (e.g. 'pricka-1', 'pevna-police-1', 'prestavitelna-police-1'). */
  panelKeyGrainOverrides?: Partial<Record<string, PanelGrainOrientation>>;
  defaultEdgeBanding: EdgeBandingSpec;
  panelEdgeOverrides?: Partial<Record<string, PanelEdgeOverride>>;
  shelves: ShelfConfig;
  /** Optional recursive 2D interior split tree (vertical/horizontal dividers, fixed & adjustable shelves, System 32). */
  interior?: LayoutNode;
  doors: DoorConfig;
  drawers: DrawerConfig[];
  hardwareProfileId: string;
}

export interface Project {
  id: string;
  name: string;
  customerNote?: string;
  createdAt: string;
  updatedAt: string;
  defaultHardwareProfileId: string;
  cabinets: CabinetConfig[];
}

export type CncFace = 'Horní' | 'Spodní';

export type CncEdgeName = 'Hrana 1' | 'Hrana 2' | 'Hrana 3' | 'Hrana 4';

export type CncGrooveDirection = 'X+' | 'X-' | 'Y+' | 'Y-';

export type CncHranaValue = CncEdgeName | CncGrooveDirection;

export type CncOperationType =
  | 'Průchozí'
  | 'Neprůchozí'
  | 'Jen vrtání'
  | 'Kolík 8x35'
  | 'Řezání drážky';

export const CNC_TABLE_HEADERS = [
  'Plocha',
  'Typ',
  'Ø',
  'X',
  'Y',
  'Z',
  'Šířka',
  'd / hl',
  'Hrana',
] as const;

export type CncTableHeader = (typeof CNC_TABLE_HEADERS)[number];

/** Exact CNC operation schema aligned with truhlarske-prirezy.cz export columns: Plocha | Typ | Ø | X | Y | Z | Šířka | d / hl | Hrana */
export interface CncOperation {
  id: string;
  partId: string;
  Plocha: CncFace;
  Typ: CncOperationType;
  Ø: number | null;
  X: number;
  Y: number;
  Z: number | null;
  Šířka: number | null;
  'd / hl': number | null;
  Hrana: CncHranaValue | null;
  note?: string;
  /** Optional pairing tag for intentional mated holes (e.g. Excentr edge cross-hole + ø15 cam housing). */
  jointPairId?: string;
}
