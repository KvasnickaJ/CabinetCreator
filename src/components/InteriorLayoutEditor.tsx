import { useMemo } from 'react';
import {
  addShelfToZone,
  type CalculatedZone,
  createEmptyInteriorZone,
  findLayoutNodeById,
  removeShelfFromZone,
  removeSplitNode,
  splitZoneNode,
  updateShelfInZone,
  updateSplitSizes,
  updateZoneSystem32,
} from '../engine';
import type {
  CabinetConfig,
  HardwareItem,
  HardwareProfile,
  LayoutNode,
  LayoutSplitHorizontalNode,
  LayoutSplitVerticalNode,
  LayoutZoneNode,
  SharedDividerPinMode,
  ShelfPositionMode,
  SplitSizingMode,
  System32RangeMode,
  ZoneShelfItem,
} from '../types/cabinet';
import {
  collectInteriorPanelKeyMap,
  getShelfPinOptions,
  getSystem32RangePresetValue,
  patchFromSystem32RangePreset,
  SYSTEM32_RANGE_PRESETS,
} from '../utils/storage';

interface InteriorSplitEntry {
  node: LayoutSplitVerticalNode | LayoutSplitHorizontalNode;
  depth: number;
  label: string;
  dividerKeys: string[];
}

function collectSplitEntries(root: LayoutNode): InteriorSplitEntry[] {
  const entries: InteriorSplitEntry[] = [];
  let vCounter = 0;
  let hCounter = 0;
  let svSeq = 0;
  let shSeq = 0;

  const walk = (node: LayoutNode, depth: number): void => {
    if (node.kind === 'zone') return;
    const dividerKeys: string[] = [];
    if (node.kind === 'split-vertical') {
      svSeq += 1;
      for (let i = 0; i < node.children.length - 1; i += 1) {
        vCounter += 1;
        dividerKeys.push(`pricka-${vCounter}`);
      }
      entries.push({
        node,
        depth,
        label: node.label ?? `Svislé dělení ${svSeq} (Příčka)`,
        dividerKeys,
      });
    } else {
      shSeq += 1;
      for (let i = 0; i < node.children.length - 1; i += 1) {
        hCounter += 1;
        dividerKeys.push(`pevna-prepazka-${hCounter}`);
      }
      entries.push({
        node,
        depth,
        label: node.label ?? `Vodorovné dělení ${shSeq} (Pevná přepážka)`,
        dividerKeys,
      });
    }
    for (const child of node.children) {
      walk(child, depth + 1);
    }
  };

  walk(root, 0);
  return entries;
}

function collectAllNodeIds(root: LayoutNode): Set<string> {
  const ids = new Set<string>();
  const walk = (node: LayoutNode): void => {
    ids.add(node.id);
    if (node.kind === 'zone') {
      for (const shelf of node.shelves) {
        ids.add(shelf.id);
      }
      return;
    }
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(root);
  return ids;
}

function makeUniqueId(existing: Set<string>, prefix: string): string {
  let n = 1;
  while (existing.has(`${prefix}-${n}`)) {
    n += 1;
  }
  return `${prefix}-${n}`;
}

interface InteriorLayoutEditorProps {
  cabinet: CabinetConfig;
  zones: CalculatedZone[];
  carcassThicknessMm: number;
  hardwareProfile: HardwareProfile;
  hardwareCatalog: HardwareItem[];
  selectedZoneId: string;
  onSelectZone: (zoneId: string) => void;
  onSelectPanel?: (panelId: string) => void;
  onEditZoneFronts?: (zoneId: string) => void;
  onChangeInterior: (nextInterior: LayoutNode) => void;
}

function getZoneFrontShortBadge(zoneNode: LayoutZoneNode | null): string {
  const front = zoneNode?.front;
  if (!front) return 'Bez čela';
  if (front.kind === 'doors') {
    return front.openingSide === 'dvoukřídlá'
      ? 'Dvoukřídlá dvířka'
      : `Dvířka (${front.openingSide})`;
  }
  return `Zásuvky (${front.items.length}×)`;
}

export function InteriorLayoutEditor({
  cabinet,
  zones,
  carcassThicknessMm,
  hardwareProfile,
  hardwareCatalog,
  selectedZoneId,
  onSelectZone,
  onSelectPanel,
  onEditZoneFronts,
  onChangeInterior,
}: InteriorLayoutEditorProps) {
  const root: LayoutNode = useMemo(
    () => cabinet.interior ?? createEmptyInteriorZone(),
    [cabinet.interior],
  );

  const panelKeyMap = useMemo(() => collectInteriorPanelKeyMap(root), [root]);
  const splitEntries = useMemo(() => collectSplitEntries(root), [root]);
  const shelfPinOptions = useMemo(() => getShelfPinOptions(hardwareCatalog), [hardwareCatalog]);

  const activeZoneCalc =
    zones.find((z) => z.id === selectedZoneId) ?? zones[0] ?? null;
  const activeZoneNodeRaw = activeZoneCalc
    ? findLayoutNodeById(root, activeZoneCalc.id)
    : null;
  const activeZoneNode: LayoutZoneNode | null =
    activeZoneNodeRaw && activeZoneNodeRaw.kind === 'zone' ? activeZoneNodeRaw : null;

  const dividerCount = splitEntries.reduce((acc, s) => acc + s.dividerKeys.length, 0);
  const fixedShelfCount = zones.reduce((acc, z) => acc + z.fixedShelfCount, 0);
  const adjustableShelfCount = zones.reduce((acc, z) => acc + z.adjustableShelfCount, 0);
  const hasInteriorContent =
    root.kind !== 'zone' || fixedShelfCount > 0 || adjustableShelfCount > 0;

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

  const handleSplitZone = (zoneId: string, direction: 'vertical' | 'horizontal') => {
    const existingIds = collectAllNodeIds(root);
    const splitId = makeUniqueId(
      existingIds,
      direction === 'vertical' ? 'split-v' : 'split-h',
    );
    const next = splitZoneNode(root, zoneId, direction, {
      count: 2,
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId,
    });
    onChangeInterior(next);
    onSelectZone(`${splitId}-z1`);
  };

  const handleAddShelf = (zoneId: string, kind: 'fixed' | 'adjustable') => {
    const existingIds = collectAllNodeIds(root);
    const shelfId = makeUniqueId(
      existingIds,
      kind === 'fixed' ? 'fixed-shelf' : 'adj-shelf',
    );
    const shelf: ZoneShelfItem =
      kind === 'fixed'
        ? {
            id: shelfId,
            kind: 'fixed',
            positionMode: 'auto-even',
          }
        : {
            id: shelfId,
            kind: 'adjustable',
            positionMode: 'auto-even',
            sideClearanceMm: 1,
            setbackFrontMm: 2,
            shelfPinCode: hardwareProfile.shelfPinCode,
          };
    onChangeInterior(addShelfToZone(root, zoneId, shelf));
  };

  const handleUpdateSplitMode = (
    split: LayoutSplitVerticalNode | LayoutSplitHorizontalNode,
    nextMode: SplitSizingMode,
  ) => {
    if (nextMode === split.sizingMode) return;
    if (nextMode === 'ratio') {
      const total = split.sizes.reduce((acc, s) => acc + Math.max(1, s), 0) || split.children.length;
      const normalized = split.sizes.map((s) =>
        Number(Math.max(0.2, (Math.max(1, s) / total) * split.children.length).toFixed(2)),
      );
      onChangeInterior(updateSplitSizes(root, split.id, normalized, 'ratio'));
      return;
    }

    // Estimate clear span for sensible fixed-mm defaults
    const estimatedTotal = (() => {
      const childIds = collectLeafZoneIds(split);
      const matched = zones.filter((z) => childIds.includes(z.id));
      if (matched.length === 0) return split.kind === 'split-vertical' ? cabinet.widthMm - 36 : cabinet.heightMm - 136;
      if (split.kind === 'split-vertical') {
        return (
          Math.max(...matched.map((z) => z.bounds3D.maxX)) -
          Math.min(...matched.map((z) => z.bounds3D.minX))
        );
      }
      return (
        Math.max(...matched.map((z) => z.bounds3D.maxY)) -
        Math.min(...matched.map((z) => z.bounds3D.minY))
      );
    })();
    const dividersTotal = (split.children.length - 1) * carcassThicknessMm;
    const avail = Math.max(split.children.length * 40, estimatedTotal - dividersTotal);
    const weightSum = split.sizes.reduce((acc, w) => acc + (w > 0 ? w : 1), 0);
    const mmSizes = split.sizes.map((w) =>
      Math.max(20, Math.round((avail * (w > 0 ? w : 1)) / weightSum)),
    );
    onChangeInterior(updateSplitSizes(root, split.id, mmSizes, 'fixed-mm'));
  };

  const handleUpdateSplitSizeAt = (
    split: LayoutSplitVerticalNode | LayoutSplitHorizontalNode,
    idx: number,
    rawVal: string,
  ) => {
    const val = Number(rawVal);
    if (!Number.isFinite(val) || val <= 0) return;
    const nextSizes = [...split.sizes];
    nextSizes[idx] = split.sizingMode === 'ratio' ? val : Math.round(val);
    onChangeInterior(updateSplitSizes(root, split.id, nextSizes));
  };

  const handleResetInterior = () => {
    const empty = createEmptyInteriorZone();
    onChangeInterior(empty);
    onSelectZone(empty.id);
  };

  const activeSys32 = activeZoneNode?.system32 ?? {};
  const sys32RangeMode: System32RangeMode = activeSys32.rangeMode ?? 'around-shelf';
  const sys32RangePreset = getSystem32RangePresetValue(activeSys32);
  const showSys32Controls =
    (activeZoneCalc?.adjustableShelfCount ?? 0) > 0 ||
    sys32RangeMode === 'full-zone' ||
    activeSys32.enabled === true;

  const findShelfKey = (zoneId: string, shelfId: string): string | null => {
    for (const [key, entry] of panelKeyMap.entries()) {
      if (entry.kind === 'shelf' && entry.zoneId === zoneId && entry.shelf.id === shelfId) {
        return key;
      }
    }
    return null;
  };

  const computeSplitAvailSpan = (
    split: LayoutSplitVerticalNode | LayoutSplitHorizontalNode,
  ): number => {
    const leafIds = collectLeafZoneIds(split);
    const matched = zones.filter((z) => leafIds.includes(z.id));
    if (matched.length === 0) return 0;
    const span =
      split.kind === 'split-vertical'
        ? Math.max(...matched.map((z) => z.bounds3D.maxX)) -
          Math.min(...matched.map((z) => z.bounds3D.minX))
        : Math.max(...matched.map((z) => z.bounds3D.maxY)) -
          Math.min(...matched.map((z) => z.bounds3D.minY));
    return Math.round(span - (split.children.length - 1) * carcassThicknessMm);
  };

  return (
    <section
      className="rounded-lg border border-slate-200 bg-white p-3"
      aria-label="Vnitřní členění skříňky"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Vnitřní členění</h3>
          <p className="text-[11px] text-slate-500">
            Zóny: {zones.length} · Příčky/přepážky: {dividerCount} · Pevné police:{' '}
            {fixedShelfCount} · Přestavitelné: {adjustableShelfCount}
          </p>
        </div>
        {hasInteriorContent && (
          <button
            type="button"
            onClick={handleResetInterior}
            className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            Vyprázdnit vnitřek
          </button>
        )}
      </div>

      {/* Interactive proportional zone schematic */}
      {schematicBounds && zones.length > 0 && (
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-slate-500">
            <span>Schéma zón (klikněte pro výběr)</span>
            <span className="tabular-nums">
              Světlý prostor {Math.round(schematicBounds.spanX)} ×{' '}
              {Math.round(schematicBounds.spanY)} mm
            </span>
          </div>
          <svg
            viewBox="0 0 320 112"
            className="block h-28 w-full rounded border border-slate-200 bg-white"
            role="img"
            aria-label="Schéma vnitřních zón skříňky"
          >
            <rect
              x="6"
              y="6"
              width="308"
              height="100"
              fill="#f8fafc"
              stroke="#64748b"
              strokeWidth="1.2"
            />
            {zones.map((zone, idx) => {
              const x =
                6 +
                ((zone.bounds3D.minX - schematicBounds.minX) / schematicBounds.spanX) * 308;
              const w = Math.max(
                8,
                ((zone.bounds3D.maxX - zone.bounds3D.minX) / schematicBounds.spanX) * 308,
              );
              const y =
                6 +
                ((schematicBounds.maxY - zone.bounds3D.maxY) / schematicBounds.spanY) * 100;
              const h = Math.max(
                8,
                ((zone.bounds3D.maxY - zone.bounds3D.minY) / schematicBounds.spanY) * 100,
              );
              const isSelected = activeZoneCalc?.id === zone.id;
              const zoneLabel = `Z${idx + 1}`;
              return (
                <g
                  key={zone.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Vybrat zónu ${zoneLabel} (${Math.round(zone.clearWidthMm)} × ${Math.round(zone.clearHeightMm)} mm)`}
                  onClick={() => onSelectZone(zone.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectZone(zone.id);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  <rect
                    x={x + 1}
                    y={y + 1}
                    width={Math.max(4, w - 2)}
                    height={Math.max(4, h - 2)}
                    fill={isSelected ? '#d1fae5' : '#ffffff'}
                    stroke={isSelected ? '#047857' : '#94a3b8'}
                    strokeWidth={isSelected ? 1.8 : 0.9}
                    strokeDasharray={isSelected ? undefined : '3 2'}
                  />
                  {zone.shelfPanelIds.length > 0 &&
                    Array.from({ length: Math.min(zone.shelfPanelIds.length, 6) }).map((_, sIdx) => {
                      const sy =
                        y + ((sIdx + 1) / (Math.min(zone.shelfPanelIds.length, 6) + 1)) * h;
                      return (
                        <line
                          key={sIdx}
                          x1={x + 3}
                          y1={sy}
                          x2={x + w - 3}
                          y2={sy}
                          stroke={isSelected ? '#059669' : '#64748b'}
                          strokeWidth="1"
                          strokeDasharray={zone.adjustableShelfCount > 0 ? '3 1.5' : undefined}
                        />
                      );
                    })}
                  <text
                    x={x + w / 2}
                    y={y + h / 2 - (h >= 34 ? 2 : -3)}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill={isSelected ? '#065f46' : '#334155'}
                  >
                    {zoneLabel}
                  </text>
                  {h >= 34 && w >= 52 && (
                    <text
                      x={x + w / 2}
                      y={y + h / 2 + 10}
                      textAnchor="middle"
                      fontSize="8.5"
                      fill={isSelected ? '#047857' : '#64748b'}
                    >
                      {Math.round(zone.clearWidthMm)}×{Math.round(zone.clearHeightMm)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {zones.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Seznam zón">
              {zones.map((zone, idx) => {
                const active = activeZoneCalc?.id === zone.id;
                const zNodeRaw = findLayoutNodeById(root, zone.id);
                const zNode = zNodeRaw && zNodeRaw.kind === 'zone' ? zNodeRaw : null;
                const hasFront = Boolean(zNode?.front);
                return (
                  <button
                    key={zone.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectZone(zone.id)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold tabular-nums transition ${
                      active
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Z{idx + 1} · {Math.round(zone.clearWidthMm)}×{Math.round(zone.clearHeightMm)}
                    {hasFront && (
                      <span
                        className={`ml-1 rounded px-1 text-[9px] ${
                          active
                            ? 'bg-emerald-900/40 text-white'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {getZoneFrontShortBadge(zNode)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Active zone editing actions */}
      {activeZoneCalc && activeZoneNode && (
        <div
          className="mt-2.5 space-y-2.5 rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5"
          aria-label="Nastavení vybrané zóny"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="font-semibold text-slate-900">
              Vybraná zóna Z{zones.findIndex((z) => z.id === activeZoneCalc.id) + 1}
              <span className="ml-1.5 font-normal tabular-nums text-slate-600">
                {Math.round(activeZoneCalc.clearWidthMm)} ×{' '}
                {Math.round(activeZoneCalc.clearHeightMm)} ×{' '}
                {Math.round(activeZoneCalc.clearDepthMm)} mm
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  activeZoneNode.front
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200/80 text-slate-600'
                }`}
              >
                {getZoneFrontShortBadge(activeZoneNode)}
              </span>
              {onEditZoneFronts && (
                <button
                  type="button"
                  onClick={() => onEditZoneFronts(activeZoneCalc.id)}
                  className="rounded border border-emerald-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  Upravit čelo
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => handleSplitZone(activeZoneCalc.id, 'vertical')}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
            >
              Přidat příčku
            </button>
            <button
              type="button"
              onClick={() => handleSplitZone(activeZoneCalc.id, 'horizontal')}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
            >
              Přidat pevnou přepážku
            </button>
            <button
              type="button"
              onClick={() => handleAddShelf(activeZoneCalc.id, 'fixed')}
              className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-50"
            >
              + Pevná police
            </button>
            <button
              type="button"
              onClick={() => handleAddShelf(activeZoneCalc.id, 'adjustable')}
              className="rounded bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
            >
              + Přestavitelná police
            </button>
          </div>

          {/* Shelves list in selected zone */}
          {activeZoneNode.shelves.length > 0 && (
            <div className="space-y-1.5 border-t border-emerald-200/80 pt-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                <span>Police v zóně ({activeZoneNode.shelves.length})</span>
                <span className="font-normal text-slate-500">
                  Pevné: {activeZoneCalc.fixedShelfCount} · Přestavitelné:{' '}
                  {activeZoneCalc.adjustableShelfCount}
                </span>
              </div>

              {activeZoneNode.shelves.map((shelf, sIdx) => {
                const shelfPanelKey = findShelfKey(activeZoneCalc.id, shelf.id);
                const shelfTitle =
                  shelf.kind === 'fixed'
                    ? `Pevná police #${sIdx + 1}`
                    : `Přestavitelná police #${sIdx + 1}`;
                const positionMode: ShelfPositionMode = shelf.positionMode ?? 'auto-even';

                return (
                  <div
                    key={shelf.id}
                    className="space-y-1.5 rounded border border-slate-200 bg-white p-2"
                  >
                    <div className="flex flex-nowrap items-center justify-between gap-1.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-900">
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            shelf.kind === 'fixed'
                              ? 'bg-slate-200 text-slate-800'
                              : 'bg-sky-100 text-sky-900'
                          }`}
                        >
                          {shelf.kind === 'fixed' ? 'Pevná' : 'Přestavitelná'}
                        </span>
                        <span className="truncate">{shelf.label ?? `Police #${sIdx + 1}`}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {shelfPanelKey && onSelectPanel && (
                          <button
                            type="button"
                            onClick={() => onSelectPanel(`${cabinet.id}:${shelfPanelKey}`)}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Dílec
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Odstranit ${shelfTitle}`}
                          onClick={() =>
                            onChangeInterior(
                              removeShelfFromZone(root, activeZoneCalc.id, shelf.id),
                            )
                          }
                          className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                        >
                          Smazat
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <div className={positionMode === 'auto-even' ? 'col-span-2' : undefined}>
                        <label
                          className="block text-[10px] text-slate-600"
                          htmlFor={`shelf-pos-mode-${shelf.id}`}
                        >
                          Umístění police
                        </label>
                        <select
                          id={`shelf-pos-mode-${shelf.id}`}
                          value={positionMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as ShelfPositionMode;
                            const patch: Partial<ZoneShelfItem> = { positionMode: nextMode };
                            if (nextMode === 'from-bottom-mm' && shelf.positionMm === undefined) {
                              patch.positionMm = Math.max(
                                32,
                                Math.round(activeZoneCalc.clearHeightMm / 2),
                              );
                            }
                            if (nextMode === 'ratio' && shelf.ratio === undefined) {
                              patch.ratio = 0.5;
                            }
                            onChangeInterior(
                              updateShelfInZone(root, activeZoneCalc.id, shelf.id, patch),
                            );
                          }}
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                        >
                          <option value="auto-even">Rovnoměrně v zóně</option>
                          <option value="from-bottom-mm">Odspodu zóny (mm)</option>
                          <option value="ratio">Poměr výšky (0–1)</option>
                        </select>
                      </div>

                      {positionMode === 'from-bottom-mm' && (
                        <div>
                          <label
                            className="block text-[10px] text-slate-600"
                            htmlFor={`shelf-pos-mm-${shelf.id}`}
                          >
                            Výška odspodu (mm)
                          </label>
                          <input
                            id={`shelf-pos-mm-${shelf.id}`}
                            type="number"
                            min={0}
                            step={1}
                            value={shelf.positionMm ?? Math.round(activeZoneCalc.clearHeightMm / 2)}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v) || v < 0) return;
                              onChangeInterior(
                                updateShelfInZone(root, activeZoneCalc.id, shelf.id, {
                                  positionMm: Math.round(v),
                                }),
                              );
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                          />
                        </div>
                      )}

                      {positionMode === 'ratio' && (
                        <div>
                          <label
                            className="block text-[10px] text-slate-600"
                            htmlFor={`shelf-pos-ratio-${shelf.id}`}
                          >
                            Poměr výšky (0,05–0,95)
                          </label>
                          <input
                            id={`shelf-pos-ratio-${shelf.id}`}
                            type="number"
                            min={0.05}
                            max={0.95}
                            step={0.05}
                            value={shelf.ratio ?? 0.5}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              onChangeInterior(
                                updateShelfInZone(root, activeZoneCalc.id, shelf.id, {
                                  ratio: Math.max(0.05, Math.min(0.95, v)),
                                }),
                              );
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                          />
                        </div>
                      )}

                      {shelf.kind === 'adjustable' && (
                        <>
                          <div>
                            <label
                              className="block text-[10px] text-slate-600"
                              htmlFor={`shelf-setback-${shelf.id}`}
                            >
                              Odsazení zepředu (mm)
                            </label>
                            <input
                              id={`shelf-setback-${shelf.id}`}
                              type="number"
                              min={0}
                              step={1}
                              value={shelf.setbackFrontMm ?? 2}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!Number.isFinite(v) || v < 0) return;
                                onChangeInterior(
                                  updateShelfInZone(root, activeZoneCalc.id, shelf.id, {
                                    setbackFrontMm: v,
                                  }),
                                );
                              }}
                              className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                            />
                          </div>

                          <div>
                            <label
                              className="block text-[10px] text-slate-600"
                              htmlFor={`shelf-clearance-${shelf.id}`}
                            >
                              Boční vůle / strana (mm)
                            </label>
                            <input
                              id={`shelf-clearance-${shelf.id}`}
                              type="number"
                              min={0}
                              step={0.5}
                              value={shelf.sideClearanceMm ?? 1}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!Number.isFinite(v) || v < 0) return;
                                onChangeInterior(
                                  updateShelfInZone(root, activeZoneCalc.id, shelf.id, {
                                    sideClearanceMm: v,
                                  }),
                                );
                              }}
                              className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                            />
                          </div>

                          <div className="col-span-2">
                            <label
                              className="block text-[10px] text-slate-600"
                              htmlFor={`shelf-pin-${shelf.id}`}
                            >
                              Typ podpěrky police
                            </label>
                            <select
                              id={`shelf-pin-${shelf.id}`}
                              value={shelf.shelfPinCode ?? hardwareProfile.shelfPinCode}
                              onChange={(e) =>
                                onChangeInterior(
                                  updateShelfInZone(root, activeZoneCalc.id, shelf.id, {
                                    shelfPinCode: e.target.value,
                                  }),
                                )
                              }
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                            >
                              {shelfPinOptions.map((opt) => (
                                <option key={opt.code} value={opt.code}>
                                  {opt.code} — {opt.name} ({opt.priceExclVat} Kč)
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* System 32 pin rows for selected zone */}
          <div className="border-t border-emerald-200/80 pt-2">
            {!showSys32Controls ? (
              <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={false}
                  onChange={(e) => {
                    if (e.target.checked) {
                      onChangeInterior(
                        updateZoneSystem32(root, activeZoneCalc.id, {
                          enabled: true,
                          rangeMode: 'full-zone',
                        }),
                      );
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                />
                Předvrtat řadu otvorů Systém 32 po celé výšce zóny
              </label>
            ) : (
              <div className="space-y-1.5 rounded border border-slate-200 bg-white p-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={activeSys32.enabled !== false}
                      onChange={(e) =>
                        onChangeInterior(
                          updateZoneSystem32(root, activeZoneCalc.id, {
                            enabled: e.target.checked,
                          }),
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                    />
                    Vrtání Systém 32 (Ø {activeSys32.holeDiameterMm ?? hardwareProfile.shelfPinHoleDiameterMm} mm)
                  </label>
                </div>

                {activeSys32.enabled !== false && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="col-span-2">
                      <label
                        className="block text-[10px] text-slate-600"
                        htmlFor="zone-sys32-range"
                      >
                        Rozsah otvorů
                      </label>
                      <select
                        id="zone-sys32-range"
                        value={sys32RangePreset}
                        onChange={(e) =>
                          onChangeInterior(
                            updateZoneSystem32(
                              root,
                              activeZoneCalc.id,
                              patchFromSystem32RangePreset(
                                e.target.value,
                                activeSys32.aroundShelfCount,
                              ),
                            ),
                          )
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

                    {sys32RangePreset === 'around-custom' && (
                      <div className="col-span-2">
                        <label
                          className="block text-[10px] text-slate-600"
                          htmlFor="zone-sys32-around-count"
                        >
                          Děr nad a pod policí (±)
                        </label>
                        <input
                          id="zone-sys32-around-count"
                          type="number"
                          min={0}
                          max={20}
                          step={1}
                          value={activeSys32.aroundShelfCount ?? 4}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v) || v < 0) return;
                            onChangeInterior(
                              updateZoneSystem32(root, activeZoneCalc.id, {
                                rangeMode: 'around-shelf',
                                aroundShelfCount: Math.round(v),
                              }),
                            );
                          }}
                          className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                        />
                      </div>
                    )}

                    <div className="col-span-2">
                      <label
                        className="block text-[10px] text-slate-600"
                        htmlFor="zone-sys32-shared-mode"
                      >
                        Sdílená příčka (Systém 32)
                      </label>
                      <select
                        id="zone-sys32-shared-mode"
                        value={activeSys32.sharedDividerPinMode ?? 'DEFAULT'}
                        onChange={(e) =>
                          onChangeInterior(
                            updateZoneSystem32(root, activeZoneCalc.id, {
                              sharedDividerPinMode:
                                e.target.value === 'DEFAULT'
                                  ? undefined
                                  : (e.target.value as SharedDividerPinMode),
                            }),
                          )
                        }
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                      >
                        <option value="DEFAULT">
                          Výchozí profilu ({hardwareProfile.sharedDividerPinMode})
                        </option>
                        <option value="shallow-8mm">Mělké otvory (max. 8 mm)</option>
                        <option value="through">Průchozí otvory Ø 5 mm</option>
                        <option value="stagger-z">Střídavý posun Z (+32 mm)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        className="block text-[10px] text-slate-600"
                        htmlFor="zone-sys32-front"
                      >
                        Řada zepředu (mm)
                      </label>
                      <input
                        id="zone-sys32-front"
                        type="number"
                        min={16}
                        step={1}
                        value={activeSys32.frontOffsetMm ?? 50}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v < 10) return;
                          onChangeInterior(
                            updateZoneSystem32(root, activeZoneCalc.id, {
                              frontOffsetMm: Math.round(v),
                            }),
                          );
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                      />
                    </div>

                    <div>
                      <label
                        className="block text-[10px] text-slate-600"
                        htmlFor="zone-sys32-rear"
                      >
                        Řada zezadu (mm)
                      </label>
                      <input
                        id="zone-sys32-rear"
                        type="number"
                        min={16}
                        step={1}
                        value={activeSys32.rearOffsetMm ?? 50}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v < 10) return;
                          onChangeInterior(
                            updateZoneSystem32(root, activeZoneCalc.id, {
                              rearOffsetMm: Math.round(v),
                            }),
                          );
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-[11px] tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Split controls (ratio / fixed-mm & removal) */}
      {splitEntries.length > 0 && (
        <div className="mt-2.5 space-y-2 border-t border-slate-200 pt-2">
          <div className="text-[11px] font-semibold text-slate-700">
            Dělení a rozměry polí ({splitEntries.length})
          </div>
          {splitEntries.map(({ node: split, label, dividerKeys }) => {
            const availSpan = computeSplitAvailSpan(split);
            const fixedConsumed =
              split.sizingMode === 'fixed-mm'
                ? split.sizes.slice(0, split.children.length - 1).reduce((a, b) => a + b, 0)
                : 0;
            const fixedRemainder = Math.round(availSpan - fixedConsumed);

            return (
              <div
                key={split.id}
                className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold text-slate-800">{label}</span>
                  <div className="flex items-center gap-1">
                    {onSelectPanel &&
                      dividerKeys.map((dk, dIdx) => (
                        <button
                          key={dk}
                          type="button"
                          onClick={() => onSelectPanel(`${cabinet.id}:${dk}`)}
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          {split.kind === 'split-vertical' ? `Příčka ${dIdx + 1}` : `Přepážka ${dIdx + 1}`}
                        </button>
                      ))}
                    <button
                      type="button"
                      aria-label={`Odstranit dělení ${label}`}
                      onClick={() => {
                        const next = removeSplitNode(root, split.id, 0);
                        onChangeInterior(next);
                        const firstZone = findFirstLeafZone(next);
                        if (firstZone) onSelectZone(firstZone.id);
                      }}
                      className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Odstranit dělení
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className="text-[10px] text-slate-600"
                    htmlFor={`split-mode-${split.id}`}
                  >
                    Režim velikostí:
                  </label>
                  <select
                    id={`split-mode-${split.id}`}
                    value={split.sizingMode}
                    onChange={(e) =>
                      handleUpdateSplitMode(split, e.target.value as SplitSizingMode)
                    }
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                  >
                    <option value="ratio">Poměr (váhy)</option>
                    <option value="fixed-mm">Pevně (mm)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {split.children.map((_, cIdx) => {
                    const isLastFixed =
                      split.sizingMode === 'fixed-mm' && cIdx === split.children.length - 1;
                    const childLabel =
                      split.kind === 'split-vertical'
                        ? `Sloupec ${cIdx + 1}`
                        : `Patro ${cIdx + 1} ${cIdx === 0 ? '(dole)' : cIdx === split.children.length - 1 ? '(nahoře)' : ''}`;
                    return (
                      <div key={cIdx}>
                        <label
                          className="block text-[10px] text-slate-600"
                          htmlFor={`split-size-${split.id}-${cIdx}`}
                        >
                          {childLabel} {split.sizingMode === 'ratio' ? '(poměr)' : '(mm)'}
                        </label>
                        {isLastFixed ? (
                          <div
                            id={`split-size-${split.id}-${cIdx}`}
                            className={`mt-0.5 rounded border px-1.5 py-1 text-[11px] font-semibold tabular-nums ${
                              fixedRemainder <= 0
                                ? 'border-rose-300 bg-rose-50 text-rose-700'
                                : 'border-slate-200 bg-slate-100 text-slate-700'
                            }`}
                          >
                            Zbytek: {fixedRemainder} mm
                          </div>
                        ) : (
                          <input
                            id={`split-size-${split.id}-${cIdx}`}
                            type="number"
                            min={split.sizingMode === 'ratio' ? 0.1 : 20}
                            step={split.sizingMode === 'ratio' ? 0.1 : 1}
                            value={split.sizes[cIdx] ?? (split.sizingMode === 'ratio' ? 1 : 200)}
                            onChange={(e) =>
                              handleUpdateSplitSizeAt(split, cIdx, e.target.value)
                            }
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function collectLeafZoneIds(node: LayoutNode): string[] {
  if (node.kind === 'zone') return [node.id];
  return node.children.flatMap(collectLeafZoneIds);
}

function findFirstLeafZone(node: LayoutNode): LayoutZoneNode | null {
  if (node.kind === 'zone') return node;
  for (const child of node.children) {
    const found = findFirstLeafZone(child);
    if (found) return found;
  }
  return null;
}
