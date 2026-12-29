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
  | 'trnoz-zadni-pravy';

export type CabinetPartRole =
  | 'bok-levy'
  | 'bok-pravy'
  | 'dno'
  | 'puda'
  | 'trnoz'
  | 'zada'
  | 'police'
  | 'dvirka'
  | 'celo-zasuvky'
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

export type DoorMountType = 'naložená' | 'polonaložená' | 'vložená';

export type DoorOpeningSide = 'levá' | 'pravá' | 'dvoukřídlá';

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
  baseMode: BaseMode;
  bottomMode?: BottomMode;
  plinth: PlinthConfig;
  topMode: TopMode;
  trnozWidthMm: number;
  back: BackConstructionParams;
  joinery: JoineryConfig;
  grainOrientation: PanelGrainOrientation;
  panelGrainOverrides: PanelGrainSettings;
  defaultEdgeBanding: EdgeBandingSpec;
  panelEdgeOverrides?: Partial<Record<string, PanelEdgeOverride>>;
  shelves: ShelfConfig;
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
