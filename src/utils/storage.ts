import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
  DEFAULT_HARDWARE_PROFILES,
  getHardwareProfileById,
} from '../data/hardwareProfiles';
import { getDefaultMaterialsCatalog } from '../engine';
import type {
  CabinetConfig,
  HardwareProfile,
  MaterialItem,
  Project,
} from '../types/cabinet';

export const WORKSPACE_STORAGE_KEY = 'cabinet-configurator:workspace:v2';
export const DEFAULT_CARCASS_MATERIAL_ID = 33; // DTDL 18 Egger W960 SM Bílá
export const DEFAULT_BACK_MATERIAL_ID = 463; // HDF 3 Kronospan LAK 101 PE Bílá

export interface WorkspaceState {
  project: Project;
  hardwareProfiles: HardwareProfile[];
  selectedCabinetId: string;
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function resolveDefaultMaterialId(
  preferredId: number,
  fallbackPredicate: (item: MaterialItem) => boolean,
  materials: MaterialItem[],
): number {
  const exact = materials.find((item) => item.id === preferredId);
  if (exact) return exact.id;
  const fallback = materials.find(fallbackPredicate) ?? materials[0];
  return fallback ? fallback.id : preferredId;
}

export function mergeHardwareProfiles(customProfiles?: HardwareProfile[]): HardwareProfile[] {
  const byId = new Map<string, HardwareProfile>();
  for (const preset of DEFAULT_HARDWARE_PROFILES) {
    byId.set(preset.id, { ...preset });
  }
  if (customProfiles) {
    for (const profile of customProfiles) {
      if (profile && typeof profile.id === 'string' && profile.id.trim().length > 0) {
        const base = getHardwareProfileById(profile.id);
        byId.set(profile.id, { ...base, ...profile });
      }
    }
  }
  return Array.from(byId.values());
}

export function createDefaultCabinet(
  index = 1,
  profileId = DEFAULT_HARDWARE_PROFILES[0].id,
  materials: MaterialItem[] = getDefaultMaterialsCatalog(),
): CabinetConfig {
  const carcassMaterialId = resolveDefaultMaterialId(
    DEFAULT_CARCASS_MATERIAL_ID,
    (m) => m.available && m.category === 'DTDL' && m.thicknessMm === 18,
    materials,
  );
  const backMaterialId = resolveDefaultMaterialId(
    DEFAULT_BACK_MATERIAL_ID,
    (m) => m.available && m.thicknessMm <= 4,
    materials,
  );
  const profile = getHardwareProfileById(profileId);
  const joinery = createDefaultJoineryConfig(profile.id);
  const backMaterial = materials.find((m) => m.id === backMaterialId);
  const back = createDefaultBackParams(backMaterialId);
  back.mode = 'v-drazce';
  back.grooveWidthMm = backMaterial ? backMaterial.thicknessMm : 3;
  back.grooveDepthMm = 12;

  return {
    id: generateId('cab'),
    name: `Spodní skříňka ${index}`,
    quantity: 1,
    widthMm: 600,
    heightMm: 820,
    depthMm: 560,
    carcassMaterialId,
    frontMaterialId: carcassMaterialId,
    backMaterialId,
    baseMode: 'nozky',
    bottomMode: 'vložené',
    plinth: createDefaultPlinthConfig(profile.id),
    topMode: 'vložená',
    trnozWidthMm: 100,
    back,
    joinery,
    grainOrientation: 'svisle',
    panelGrainOverrides: {},
    defaultEdgeBanding: {
      frontMm: 2,
      backMm: 0.45,
      topOrLeftMm: 2,
      bottomOrRightMm: 2,
    },
    panelEdgeOverrides: {},
    shelves: {
      id: 'shelf-1',
      count: 0,
      adjustable: true,
      setbackFrontMm: 20,
      shelfPinCode: 'M0100121',
    },
    doors: {
      enabled: false,
      mountType: 'naložená',
      openingSide: 'levá',
      hingeCode: 'M0900296',
      mountingPlateCode: 'M0900297',
      handleCode: null,
      gapMm: 2,
    },
    drawers: [],
    hardwareProfileId: profile.id,
  };
}

export function createDefaultProject(): Project {
  const now = new Date().toISOString();
  const profileId = DEFAULT_HARDWARE_PROFILES[0].id;
  const firstCabinet = createDefaultCabinet(1, profileId);

  return {
    id: generateId('proj'),
    name: 'Kuchyňská sestava 1',
    customerNote: '',
    createdAt: now,
    updatedAt: now,
    defaultHardwareProfileId: profileId,
    cabinets: [firstCabinet],
  };
}

export function createDefaultWorkspaceState(): WorkspaceState {
  const project = createDefaultProject();
  return {
    project,
    hardwareProfiles: mergeHardwareProfiles(),
    selectedCabinetId: project.cabinets[0].id,
  };
}

export function duplicateCabinet(cabinet: CabinetConfig): CabinetConfig {
  return {
    ...cabinet,
    id: generateId('cab'),
    name: `${cabinet.name} (kopie)`,
    plinth: { ...cabinet.plinth },
    back: { ...cabinet.back },
    joinery: {
      ...cabinet.joinery,
      jointVisibilityOverrides: cabinet.joinery.jointVisibilityOverrides
        ? { ...cabinet.joinery.jointVisibilityOverrides }
        : undefined,
    },
    panelGrainOverrides: { ...cabinet.panelGrainOverrides },
    defaultEdgeBanding: { ...cabinet.defaultEdgeBanding },
    panelEdgeOverrides: cabinet.panelEdgeOverrides
      ? Object.fromEntries(
          Object.entries(cabinet.panelEdgeOverrides).map(([k, v]) => [k, v ? { ...v } : v]),
        )
      : {},
    shelves: { ...cabinet.shelves },
    doors: { ...cabinet.doors },
    drawers: cabinet.drawers.map((d) => ({ ...d })),
  };
}

function normalizeCabinet(raw: Partial<CabinetConfig>, index: number): CabinetConfig {
  const fallback = createDefaultCabinet(index + 1, raw.hardwareProfileId);
  const materials = getDefaultMaterialsCatalog();
  const hasMaterial = (id: unknown): id is number =>
    typeof id === 'number' && materials.some((m) => m.id === id);

  const carcassMaterialId = hasMaterial(raw.carcassMaterialId)
    ? raw.carcassMaterialId
    : fallback.carcassMaterialId;
  const frontMaterialId = hasMaterial(raw.frontMaterialId)
    ? raw.frontMaterialId
    : carcassMaterialId;
  const rawBackId = raw.back?.materialId ?? raw.backMaterialId;
  const backMaterialId = hasMaterial(rawBackId) ? rawBackId : fallback.backMaterialId;

  return {
    ...fallback,
    ...raw,
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : fallback.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : fallback.name,
    quantity: typeof raw.quantity === 'number' && raw.quantity >= 1 ? Math.floor(raw.quantity) : 1,
    widthMm: typeof raw.widthMm === 'number' && raw.widthMm > 0 ? raw.widthMm : fallback.widthMm,
    heightMm:
      typeof raw.heightMm === 'number' && raw.heightMm > 0 ? raw.heightMm : fallback.heightMm,
    depthMm: typeof raw.depthMm === 'number' && raw.depthMm > 0 ? raw.depthMm : fallback.depthMm,
    carcassMaterialId,
    frontMaterialId,
    backMaterialId,
    bottomMode: raw.bottomMode ?? fallback.bottomMode,
    plinth: { ...fallback.plinth, ...(raw.plinth ?? {}) },
    back: { ...fallback.back, ...(raw.back ?? {}), materialId: backMaterialId },
    joinery: { ...fallback.joinery, ...(raw.joinery ?? {}) },
    panelGrainOverrides: { ...(raw.panelGrainOverrides ?? {}) },
    defaultEdgeBanding: { ...fallback.defaultEdgeBanding, ...(raw.defaultEdgeBanding ?? {}) },
    panelEdgeOverrides: { ...(raw.panelEdgeOverrides ?? {}) },
    shelves: { ...fallback.shelves, ...(raw.shelves ?? {}) },
    doors: { ...fallback.doors, ...(raw.doors ?? {}) },
    drawers: Array.isArray(raw.drawers) ? raw.drawers.map((d) => ({ ...d })) : [],
  };
}

export function serializeProjectForExport(
  project: Project,
  hardwareProfiles?: HardwareProfile[],
): string {
  const payload = hardwareProfiles
    ? { ...project, hardwareProfiles }
    : project;
  return JSON.stringify(payload, null, 2);
}

export function parseImportedProjectJson(rawJson: string): {
  project: Project;
  hardwareProfiles: HardwareProfile[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Soubor neobsahuje platný formát JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Importovaný JSON musí obsahovat objekt projektu.');
  }

  const record = parsed as Record<string, unknown>;
  const projectCandidate =
    record.project && typeof record.project === 'object'
      ? (record.project as Record<string, unknown>)
      : record;

  if (!Array.isArray(projectCandidate.cabinets) || projectCandidate.cabinets.length === 0) {
    throw new Error('Projekt v JSON musí obsahovat alespoň jednu skříňku v poli „cabinets“.');
  }

  const rawProfiles = Array.isArray(record.hardwareProfiles)
    ? (record.hardwareProfiles as HardwareProfile[])
    : Array.isArray(projectCandidate.hardwareProfiles)
      ? (projectCandidate.hardwareProfiles as HardwareProfile[])
      : undefined;

  const now = new Date().toISOString();
  const normalizedCabinets = projectCandidate.cabinets.map((cab, idx) =>
    normalizeCabinet((cab ?? {}) as Partial<CabinetConfig>, idx),
  );

  const project: Project = {
    id:
      typeof projectCandidate.id === 'string' && projectCandidate.id.trim()
        ? projectCandidate.id
        : generateId('proj'),
    name:
      typeof projectCandidate.name === 'string' && projectCandidate.name.trim()
        ? projectCandidate.name
        : 'Importovaný projekt',
    customerNote:
      typeof projectCandidate.customerNote === 'string' ? projectCandidate.customerNote : '',
    createdAt:
      typeof projectCandidate.createdAt === 'string' && projectCandidate.createdAt.trim()
        ? projectCandidate.createdAt
        : now,
    updatedAt: now,
    defaultHardwareProfileId:
      typeof projectCandidate.defaultHardwareProfileId === 'string' &&
      projectCandidate.defaultHardwareProfileId.trim()
        ? projectCandidate.defaultHardwareProfileId
        : DEFAULT_HARDWARE_PROFILES[0].id,
    cabinets: normalizedCabinets,
  };

  return {
    project,
    hardwareProfiles: mergeHardwareProfiles(rawProfiles),
  };
}

export function loadWorkspaceState(): WorkspaceState {
  const fallback = createDefaultWorkspaceState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<WorkspaceState> & {
      cabinets?: unknown;
    };

    if (parsed.project && Array.isArray(parsed.project.cabinets)) {
      const normalized = parseImportedProjectJson(JSON.stringify(parsed));
      const selectedExists = normalized.project.cabinets.some(
        (c) => c.id === parsed.selectedCabinetId,
      );
      return {
        project: normalized.project,
        hardwareProfiles: normalized.hardwareProfiles,
        selectedCabinetId: selectedExists
          ? (parsed.selectedCabinetId as string)
          : normalized.project.cabinets[0].id,
      };
    }

    if (Array.isArray(parsed.cabinets)) {
      const normalized = parseImportedProjectJson(raw);
      return {
        project: normalized.project,
        hardwareProfiles: normalized.hardwareProfiles,
        selectedCabinetId: normalized.project.cabinets[0].id,
      };
    }

    return fallback;
  } catch {
    return fallback;
  }
}

export function saveWorkspaceState(state: WorkspaceState): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy-mode errors without breaking UI interaction
  }
}
