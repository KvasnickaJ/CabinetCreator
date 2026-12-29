import type {
  BackConstructionParams,
  DrawerSystemKind,
  HardwareItem,
  HardwareProfile,
  JoineryConfig,
  PlinthConfig,
  StrongBoxSideHeightMm,
} from '../types/cabinet';

export const DEFAULT_DOWEL_EDGE_DEPTH_MM = 29;
export const DEFAULT_FACE_DOWEL_DEPTH_MM = 12;
export const DEFAULT_JOINT_EDGE_OFFSET_MM = 50;
export const DEFAULT_MIDDLE_JOINT_THRESHOLD_MM = 500;
export const DEFAULT_HINGE_CUP_DIAMETER_MM = 35;
export const DEFAULT_HINGE_CUP_DEPTH_MM = 12.5;
export const DEFAULT_HINGE_CUP_EDGE_DISTANCE_MM = 21.5;
export const DEFAULT_HINGE_PLATE_SETBACK_MM = 37;
export const DEFAULT_HINGE_PLATE_HOLE_DIAMETER_MM = 5;
export const DEFAULT_HINGE_PLATE_HOLE_DEPTH_MM = 11;
export const DEFAULT_HINGE_EDGE_OFFSET_MM = 100;
export const DEFAULT_DRAWER_MATERIAL_ID = 32; // DTDL 16 Egger W960 SM Bílá
export const DEFAULT_DRAWER_SYSTEM: DrawerSystemKind = 'strongbox';

export const DEFAULT_STRONGBOX_BACK_HEIGHTS_MM: Record<StrongBoxSideHeightMm, number> = {
  86: 68,
  140: 122,
  204: 186,
};

export const DEFAULT_HARDWARE_CODES = {
  camBolt: 'M0901956',
  camNut: 'M0900133',
  dowel: 'M1200015',
  confirmat: 'M0100070',
  plinthLegs: ['M0901147', 'M0901757', 'M0901148'] as const,
  plinthClips: ['M0901149', 'M0901150'] as const,
  shelfPin: 'M0100121',
  shelfPinLocking: 'M0100203',
  hingeOverlay: 'M0900296',
  hingeHalfOverlay: 'M0900136',
  hingeInset: 'M0900275',
  hingeEntry: 'M0900565',
  hingePlateH0: 'M0900297',
  hingePlateH2: 'M0900272',
  hingeCupCap: 'M0900298',
  hingeArmCap: 'M0900299',
} as const;

export const PLINTH_LEG_HEIGHT_BY_CODE: Record<'M0901147' | 'M0901757' | 'M0901148', number> = {
  M0901147: 100,
  M0901757: 120,
  M0901148: 150,
};

export const PLINTH_CLIP_LABELS: Record<'M0901149' | 'M0901150', string> = {
  M0901149: 'Příchytka soklu šroubovací (M0901149)',
  M0901150: 'Příchytka soklu nasouvací (M0901150)',
};

const SHARED_FRONTS_PROFILE_DEFAULTS = {
  hingeOverlayCode: DEFAULT_HARDWARE_CODES.hingeOverlay,
  hingeHalfOverlayCode: DEFAULT_HARDWARE_CODES.hingeHalfOverlay,
  hingeInsetCode: DEFAULT_HARDWARE_CODES.hingeInset,
  hingeEntryCode: DEFAULT_HARDWARE_CODES.hingeEntry,
  hingePlateH0Code: DEFAULT_HARDWARE_CODES.hingePlateH0,
  hingePlateH2Code: DEFAULT_HARDWARE_CODES.hingePlateH2,
  hingeCupCapCode: DEFAULT_HARDWARE_CODES.hingeCupCap,
  hingeArmCapCode: DEFAULT_HARDWARE_CODES.hingeArmCap,
  includeHingeCaps: false,
  hingeCupDiameterMm: DEFAULT_HINGE_CUP_DIAMETER_MM,
  hingeCupDepthMm: DEFAULT_HINGE_CUP_DEPTH_MM,
  hingeCupEdgeDistanceMm: DEFAULT_HINGE_CUP_EDGE_DISTANCE_MM,
  hingePlateSetbackMm: DEFAULT_HINGE_PLATE_SETBACK_MM,
  hingePlateHoleDiameterMm: DEFAULT_HINGE_PLATE_HOLE_DIAMETER_MM,
  hingePlateHoleDepthMm: DEFAULT_HINGE_PLATE_HOLE_DEPTH_MM,
  hingeEdgeOffsetMm: DEFAULT_HINGE_EDGE_OFFSET_MM,
  defaultDrawerSystem: DEFAULT_DRAWER_SYSTEM,
  defaultDrawerMaterialId: DEFAULT_DRAWER_MATERIAL_ID,
  strongBoxBackHeightsMm: { ...DEFAULT_STRONGBOX_BACK_HEIGHTS_MM },
} as const;

export const DEFAULT_HARDWARE_PROFILES: HardwareProfile[] = [
  {
    id: 'standard-100-screw',
    name: 'Standard Strong 100 mm (šroubovací příchytka)',
    description:
      'Výchozí profil kování: excentr M0901956 + M0900133, bukový kolík M1200015, konfirmát M0100070 a soklová noha 100 mm (M0901147) se šroubovací příchytkou (M0901149).',
    camBoltCode: DEFAULT_HARDWARE_CODES.camBolt,
    camNutCode: DEFAULT_HARDWARE_CODES.camNut,
    dowelCode: DEFAULT_HARDWARE_CODES.dowel,
    confirmatCode: DEFAULT_HARDWARE_CODES.confirmat,
    defaultLegCode: 'M0901147',
    defaultClipCode: 'M0901149',
    defaultDowelEdgeDepthMm: DEFAULT_DOWEL_EDGE_DEPTH_MM,
    camHoleDiameterMm: 15,
    camHoleDepthMm: 13.8,
    camBoltHoleDiameterMm: 5,
    camBoltEdgeDistanceMm: 24,
    dowelDiameterMm: 8,
    dowelLengthMm: 35,
    confirmatDiameterMm: 7,
    confirmatLengthMm: 50,
    system32PitchMm: 32,
    shelfPinCode: DEFAULT_HARDWARE_CODES.shelfPin,
    shelfPinHoleDiameterMm: 5,
    shelfPinHoleDepthMm: 10,
    sharedDividerPinMode: 'shallow-8mm',
    ...SHARED_FRONTS_PROFILE_DEFAULTS,
  },
  {
    id: 'standard-120-slide',
    name: 'Standard Strong 120 mm (nasouvací příchytka)',
    description:
      'Profil se soklovou nohou 120 mm (M0901757) a nasouvací příchytkou soklu (M0901150).',
    camBoltCode: DEFAULT_HARDWARE_CODES.camBolt,
    camNutCode: DEFAULT_HARDWARE_CODES.camNut,
    dowelCode: DEFAULT_HARDWARE_CODES.dowel,
    confirmatCode: DEFAULT_HARDWARE_CODES.confirmat,
    defaultLegCode: 'M0901757',
    defaultClipCode: 'M0901150',
    defaultDowelEdgeDepthMm: DEFAULT_DOWEL_EDGE_DEPTH_MM,
    camHoleDiameterMm: 15,
    camHoleDepthMm: 13.8,
    camBoltHoleDiameterMm: 5,
    camBoltEdgeDistanceMm: 24,
    dowelDiameterMm: 8,
    dowelLengthMm: 35,
    confirmatDiameterMm: 7,
    confirmatLengthMm: 50,
    system32PitchMm: 32,
    shelfPinCode: DEFAULT_HARDWARE_CODES.shelfPin,
    shelfPinHoleDiameterMm: 5,
    shelfPinHoleDepthMm: 10,
    sharedDividerPinMode: 'shallow-8mm',
    ...SHARED_FRONTS_PROFILE_DEFAULTS,
  },
  {
    id: 'standard-150-screw',
    name: 'Standard Strong 150 mm (šroubovací příchytka)',
    description:
      'Profil se soklovou nohou 150 mm (M0901148) a šroubovací příchytkou soklu (M0901149).',
    camBoltCode: DEFAULT_HARDWARE_CODES.camBolt,
    camNutCode: DEFAULT_HARDWARE_CODES.camNut,
    dowelCode: DEFAULT_HARDWARE_CODES.dowel,
    confirmatCode: DEFAULT_HARDWARE_CODES.confirmat,
    defaultLegCode: 'M0901148',
    defaultClipCode: 'M0901149',
    defaultDowelEdgeDepthMm: DEFAULT_DOWEL_EDGE_DEPTH_MM,
    camHoleDiameterMm: 15,
    camHoleDepthMm: 13.8,
    camBoltHoleDiameterMm: 5,
    camBoltEdgeDistanceMm: 24,
    dowelDiameterMm: 8,
    dowelLengthMm: 35,
    confirmatDiameterMm: 7,
    confirmatLengthMm: 50,
    system32PitchMm: 32,
    shelfPinCode: DEFAULT_HARDWARE_CODES.shelfPin,
    shelfPinHoleDiameterMm: 5,
    shelfPinHoleDepthMm: 10,
    sharedDividerPinMode: 'shallow-8mm',
    ...SHARED_FRONTS_PROFILE_DEFAULTS,
  },
];

export function getHardwareProfileById(profileId: string): HardwareProfile {
  return (
    DEFAULT_HARDWARE_PROFILES.find((profile) => profile.id === profileId) ??
    DEFAULT_HARDWARE_PROFILES[0]
  );
}

export function createCustomHardwareProfile(
  baseProfileId: string,
  overrides: Partial<HardwareProfile>,
): HardwareProfile {
  const base = getHardwareProfileById(baseProfileId);
  return {
    ...base,
    ...overrides,
  };
}

export function createDefaultJoineryConfig(profileId = 'standard-100-screw'): JoineryConfig {
  const profile = getHardwareProfileById(profileId);
  return {
    method: 'excentr-kolik',
    dowelMode: 'kolik-separate',
    dowelEdgeDepthMm: profile.defaultDowelEdgeDepthMm,
    hardwareProfileId: profile.id,
    edgeOffsetMm: DEFAULT_JOINT_EDGE_OFFSET_MM,
    middleJointThresholdMm: DEFAULT_MIDDLE_JOINT_THRESHOLD_MM,
    fastenerDowelSpacingMm: profile.system32PitchMm,
    visibility: 'Viditelná',
    camHousingFaceMode: 'auto',
  };
}

export function createDefaultPlinthConfig(profileId = 'standard-100-screw'): PlinthConfig {
  const profile = getHardwareProfileById(profileId);
  return {
    legHardwareCode: profile.defaultLegCode,
    clipHardwareCode: profile.defaultClipCode,
    heightMm: PLINTH_LEG_HEIGHT_BY_CODE[profile.defaultLegCode],
    frontRecessMm: 50,
    includeFrontPlinthBoard: true,
  };
}

export function createDefaultBackParams(backMaterialId: number): BackConstructionParams {
  return {
    mode: 'vložená',
    materialId: backMaterialId,
    rabbetWidthMm: 10,
    rabbetDepthMm: 4,
    grooveWidthMm: 4,
    grooveDepthMm: 8,
    backInsetMm: 16,
    useEdgeRabbet: false,
  };
}

export interface ResolvedProfileHardware {
  camBolt?: HardwareItem;
  camNut?: HardwareItem;
  dowel?: HardwareItem;
  confirmat?: HardwareItem;
  plinthLeg?: HardwareItem;
  plinthClip?: HardwareItem;
  shelfPin?: HardwareItem;
  hingeOverlay?: HardwareItem;
  hingeHalfOverlay?: HardwareItem;
  hingeInset?: HardwareItem;
  hingeEntry?: HardwareItem;
  hingePlateH0?: HardwareItem;
  hingePlateH2?: HardwareItem;
  hingeCupCap?: HardwareItem;
  hingeArmCap?: HardwareItem;
}

export function resolveProfileHardwareItems(
  profile: HardwareProfile,
  catalog: HardwareItem[],
): ResolvedProfileHardware {
  const byCode = new Map(catalog.map((item) => [item.code, item]));
  return {
    camBolt: byCode.get(profile.camBoltCode),
    camNut: byCode.get(profile.camNutCode),
    dowel: byCode.get(profile.dowelCode),
    confirmat: byCode.get(profile.confirmatCode),
    plinthLeg: byCode.get(profile.defaultLegCode),
    plinthClip: byCode.get(profile.defaultClipCode),
    shelfPin: byCode.get(profile.shelfPinCode),
    hingeOverlay: byCode.get(profile.hingeOverlayCode),
    hingeHalfOverlay: byCode.get(profile.hingeHalfOverlayCode),
    hingeInset: byCode.get(profile.hingeInsetCode),
    hingeEntry: byCode.get(profile.hingeEntryCode),
    hingePlateH0: byCode.get(profile.hingePlateH0Code),
    hingePlateH2: byCode.get(profile.hingePlateH2Code),
    hingeCupCap: byCode.get(profile.hingeCupCapCode),
    hingeArmCap: byCode.get(profile.hingeArmCapCode),
  };
}
