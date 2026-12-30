import { useState } from 'react';
import {
  DEFAULT_HARDWARE_PROFILES,
  PLINTH_CLIP_LABELS,
  PLINTH_LEG_HEIGHT_BY_CODE,
} from '../data/hardwareProfiles';
import {
  type CalculatedPanel,
  type CalculatedZone,
  computeAvailableDrawerDepthMm,
  createEmptyInteriorZone,
  DEFAULT_FRONT_GAP_MM,
  findLayoutNodeById,
  getAvailableDrawerLengths,
  getAvailableDrawerSideHeights,
  getDefaultHardwareCatalog,
  getDefaultMaterialsCatalog,
  normalizeOuterCarcassFrontFraming,
  removeDrawerFromZone,
  removeShelfFromZone,
  removeSplitNode,
  selectBestDrawerSlide,
  setZoneFront,
  syncZoneOverlaysWithFraming,
  updateDividerJointOverride,
  updateDrawerInZone,
  updateShelfInZone,
  updateZoneDoorConfig,
  updateZoneDrawersConfig,
  updateZoneSystem32,
} from '../engine';
import {
  computeAutoRabbetDimensions,
  getShelfPinOptions,
  getSystem32RangePresetValue,
  patchFromSystem32RangePreset,
  resolveFrontPanelOwner,
  resolveInteriorPanelOwner,
  SYSTEM32_RANGE_PRESETS,
} from '../utils/storage';
import type {
  BackMode,
  BaseMode,
  BottomMode,
  CabinetConfig,
  CabinetPartRole,
  CarcassJointId,
  CncFace,
  DoorOpeningSide,
  DowelMode,
  DrawerSideHeightMm,
  EdgeBandingSpec,
  EdgeBandingThicknessMm,
  HardwareItem,
  HardwareProfile,
  InteriorJointOverride,
  JoineryMethod,
  JointVisibility,
  LayoutNode,
  LayoutZoneNode,
  MaterialItem,
  OuterCarcassFrontFraming,
  OuterCarcassFrontMode,
  PanelCncEdges,
  PanelGrainOrientation,
  SharedDividerPinMode,
  ShelfPositionMode,
  TopMode,
  ZoneShelfItem,
} from '../types/cabinet';
import { InteriorLayoutEditor } from './InteriorLayoutEditor';
import { MaterialSampleSwatches } from './MaterialPicker';
import {
  FourSideOverlayGrid,
  HandlePlacementEditor,
  ZoneFrontsEditor,
} from './ZoneFrontsEditor';

export type InspectorTab = 'cabinet' | 'interior' | 'fronts';

interface CarcassConfigFormProps {
  cabinet: CabinetConfig;
  carcassMaterial: MaterialItem;
  frontMaterial?: MaterialItem;
  backMaterial: MaterialItem;
  drawerMaterial?: MaterialItem;
  materialsCatalog?: MaterialItem[];
  calculatedPanels: CalculatedPanel[];
  zones?: CalculatedZone[];
  hardwareProfile?: HardwareProfile;
  hardwareCatalog?: HardwareItem[];
  selectedZoneId?: string;
  activeTab?: InspectorTab;
  onTabChange?: (tab: InspectorTab) => void;
  onSelectZone?: (zoneId: string) => void;
  onSelectPanel?: (panelId: string) => void;
  selectedPanelId?: string;
  onClearSelectedPanel?: () => void;
  onChange: (updated: CabinetConfig) => void;
  onOpenCarcassMaterialPicker: () => void;
  onOpenFrontMaterialPicker?: () => void;
  onOpenBackMaterialPicker: () => void;
  onOpenDrawerMaterialPicker?: () => void;
  onOpenPanelMaterialPicker?: (target: {
    panelKey: string;
    panelName: string;
    currentMaterialId: number;
    inheritedMaterialId: number;
    suggestedThicknessMm?: number;
  }) => void;
  onResetPanelMaterial?: (panelKey: string) => void;
}

const EDGE_OPTIONS: EdgeBandingThicknessMm[] = [0, 0.4, 0.45, 1, 2];

function formatGrainLabel(grain: PanelGrainOrientation): string {
  if (grain === 'vodorovne') return 'vodorovně';
  if (grain === 'libovolne') return 'libovolně';
  return 'svisle';
}

const DEFAULT_ABS_EDGES: EdgeBandingSpec = {
  frontMm: 2,
  backMm: 0.45,
  topOrLeftMm: 2,
  bottomOrRightMm: 2,
};

const GRAIN_ROLES: Array<{ role: CabinetPartRole; label: string }> = [
  { role: 'bok-levy', label: 'Bok levý' },
  { role: 'bok-pravy', label: 'Bok pravý' },
  { role: 'dno', label: 'Dno' },
  { role: 'puda', label: 'Půda' },
  { role: 'trnoz', label: 'Trnože' },
  { role: 'zada', label: 'Záda' },
  { role: 'pricka', label: 'Příčky / přepážky' },
  { role: 'police', label: 'Police' },
  { role: 'dvirka', label: 'Dvířka' },
  { role: 'celo-zasuvky', label: 'Čela zásuvek' },
  { role: 'dno-zasuvky', label: 'Dna zásuvek' },
  { role: 'zada-zasuvky', label: 'Záda zásuvek' },
  { role: 'sokl', label: 'Sokl' },
];

const JOINT_LABELS: Array<{
  id: CarcassJointId;
  label: string;
  topModeOnly?: TopMode;
  baseModeOnly?: BaseMode;
}> = [
  { id: 'dno-levy', label: 'Dno ↔ Bok levý' },
  { id: 'dno-pravy', label: 'Dno ↔ Bok pravý' },
  { id: 'puda-levy', label: 'Půda ↔ Bok levý' },
  { id: 'puda-pravy', label: 'Půda ↔ Bok pravý' },
  { id: 'trnoz-predni-levy', label: 'Trnož přední ↔ Bok levý', topModeOnly: 'trnože' },
  { id: 'trnoz-predni-pravy', label: 'Trnož přední ↔ Bok pravý', topModeOnly: 'trnože' },
  { id: 'trnoz-zadni-levy', label: 'Trnož zadní ↔ Bok levý', topModeOnly: 'trnože' },
  { id: 'trnoz-zadni-pravy', label: 'Trnož zadní ↔ Bok pravý', topModeOnly: 'trnože' },
  { id: 'sokl-predni-levy', label: 'Sokl přední ↔ Bok levý', baseModeOnly: 'boky-na-zem' },
  { id: 'sokl-predni-pravy', label: 'Sokl přední ↔ Bok pravý', baseModeOnly: 'boky-na-zem' },
  { id: 'sokl-zadni-levy', label: 'Sokl zadní ↔ Bok levý', baseModeOnly: 'boky-na-zem' },
  { id: 'sokl-zadni-pravy', label: 'Sokl zadní ↔ Bok pravý', baseModeOnly: 'boky-na-zem' },
];

const OUTER_FRAMING_SIDES: Array<{
  key: keyof OuterCarcassFrontFraming;
  label: string;
}> = [
  { key: 'top', label: 'Půda' },
  { key: 'bottom', label: 'Dno' },
  { key: 'left', label: 'Bok levý' },
  { key: 'right', label: 'Bok pravý' },
];

const OUTER_FRAMING_PRESETS: Array<{
  id: string;
  label: string;
  framing: OuterCarcassFrontFraming;
}> = [
  {
    id: 'all-overlay',
    label: 'Vše naložená',
    framing: { top: 'naložená', bottom: 'naložená', left: 'naložená', right: 'naložená' },
  },
  {
    id: 'sides-inset',
    label: 'Boky vložené · Půda/Dno naložené',
    framing: { top: 'naložená', bottom: 'naložená', left: 'vložená', right: 'vložená' },
  },
  {
    id: 'all-inset',
    label: 'Vše vložená',
    framing: { top: 'vložená', bottom: 'vložená', left: 'vložená', right: 'vložená' },
  },
];

function getFramingSideForCarcassRole(
  role: CabinetPartRole,
): keyof OuterCarcassFrontFraming | null {
  if (role === 'bok-levy') return 'left';
  if (role === 'bok-pravy') return 'right';
  if (role === 'dno') return 'bottom';
  if (role === 'puda' || role === 'trnoz') return 'top';
  return null;
}

export function CarcassConfigForm({
  cabinet,
  carcassMaterial,
  frontMaterial,
  backMaterial,
  drawerMaterial,
  materialsCatalog,
  calculatedPanels,
  zones = [],
  hardwareProfile,
  hardwareCatalog,
  selectedZoneId,
  activeTab: controlledActiveTab,
  onTabChange,
  onSelectZone,
  onSelectPanel,
  selectedPanelId,
  onClearSelectedPanel,
  onChange,
  onOpenCarcassMaterialPicker,
  onOpenFrontMaterialPicker,
  onOpenBackMaterialPicker,
  onOpenDrawerMaterialPicker,
  onOpenPanelMaterialPicker,
  onResetPanelMaterial,
}: CarcassConfigFormProps) {
  const [selectedEdgePanelKey, setSelectedEdgePanelKey] = useState<string>('bok-levy');
  const [forceCustomAbsCabId, setForceCustomAbsCabId] = useState<string | null>(null);
  const [internalZoneId, setInternalZoneId] = useState<string>('zone-root');
  const [internalTab, setInternalTab] = useState<InspectorTab>('cabinet');

  const activeTab = controlledActiveTab ?? internalTab;
  const setActiveTab = (tab: InspectorTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
      onClearSelectedPanel?.();
    }
  };

  const resolvedProfile = hardwareProfile ?? DEFAULT_HARDWARE_PROFILES[0];
  const resolvedHardwareCatalog = hardwareCatalog ?? getDefaultHardwareCatalog();
  const resolvedMaterialsCatalog = materialsCatalog ?? getDefaultMaterialsCatalog();
  const effectiveFrontMaterial = frontMaterial ?? carcassMaterial;
  const effectiveDrawerMaterial = drawerMaterial ?? carcassMaterial;
  const interiorRoot = cabinet.interior ?? createEmptyInteriorZone();
  const effectiveSelectedZoneId = selectedZoneId ?? internalZoneId;
  const handleSelectZone = onSelectZone ?? setInternalZoneId;
  const shelfPinOptions = getShelfPinOptions(resolvedHardwareCatalog);
  const interiorBadgeCount =
    zones.reduce((acc, z) => acc + z.fixedShelfCount + z.adjustableShelfCount, 0) +
    Math.max(0, zones.length - 1);
  const frontBadgeCount = (() => {
    let count = 0;
    const countZones = (node: LayoutNode) => {
      if (node.kind === 'zone') {
        if (node.front?.kind === 'doors') count += 1;
        else if (node.front?.kind === 'drawers') count += node.front.items.length;
        return;
      }
      for (const child of node.children) countZones(child);
    };
    countZones(interiorRoot);
    return count;
  })();

  const hasCustomAbsValues =
    cabinet.defaultEdgeBanding.frontMm !== DEFAULT_ABS_EDGES.frontMm ||
    cabinet.defaultEdgeBanding.backMm !== DEFAULT_ABS_EDGES.backMm ||
    cabinet.defaultEdgeBanding.topOrLeftMm !== DEFAULT_ABS_EDGES.topOrLeftMm ||
    cabinet.defaultEdgeBanding.bottomOrRightMm !== DEFAULT_ABS_EDGES.bottomOrRightMm ||
    Object.keys(cabinet.panelEdgeOverrides ?? {}).length > 0;

  const isCustomAbs = hasCustomAbsValues || forceCustomAbsCabId === cabinet.id;

  const panelEntries = calculatedPanels.map((panel) => ({
    key: panel.id.slice(cabinet.id.length + 1),
    panel,
  }));

  const activeEdgeEntry =
    panelEntries.find((entry) => entry.key === selectedEdgePanelKey) ?? panelEntries[0];

  const selectedEntry = selectedPanelId
    ? panelEntries.find((entry) => entry.panel.id === selectedPanelId) ?? null
    : null;

  const isSelectedInteriorPanel = Boolean(
    selectedEntry &&
      (selectedEntry.panel.role === 'pricka' || selectedEntry.panel.role === 'police'),
  );
  const isSelectedFrontPanel = Boolean(
    selectedEntry &&
      (selectedEntry.panel.role === 'dvirka' ||
        selectedEntry.panel.role === 'celo-zasuvky' ||
        selectedEntry.panel.role === 'dno-zasuvky' ||
        selectedEntry.panel.role === 'zada-zasuvky'),
  );
  const selectedInteriorOwner =
    selectedEntry && isSelectedInteriorPanel
      ? resolveInteriorPanelOwner(interiorRoot, selectedEntry.key)
      : null;
  const selectedFrontOwner =
    selectedEntry && isSelectedFrontPanel
      ? resolveFrontPanelOwner(interiorRoot, selectedEntry.key)
      : null;
  const selectedShelfZoneNodeRaw =
    selectedInteriorOwner?.kind === 'shelf'
      ? findLayoutNodeById(interiorRoot, selectedInteriorOwner.zoneId)
      : null;
  const selectedShelfZoneNode: LayoutZoneNode | null =
    selectedShelfZoneNodeRaw && selectedShelfZoneNodeRaw.kind === 'zone'
      ? selectedShelfZoneNodeRaw
      : null;
  const selectedShelfZoneCalc =
    selectedInteriorOwner?.kind === 'shelf'
      ? zones.find((z) => z.id === selectedInteriorOwner.zoneId) ?? null
      : null;

  const updateInteriorOverride = (
    currentOverride: InteriorJointOverride | undefined,
    patch: Partial<InteriorJointOverride>,
    apply: (nextOverride: InteriorJointOverride | undefined) => void,
  ) => {
    const merged: InteriorJointOverride = { ...(currentOverride ?? {}), ...patch };
    for (const k of Object.keys(merged) as Array<keyof InteriorJointOverride>) {
      if (merged[k] === undefined) delete merged[k];
    }
    apply(Object.keys(merged).length > 0 ? merged : undefined);
  };

  const getInteriorJoinerySelectValue = (ov?: InteriorJointOverride): string => {
    if (ov?.method === 'kolik') return 'kolik';
    if (ov?.visibility) return ov.visibility;
    if (ov?.method === 'konfirmat') return 'Skrytá';
    if (ov?.method === 'excentr-kolik') return 'Viditelná';
    return 'DEFAULT';
  };

  const updateNumberField = (
    field: 'quantity' | 'widthMm' | 'heightMm' | 'depthMm' | 'trnozWidthMm',
    raw: string,
    min = 1,
  ) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onChange({
      ...cabinet,
      [field]: Math.max(min, val),
    });
  };

  const updatePlinth = (patch: Partial<CabinetConfig['plinth']>) => {
    onChange({
      ...cabinet,
      plinth: { ...cabinet.plinth, ...patch },
    });
  };

  const updateBack = (patch: Partial<CabinetConfig['back']>) => {
    onChange({
      ...cabinet,
      back: { ...cabinet.back, ...patch },
    });
  };

  const updateJoinery = (patch: Partial<CabinetConfig['joinery']>) => {
    onChange({
      ...cabinet,
      joinery: { ...cabinet.joinery, ...patch },
    });
  };

  const normalizedFrontFraming = normalizeOuterCarcassFrontFraming(cabinet.frontFraming);

  const handleFrontFramingChange = (nextFraming: OuterCarcassFrontFraming) => {
    const syncedInterior = syncZoneOverlaysWithFraming(interiorRoot, zones, nextFraming);
    onChange({
      ...cabinet,
      frontFraming: nextFraming,
      interior: syncedInterior,
    });
  };

  const handlePanelEdgeOverrideChange = (
    panelKey: string,
    edgeKey: keyof PanelCncEdges,
    raw: string,
  ) => {
    const currentOverrides = { ...(cabinet.panelEdgeOverrides ?? {}) };
    const panelOverride = { ...(currentOverrides[panelKey] ?? {}) };

    if (raw === 'DEFAULT') {
      delete panelOverride[edgeKey];
    } else {
      panelOverride[edgeKey] = Number(raw) as EdgeBandingThicknessMm;
    }

    if (Object.keys(panelOverride).length === 0) {
      delete currentOverrides[panelKey];
    } else {
      currentOverrides[panelKey] = panelOverride;
    }

    onChange({
      ...cabinet,
      panelEdgeOverrides: currentOverrides,
    });
  };

  const handleResetPanelEdges = (panelKey: string) => {
    const nextOverrides = { ...(cabinet.panelEdgeOverrides ?? {}) };
    delete nextOverrides[panelKey];
    onChange({
      ...cabinet,
      panelEdgeOverrides: nextOverrides,
    });
  };

  const visibleJoints = JOINT_LABELS.filter((joint) => {
    if (joint.topModeOnly === 'trnože' && cabinet.topMode !== 'trnože') return false;
    if (joint.id.startsWith('puda-') && cabinet.topMode === 'trnože') return false;
    if (joint.baseModeOnly === 'boky-na-zem') {
      if (cabinet.baseMode !== 'boky-na-zem' || cabinet.plinth.heightMm <= 0) return false;
      if (joint.id.startsWith('sokl-predni-')) return cabinet.plinth.includeFrontPlinthBoard;
      if (joint.id.startsWith('sokl-zadni-')) return Boolean(cabinet.plinth.includeRearPlinthRail);
    }
    return true;
  });

  const selectedPanelJoints = selectedEntry
    ? visibleJoints.filter((joint) => {
        const key = selectedEntry.key;
        if (key === 'bok-levy') return joint.id.endsWith('-levy');
        if (key === 'bok-pravy') return joint.id.endsWith('-pravy');
        if (key === 'dno') return joint.id.startsWith('dno-');
        if (key === 'puda') return joint.id.startsWith('puda-');
        if (key === 'trnoz-predni') return joint.id.startsWith('trnoz-predni-');
        if (key === 'trnoz-zadni') return joint.id.startsWith('trnoz-zadni-');
        if (key === 'sokl-predni') return joint.id.startsWith('sokl-predni-');
        if (key === 'sokl-zadni') return joint.id.startsWith('sokl-zadni-');
        return false;
      })
    : [];

  const selectedPanelJoinerySummary: 'DEFAULT' | JointVisibility | 'MIXED' = (() => {
    if (selectedPanelJoints.length === 0) return 'DEFAULT';
    const values = selectedPanelJoints.map(
      (j) => cabinet.joinery.jointVisibilityOverrides?.[j.id] ?? 'DEFAULT',
    );
    const first = values[0];
    if (values.every((v) => v === first)) return first;
    return 'MIXED';
  })();

  const defaultCabinetMethodLabel =
    cabinet.joinery.method === 'konfirmat'
      ? 'Konfirmát + kolík'
      : cabinet.joinery.method === 'kolik'
        ? 'Pouze kolíky 8×35'
        : 'Excentr + kolík';

  const handlePanelJoineryTypeChange = (nextVal: string) => {
    if (selectedPanelJoints.length === 0) return;
    const nextOverrides = { ...(cabinet.joinery.jointVisibilityOverrides ?? {}) };
    for (const j of selectedPanelJoints) {
      if (nextVal === 'DEFAULT') {
        delete nextOverrides[j.id];
      } else if (nextVal === 'Viditelná' || nextVal === 'Skrytá') {
        nextOverrides[j.id] = nextVal;
      }
    }
    updateJoinery({ jointVisibilityOverrides: nextOverrides });
  };

  return (
    <div className="text-xs">
      {/* Top inspector tabs separating Cabinet parameters, Interior Layout, and Fronts */}
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 px-2.5 py-2 backdrop-blur-xs">
        <div
          className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-0.5"
          role="tablist"
          aria-label="Sekce parametrů skříňky"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!selectedEntry && activeTab === 'cabinet'}
            onClick={() => setActiveTab('cabinet')}
            className={`rounded-md px-1.5 py-1 text-[11px] font-semibold transition ${
              !selectedEntry && activeTab === 'cabinet'
                ? 'bg-emerald-700 text-white shadow-2xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Skříňka
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!selectedEntry && activeTab === 'interior'}
            onClick={() => setActiveTab('interior')}
            className={`inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold transition ${
              !selectedEntry && activeTab === 'interior'
                ? 'bg-emerald-700 text-white shadow-2xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span>Vnitřní členění</span>
            {interiorBadgeCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                  !selectedEntry && activeTab === 'interior'
                    ? 'bg-emerald-900/40 text-white'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {interiorBadgeCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!selectedEntry && activeTab === 'fronts'}
            onClick={() => setActiveTab('fronts')}
            className={`inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold transition ${
              !selectedEntry && activeTab === 'fronts'
                ? 'bg-emerald-700 text-white shadow-2xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span>Dvířka a zásuvky</span>
            {frontBadgeCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                  !selectedEntry && activeTab === 'fronts'
                    ? 'bg-emerald-900/40 text-white'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {frontBadgeCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="space-y-2.5 p-2.5">
      {/* 0. Kontextový inspektor vybraného dílce (nahrazuje parametry celé skříňky) */}
      {selectedEntry ? (
        <section
          aria-label={`Parametry vybraného dílce ${selectedEntry.panel.name}`}
          className="rounded-lg border-2 border-emerald-500 bg-emerald-50/60 p-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                Vybraný dílec
              </div>
              <h3 className="text-sm font-bold text-slate-900">{selectedEntry.panel.name}</h3>
              <p className="text-[11px] tabular-nums text-slate-600">
                {selectedEntry.panel.lengthMm} × {selectedEntry.panel.widthMm} ×{' '}
                {selectedEntry.panel.thicknessMm} mm
              </p>
            </div>
            {onClearSelectedPanel && (
              <button
                type="button"
                onClick={onClearSelectedPanel}
                className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
              >
                Zrušit výběr
              </button>
            )}
          </div>

          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            <div>
              <label
                className="block font-medium text-slate-700"
                htmlFor="selected-panel-grain"
              >
                Směr vláken dílce
              </label>
              <select
                id="selected-panel-grain"
                value={
                  isSelectedInteriorPanel || isSelectedFrontPanel
                    ? (cabinet.panelKeyGrainOverrides?.[selectedEntry.key] ?? 'DEFAULT')
                    : (cabinet.panelGrainOverrides[selectedEntry.panel.role] ?? 'DEFAULT')
                }
                onChange={(e) => {
                  if (isSelectedInteriorPanel || isSelectedFrontPanel) {
                    const nextKeyOverrides = { ...(cabinet.panelKeyGrainOverrides ?? {}) };
                    if (e.target.value === 'DEFAULT') {
                      delete nextKeyOverrides[selectedEntry.key];
                    } else {
                      nextKeyOverrides[selectedEntry.key] = e.target.value as PanelGrainOrientation;
                    }
                    onChange({ ...cabinet, panelKeyGrainOverrides: nextKeyOverrides });
                    return;
                  }
                  const next = { ...cabinet.panelGrainOverrides };
                  if (e.target.value === 'DEFAULT') {
                    delete next[selectedEntry.panel.role];
                  } else {
                    next[selectedEntry.panel.role] = e.target.value as PanelGrainOrientation;
                  }
                  onChange({ ...cabinet, panelGrainOverrides: next });
                }}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="DEFAULT">
                  Výchozí ({formatGrainLabel(selectedEntry.panel.grainOrientation)})
                </option>
                <option value="svisle">Svisle</option>
                <option value="vodorovne">Vodorovně</option>
                <option value="libovolne">Libovolně</option>
              </select>
            </div>

            {selectedEntry.panel.role === 'dno' && (
              <div>
                <label
                  className="block font-medium text-slate-700"
                  htmlFor="selected-panel-bottom-mode"
                >
                  Umístění dna
                </label>
                <select
                  id="selected-panel-bottom-mode"
                  value={
                    cabinet.baseMode === 'boky-na-zem'
                      ? 'vložené'
                      : (cabinet.bottomMode ?? 'vložené')
                  }
                  onChange={(e) => {
                    if (cabinet.baseMode === 'boky-na-zem') return;
                    onChange({ ...cabinet, bottomMode: e.target.value as BottomMode });
                  }}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="vložené">Dno vložené (mezi boky)</option>
                  <option value="naložené" disabled={cabinet.baseMode === 'boky-na-zem'}>
                    Dno naložené (pod boky)
                  </option>
                </select>
                {cabinet.baseMode === 'boky-na-zem' && (
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Při „Boky na zem“ je dno vždy vložené mezi boky.
                  </p>
                )}
              </div>
            )}

            {(selectedEntry.panel.role === 'puda' || selectedEntry.panel.role === 'trnoz') && (
              <div>
                <label
                  className="block font-medium text-slate-700"
                  htmlFor="selected-panel-top-mode"
                >
                  Horní zakončení
                </label>
                <select
                  id="selected-panel-top-mode"
                  value={cabinet.topMode}
                  onChange={(e) =>
                    onChange({ ...cabinet, topMode: e.target.value as TopMode })
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="vložená">Půda vložená</option>
                  <option value="naložená">Půda naložená</option>
                  <option value="trnože">Horní trnože</option>
                </select>
              </div>
            )}

            {selectedEntry.panel.role === 'trnoz' && (
              <div>
                <label
                  className="block font-medium text-slate-700"
                  htmlFor="selected-panel-trnoz-w"
                >
                  Šířka trnože (mm)
                </label>
                <input
                  id="selected-panel-trnoz-w"
                  type="number"
                  min={50}
                  step={1}
                  value={cabinet.trnozWidthMm}
                  onChange={(e) => updateNumberField('trnozWidthMm', e.target.value, 50)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                />
              </div>
            )}

            {selectedEntry.panel.role === 'sokl' && (
              <>
                <div>
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-panel-sokl-h"
                  >
                    Výška soklu (mm)
                  </label>
                  <input
                    id="selected-panel-sokl-h"
                    type="number"
                    min={0}
                    step={1}
                    value={cabinet.plinth.heightMm}
                    onChange={(e) =>
                      updatePlinth({ heightMm: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                  />
                </div>
                {selectedEntry.key === 'sokl-zadni' ? (
                  <div>
                    <label
                      className="block font-medium text-slate-700"
                      htmlFor="selected-panel-sokl-rear-recess"
                    >
                      Odsazení zezadu (mm)
                    </label>
                    <input
                      id="selected-panel-sokl-rear-recess"
                      type="number"
                      min={0}
                      step={1}
                      value={cabinet.plinth.rearRecessMm ?? 50}
                      onChange={(e) =>
                        updatePlinth({
                          rearRecessMm: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      className="block font-medium text-slate-700"
                      htmlFor="selected-panel-sokl-recess"
                    >
                      Odsazení zepředu (mm)
                    </label>
                    <input
                      id="selected-panel-sokl-recess"
                      type="number"
                      min={0}
                      step={1}
                      value={cabinet.plinth.frontRecessMm}
                      onChange={(e) =>
                        updatePlinth({
                          frontRecessMm: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                    />
                  </div>
                )}
              </>
            )}

            {selectedEntry.panel.role === 'zada' && (
              <div>
                <label
                  className="block font-medium text-slate-700"
                  htmlFor="selected-panel-back-inset"
                >
                  Odsazení zezadu (mm)
                </label>
                <input
                  id="selected-panel-back-inset"
                  type="number"
                  min={0}
                  step={1}
                  value={cabinet.back.backInsetMm}
                  onChange={(e) =>
                    updateBack({ backInsetMm: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                />
              </div>
            )}

            {(() => {
              const framingSide = getFramingSideForCarcassRole(selectedEntry.panel.role);
              if (!framingSide) return null;
              return (
                <div className="sm:col-span-2">
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-panel-front-framing"
                  >
                    Uložení čela na dílci
                  </label>
                  <select
                    id="selected-panel-front-framing"
                    value={normalizedFrontFraming[framingSide]}
                    onChange={(e) =>
                      handleFrontFramingChange({
                        ...normalizedFrontFraming,
                        [framingSide]: e.target.value as OuterCarcassFrontMode,
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="naložená">Naložené čelo (ustoupený)</option>
                    <option value="vložená">Vložené čelo (plná hloubka)</option>
                  </select>
                </div>
              );
            })()}
          </div>

          {/* Interior divider (Příčka / Pevná přepážka) controls */}
          {selectedInteriorOwner?.kind === 'divider' && (
            <div className="mt-2.5 border-t border-emerald-200/80 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  Spojení a vrtání dílce (CNC)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextInterior = removeSplitNode(
                      interiorRoot,
                      selectedInteriorOwner.splitId,
                      0,
                    );
                    onChange({ ...cabinet, interior: nextInterior });
                    onClearSelectedPanel?.();
                  }}
                  className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                >
                  Odstranit dělení
                </button>
              </div>

              <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-interior-joinery-type"
                  >
                    Typ spojení dílce
                  </label>
                  <select
                    id="selected-interior-joinery-type"
                    value={getInteriorJoinerySelectValue(selectedInteriorOwner.override)}
                    onChange={(e) => {
                      const val = e.target.value;
                      const patch: Partial<InteriorJointOverride> =
                        val === 'DEFAULT'
                          ? { visibility: undefined, method: undefined }
                          : val === 'kolik'
                            ? { visibility: undefined, method: 'kolik' }
                            : {
                                visibility: val as JointVisibility,
                                method: val === 'Skrytá' ? 'konfirmat' : 'excentr-kolik',
                              };
                      updateInteriorOverride(selectedInteriorOwner.override, patch, (nextOv) => {
                        onChange({
                          ...cabinet,
                          interior: updateDividerJointOverride(
                            interiorRoot,
                            selectedInteriorOwner.splitId,
                            selectedInteriorOwner.dividerIndex,
                            nextOv,
                          ),
                        });
                      });
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="DEFAULT">Výchozí ({defaultCabinetMethodLabel})</option>
                    <option value="Viditelná">Excentr + kolík</option>
                    <option value="Skrytá">Konfirmát + kolík</option>
                    <option value="kolik">Pouze kolíky 8×35</option>
                  </select>
                </div>

                <div>
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-interior-dowel-mode"
                  >
                    Režim kolíků
                  </label>
                  <select
                    id="selected-interior-dowel-mode"
                    value={selectedInteriorOwner.override?.dowelMode ?? 'DEFAULT'}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateInteriorOverride(
                        selectedInteriorOwner.override,
                        { dowelMode: val === 'DEFAULT' ? undefined : (val as DowelMode) },
                        (nextOv) => {
                          onChange({
                            ...cabinet,
                            interior: updateDividerJointOverride(
                              interiorRoot,
                              selectedInteriorOwner.splitId,
                              selectedInteriorOwner.dividerIndex,
                              nextOv,
                            ),
                          });
                        },
                      );
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="DEFAULT">Výchozí skříňky</option>
                    <option value="kolik-separate">Kolíky zvlášť</option>
                    <option value="kolik-installed">Kolíky nalisované</option>
                  </select>
                </div>

                <div>
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-interior-cam-face"
                  >
                    Plocha pro matici excentru
                  </label>
                  <select
                    id="selected-interior-cam-face"
                    value={selectedInteriorOwner.override?.camHousingFace ?? 'DEFAULT'}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateInteriorOverride(
                        selectedInteriorOwner.override,
                        {
                          camHousingFace:
                            val === 'DEFAULT' ? undefined : (val as 'auto' | CncFace),
                        },
                        (nextOv) => {
                          onChange({
                            ...cabinet,
                            interior: updateDividerJointOverride(
                              interiorRoot,
                              selectedInteriorOwner.splitId,
                              selectedInteriorOwner.dividerIndex,
                              nextOv,
                            ),
                          });
                        },
                      );
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="DEFAULT">Výchozí skříňky</option>
                    <option value="auto">Automaticky</option>
                    <option value="Horní">Vždy Horní</option>
                    <option value="Spodní">Vždy Spodní</option>
                  </select>
                </div>
              </div>
              <p className="mt-1 text-[10px] text-slate-600">
                U sdílených příček modul automaticky vynutí excentr a posune protilehlé spoje.
              </p>
            </div>
          )}

          {/* Interior shelf (Pevná police / Přestavitelná police) controls */}
          {selectedInteriorOwner?.kind === 'shelf' && (
            <div className="mt-2.5 space-y-2 border-t border-emerald-200/80 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  {selectedInteriorOwner.shelf.kind === 'fixed'
                    ? 'Nastavení pevné police'
                    : 'Nastavení přestavitelné police'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChange({
                      ...cabinet,
                      interior: removeShelfFromZone(
                        interiorRoot,
                        selectedInteriorOwner.zoneId,
                        selectedInteriorOwner.shelf.id,
                      ),
                    });
                    onClearSelectedPanel?.();
                  }}
                  className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                >
                  Smazat polici
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div
                  className={
                    selectedInteriorOwner.shelf.positionMode === 'auto-even'
                      ? 'col-span-2'
                      : undefined
                  }
                >
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-shelf-pos-mode"
                  >
                    Umístění police
                  </label>
                  <select
                    id="selected-shelf-pos-mode"
                    value={selectedInteriorOwner.shelf.positionMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as ShelfPositionMode;
                      const patch: Partial<ZoneShelfItem> = { positionMode: nextMode };
                      if (
                        nextMode === 'from-bottom-mm' &&
                        selectedInteriorOwner.shelf.positionMm === undefined
                      ) {
                        patch.positionMm = Math.max(
                          32,
                          Math.round((selectedShelfZoneCalc?.clearHeightMm ?? 400) / 2),
                        );
                      }
                      if (
                        nextMode === 'ratio' &&
                        selectedInteriorOwner.shelf.ratio === undefined
                      ) {
                        patch.ratio = 0.5;
                      }
                      onChange({
                        ...cabinet,
                        interior: updateShelfInZone(
                          interiorRoot,
                          selectedInteriorOwner.zoneId,
                          selectedInteriorOwner.shelf.id,
                          patch,
                        ),
                      });
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="auto-even">Rovnoměrně v zóně</option>
                    <option value="from-bottom-mm">Odspodu zóny (mm)</option>
                    <option value="ratio">Poměr výšky (0–1)</option>
                  </select>
                </div>

                {selectedInteriorOwner.shelf.positionMode === 'from-bottom-mm' && (
                  <div>
                    <label
                      className="block font-medium text-slate-700"
                      htmlFor="selected-shelf-pos-mm"
                    >
                      Výška odspodu (mm)
                    </label>
                    <input
                      id="selected-shelf-pos-mm"
                      type="number"
                      min={0}
                      step={1}
                      value={selectedInteriorOwner.shelf.positionMm ?? 200}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isFinite(v) || v < 0) return;
                        onChange({
                          ...cabinet,
                          interior: updateShelfInZone(
                            interiorRoot,
                            selectedInteriorOwner.zoneId,
                            selectedInteriorOwner.shelf.id,
                            { positionMm: Math.round(v) },
                          ),
                        });
                      }}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                    />
                  </div>
                )}

                {selectedInteriorOwner.shelf.positionMode === 'ratio' && (
                  <div>
                    <label
                      className="block font-medium text-slate-700"
                      htmlFor="selected-shelf-pos-ratio"
                    >
                      Poměr výšky
                    </label>
                    <input
                      id="selected-shelf-pos-ratio"
                      type="number"
                      min={0.05}
                      max={0.95}
                      step={0.05}
                      value={selectedInteriorOwner.shelf.ratio ?? 0.5}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isFinite(v)) return;
                        onChange({
                          ...cabinet,
                          interior: updateShelfInZone(
                            interiorRoot,
                            selectedInteriorOwner.zoneId,
                            selectedInteriorOwner.shelf.id,
                            { ratio: Math.max(0.05, Math.min(0.95, v)) },
                          ),
                        });
                      }}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                    />
                  </div>
                )}

                {selectedInteriorOwner.shelf.kind === 'fixed' ? (
                  <>
                    <div className="col-span-2">
                      <label
                        className="block font-medium text-slate-700"
                        htmlFor="selected-interior-joinery-type"
                      >
                        Typ spojení police
                      </label>
                      <select
                        id="selected-interior-joinery-type"
                        value={getInteriorJoinerySelectValue(
                          selectedInteriorOwner.shelf.jointOverride,
                        )}
                        onChange={(e) => {
                          const val = e.target.value;
                          const patch: Partial<InteriorJointOverride> =
                            val === 'DEFAULT'
                              ? { visibility: undefined, method: undefined }
                              : val === 'kolik'
                                ? { visibility: undefined, method: 'kolik' }
                                : {
                                    visibility: val as JointVisibility,
                                    method: val === 'Skrytá' ? 'konfirmat' : 'excentr-kolik',
                                  };
                          updateInteriorOverride(
                            selectedInteriorOwner.shelf.jointOverride,
                            patch,
                            (nextOv) => {
                              onChange({
                                ...cabinet,
                                interior: updateShelfInZone(
                                  interiorRoot,
                                  selectedInteriorOwner.zoneId,
                                  selectedInteriorOwner.shelf.id,
                                  { jointOverride: nextOv },
                                ),
                              });
                            },
                          );
                        }}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="DEFAULT">Výchozí ({defaultCabinetMethodLabel})</option>
                        <option value="Viditelná">Excentr + kolík</option>
                        <option value="Skrytá">Konfirmát + kolík</option>
                        <option value="kolik">Pouze kolíky 8×35</option>
                      </select>
                    </div>

                    <div>
                      <label
                        className="block font-medium text-slate-700"
                        htmlFor="selected-interior-dowel-mode"
                      >
                        Režim kolíků
                      </label>
                      <select
                        id="selected-interior-dowel-mode"
                        value={selectedInteriorOwner.shelf.jointOverride?.dowelMode ?? 'DEFAULT'}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateInteriorOverride(
                            selectedInteriorOwner.shelf.jointOverride,
                            { dowelMode: val === 'DEFAULT' ? undefined : (val as DowelMode) },
                            (nextOv) => {
                              onChange({
                                ...cabinet,
                                interior: updateShelfInZone(
                                  interiorRoot,
                                  selectedInteriorOwner.zoneId,
                                  selectedInteriorOwner.shelf.id,
                                  { jointOverride: nextOv },
                                ),
                              });
                            },
                          );
                        }}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="DEFAULT">Výchozí skříňky</option>
                        <option value="kolik-separate">Kolíky zvlášť</option>
                        <option value="kolik-installed">Kolíky nalisované</option>
                      </select>
                    </div>

                    <div>
                      <label
                        className="block font-medium text-slate-700"
                        htmlFor="selected-interior-cam-face"
                      >
                        Plocha pro matici excentru
                      </label>
                      <select
                        id="selected-interior-cam-face"
                        value={
                          selectedInteriorOwner.shelf.jointOverride?.camHousingFace ?? 'DEFAULT'
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          updateInteriorOverride(
                            selectedInteriorOwner.shelf.jointOverride,
                            {
                              camHousingFace:
                                val === 'DEFAULT' ? undefined : (val as 'auto' | CncFace),
                            },
                            (nextOv) => {
                              onChange({
                                ...cabinet,
                                interior: updateShelfInZone(
                                  interiorRoot,
                                  selectedInteriorOwner.zoneId,
                                  selectedInteriorOwner.shelf.id,
                                  { jointOverride: nextOv },
                                ),
                              });
                            },
                          );
                        }}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="DEFAULT">Výchozí skříňky</option>
                        <option value="auto">Automaticky (Spodní)</option>
                        <option value="Horní">Vždy Horní</option>
                        <option value="Spodní">Vždy Spodní</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label
                        className="block font-medium text-slate-700"
                        htmlFor="selected-shelf-setback"
                      >
                        Odsazení zepředu (mm)
                      </label>
                      <input
                        id="selected-shelf-setback"
                        type="number"
                        min={0}
                        step={1}
                        value={selectedInteriorOwner.shelf.setbackFrontMm ?? 2}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v < 0) return;
                          onChange({
                            ...cabinet,
                            interior: updateShelfInZone(
                              interiorRoot,
                              selectedInteriorOwner.zoneId,
                              selectedInteriorOwner.shelf.id,
                              { setbackFrontMm: v },
                            ),
                          });
                        }}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label
                        className="block font-medium text-slate-700"
                        htmlFor="selected-shelf-clearance"
                      >
                        Boční vůle / strana (mm)
                      </label>
                      <input
                        id="selected-shelf-clearance"
                        type="number"
                        min={0}
                        step={0.5}
                        value={selectedInteriorOwner.shelf.sideClearanceMm ?? 1}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v < 0) return;
                          onChange({
                            ...cabinet,
                            interior: updateShelfInZone(
                              interiorRoot,
                              selectedInteriorOwner.zoneId,
                              selectedInteriorOwner.shelf.id,
                              { sideClearanceMm: v },
                            ),
                          });
                        }}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                      />
                    </div>

                    <div className="col-span-2">
                      <label
                        className="block font-medium text-slate-700"
                        htmlFor="selected-shelf-pin-code"
                      >
                        Typ podpěrky police
                      </label>
                      <select
                        id="selected-shelf-pin-code"
                        value={
                          selectedInteriorOwner.shelf.shelfPinCode ??
                          resolvedProfile.shelfPinCode
                        }
                        onChange={(e) =>
                          onChange({
                            ...cabinet,
                            interior: updateShelfInZone(
                              interiorRoot,
                              selectedInteriorOwner.zoneId,
                              selectedInteriorOwner.shelf.id,
                              { shelfPinCode: e.target.value },
                            ),
                          })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {shelfPinOptions.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.code} — {opt.name} ({opt.priceExclVat} Kč)
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedShelfZoneNode && (
                      <div className="col-span-2 space-y-1.5 rounded border border-emerald-200 bg-white/90 p-2">
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                          <input
                            type="checkbox"
                            checked={selectedShelfZoneNode.system32?.enabled !== false}
                            onChange={(e) =>
                              onChange({
                                ...cabinet,
                                interior: updateZoneSystem32(
                                  interiorRoot,
                                  selectedInteriorOwner.zoneId,
                                  { enabled: e.target.checked },
                                ),
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                          />
                          Systém 32 v zóně police
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="col-span-2">
                            <label
                              className="block text-[10px] text-slate-600"
                              htmlFor="selected-shelf-sys32-range"
                            >
                              Rozsah děr
                            </label>
                            <select
                              id="selected-shelf-sys32-range"
                              value={getSystem32RangePresetValue(selectedShelfZoneNode.system32)}
                              onChange={(e) =>
                                onChange({
                                  ...cabinet,
                                  interior: updateZoneSystem32(
                                    interiorRoot,
                                    selectedInteriorOwner.zoneId,
                                    patchFromSystem32RangePreset(
                                      e.target.value,
                                      selectedShelfZoneNode.system32?.aroundShelfCount,
                                    ),
                                  ),
                                })
                              }
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                            >
                              {SYSTEM32_RANGE_PRESETS.map((preset) => (
                                <option key={preset.value} value={preset.value}>
                                  {preset.label}
                                </option>
                              ))}
                              <option value="around-custom">Vlastní počet nad/pod (±N)</option>
                            </select>
                          </div>

                          {getSystem32RangePresetValue(selectedShelfZoneNode.system32) ===
                            'around-custom' && (
                            <div className="col-span-2">
                              <label
                                className="block text-[10px] text-slate-600"
                                htmlFor="selected-shelf-sys32-around-count"
                              >
                                Děr nad a pod policí (±)
                              </label>
                              <input
                                id="selected-shelf-sys32-around-count"
                                type="number"
                                min={0}
                                max={20}
                                step={1}
                                value={selectedShelfZoneNode.system32?.aroundShelfCount ?? 4}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (!Number.isFinite(v) || v < 0) return;
                                  onChange({
                                    ...cabinet,
                                    interior: updateZoneSystem32(
                                      interiorRoot,
                                      selectedInteriorOwner.zoneId,
                                      {
                                        rangeMode: 'around-shelf',
                                        aroundShelfCount: Math.round(v),
                                      },
                                    ),
                                  });
                                }}
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                              />
                            </div>
                          )}

                          <div className="col-span-2">
                            <label
                              className="block text-[10px] text-slate-600"
                              htmlFor="selected-shelf-sys32-shared"
                            >
                              Sdílená příčka
                            </label>
                            <select
                              id="selected-shelf-sys32-shared"
                              value={
                                selectedShelfZoneNode.system32?.sharedDividerPinMode ??
                                'DEFAULT'
                              }
                              onChange={(e) =>
                                onChange({
                                  ...cabinet,
                                  interior: updateZoneSystem32(
                                    interiorRoot,
                                    selectedInteriorOwner.zoneId,
                                    {
                                      sharedDividerPinMode:
                                        e.target.value === 'DEFAULT'
                                          ? undefined
                                          : (e.target.value as SharedDividerPinMode),
                                    },
                                  ),
                                })
                              }
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                            >
                              <option value="DEFAULT">Výchozí profilu</option>
                              <option value="shallow-8mm">Mělké (8 mm)</option>
                              <option value="through">Průchozí Ø5</option>
                              <option value="stagger-z">Posun Z (+32)</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Per-part CNC joinery settings */}
          {selectedPanelJoints.length > 0 && (
            <div className="mt-2.5 border-t border-emerald-200/80 pt-2">
              <div className="font-semibold text-slate-800">Spojení a vrtání dílce (CNC)</div>
              <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-panel-joinery-type"
                  >
                    Typ spojení dílce
                  </label>
                  <select
                    id="selected-panel-joinery-type"
                    value={selectedPanelJoinerySummary}
                    onChange={(e) => handlePanelJoineryTypeChange(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="DEFAULT">Výchozí ({defaultCabinetMethodLabel})</option>
                    <option value="Viditelná">Excentr + kolík</option>
                    <option value="Skrytá">Konfirmát + kolík</option>
                    {selectedPanelJoinerySummary === 'MIXED' && (
                      <option value="MIXED" disabled>
                        Různé podle jednotlivých rohů
                      </option>
                    )}
                  </select>
                </div>

                {selectedPanelJoints.length > 1 && (
                  <div className="grid grid-cols-2 gap-1.5 sm:col-span-2">
                    {selectedPanelJoints.map((joint) => {
                      const current =
                        cabinet.joinery.jointVisibilityOverrides?.[joint.id] ?? 'DEFAULT';
                      return (
                        <div key={joint.id}>
                          <label
                            className="block text-[10px] text-slate-600"
                            htmlFor={`selected-joint-${joint.id}`}
                          >
                            {joint.label}
                          </label>
                          <select
                            id={`selected-joint-${joint.id}`}
                            value={current}
                            onChange={(e) => {
                              const nextOverrides = {
                                ...(cabinet.joinery.jointVisibilityOverrides ?? {}),
                              };
                              if (e.target.value === 'DEFAULT') {
                                delete nextOverrides[joint.id];
                              } else {
                                nextOverrides[joint.id] = e.target.value as JointVisibility;
                              }
                              updateJoinery({ jointVisibilityOverrides: nextOverrides });
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                          >
                            <option value="DEFAULT">Výchozí</option>
                            <option value="Viditelná">Excentr</option>
                            <option value="Skrytá">Konfirmát</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div>
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-panel-dowel-mode"
                  >
                    Režim kolíků
                  </label>
                  <select
                    id="selected-panel-dowel-mode"
                    value={cabinet.joinery.dowelMode}
                    onChange={(e) => updateJoinery({ dowelMode: e.target.value as DowelMode })}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="kolik-separate">Kolíky zvlášť (kapsa „Jen vrtání“)</option>
                    <option value="kolik-installed">Kolíky nalisované („Kolík 8x35“)</option>
                  </select>
                </div>

                <div>
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-panel-dowel-depth"
                  >
                    Hloubka kapsy kolíku (mm)
                  </label>
                  <input
                    id="selected-panel-dowel-depth"
                    type="number"
                    min={15}
                    max={60}
                    step={1}
                    disabled={cabinet.joinery.dowelMode === 'kolik-installed'}
                    value={cabinet.joinery.dowelEdgeDepthMm}
                    onChange={(e) =>
                      updateJoinery({ dowelEdgeDepthMm: Math.max(10, Number(e.target.value) || 29) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums disabled:opacity-50"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    className="block font-medium text-slate-700"
                    htmlFor="selected-panel-cam-face"
                  >
                    Plocha pro matici excentru
                  </label>
                  <select
                    id="selected-panel-cam-face"
                    value={cabinet.joinery.camHousingFaceMode ?? 'auto'}
                    onChange={(e) =>
                      updateJoinery({
                        camHousingFaceMode: e.target.value as 'auto' | 'horni' | 'spodni',
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="auto">Automaticky (Dno Spodní, jinak Horní)</option>
                    <option value="horni">Vždy Horní</option>
                    <option value="spodni">Vždy Spodní</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Front door controls inside contextual Vybraný dílec card */}
          {selectedFrontOwner?.kind === 'doors' && (() => {
            const baseDoorKey = selectedFrontOwner.panelKey.replace(/-(leva|prava)$/, '');
            const switchDoorCount = (count: 1 | 2) => {
              const isDouble = selectedFrontOwner.doorConfig.openingSide === 'dvoukřídlá';
              if (count === 1 && !isDouble) return;
              if (count === 2 && isDouble) return;
              const nextSide: DoorOpeningSide = count === 2 ? 'dvoukřídlá' : 'levá';
              onChange({
                ...cabinet,
                interior: updateZoneDoorConfig(
                  interiorRoot,
                  selectedFrontOwner.zoneId,
                  { openingSide: nextSide },
                ),
              });
              onSelectPanel?.(
                count === 2
                  ? `${cabinet.id}:${baseDoorKey}-leva`
                  : `${cabinet.id}:${baseDoorKey}`,
              );
            };

            return (
              <div className="mt-2.5 space-y-2 border-t border-emerald-200/80 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">Nastavení dvířek</span>
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectZone(selectedFrontOwner.zoneId);
                      onClearSelectedPanel?.();
                      setActiveTab('fronts');
                    }}
                    className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-medium text-emerald-900 hover:bg-emerald-100"
                  >
                    Otevřít zónu
                  </button>
                </div>

                <div>
                  <span className="block text-[10px] text-slate-600">Počet dvířek v zóně</span>
                  <div
                    className="mt-0.5 grid grid-cols-2 gap-1 rounded border border-slate-300 bg-white p-0.5"
                    role="group"
                    aria-label="Počet dvířek dílce"
                  >
                    <button
                      type="button"
                      aria-pressed={selectedFrontOwner.doorConfig.openingSide !== 'dvoukřídlá'}
                      onClick={() => switchDoorCount(1)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                        selectedFrontOwner.doorConfig.openingSide !== 'dvoukřídlá'
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      1 dvířka
                    </button>
                    <button
                      type="button"
                      aria-pressed={selectedFrontOwner.doorConfig.openingSide === 'dvoukřídlá'}
                      onClick={() => switchDoorCount(2)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                        selectedFrontOwner.doorConfig.openingSide === 'dvoukřídlá'
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      2 dvířka (dvoukřídlá)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {selectedFrontOwner.doorConfig.openingSide !== 'dvoukřídlá' ? (
                    <div>
                      <label
                        className="block text-[10px] text-slate-600"
                        htmlFor="selected-door-opening"
                      >
                        Otevírání
                      </label>
                      <select
                        id="selected-door-opening"
                        value={selectedFrontOwner.doorConfig.openingSide}
                        onChange={(e) =>
                          onChange({
                            ...cabinet,
                            interior: updateZoneDoorConfig(
                              interiorRoot,
                              selectedFrontOwner.zoneId,
                              { openingSide: e.target.value as DoorOpeningSide },
                            ),
                          })
                        }
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                      >
                        <option value="levá">Levá</option>
                        <option value="pravá">Pravá</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <span className="block text-[10px] text-slate-600">Otevírání</span>
                      <div className="mt-0.5 rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-700">
                        Dvoukřídlá
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor="selected-door-gap"
                    >
                      Spára (mm)
                    </label>
                    <input
                      id="selected-door-gap"
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={selectedFrontOwner.doorConfig.gapMm ?? DEFAULT_FRONT_GAP_MM}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 0) {
                          onChange({
                            ...cabinet,
                            interior: updateZoneDoorConfig(
                              interiorRoot,
                              selectedFrontOwner.zoneId,
                              { gapMm: val },
                            ),
                          });
                        }
                      }}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                    />
                  </div>
                </div>

                <FourSideOverlayGrid
                  idPrefix="selected-door"
                  overlays={selectedFrontOwner.doorConfig.overlays}
                  zone={zones.find((z) => z.id === selectedFrontOwner.zoneId)}
                  frontFraming={normalizedFrontFraming}
                  onSyncFraming={handleFrontFramingChange}
                  onChange={(nextOverlays) =>
                    onChange({
                      ...cabinet,
                      interior: updateZoneDoorConfig(interiorRoot, selectedFrontOwner.zoneId, {
                        overlays: nextOverlays,
                      }),
                    })
                  }
                />

                <HandlePlacementEditor
                  idPrefix="selected-door-handle"
                  label="Úchytka dvířek"
                  value={selectedFrontOwner.doorConfig.handle}
                  defaultOrientation="svisle"
                  defaultPosition="horni-roh"
                  hardwareCatalog={resolvedHardwareCatalog}
                  onChange={(nextHandle) =>
                    onChange({
                      ...cabinet,
                      interior: updateZoneDoorConfig(interiorRoot, selectedFrontOwner.zoneId, {
                        handle: nextHandle,
                      }),
                    })
                  }
                />
              </div>
            );
          })()}

          {/* Front/box drawer controls inside contextual Vybraný dílec card */}
          {selectedFrontOwner?.kind === 'drawer' && (() => {
            const ownerZoneCalc = zones.find((z) => z.id === selectedFrontOwner.zoneId);
            const availDepth = ownerZoneCalc
              ? Math.round(
                  computeAvailableDrawerDepthMm({
                    cabinetDepthMm: cabinet.depthMm,
                    zoneMinZ: ownerZoneCalc.bounds3D.minZ,
                    frontThicknessMm: effectiveFrontMaterial.thicknessMm,
                    overlays: selectedFrontOwner.drawersConfig.overlays,
                    frontFraming: normalizedFrontFraming,
                  }),
                )
              : 500;
            const sideHeights = getAvailableDrawerSideHeights(
              selectedFrontOwner.drawersConfig.system,
              resolvedHardwareCatalog,
            );
            const lengths = getAvailableDrawerLengths(
              selectedFrontOwner.drawersConfig.system,
              selectedFrontOwner.drawerItem.sideHeightMm,
              resolvedHardwareCatalog,
            );
            const matchedSlide = selectBestDrawerSlide({
              system: selectedFrontOwner.drawersConfig.system,
              sideHeightMm: selectedFrontOwner.drawerItem.sideHeightMm,
              availableDepthMm: availDepth,
              nominalLengthMm: selectedFrontOwner.drawerItem.nominalLengthMm,
              slideCode: selectedFrontOwner.drawerItem.slideCode,
              hardwareCatalog: resolvedHardwareCatalog,
            });

            return (
              <div className="mt-2.5 space-y-2 border-t border-emerald-200/80 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    Zásuvka #{selectedFrontOwner.drawerIndex + 1} (
                    {selectedFrontOwner.drawersConfig.system === 'strongbox'
                      ? 'StrongBox'
                      : 'Výsuv kolečkový Strong'}
                    )
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectZone(selectedFrontOwner.zoneId);
                        onClearSelectedPanel?.();
                        setActiveTab('fronts');
                      }}
                      className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-medium text-emerald-900 hover:bg-emerald-100"
                    >
                      Otevřít zónu
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({
                          ...cabinet,
                          interior:
                            selectedFrontOwner.drawersConfig.items.length <= 1
                              ? setZoneFront(interiorRoot, selectedFrontOwner.zoneId, undefined)
                              : removeDrawerFromZone(
                                  interiorRoot,
                                  selectedFrontOwner.zoneId,
                                  selectedFrontOwner.drawerItem.id,
                                ),
                        });
                        onClearSelectedPanel?.();
                      }}
                      className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Smazat zásuvku
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor="selected-drawer-side-h"
                    >
                      Bočnice H (mm)
                    </label>
                    <select
                      id="selected-drawer-side-h"
                      value={selectedFrontOwner.drawerItem.sideHeightMm}
                      onChange={(e) =>
                        onChange({
                          ...cabinet,
                          interior: updateDrawerInZone(
                            interiorRoot,
                            selectedFrontOwner.zoneId,
                            selectedFrontOwner.drawerItem.id,
                            {
                              sideHeightMm: Number(e.target.value) as DrawerSideHeightMm,
                              slideCode: undefined,
                            },
                          ),
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                    >
                      {sideHeights.map((h) => (
                        <option key={h} value={h}>
                          {h} mm
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor="selected-drawer-nl"
                    >
                      Výsuv NL (mm)
                    </label>
                    <select
                      id="selected-drawer-nl"
                      value={
                        selectedFrontOwner.drawerItem.nominalLengthMm
                          ? String(selectedFrontOwner.drawerItem.nominalLengthMm)
                          : 'AUTO'
                      }
                      onChange={(e) =>
                        onChange({
                          ...cabinet,
                          interior: updateDrawerInZone(
                            interiorRoot,
                            selectedFrontOwner.zoneId,
                            selectedFrontOwner.drawerItem.id,
                            {
                              nominalLengthMm:
                                e.target.value === 'AUTO' ? undefined : Number(e.target.value),
                              slideCode: undefined,
                            },
                          ),
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                    >
                      <option value="AUTO">Automaticky</option>
                      {lengths.map((len) => (
                        <option key={len} value={String(len)}>
                          {len} mm
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {matchedSlide && (
                  <div className="rounded bg-white px-2 py-1 text-[10px] font-medium text-emerald-900">
                    Zvolený výsuv: {matchedSlide.code} (NL {matchedSlide.lengthMm} mm)
                  </div>
                )}

                {selectedFrontOwner.partRole === 'celo-zasuvky' && (
                  <>
                    <FourSideOverlayGrid
                      idPrefix="selected-drawer"
                      overlays={selectedFrontOwner.drawersConfig.overlays}
                      zone={ownerZoneCalc}
                      frontFraming={normalizedFrontFraming}
                      onSyncFraming={handleFrontFramingChange}
                      onChange={(nextOverlays) =>
                        onChange({
                          ...cabinet,
                          interior: updateZoneDrawersConfig(
                            interiorRoot,
                            selectedFrontOwner.zoneId,
                            { overlays: nextOverlays },
                          ),
                        })
                      }
                    />
                    <HandlePlacementEditor
                      idPrefix="selected-drawer-handle"
                      label="Úchytka čela zásuvky"
                      value={
                        selectedFrontOwner.drawerItem.handle ??
                        selectedFrontOwner.drawersConfig.handle
                      }
                      defaultOrientation="vodorovne"
                      defaultPosition="stred"
                      hardwareCatalog={resolvedHardwareCatalog}
                      onChange={(nextHandle) =>
                        onChange({
                          ...cabinet,
                          interior: updateDrawerInZone(
                            interiorRoot,
                            selectedFrontOwner.zoneId,
                            selectedFrontOwner.drawerItem.id,
                            { handle: nextHandle },
                          ),
                        })
                      }
                    />
                  </>
                )}
              </div>
            );
          })()}

          {/* Per-part ABS edges directly editable */}
          <div className="mt-2.5 border-t border-emerald-200/80 pt-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">ABS hrany dílce</span>
              <button
                type="button"
                onClick={() => handleResetPanelEdges(selectedEntry.key)}
                className="text-[11px] font-medium text-emerald-800 underline hover:text-emerald-950"
              >
                Obnovit výchozí
              </button>
            </div>
            <div className="mt-1.5 grid grid-cols-2 items-end gap-1.5 sm:grid-cols-4">
              {(
                [
                  { field: 'hrana1Mm', label: 'Hrana 1', short: 'H1' },
                  { field: 'hrana2Mm', label: 'Hrana 2', short: 'H2' },
                  { field: 'hrana3Mm', label: 'Hrana 3', short: 'H3' },
                  { field: 'hrana4Mm', label: 'Hrana 4', short: 'H4' },
                ] as const
              ).map(({ field, label, short }) => {
                const overrideVal = cabinet.panelEdgeOverrides?.[selectedEntry.key]?.[field];
                const effectiveVal = selectedEntry.panel.edges[field];
                return (
                  <div key={field}>
                    <label
                      className="block whitespace-nowrap text-[10px] text-slate-600"
                      htmlFor={`selected-panel-${field}`}
                      title={`${label} (${effectiveVal} mm)`}
                    >
                      {short} ({effectiveVal} mm)
                    </label>
                    <select
                      id={`selected-panel-${field}`}
                      value={overrideVal === undefined ? 'DEFAULT' : String(overrideVal)}
                      onChange={(e) =>
                        handlePanelEdgeOverrideChange(selectedEntry.key, field, e.target.value)
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] tabular-nums"
                    >
                      <option value="DEFAULT">Auto</option>
                      {EDGE_OPTIONS.map((v) => (
                        <option key={v} value={String(v)}>
                          {v === 0 ? '0 mm' : `${v} mm`}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Material section for selected part (all roles support isolated per-panel overrides) */}
          <div className="mt-2.5 border-t border-emerald-200/80 pt-2">
            {(() => {
              const role = selectedEntry.panel.role;
              const lookupMaterial = (id?: number): MaterialItem | undefined =>
                typeof id === 'number'
                  ? resolvedMaterialsCatalog.find((m) => m.id === id)
                  : undefined;

              const inheritedMaterial: MaterialItem =
                role === 'zada'
                  ? backMaterial
                  : role === 'dvirka'
                    ? (lookupMaterial(
                        selectedFrontOwner?.kind === 'doors'
                          ? selectedFrontOwner.doorConfig.materialId
                          : undefined,
                      ) ?? effectiveFrontMaterial)
                    : role === 'celo-zasuvky'
                      ? (lookupMaterial(
                          selectedFrontOwner?.kind === 'drawer'
                            ? selectedFrontOwner.drawersConfig.frontMaterialId
                            : undefined,
                        ) ?? effectiveFrontMaterial)
                      : role === 'dno-zasuvky' || role === 'zada-zasuvky'
                        ? (lookupMaterial(
                            selectedFrontOwner?.kind === 'drawer'
                              ? selectedFrontOwner.drawersConfig.drawerMaterialId
                              : undefined,
                          ) ?? effectiveDrawerMaterial)
                        : carcassMaterial;

              const actualMaterial: MaterialItem =
                lookupMaterial(selectedEntry.panel.materialId) ?? inheritedMaterial;
              const isOverridden =
                cabinet.panelMaterialOverrides?.[selectedEntry.key] !== undefined;

              const sharedAction: { label: string; onClick?: () => void } =
                role === 'zada'
                  ? { label: 'Změnit sdílený materiál zad', onClick: onOpenBackMaterialPicker }
                  : role === 'dvirka' || role === 'celo-zasuvky'
                    ? {
                        label: 'Změnit sdílený materiál dvířek a čel',
                        onClick: onOpenFrontMaterialPicker,
                      }
                    : role === 'dno-zasuvky' || role === 'zada-zasuvky'
                      ? {
                          label: 'Změnit sdílený materiál zásuvek',
                          onClick: onOpenDrawerMaterialPicker,
                        }
                      : {
                          label: 'Změnit sdílený materiál korpusu',
                          onClick: onOpenCarcassMaterialPicker,
                        };

              const suggestedThicknessMm =
                role === 'dno-zasuvky' || role === 'zada-zasuvky' ? 16 : undefined;

              return (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase text-slate-500">
                          Materiál dílce
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isOverridden
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-200/80 text-slate-700'
                          }`}
                        >
                          {isOverridden ? 'Vlastní materiál dílce' : 'Zděděný materiál'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-semibold text-slate-900">
                        {actualMaterial.name}
                      </div>
                      <div className="text-[10px] text-slate-600">
                        {actualMaterial.category} · tl. {actualMaterial.thicknessMm} mm
                      </div>
                    </div>
                    <MaterialSampleSwatches material={actualMaterial} size="sm" />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenPanelMaterialPicker && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPanelMaterialPicker({
                            panelKey: selectedEntry.key,
                            panelName: selectedEntry.panel.name,
                            currentMaterialId: actualMaterial.id,
                            inheritedMaterialId: inheritedMaterial.id,
                            suggestedThicknessMm,
                          })
                        }
                        className="rounded border border-emerald-700 bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                      >
                        Změnit materiál jen tohoto dílce
                      </button>
                    )}

                    {isOverridden && onResetPanelMaterial && (
                      <button
                        type="button"
                        onClick={() => onResetPanelMaterial(selectedEntry.key)}
                        className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                      >
                        Obnovit výchozí materiál
                      </button>
                    )}

                    {sharedAction.onClick && (
                      <button
                        type="button"
                        onClick={sharedAction.onClick}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {sharedAction.label}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>
      ) : activeTab === 'interior' ? (
      <InteriorLayoutEditor
        cabinet={cabinet}
        zones={zones}
        carcassThicknessMm={carcassMaterial.thicknessMm}
        hardwareProfile={resolvedProfile}
        hardwareCatalog={resolvedHardwareCatalog}
        selectedZoneId={effectiveSelectedZoneId}
        onSelectZone={handleSelectZone}
        onSelectPanel={onSelectPanel}
        onEditZoneFronts={(zId) => {
          handleSelectZone(zId);
          setActiveTab('fronts');
        }}
        onChangeInterior={(nextInterior) => onChange({ ...cabinet, interior: nextInterior })}
      />
      ) : activeTab === 'fronts' ? (
      <ZoneFrontsEditor
        cabinet={cabinet}
        zones={zones}
        carcassThicknessMm={carcassMaterial.thicknessMm}
        frontMaterial={effectiveFrontMaterial}
        drawerMaterial={effectiveDrawerMaterial}
        hardwareProfile={resolvedProfile}
        hardwareCatalog={resolvedHardwareCatalog}
        selectedZoneId={effectiveSelectedZoneId}
        onSelectZone={handleSelectZone}
        onSelectPanel={onSelectPanel}
        onChangeInterior={(nextInterior) => onChange({ ...cabinet, interior: nextInterior })}
        onSyncFraming={handleFrontFramingChange}
        onOpenFrontMaterialPicker={() => onOpenFrontMaterialPicker?.()}
        onOpenDrawerMaterialPicker={() => onOpenDrawerMaterialPicker?.()}
      />
      ) : (
      <>
      {/* 1. Rozměry a množství */}
      <section className="rounded-lg border border-slate-200 bg-white p-3">
        <h3 className="text-sm font-semibold text-slate-900">Rozměry a označení skříňky</h3>
        <div className="mt-2.5 space-y-2.5">
          <div className="grid grid-cols-4 gap-2.5">
            <div className="col-span-3">
              <label className="block font-medium text-slate-600" htmlFor="cab-name">
                Název skříňky
              </label>
              <input
                id="cab-name"
                type="text"
                value={cabinet.name}
                onChange={(e) => onChange({ ...cabinet, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div className="col-span-1">
              <label className="block whitespace-nowrap font-medium text-slate-600" htmlFor="cab-qty">
                Počet ks
              </label>
              <input
                id="cab-qty"
                type="number"
                min={1}
                step={1}
                value={cabinet.quantity}
                onChange={(e) => updateNumberField('quantity', e.target.value, 1)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block whitespace-nowrap font-medium text-slate-600" htmlFor="cab-width">
                Šířka (mm)
              </label>
              <input
                id="cab-width"
                type="number"
                min={100}
                step={1}
                value={cabinet.widthMm}
                onChange={(e) => updateNumberField('widthMm', e.target.value, 1)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums text-slate-900"
              />
            </div>
            <div>
              <label className="block whitespace-nowrap font-medium text-slate-600" htmlFor="cab-height">
                Výška (mm)
              </label>
              <input
                id="cab-height"
                type="number"
                min={100}
                step={1}
                value={cabinet.heightMm}
                onChange={(e) => updateNumberField('heightMm', e.target.value, 1)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums text-slate-900"
              />
            </div>
            <div>
              <label className="block whitespace-nowrap font-medium text-slate-600" htmlFor="cab-depth">
                Hloubka (mm)
              </label>
              <input
                id="cab-depth"
                type="number"
                min={100}
                step={1}
                value={cabinet.depthMm}
                onChange={(e) => updateNumberField('depthMm', e.target.value, 1)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums text-slate-900"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Materiály */}
      <section className="rounded-lg border border-slate-200 bg-white p-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Materiál korpusu, dvířek, zásuvek a zad
        </h3>
        <div className="mt-2.5 grid grid-cols-1 gap-2.5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium uppercase text-slate-500">Korpus (boky, dno, půda)</div>
            <div className="mt-1.5 flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900">{carcassMaterial.name}</div>
                <div className="mt-0.5 text-slate-600">
                  {carcassMaterial.category} · tl. {carcassMaterial.thicknessMm} mm ·{' '}
                  {carcassMaterial.priceExclVat} Kč/{carcassMaterial.unit}
                  {!carcassMaterial.available && (
                    <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                      NEDOSTUPNÉ
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <MaterialSampleSwatches material={carcassMaterial} size="sm" />
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenCarcassMaterialPicker}
              className="mt-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100"
            >
              Změnit materiál korpusu
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium uppercase text-slate-500">
              Materiál dvířek a čel
            </div>
            <div className="mt-1.5 flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900">
                  {effectiveFrontMaterial.name}
                </div>
                <div className="mt-0.5 text-slate-600">
                  {effectiveFrontMaterial.category} · tl. {effectiveFrontMaterial.thicknessMm} mm ·{' '}
                  {effectiveFrontMaterial.priceExclVat} Kč/{effectiveFrontMaterial.unit}
                  {!effectiveFrontMaterial.available && (
                    <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                      NEDOSTUPNÉ
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <MaterialSampleSwatches material={effectiveFrontMaterial} size="sm" />
              </div>
            </div>
            {onOpenFrontMaterialPicker && (
              <button
                type="button"
                onClick={onOpenFrontMaterialPicker}
                className="mt-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100"
              >
                Změnit materiál dvířek a čel
              </button>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium uppercase text-slate-500">
              Materiál zásuvek (16 mm)
            </div>
            <div className="mt-1.5 flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900">
                  {effectiveDrawerMaterial.name}
                </div>
                <div className="mt-0.5 text-slate-600">
                  {effectiveDrawerMaterial.category} · tl. {effectiveDrawerMaterial.thicknessMm} mm ·{' '}
                  {effectiveDrawerMaterial.priceExclVat} Kč/{effectiveDrawerMaterial.unit}
                  {!effectiveDrawerMaterial.available && (
                    <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                      NEDOSTUPNÉ
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <MaterialSampleSwatches material={effectiveDrawerMaterial} size="sm" />
              </div>
            </div>
            {onOpenDrawerMaterialPicker && (
              <button
                type="button"
                onClick={onOpenDrawerMaterialPicker}
                className="mt-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100"
              >
                Změnit materiál zásuvek
              </button>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium uppercase text-slate-500">Záda skříňky</div>
            <div className="mt-1.5 flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900">{backMaterial.name}</div>
                <div className="mt-0.5 text-slate-600">
                  {backMaterial.category} · tl. {backMaterial.thicknessMm} mm ·{' '}
                  {backMaterial.priceExclVat} Kč/{backMaterial.unit}
                  {!backMaterial.available && (
                    <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                      NEDOSTUPNÉ
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <MaterialSampleSwatches material={backMaterial} size="sm" />
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenBackMaterialPicker}
              className="mt-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-100"
            >
              Změnit materiál zad
            </button>
          </div>
        </div>
      </section>

      {/* 3. Konstrukce korpusu, základny a zad */}
      <section className="rounded-lg border border-slate-200 bg-white p-3">
        <h3 className="text-sm font-semibold text-slate-900">Konstrukce korpusu, soklu a zad</h3>

        <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="block font-medium text-slate-600" htmlFor="cab-base-mode">
              Základna
            </label>
            <select
              id="cab-base-mode"
              value={cabinet.baseMode}
              onChange={(e) => {
                const mode = e.target.value as BaseMode;
                onChange({
                  ...cabinet,
                  baseMode: mode,
                  bottomMode: mode === 'boky-na-zem' ? 'vložené' : cabinet.bottomMode,
                  plinth:
                    mode === 'nozky' && cabinet.plinth.heightMm === 0
                      ? {
                          ...cabinet.plinth,
                          heightMm: PLINTH_LEG_HEIGHT_BY_CODE[cabinet.plinth.legHardwareCode],
                        }
                      : cabinet.plinth,
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="nozky">Soklové nožky</option>
              <option value="boky-na-zem">Boky na zem</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-600" htmlFor="cab-bottom-mode">
              Umístění dna
            </label>
            <select
              id="cab-bottom-mode"
              value={
                cabinet.baseMode === 'boky-na-zem'
                  ? 'vložené'
                  : (cabinet.bottomMode ?? 'vložené')
              }
              onChange={(e) => {
                if (cabinet.baseMode === 'boky-na-zem') return;
                onChange({ ...cabinet, bottomMode: e.target.value as BottomMode });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="vložené">Dno vložené (mezi boky)</option>
              <option value="naložené" disabled={cabinet.baseMode === 'boky-na-zem'}>
                Dno naložené (pod boky)
              </option>
            </select>
            {cabinet.baseMode === 'boky-na-zem' && (
              <p className="mt-1 text-[10px] text-slate-500">
                Při „Boky na zem“ lze použít jen vložené dno.
              </p>
            )}
          </div>

          <div className={cabinet.topMode === 'trnože' ? undefined : 'sm:col-span-2'}>
            <label className="block font-medium text-slate-600" htmlFor="cab-top-mode">
              Horní zakončení
            </label>
            <select
              id="cab-top-mode"
              value={cabinet.topMode}
              onChange={(e) => onChange({ ...cabinet, topMode: e.target.value as TopMode })}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="vložená">Půda vložená</option>
              <option value="naložená">Půda naložená</option>
              <option value="trnože">Horní trnože (přední + zadní)</option>
            </select>
          </div>

          {cabinet.topMode === 'trnože' && (
            <div>
              <label className="block font-medium text-slate-600" htmlFor="cab-trnoz-width">
                Šířka trnože (mm)
              </label>
              <input
                id="cab-trnoz-width"
                type="number"
                min={50}
                step={1}
                value={cabinet.trnozWidthMm}
                onChange={(e) => updateNumberField('trnozWidthMm', e.target.value, 50)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
              />
            </div>
          )}
        </div>

        {/* Outer carcass per-side front framing (vložené / naložené) */}
        <div
          className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
          role="region"
          aria-label="Uložení čel v korpusu (vložené / naložené)"
        >
          <div className="font-semibold text-slate-800">
            Uložení čel v korpusu (vložené / naložené)
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Strany nastavené jako vložené mají plnou hloubku; ostatní stěny a příčky se automaticky
            ustoupí o tloušťku čela + 2 mm.
          </p>

          <div
            className="mt-2 flex flex-wrap gap-1"
            role="group"
            aria-label="Rychlé předvolby uložení čel v korpusu"
          >
            {OUTER_FRAMING_PRESETS.map((preset) => {
              const isActive =
                normalizedFrontFraming.top === preset.framing.top &&
                normalizedFrontFraming.bottom === preset.framing.bottom &&
                normalizedFrontFraming.left === preset.framing.left &&
                normalizedFrontFraming.right === preset.framing.right;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleFrontFramingChange({ ...preset.framing })}
                  className={`rounded border px-2 py-1 text-[11px] font-medium transition ${
                    isActive
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {OUTER_FRAMING_SIDES.map(({ key, label }) => (
              <div key={key}>
                <label
                  className="block text-[11px] text-slate-600"
                  htmlFor={`cab-front-framing-${key}`}
                >
                  {label}
                </label>
                <select
                  id={`cab-front-framing-${key}`}
                  value={normalizedFrontFraming[key]}
                  onChange={(e) =>
                    handleFrontFramingChange({
                      ...normalizedFrontFraming,
                      [key]: e.target.value as OuterCarcassFrontMode,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="naložená">Naložené čelo (ustoupený)</option>
                  <option value="vložená">Vložené čelo (plná hloubka)</option>
                </select>
              </div>
            ))}
          </div>
        </div>

        {/* Plinth details */}
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="font-semibold text-slate-800">
            {cabinet.baseMode === 'nozky' ? 'Soklové nožky a sokl' : 'Sokl při bocích na zem'}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            <div>
              <label className="block whitespace-nowrap text-slate-600" htmlFor="plinth-height">
                Výška soklu (mm)
              </label>
              <input
                id="plinth-height"
                type="number"
                min={0}
                step={1}
                value={cabinet.plinth.heightMm}
                onChange={(e) => updatePlinth({ heightMm: Math.max(0, Number(e.target.value) || 0) })}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
              />
            </div>

            <div>
              <label className="block whitespace-nowrap text-slate-600" htmlFor="plinth-recess">
                Odsazení zepředu (mm)
              </label>
              <input
                id="plinth-recess"
                type="number"
                min={0}
                step={1}
                value={cabinet.plinth.frontRecessMm}
                onChange={(e) =>
                  updatePlinth({ frontRecessMm: Math.max(0, Number(e.target.value) || 0) })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
              />
            </div>

            {cabinet.baseMode === 'boky-na-zem' && cabinet.plinth.includeRearPlinthRail && (
              <div className="col-span-2">
                <label className="block whitespace-nowrap text-slate-600" htmlFor="plinth-rear-recess">
                  Odsazení zadního vlysu zezadu (mm)
                </label>
                <input
                  id="plinth-rear-recess"
                  type="number"
                  min={0}
                  step={1}
                  value={cabinet.plinth.rearRecessMm ?? 50}
                  onChange={(e) =>
                    updatePlinth({ rearRecessMm: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </div>
            )}

            {cabinet.baseMode === 'nozky' && (
              <>
                <div>
                  <label className="block whitespace-nowrap text-slate-600" htmlFor="plinth-leg">
                    Soklová noha
                  </label>
                  <select
                    id="plinth-leg"
                    value={cabinet.plinth.legHardwareCode}
                    onChange={(e) => {
                      const code = e.target.value as CabinetConfig['plinth']['legHardwareCode'];
                      updatePlinth({
                        legHardwareCode: code,
                        heightMm: PLINTH_LEG_HEIGHT_BY_CODE[code],
                      });
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                  >
                    <option value="M0901147">M0901147 (100 mm)</option>
                    <option value="M0901757">M0901757 (120 mm)</option>
                    <option value="M0901148">M0901148 (150 mm)</option>
                  </select>
                </div>

                <div>
                  <label className="block whitespace-nowrap text-slate-600" htmlFor="plinth-clip">
                    Příchytka soklu
                  </label>
                  <select
                    id="plinth-clip"
                    value={cabinet.plinth.clipHardwareCode}
                    onChange={(e) =>
                      updatePlinth({
                        clipHardwareCode: e.target.value as CabinetConfig['plinth']['clipHardwareCode'],
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                  >
                    {(['M0901149', 'M0901150'] as const).map((code) => (
                      <option key={code} value={code}>
                        {PLINTH_CLIP_LABELS[code]}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap gap-4 border-t border-slate-200/80 pt-2">
            <label className="flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={cabinet.plinth.includeFrontPlinthBoard}
                onChange={(e) => updatePlinth({ includeFrontPlinthBoard: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              {cabinet.baseMode === 'nozky' ? 'Přidat soklovou lištu' : 'Přední soklová lišta'}
            </label>

            {cabinet.baseMode === 'boky-na-zem' && (
              <label className="flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(cabinet.plinth.includeRearPlinthRail)}
                  onChange={(e) => updatePlinth({ includeRearPlinthRail: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                />
                Zadní soklový vlys
              </label>
            )}
          </div>
        </div>

        {/* Back panel params */}
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="font-semibold text-slate-800">Uložení zad</div>
          <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className={cabinet.back.mode === 'naložená' ? 'sm:col-span-2' : undefined}>
              <label className="block text-slate-600" htmlFor="back-mode">
                Způsob uložení zad
              </label>
              <select
                id="back-mode"
                value={cabinet.back.mode}
                onChange={(e) => {
                  const mode = e.target.value as BackMode;
                  const nextUseRabbet = mode === 'naložená' ? false : cabinet.back.useEdgeRabbet;
                  const { rabbetWidthMm, rabbetDepthMm } = computeAutoRabbetDimensions(
                    carcassMaterial.thicknessMm,
                    backMaterial.thicknessMm,
                  );
                  updateBack({
                    mode,
                    useEdgeRabbet: nextUseRabbet,
                    ...(nextUseRabbet
                      ? { rabbetWidthMm, rabbetDepthMm }
                      : mode === 'v-drazce'
                        ? { grooveWidthMm: backMaterial.thicknessMm, grooveDepthMm: 12 }
                        : {}),
                  });
                }}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
              >
                <option value="v-drazce">V drážce</option>
                <option value="vložená">Vložená mezi boky</option>
                <option value="naložená">Naložená zezadu</option>
              </select>
            </div>

            {cabinet.back.mode !== 'naložená' && (
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={cabinet.back.useEdgeRabbet}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      const { rabbetWidthMm, rabbetDepthMm } = computeAutoRabbetDimensions(
                        carcassMaterial.thicknessMm,
                        backMaterial.thicknessMm,
                      );
                      updateBack({
                        useEdgeRabbet: checked,
                        ...(checked
                          ? { rabbetWidthMm, rabbetDepthMm }
                          : cabinet.back.mode === 'v-drazce'
                            ? { grooveWidthMm: backMaterial.thicknessMm, grooveDepthMm: 12 }
                            : {}),
                      });
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  Polodrážka (falc) v hraně
                </label>
              </div>
            )}

            {cabinet.back.mode === 'v-drazce' && !cabinet.back.useEdgeRabbet && (
              <>
                <div>
                  <span className="block text-slate-600">Šířka drážky (automaticky)</span>
                  <div
                    className="mt-1 rounded border border-slate-200 bg-slate-100 px-2 py-1 font-semibold tabular-nums text-slate-700"
                    data-testid="back-groove-width-auto"
                  >
                    {cabinet.back.grooveWidthMm} mm (dle tl. zad)
                  </div>
                </div>
                <div>
                  <span className="block text-slate-600">Hloubka drážky (pevně)</span>
                  <div
                    className="mt-1 rounded border border-slate-200 bg-slate-100 px-2 py-1 font-semibold tabular-nums text-slate-700"
                    data-testid="back-groove-depth-fixed"
                  >
                    {cabinet.back.grooveDepthMm} mm
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-slate-600" htmlFor="back-inset">
                    Odsazení zezadu (mm)
                  </label>
                  <input
                    id="back-inset"
                    type="number"
                    min={0}
                    step={1}
                    value={cabinet.back.backInsetMm}
                    onChange={(e) =>
                      updateBack({ backInsetMm: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                  />
                </div>
              </>
            )}

            {cabinet.back.mode !== 'naložená' && cabinet.back.useEdgeRabbet && (
              <>
                <div>
                  <span className="block text-slate-600">Šířka polodrážky (automaticky)</span>
                  <div
                    className="mt-1 rounded border border-slate-200 bg-slate-100 px-2 py-1 font-semibold tabular-nums text-slate-700"
                    data-testid="back-rabbet-width-auto"
                  >
                    {cabinet.back.rabbetWidthMm} mm (dle tl. zad)
                  </div>
                </div>
                <div>
                  <span className="block text-slate-600">Hloubka polodrážky (automaticky)</span>
                  <div
                    className="mt-1 rounded border border-slate-200 bg-slate-100 px-2 py-1 font-semibold tabular-nums text-slate-700"
                    data-testid="back-rabbet-depth-auto"
                  >
                    {cabinet.back.rabbetDepthMm} mm (tl. korpusu − 6 mm)
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 4. Spojování dílců (CNC) */}
      <section className="rounded-lg border border-slate-200 bg-white p-3">
        <h3 className="text-sm font-semibold text-slate-900">Spojování dílců (CNC)</h3>

        <div className="mt-2.5 grid grid-cols-1 gap-2.5">
          <div>
            <label className="block font-medium text-slate-600" htmlFor="joinery-method">
              Výchozí způsob spojení skříňky
            </label>
            <select
              id="joinery-method"
              value={cabinet.joinery.method}
              onChange={(e) => {
                const method = e.target.value as JoineryMethod;
                updateJoinery({
                  method,
                  visibility:
                    method === 'konfirmat'
                      ? 'Skrytá'
                      : method === 'excentr-kolik'
                        ? 'Viditelná'
                        : cabinet.joinery.visibility,
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="excentr-kolik">Excentr + kolík (vnitřní excentry)</option>
              <option value="konfirmat">Konfirmát + kolík (průchozí vrut)</option>
              <option value="kolik">Pouze kolíky 8×35</option>
            </select>
          </div>
        </div>

        <p className="mt-2 text-[11px] text-slate-500">
          Typ spojení konkrétního dílce, režim kolíků a plochu pro matici excentru upravíte po
          kliknutí na vybraný dílec v náhledu.
        </p>

        <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <summary className="cursor-pointer font-semibold text-slate-800">
            Pokročilé parametry roztečí a spojů rohů
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-slate-600">Odsazení od hrany (mm)</label>
              <input
                type="number"
                min={20}
                value={cabinet.joinery.edgeOffsetMm ?? 50}
                onChange={(e) =>
                  updateJoinery({ edgeOffsetMm: Math.max(15, Number(e.target.value) || 50) })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-600">Práh pro středový spoj (mm)</label>
              <input
                type="number"
                min={200}
                value={cabinet.joinery.middleJointThresholdMm ?? 500}
                onChange={(e) =>
                  updateJoinery({
                    middleJointThresholdMm: Math.max(200, Number(e.target.value) || 500),
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-600">Rozteč prvek ↔ kolík (mm)</label>
              <input
                type="number"
                min={16}
                value={cabinet.joinery.fastenerDowelSpacingMm ?? 32}
                onChange={(e) =>
                  updateJoinery({
                    fastenerDowelSpacingMm: Math.max(16, Number(e.target.value) || 32),
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {visibleJoints.map((joint) => {
              const current = cabinet.joinery.jointVisibilityOverrides?.[joint.id] ?? 'DEFAULT';
              return (
                <div key={joint.id}>
                  <label className="block text-[11px] text-slate-600">{joint.label}</label>
                  <select
                    value={current}
                    onChange={(e) => {
                      const nextOverrides = { ...(cabinet.joinery.jointVisibilityOverrides ?? {}) };
                      if (e.target.value === 'DEFAULT') {
                        delete nextOverrides[joint.id];
                      } else {
                        nextOverrides[joint.id] = e.target.value as JointVisibility;
                      }
                      updateJoinery({ jointVisibilityOverrides: nextOverrides });
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="DEFAULT">Výchozí</option>
                    <option value="Viditelná">Excentr + kolík</option>
                    <option value="Skrytá">Konfirmát + kolík</option>
                  </select>
                </div>
              );
            })}
          </div>
        </details>
      </section>

      {/* 5. Orientace vláken a ABS hrany */}
      <section className="rounded-lg border border-slate-200 bg-white p-3">
        <h3 className="text-sm font-semibold text-slate-900">Směr vláken (léta) a ABS hrany</h3>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block font-medium text-slate-600" htmlFor="grain-global">
              Výchozí orientace vláken
            </label>
            <select
              id="grain-global"
              value={cabinet.grainOrientation}
              onChange={(e) =>
                onChange({ ...cabinet, grainOrientation: e.target.value as PanelGrainOrientation })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="svisle">Svisle</option>
              <option value="vodorovne">Vodorovně</option>
              <option value="libovolne">Libovolně</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-600" htmlFor="abs-mode-select">
              Režim ABS hran
            </label>
            <select
              id="abs-mode-select"
              value={isCustomAbs ? 'custom' : 'default'}
              onChange={(e) => {
                if (e.target.value === 'custom') {
                  setForceCustomAbsCabId(cabinet.id);
                } else {
                  setForceCustomAbsCabId(null);
                  onChange({
                    ...cabinet,
                    defaultEdgeBanding: { ...DEFAULT_ABS_EDGES },
                    panelEdgeOverrides: {},
                  });
                }
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="default">Výchozí (zadní 0,45 mm · ostatní 2 mm)</option>
              <option value="custom">Vlastní nastavení ABS hran</option>
            </select>
          </div>
        </div>

        {!isCustomAbs ? (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
            Aktivní výchozí olepení: <strong className="text-slate-900">zadní hrana 0,45 mm</strong>,{' '}
            <strong className="text-slate-900">přední, horní, dolní a boční hrany 2 mm</strong>. Pro
            změnu jednotlivých hran vyberte možnost <em>Vlastní nastavení ABS hran</em>.
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
            <div>
              <label className="block font-medium text-slate-600" htmlFor="abs-front-mm">
                Přední hrana (mm)
              </label>
              <select
                id="abs-front-mm"
                value={cabinet.defaultEdgeBanding.frontMm}
                onChange={(e) =>
                  onChange({
                    ...cabinet,
                    defaultEdgeBanding: {
                      ...cabinet.defaultEdgeBanding,
                      frontMm: Number(e.target.value) as EdgeBandingThicknessMm,
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
              >
                {EDGE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v === 0 ? 'Bez hrany (0 mm)' : `${v} mm`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600" htmlFor="abs-back-mm">
                Zadní hrana (mm)
              </label>
              <select
                id="abs-back-mm"
                value={cabinet.defaultEdgeBanding.backMm}
                onChange={(e) =>
                  onChange({
                    ...cabinet,
                    defaultEdgeBanding: {
                      ...cabinet.defaultEdgeBanding,
                      backMm: Number(e.target.value) as EdgeBandingThicknessMm,
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
              >
                {EDGE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v === 0 ? 'Bez hrany (0 mm)' : `${v} mm`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600" htmlFor="abs-top-left-mm">
                Horní / levá (mm)
              </label>
              <select
                id="abs-top-left-mm"
                value={cabinet.defaultEdgeBanding.topOrLeftMm}
                onChange={(e) =>
                  onChange({
                    ...cabinet,
                    defaultEdgeBanding: {
                      ...cabinet.defaultEdgeBanding,
                      topOrLeftMm: Number(e.target.value) as EdgeBandingThicknessMm,
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
              >
                {EDGE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v === 0 ? 'Bez hrany (0 mm)' : `${v} mm`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600" htmlFor="abs-bottom-right-mm">
                Dolní / pravá (mm)
              </label>
              <select
                id="abs-bottom-right-mm"
                value={cabinet.defaultEdgeBanding.bottomOrRightMm}
                onChange={(e) =>
                  onChange({
                    ...cabinet,
                    defaultEdgeBanding: {
                      ...cabinet.defaultEdgeBanding,
                      bottomOrRightMm: Number(e.target.value) as EdgeBandingThicknessMm,
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
              >
                {EDGE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v === 0 ? 'Bez hrany (0 mm)' : `${v} mm`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Per-panel grain overrides (and per-panel ABS overrides when Custom ABS mode is active) */}
        <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <summary className="cursor-pointer font-semibold text-slate-800">
            {isCustomAbs
              ? 'Směr vláken a vlastní ABS hrany pro jednotlivé dílce'
              : 'Směr vláken pro jednotlivé dílce'}
          </summary>

          <div className="mt-3">
            <div className="font-medium text-slate-700">Orientace vláken podle dílce</div>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {GRAIN_ROLES.map(({ role, label }) => {
                const value = cabinet.panelGrainOverrides[role] ?? 'DEFAULT';
                return (
                  <div key={role}>
                    <label className="block text-[11px] text-slate-600" htmlFor={`grain-role-${role}`}>
                      {label}
                    </label>
                    <select
                      id={`grain-role-${role}`}
                      value={value}
                      onChange={(e) => {
                        const next = { ...cabinet.panelGrainOverrides };
                        if (e.target.value === 'DEFAULT') {
                          delete next[role];
                        } else {
                          next[role] = e.target.value as PanelGrainOrientation;
                        }
                        onChange({ ...cabinet, panelGrainOverrides: next });
                      }}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                    >
                      <option value="DEFAULT">Výchozí</option>
                      <option value="svisle">Svisle</option>
                      <option value="vodorovne">Vodorovně</option>
                      <option value="libovolne">Libovolně</option>
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {isCustomAbs && activeEdgeEntry && (
            <div className="mt-4 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="font-medium text-slate-700" htmlFor="edge-override-panel">
                    ABS hrany dílce:
                  </label>
                  <select
                    id="edge-override-panel"
                    value={activeEdgeEntry.key}
                    onChange={(e) => setSelectedEdgePanelKey(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
                  >
                    {panelEntries.map(({ key, panel }) => (
                      <option key={key} value={key}>
                        {panel.name} ({panel.lengthMm} × {panel.widthMm} mm)
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => handleResetPanelEdges(activeEdgeEntry.key)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Obnovit výchozí hrany dílce
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2">
                {(
                  [
                    { field: 'hrana1Mm', label: 'Hrana 1 (spodní Y=0)' },
                    { field: 'hrana2Mm', label: 'Hrana 2 (pravá X=Délka)' },
                    { field: 'hrana3Mm', label: 'Hrana 3 (horní Y=Šířka)' },
                    { field: 'hrana4Mm', label: 'Hrana 4 (levá X=0)' },
                  ] as const
                ).map(({ field, label }) => {
                  const overrideVal = cabinet.panelEdgeOverrides?.[activeEdgeEntry.key]?.[field];
                  const effectiveVal = activeEdgeEntry.panel.edges[field];
                  return (
                    <div key={field}>
                      <label className="block text-[11px] text-slate-600" htmlFor={`edge-override-${field}`}>
                        {label} <span className="text-slate-400">(akt. {effectiveVal} mm)</span>
                      </label>
                      <select
                        id={`edge-override-${field}`}
                        value={overrideVal === undefined ? 'DEFAULT' : String(overrideVal)}
                        onChange={(e) =>
                          handlePanelEdgeOverrideChange(activeEdgeEntry.key, field, e.target.value)
                        }
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="DEFAULT">Automaticky ({effectiveVal} mm)</option>
                        {EDGE_OPTIONS.map((v) => (
                          <option key={v} value={String(v)}>
                            {v === 0 ? '0 mm (bez hrany)' : `${v} mm`}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </details>
      </section>
      </>
      )}
      </div>
    </div>
  );
}
