import { useMemo } from 'react';
import {
  addDrawerToZone,
  type CalculatedZone,
  computeAvailableDrawerDepthMm,
  computeEdgeOverlayExtensionMm,
  computeHingeCountForHeight,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createEmptyInteriorZone,
  createSmartZoneOverlaysForFraming,
  DEFAULT_FRONT_GAP_MM,
  findLayoutNodeById,
  getAvailableDrawerLengths,
  getAvailableDrawerSideHeights,
  isSharedInteriorDividerPanelId,
  listHandleOptions,
  listHingeOptions,
  normalizeOuterCarcassFrontFraming,
  removeDrawerFromZone,
  selectBestDrawerSlide,
  setZoneFront,
  updateDrawerInZone,
  updateZoneDoorConfig,
  updateZoneDrawersConfig,
} from '../engine';
import type {
  CabinetConfig,
  DoorMountType,
  DoorOpeningSide,
  DrawerSideHeightMm,
  DrawerSystemKind,
  FourSideOverlay,
  HandleOrientation,
  HandlePlacement,
  HandlePositionPreset,
  HardwareItem,
  HardwareProfile,
  LayoutNode,
  LayoutZoneNode,
  MaterialItem,
  OuterCarcassFrontFraming,
  SplitSizingMode,
  ZoneDrawerItem,
  ZoneFrontConfig,
} from '../types/cabinet';
import { collectFrontPanelKeyMap } from '../utils/storage';

const DEFAULT_UI_FRONT_GAP_MM = 3;

function getZoneWallPanelIdForEdge(
  zone: CalculatedZone,
  edge: keyof FourSideOverlay,
): string | null {
  switch (edge) {
    case 'top':
      return zone.topWallPanelId;
    case 'bottom':
      return zone.bottomWallPanelId;
    case 'left':
      return zone.leftWallPanelId;
    case 'right':
      return zone.rightWallPanelId;
  }
}

function detectOuterWallFramingMismatches(
  zone: CalculatedZone | null | undefined,
  overlays: FourSideOverlay,
  framing: OuterCarcassFrontFraming,
): Array<keyof FourSideOverlay> {
  if (!zone) return [];
  const mismatched: Array<keyof FourSideOverlay> = [];
  for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
    const wallId = getZoneWallPanelIdForEdge(zone, edge);
    if (isSharedInteriorDividerPanelId(wallId)) continue;
    const frontIsInset = overlays[edge] === 'vložená';
    const carcassIsInset = framing[edge] === 'vložená';
    if (frontIsInset !== carcassIsInset) {
      mismatched.push(edge);
    }
  }
  return mismatched;
}

const MOUNT_TYPE_OPTIONS: Array<{ value: DoorMountType; label: string }> = [
  { value: 'naložená', label: 'Naložená' },
  { value: 'polonaložená', label: 'Polonaložená' },
  { value: 'vložená', label: 'Vložená' },
];

const OVERLAY_EDGES: Array<{ key: keyof FourSideOverlay; label: string }> = [
  { key: 'top', label: 'Horní hrana' },
  { key: 'bottom', label: 'Dolní hrana' },
  { key: 'left', label: 'Levá hrana' },
  { key: 'right', label: 'Pravá hrana' },
];

const HANDLE_POSITION_OPTIONS: Array<{ value: HandlePositionPreset; label: string }> = [
  { value: 'horni-roh', label: 'Horní roh' },
  { value: 'dolni-roh', label: 'Dolní roh' },
  { value: 'stred-hrany', label: 'Střed otevírací hrany' },
  { value: 'stred', label: 'Střed dílce' },
];

interface FourSideOverlayGridProps {
  idPrefix: string;
  overlays: FourSideOverlay;
  zone?: CalculatedZone | null;
  frontFraming?: OuterCarcassFrontFraming;
  onSyncFraming?: (nextFraming: OuterCarcassFrontFraming) => void;
  onChange: (next: FourSideOverlay) => void;
}

export function FourSideOverlayGrid({
  idPrefix,
  overlays,
  zone,
  frontFraming,
  onSyncFraming,
  onChange,
}: FourSideOverlayGridProps) {
  const normFraming = normalizeOuterCarcassFrontFraming(frontFraming);
  const dividerOverlapWarning = Boolean(
    zone &&
      ((isSharedInteriorDividerPanelId(zone.topWallPanelId) && overlays.top === 'naložená') ||
        (isSharedInteriorDividerPanelId(zone.bottomWallPanelId) && overlays.bottom === 'naložená') ||
        (isSharedInteriorDividerPanelId(zone.leftWallPanelId) && overlays.left === 'naložená') ||
        (isSharedInteriorDividerPanelId(zone.rightWallPanelId) && overlays.right === 'naložená')),
  );
  const framingMismatches = detectOuterWallFramingMismatches(zone, overlays, normFraming);

  const handleSyncCarcassToOverlays = () => {
    if (!zone || !onSyncFraming) return;
    const nextFraming: OuterCarcassFrontFraming = { ...normFraming };
    for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
      const wallId = getZoneWallPanelIdForEdge(zone, edge);
      if (isSharedInteriorDividerPanelId(wallId)) continue;
      nextFraming[edge] = overlays[edge] === 'vložená' ? 'vložená' : 'naložená';
    }
    onSyncFraming(nextFraming);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-[11px] font-semibold text-slate-700">
          Přesah na 4 stranách
        </span>
        <div className="flex items-center gap-1">
          {MOUNT_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(createDefaultFourSideOverlay(opt.value))}
              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
            >
              Vše {opt.label.toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {OVERLAY_EDGES.map(({ key, label }) => {
          const selectId = `${idPrefix}-overlay-${key}`;
          return (
            <div key={key}>
              <label className="block text-[10px] text-slate-600" htmlFor={selectId}>
                {label}
              </label>
              <select
                id={selectId}
                value={overlays[key]}
                onChange={(e) =>
                  onChange({
                    ...overlays,
                    [key]: e.target.value as DoorMountType,
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
              >
                {MOUNT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      {dividerOverlapWarning && zone && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
          <span>
            Na sdílené příčce je nastavena plně naložená hrana — čela sousedních zón se mohou
            překrývat.
          </span>
          <button
            type="button"
            onClick={() => onChange(createSmartZoneOverlaysForFraming(zone, normFraming))}
            className="rounded border border-amber-400 bg-white px-1.5 py-0.5 font-semibold text-amber-950 hover:bg-amber-100"
          >
            Nastavit polonaloženou na příčce
          </button>
        </div>
      )}

      {framingMismatches.length > 0 && zone && onSyncFraming && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
          <span>
            Uložení čela na obvodové stěně neodpovídá hloubce korpusu (vložené / naložené) —
            přizpůsobte korpus pro odstranění 3D kolize.
          </span>
          <button
            type="button"
            onClick={handleSyncCarcassToOverlays}
            className="rounded border border-amber-400 bg-white px-1.5 py-0.5 font-semibold text-amber-950 hover:bg-amber-100"
          >
            Přizpůsobit korpus tomuto uložení
          </button>
        </div>
      )}
    </div>
  );
}

interface HandlePlacementEditorProps {
  idPrefix: string;
  label: string;
  value: HandlePlacement | undefined;
  defaultOrientation: HandleOrientation;
  defaultPosition: HandlePositionPreset;
  hardwareCatalog: HardwareItem[];
  onChange: (next: HandlePlacement | undefined) => void;
}

export function HandlePlacementEditor({
  idPrefix,
  label,
  value,
  defaultOrientation,
  defaultPosition,
  hardwareCatalog,
  onChange,
}: HandlePlacementEditorProps) {
  const handleOptions = useMemo(() => listHandleOptions(hardwareCatalog), [hardwareCatalog]);
  const currentCode = value?.handleCode ?? null;
  const selectedItem = currentCode
    ? handleOptions.find((h) => h.code === currentCode) ?? null
    : null;
  const isTwoHoleHandle = (selectedItem?.specs.mountingSpacingMm ?? 0) > 0;
  const orientation = value?.orientation ?? defaultOrientation;
  const position = value?.position ?? defaultPosition;

  const patchHandle = (patch: Partial<HandlePlacement>) => {
    onChange({
      handleCode: currentCode,
      orientation,
      position,
      edgeOffsetXMm: value?.edgeOffsetXMm ?? 40,
      edgeOffsetYMm: value?.edgeOffsetYMm ?? 50,
      ...patch,
    });
  };

  return (
    <div className="space-y-1.5 rounded border border-slate-200 bg-slate-50/70 p-2">
      <div>
        <label className="block text-[11px] font-semibold text-slate-700" htmlFor={`${idPrefix}-code`}>
          {label}
        </label>
        <select
          id={`${idPrefix}-code`}
          value={currentCode ?? 'NONE'}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === 'NONE') {
              onChange(undefined);
              return;
            }
            patchHandle({ handleCode: raw });
          }}
          className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
        >
          <option value="NONE">Bez úchytky</option>
          {handleOptions.map((item) => (
            <option key={item.code} value={item.code}>
              {item.code} — {item.name} ({item.priceExclVat} Kč)
            </option>
          ))}
        </select>
      </div>

      {currentCode && (
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label
              className="block text-[10px] text-slate-600"
              htmlFor={`${idPrefix}-orientation`}
            >
              Orientace úchytky
            </label>
            <select
              id={`${idPrefix}-orientation`}
              value={orientation}
              disabled={!isTwoHoleHandle}
              onChange={(e) =>
                patchHandle({ orientation: e.target.value as HandleOrientation })
              }
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] disabled:opacity-50"
            >
              <option value="svisle">Svisle</option>
              <option value="vodorovne">Vodorovně</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] text-slate-600" htmlFor={`${idPrefix}-position`}>
              Umístění na ploše
            </label>
            <select
              id={`${idPrefix}-position`}
              value={position}
              onChange={(e) =>
                patchHandle({ position: e.target.value as HandlePositionPreset })
              }
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
            >
              {HANDLE_POSITION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {position !== 'stred' && (
            <>
              <div>
                <label
                  className="block text-[10px] text-slate-600"
                  htmlFor={`${idPrefix}-offset-x`}
                >
                  Odsazení od hrany X (mm)
                </label>
                <input
                  id={`${idPrefix}-offset-x`}
                  type="number"
                  min={10}
                  step={5}
                  value={value?.edgeOffsetXMm ?? 40}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (Number.isFinite(num) && num >= 0) {
                      patchHandle({ edgeOffsetXMm: Math.round(num) });
                    }
                  }}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                />
              </div>

              {(position === 'horni-roh' || position === 'dolni-roh') && (
                <div>
                  <label
                    className="block text-[10px] text-slate-600"
                    htmlFor={`${idPrefix}-offset-y`}
                  >
                    Odsazení od hrany Y (mm)
                  </label>
                  <input
                    id={`${idPrefix}-offset-y`}
                    type="number"
                    min={10}
                    step={5}
                    value={value?.edgeOffsetYMm ?? 50}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      if (Number.isFinite(num) && num >= 0) {
                        patchHandle({ edgeOffsetYMm: Math.round(num) });
                      }
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface ZoneFrontsEditorProps {
  cabinet: CabinetConfig;
  zones: CalculatedZone[];
  carcassThicknessMm: number;
  frontMaterial: MaterialItem;
  drawerMaterial: MaterialItem;
  hardwareProfile: HardwareProfile;
  hardwareCatalog: HardwareItem[];
  selectedZoneId: string;
  onSelectZone: (zoneId: string) => void;
  onSelectPanel?: (panelId: string) => void;
  onChangeInterior: (nextInterior: LayoutNode) => void;
  onSyncFraming?: (nextFraming: OuterCarcassFrontFraming) => void;
  onOpenFrontMaterialPicker: () => void;
  onOpenDrawerMaterialPicker: () => void;
}

function summarizeZoneFrontBadge(front?: ZoneFrontConfig): string {
  if (!front) return 'Bez čela';
  if (front.kind === 'doors') {
    return front.openingSide === 'dvoukřídlá'
      ? 'Dvoukřídlá dvířka'
      : `Dvířka (${front.openingSide})`;
  }
  return `Zásuvky (${front.items.length}×)`;
}

export function ZoneFrontsEditor({
  cabinet,
  zones,
  carcassThicknessMm,
  frontMaterial,
  drawerMaterial,
  hardwareProfile,
  hardwareCatalog,
  selectedZoneId,
  onSelectZone,
  onSelectPanel,
  onChangeInterior,
  onSyncFraming,
  onOpenFrontMaterialPicker,
  onOpenDrawerMaterialPicker,
}: ZoneFrontsEditorProps) {
  const root: LayoutNode = useMemo(
    () => cabinet.interior ?? createEmptyInteriorZone(),
    [cabinet.interior],
  );
  const normalizedFrontFraming = normalizeOuterCarcassFrontFraming(cabinet.frontFraming);

  const activeZoneCalc = zones.find((z) => z.id === selectedZoneId) ?? zones[0] ?? null;
  const activeZoneNodeRaw = activeZoneCalc
    ? findLayoutNodeById(root, activeZoneCalc.id)
    : null;
  const activeZoneNode: LayoutZoneNode | null =
    activeZoneNodeRaw && activeZoneNodeRaw.kind === 'zone' ? activeZoneNodeRaw : null;

  const frontPanelMap = useMemo(() => collectFrontPanelKeyMap(root), [root]);
  const hingeOptions = useMemo(() => listHingeOptions(hardwareCatalog), [hardwareCatalog]);
  const plateOptions = useMemo(
    () =>
      hardwareCatalog.filter(
        (item) => item.category === 'Panty' && item.name.toLowerCase().includes('podložka'),
      ),
    [hardwareCatalog],
  );

  const schematicBounds = useMemo(() => {
    if (zones.length === 0) return null;
    const minX = Math.min(...zones.map((z) => z.bounds3D.minX));
    const maxX = Math.max(...zones.map((z) => z.bounds3D.maxX));
    const minY = Math.min(...zones.map((z) => z.bounds3D.minY));
    const maxY = Math.max(...zones.map((z) => z.bounds3D.maxY));
    return {
      minX,
      maxX,
      minY,
      maxY,
      spanX: Math.max(1, maxX - minX),
      spanY: Math.max(1, maxY - minY),
    };
  }, [zones]);

  const activeFront = activeZoneNode?.front;
  const activeZoneIdx = activeZoneCalc
    ? zones.findIndex((z) => z.id === activeZoneCalc.id)
    : -1;

  const activeZonePanelEntries = useMemo(() => {
    if (!activeZoneCalc) return [];
    return Array.from(frontPanelMap.values()).filter(
      (entry) => entry.zoneId === activeZoneCalc.id,
    );
  }, [frontPanelMap, activeZoneCalc]);

  const estimatedOuterHeightMm = useMemo(() => {
    if (!activeZoneCalc || !activeFront) return activeZoneCalc?.clearHeightMm ?? 0;
    const gapMm = Math.max(0, activeFront.gapMm ?? DEFAULT_FRONT_GAP_MM);
    const extBottom = computeEdgeOverlayExtensionMm(
      activeFront.overlays.bottom,
      carcassThicknessMm,
      gapMm,
    );
    const extTop = computeEdgeOverlayExtensionMm(
      activeFront.overlays.top,
      carcassThicknessMm,
      gapMm,
    );
    return Math.round(activeZoneCalc.clearHeightMm + extBottom + extTop);
  }, [activeZoneCalc, activeFront, carcassThicknessMm]);

  const handleFrontKindSwitch = (nextKind: 'none' | 'doors' | 'drawers') => {
    if (!activeZoneCalc) return;
    if (nextKind === 'none') {
      onChangeInterior(setZoneFront(root, activeZoneCalc.id, undefined));
      return;
    }
    const smartOverlays = createSmartZoneOverlaysForFraming(activeZoneCalc, normalizedFrontFraming);
    if (nextKind === 'doors') {
      if (activeFront?.kind === 'doors') return;
      onChangeInterior(
        setZoneFront(
          root,
          activeZoneCalc.id,
          createDefaultZoneDoorConfig({
            overlays: smartOverlays,
            gapMm: DEFAULT_UI_FRONT_GAP_MM,
          }),
        ),
      );
      return;
    }
    if (activeFront?.kind === 'drawers') return;
    const defaultSystem = hardwareProfile.defaultDrawerSystem ?? 'strongbox';
    const defaultSideH: DrawerSideHeightMm = defaultSystem === 'strongbox' ? 140 : 118;
    const smallSideH: DrawerSideHeightMm = 86;
    const defaultItems: ZoneDrawerItem[] =
      activeZoneCalc.clearHeightMm >= 450
        ? [
            { id: `${activeZoneCalc.id}-drawer-1`, heightValue: 1, sideHeightMm: defaultSideH },
            { id: `${activeZoneCalc.id}-drawer-2`, heightValue: 1, sideHeightMm: defaultSideH },
            { id: `${activeZoneCalc.id}-drawer-3`, heightValue: 1, sideHeightMm: smallSideH },
          ]
        : activeZoneCalc.clearHeightMm >= 220
          ? [
              {
                id: `${activeZoneCalc.id}-drawer-1`,
                heightValue: 1,
                sideHeightMm:
                  activeZoneCalc.clearHeightMm >= 320 ? defaultSideH : smallSideH,
              },
              { id: `${activeZoneCalc.id}-drawer-2`, heightValue: 1, sideHeightMm: smallSideH },
            ]
          : [{ id: `${activeZoneCalc.id}-drawer-1`, heightValue: 1, sideHeightMm: smallSideH }];
    onChangeInterior(
      setZoneFront(
        root,
        activeZoneCalc.id,
        createDefaultZoneDrawersConfig({
          system: defaultSystem,
          overlays: smartOverlays,
          gapMm: DEFAULT_UI_FRONT_GAP_MM,
          items: defaultItems,
        }),
      ),
    );
  };

  return (
    <section
      className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3"
      aria-label="Dvířka a zásuvky po zónách"
    >
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Dvířka a zásuvky</h3>
        <p className="text-[11px] text-slate-500">
          Nastavte dvířka nebo výsuvy pro jednotlivé zóny skříňky
        </p>
      </div>

      {/* Material quick cards for fronts and 16mm drawer boxes */}
      <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase text-slate-500">
              Materiál dvířek a čel
            </div>
            <div className="truncate text-[11px] font-semibold text-slate-900">
              {frontMaterial.name} ({frontMaterial.thicknessMm} mm)
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenFrontMaterialPicker}
            className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
          >
            Změnit
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-1.5">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase text-slate-500">
              Materiál zásuvek (16 mm)
            </div>
            <div className="truncate text-[11px] font-semibold text-slate-900">
              {drawerMaterial.name} ({drawerMaterial.thicknessMm} mm)
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenDrawerMaterialPicker}
            className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
          >
            Změnit
          </button>
        </div>
      </div>

      {/* Interactive zone selector */}
      {schematicBounds && zones.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-slate-500">
            <span>Zóna pro osazení čela</span>
            <span className="tabular-nums">Počet zón: {zones.length}</span>
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Výběr zóny pro dvířka a zásuvky">
            {zones.map((zone, idx) => {
              const nodeRaw = findLayoutNodeById(root, zone.id);
              const nodeFront =
                nodeRaw && nodeRaw.kind === 'zone' ? nodeRaw.front : undefined;
              const active = activeZoneCalc?.id === zone.id;
              return (
                <button
                  key={zone.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectZone(zone.id)}
                  className={`rounded border px-2 py-1 text-left text-[11px] transition ${
                    active
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="font-semibold tabular-nums">
                    Z{idx + 1} · {Math.round(zone.clearWidthMm)}×{Math.round(zone.clearHeightMm)}
                  </span>
                  <span
                    className={`ml-1.5 rounded px-1 py-0.2 text-[10px] font-semibold ${
                      active
                        ? 'bg-emerald-900/40 text-white'
                        : nodeFront
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {summarizeZoneFrontBadge(nodeFront)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeZoneCalc && activeZoneNode && (
        <div
          className="space-y-2.5 rounded-lg border border-emerald-200 bg-emerald-50/35 p-2.5"
          aria-label="Konfigurace čela vybrané zóny"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold text-slate-900">
              Zóna Z{activeZoneIdx + 1}
              <span className="ml-1.5 font-normal tabular-nums text-slate-600">
                {Math.round(activeZoneCalc.clearWidthMm)} ×{' '}
                {Math.round(activeZoneCalc.clearHeightMm)} ×{' '}
                {Math.round(activeZoneCalc.clearDepthMm)} mm
              </span>
            </span>
          </div>

          <div
            className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="Typ čela v zóně"
          >
            {(
              [
                { id: 'none', label: 'Bez čela' },
                { id: 'doors', label: 'Dvířka' },
                { id: 'drawers', label: 'Zásuvky' },
              ] as const
            ).map((opt) => {
              const isSelected =
                (opt.id === 'none' && !activeFront) ||
                (opt.id === 'doors' && activeFront?.kind === 'doors') ||
                (opt.id === 'drawers' && activeFront?.kind === 'drawers');
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleFrontKindSwitch(opt.id)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                    isSelected
                      ? 'bg-emerald-700 text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Door configuration */}
          {activeFront?.kind === 'doors' && (
            <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-2.5">
              <div>
                <span className="block text-[11px] font-medium text-slate-700">
                  Počet dvířek v zóně
                </span>
                <div
                  className="mt-0.5 grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5"
                  role="group"
                  aria-label="Počet dvířek v zóně"
                >
                  <button
                    type="button"
                    aria-pressed={activeFront.openingSide !== 'dvoukřídlá'}
                    onClick={() => {
                      if (activeFront.openingSide === 'dvoukřídlá') {
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, {
                            openingSide: 'levá',
                          }),
                        );
                      }
                    }}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                      activeFront.openingSide !== 'dvoukřídlá'
                        ? 'bg-emerald-700 text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    1 dvířka (jednokřídlá)
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeFront.openingSide === 'dvoukřídlá'}
                    onClick={() =>
                      onChangeInterior(
                        updateZoneDoorConfig(root, activeZoneCalc.id, {
                          openingSide: 'dvoukřídlá',
                        }),
                      )
                    }
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                      activeFront.openingSide === 'dvoukřídlá'
                        ? 'bg-emerald-700 text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    2 dvířka (dvoukřídlá)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {activeFront.openingSide !== 'dvoukřídlá' ? (
                  <div>
                    <label
                      className="block text-[11px] font-medium text-slate-700"
                      htmlFor="door-opening-side"
                    >
                      Otevírání dvířek
                    </label>
                    <select
                      id="door-opening-side"
                      value={activeFront.openingSide}
                      onChange={(e) =>
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, {
                            openingSide: e.target.value as DoorOpeningSide,
                          }),
                        )
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="levá">Levá (panty vlevo)</option>
                      <option value="pravá">Pravá (panty vpravo)</option>
                    </select>
                  </div>
                ) : (
                  <div className="flex flex-col justify-end">
                    <span className="block text-[10px] text-slate-500">Otevírání</span>
                    <div className="mt-0.5 rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] font-medium text-slate-700">
                      Panty vlevo i vpravo
                    </div>
                  </div>
                )}

                <div>
                  <label
                    className="block text-[11px] font-medium text-slate-700"
                    htmlFor="door-gap-mm"
                  >
                    Spára / mezera (mm)
                  </label>
                  <input
                    id="door-gap-mm"
                    type="number"
                    min={0}
                    max={10}
                    step={0.5}
                    value={activeFront.gapMm ?? DEFAULT_FRONT_GAP_MM}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0) {
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, { gapMm: val }),
                        );
                      }
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                  />
                </div>
              </div>

              <FourSideOverlayGrid
                idPrefix="door"
                overlays={activeFront.overlays}
                zone={activeZoneCalc}
                frontFraming={normalizedFrontFraming}
                onSyncFraming={onSyncFraming}
                onChange={(nextOverlays) =>
                  onChangeInterior(
                    updateZoneDoorConfig(root, activeZoneCalc.id, { overlays: nextOverlays }),
                  )
                }
              />

              <div className="space-y-2 border-t border-slate-200 pt-2">
                <div className="text-[11px] font-semibold text-slate-800">Panty a podložky</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="col-span-2">
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor="door-hinge-code"
                    >
                      Typ pantu
                    </label>
                    <select
                      id="door-hinge-code"
                      value={activeFront.hingeCode ?? 'AUTO'}
                      onChange={(e) =>
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, {
                            hingeCode:
                              e.target.value === 'AUTO' ? undefined : e.target.value,
                          }),
                        )
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="AUTO">Automaticky dle přesahu</option>
                      {hingeOptions.map((h) => (
                        <option key={h.code} value={h.code}>
                          {h.code} — {h.name} ({h.priceExclVat} Kč)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor="door-plate-code"
                    >
                      Podložka pantu
                    </label>
                    <select
                      id="door-plate-code"
                      disabled={activeFront.hingeCode === hardwareProfile.hingeEntryCode}
                      value={activeFront.mountingPlateCode ?? 'AUTO'}
                      onChange={(e) =>
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, {
                            mountingPlateCode:
                              e.target.value === 'AUTO' ? undefined : e.target.value,
                          }),
                        )
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] disabled:opacity-50"
                    >
                      <option value="AUTO">Automaticky (H0 / H2)</option>
                      {plateOptions.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor="door-hinge-count"
                    >
                      Pantů na křídlo
                    </label>
                    <select
                      id="door-hinge-count"
                      value={activeFront.hingeCount ? String(activeFront.hingeCount) : 'AUTO'}
                      onChange={(e) =>
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, {
                            hingeCount:
                              e.target.value === 'AUTO' ? undefined : Number(e.target.value),
                          }),
                        )
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="AUTO">
                        Auto ({computeHingeCountForHeight(estimatedOuterHeightMm)} ks)
                      </option>
                      {[2, 3, 4, 5].map((cnt) => (
                        <option key={cnt} value={String(cnt)}>
                          {cnt} ks
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="col-span-2 flex items-center gap-1.5 text-[11px] text-slate-700">
                    <input
                      type="checkbox"
                      checked={
                        activeFront.includeHingeCaps ?? hardwareProfile.includeHingeCaps
                      }
                      onChange={(e) =>
                        onChangeInterior(
                          updateZoneDoorConfig(root, activeZoneCalc.id, {
                            includeHingeCaps: e.target.checked,
                          }),
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                    />
                    Přidat krytky pantů ({hardwareProfile.hingeCupCapCode} +{' '}
                    {hardwareProfile.hingeArmCapCode})
                  </label>
                </div>
              </div>

              <HandlePlacementEditor
                idPrefix="door-handle"
                label="Úchytka dvířek"
                value={activeFront.handle}
                defaultOrientation="svisle"
                defaultPosition="horni-roh"
                hardwareCatalog={hardwareCatalog}
                onChange={(nextHandle) =>
                  onChangeInterior(
                    updateZoneDoorConfig(root, activeZoneCalc.id, { handle: nextHandle }),
                  )
                }
              />

              {onSelectPanel && activeZonePanelEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 border-t border-slate-200 pt-2">
                  <span className="text-[10px] text-slate-500">Vybrat dílec:</span>
                  {activeZonePanelEntries.map((entry) => (
                    <button
                      key={entry.panelKey}
                      type="button"
                      onClick={() => onSelectPanel(`${cabinet.id}:${entry.panelKey}`)}
                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {entry.panelKey}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Drawers configuration */}
          {activeFront?.kind === 'drawers' && (
            <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2">
                  <label
                    className="block text-[11px] font-medium text-slate-700"
                    htmlFor="drawer-system-select"
                  >
                    Systém výsuvů zásuvek
                  </label>
                  <select
                    id="drawer-system-select"
                    value={activeFront.system}
                    onChange={(e) => {
                      const nextSystem = e.target.value as DrawerSystemKind;
                      const validHeights = getAvailableDrawerSideHeights(
                        nextSystem,
                        hardwareCatalog,
                      );
                      const nextItems = activeFront.items.map((item) => {
                        const closestH = validHeights.includes(item.sideHeightMm)
                          ? item.sideHeightMm
                          : validHeights.reduce((best, h) =>
                              Math.abs(h - item.sideHeightMm) < Math.abs(best - item.sideHeightMm)
                                ? h
                                : best,
                            validHeights[0] ?? 86);
                        return {
                          ...item,
                          sideHeightMm: closestH as DrawerSideHeightMm,
                          slideCode: undefined,
                        };
                      });
                      onChangeInterior(
                        updateZoneDrawersConfig(root, activeZoneCalc.id, {
                          system: nextSystem,
                          items: nextItems,
                        }),
                      );
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                  >
                    <option value="strongbox">StrongBox (kovová bočnice, dno/záda 16 mm DTDL)</option>
                    <option value="strongroll">Výsuv kolečkový Strong (s kovovou bočnicí)</option>
                  </select>
                </div>

                <div>
                  <label
                    className="block text-[10px] text-slate-600"
                    htmlFor="drawer-sizing-mode"
                  >
                    Výšky čel zásuvek
                  </label>
                  <select
                    id="drawer-sizing-mode"
                    value={activeFront.sizingMode ?? 'ratio'}
                    onChange={(e) => {
                      const nextMode = e.target.value as SplitSizingMode;
                      const count = Math.max(1, activeFront.items.length);
                      const gapMm = Math.max(0, activeFront.gapMm ?? DEFAULT_FRONT_GAP_MM);
                      const availH = Math.max(
                        80,
                        estimatedOuterHeightMm - (count - 1) * gapMm,
                      );
                      const nextItems = activeFront.items.map((item) => ({
                        ...item,
                        heightValue:
                          nextMode === 'fixed-mm' ? Math.round(availH / count) : 1,
                      }));
                      onChangeInterior(
                        updateZoneDrawersConfig(root, activeZoneCalc.id, {
                          sizingMode: nextMode,
                          items: nextItems,
                        }),
                      );
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                  >
                    <option value="ratio">Poměr (váhy)</option>
                    <option value="fixed-mm">Pevně (mm)</option>
                  </select>
                </div>

                <div>
                  <label
                    className="block text-[10px] text-slate-600"
                    htmlFor="drawer-gap-mm"
                  >
                    Spára mezi čely (mm)
                  </label>
                  <input
                    id="drawer-gap-mm"
                    type="number"
                    min={0}
                    max={10}
                    step={0.5}
                    value={activeFront.gapMm ?? DEFAULT_FRONT_GAP_MM}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0) {
                        onChangeInterior(
                          updateZoneDrawersConfig(root, activeZoneCalc.id, { gapMm: val }),
                        );
                      }
                    }}
                    className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                  />
                </div>
              </div>

              <FourSideOverlayGrid
                idPrefix="drawer"
                overlays={activeFront.overlays}
                zone={activeZoneCalc}
                frontFraming={normalizedFrontFraming}
                onSyncFraming={onSyncFraming}
                onChange={(nextOverlays) =>
                  onChangeInterior(
                    updateZoneDrawersConfig(root, activeZoneCalc.id, { overlays: nextOverlays }),
                  )
                }
              />

              {(() => {
                const availableDepthMm = Math.round(
                  computeAvailableDrawerDepthMm({
                    cabinetDepthMm: cabinet.depthMm,
                    zoneMinZ: activeZoneCalc.bounds3D.minZ,
                    frontThicknessMm: frontMaterial.thicknessMm,
                    overlays: activeFront.overlays,
                    frontFraming: normalizedFrontFraming,
                  }),
                );
                const sideHeights = getAvailableDrawerSideHeights(
                  activeFront.system,
                  hardwareCatalog,
                );
                const sizingMode = activeFront.sizingMode ?? 'ratio';
                const gapMm = Math.max(0, activeFront.gapMm ?? DEFAULT_FRONT_GAP_MM);
                const totalFrontsAvailH = Math.round(
                  estimatedOuterHeightMm - Math.max(0, activeFront.items.length - 1) * gapMm,
                );
                const fixedConsumed =
                  sizingMode === 'fixed-mm' && activeFront.items.length > 1
                    ? activeFront.items
                        .slice(0, -1)
                        .reduce((sum, it) => sum + (it.heightValue || 0), 0)
                    : 0;
                const fixedRemainder = Math.round(totalFrontsAvailH - fixedConsumed);

                return (
                  <div className="space-y-2 border-t border-slate-200 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-800">
                        Zásuvky odspodu nahoru ({activeFront.items.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeInterior(
                            addDrawerToZone(root, activeZoneCalc.id, {
                              id: `${activeZoneCalc.id}-drawer-${Date.now().toString(36)}`,
                              heightValue: sizingMode === 'fixed-mm' ? 180 : 1,
                              sideHeightMm: (sideHeights[1] ?? sideHeights[0] ?? 86) as DrawerSideHeightMm,
                            }),
                          )
                        }
                        className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                      >
                        + Přidat zásuvku
                      </button>
                    </div>

                    {activeFront.items.map((item: ZoneDrawerItem, dIdx: number) => {
                      const availableLengths = getAvailableDrawerLengths(
                        activeFront.system,
                        item.sideHeightMm,
                        hardwareCatalog,
                      );
                      const autoSlide = selectBestDrawerSlide({
                        system: activeFront.system,
                        sideHeightMm: item.sideHeightMm,
                        availableDepthMm,
                        hardwareCatalog,
                      });
                      const effectiveSlide = selectBestDrawerSlide({
                        system: activeFront.system,
                        sideHeightMm: item.sideHeightMm,
                        availableDepthMm,
                        nominalLengthMm: item.nominalLengthMm,
                        slideCode: item.slideCode,
                        hardwareCatalog,
                      });
                      const isLastFixed =
                        sizingMode === 'fixed-mm' &&
                        activeFront.items.length > 1 &&
                        dIdx === activeFront.items.length - 1;
                      const drawerPanelEntries = activeZonePanelEntries.filter(
                        (e) => e.kind === 'drawer' && e.drawerIndex === dIdx,
                      );

                      return (
                        <div
                          key={item.id}
                          className="space-y-1.5 rounded border border-slate-200 bg-slate-50/70 p-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold text-slate-900">
                              Zásuvka #{dIdx + 1}{' '}
                              <span className="font-normal text-slate-500">
                                {dIdx === 0
                                  ? '(dole)'
                                  : dIdx === activeFront.items.length - 1
                                    ? '(nahoře)'
                                    : ''}
                              </span>
                            </span>
                            <div className="flex items-center gap-1">
                              {onSelectPanel &&
                                drawerPanelEntries.map((dp) => (
                                  <button
                                    key={dp.panelKey}
                                    type="button"
                                    onClick={() => onSelectPanel(`${cabinet.id}:${dp.panelKey}`)}
                                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    {dp.kind === 'drawer' && dp.partRole === 'celo-zasuvky'
                                      ? 'Čelo'
                                      : dp.kind === 'drawer' && dp.partRole === 'dno-zasuvky'
                                        ? 'Dno'
                                        : 'Záda'}
                                  </button>
                                ))}
                              <button
                                type="button"
                                aria-label={`Smazat zásuvku #${dIdx + 1}`}
                                onClick={() =>
                                  onChangeInterior(
                                    activeFront.items.length <= 1
                                      ? setZoneFront(root, activeZoneCalc.id, undefined)
                                      : removeDrawerFromZone(root, activeZoneCalc.id, item.id),
                                  )
                                }
                                className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                              >
                                Smazat
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            <div>
                              <label
                                className="block text-[10px] text-slate-600"
                                htmlFor={`drawer-h-${item.id}`}
                              >
                                {sizingMode === 'ratio' ? 'Poměr čela' : 'Výška čela (mm)'}
                              </label>
                              {isLastFixed ? (
                                <div
                                  id={`drawer-h-${item.id}`}
                                  className={`mt-0.5 rounded border px-1.5 py-1 text-[11px] font-semibold tabular-nums ${
                                    fixedRemainder <= 0
                                      ? 'border-rose-300 bg-rose-50 text-rose-700'
                                      : 'border-slate-200 bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {fixedRemainder} mm
                                </div>
                              ) : (
                                <input
                                  id={`drawer-h-${item.id}`}
                                  type="number"
                                  min={sizingMode === 'ratio' ? 0.1 : 60}
                                  step={sizingMode === 'ratio' ? 0.1 : 1}
                                  value={item.heightValue}
                                  onChange={(e) => {
                                    const num = Number(e.target.value);
                                    if (Number.isFinite(num) && num > 0) {
                                      onChangeInterior(
                                        updateDrawerInZone(root, activeZoneCalc.id, item.id, {
                                          heightValue:
                                            sizingMode === 'ratio' ? num : Math.round(num),
                                        }),
                                      );
                                    }
                                  }}
                                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                                />
                              )}
                            </div>

                            <div>
                              <label
                                className="block text-[10px] text-slate-600"
                                htmlFor={`drawer-side-h-${item.id}`}
                              >
                                Bočnice H (mm)
                              </label>
                              <select
                                id={`drawer-side-h-${item.id}`}
                                value={item.sideHeightMm}
                                onChange={(e) =>
                                  onChangeInterior(
                                    updateDrawerInZone(root, activeZoneCalc.id, item.id, {
                                      sideHeightMm: Number(e.target.value) as DrawerSideHeightMm,
                                      slideCode: undefined,
                                    }),
                                  )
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
                                htmlFor={`drawer-nl-${item.id}`}
                              >
                                Výsuv NL (mm)
                              </label>
                              <select
                                id={`drawer-nl-${item.id}`}
                                value={item.nominalLengthMm ? String(item.nominalLengthMm) : 'AUTO'}
                                onChange={(e) =>
                                  onChangeInterior(
                                    updateDrawerInZone(root, activeZoneCalc.id, item.id, {
                                      nominalLengthMm:
                                        e.target.value === 'AUTO'
                                          ? undefined
                                          : Number(e.target.value),
                                      slideCode: undefined,
                                    }),
                                  )
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                              >
                                <option value="AUTO">
                                  Auto ({autoSlide ? `${autoSlide.lengthMm} mm` : '—'})
                                </option>
                                {availableLengths.map((len) => (
                                  <option key={len} value={String(len)}>
                                    {len} mm
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div
                            className={`rounded px-2 py-1 text-[10px] font-medium ${
                              effectiveSlide
                                ? 'bg-emerald-50 text-emerald-900'
                                : 'bg-rose-50 text-rose-800'
                            }`}
                          >
                            {effectiveSlide
                              ? `Výsuv: ${effectiveSlide.code} · NL ${effectiveSlide.lengthMm} mm · ${effectiveSlide.priceExclVat} Kč`
                              : `Pro hloubku ${availableDepthMm} mm nelze vybrat výsuv (nutno NL + 10 mm).`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              <HandlePlacementEditor
                idPrefix="drawer-handle"
                label="Úchytka čel zásuvek"
                value={activeFront.handle}
                defaultOrientation="vodorovne"
                defaultPosition="stred"
                hardwareCatalog={hardwareCatalog}
                onChange={(nextHandle) =>
                  onChangeInterior(
                    updateZoneDrawersConfig(root, activeZoneCalc.id, { handle: nextHandle }),
                  )
                }
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
