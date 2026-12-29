import { useState } from 'react';
import {
  PLINTH_CLIP_LABELS,
  PLINTH_LEG_HEIGHT_BY_CODE,
} from '../data/hardwareProfiles';
import type { CalculatedPanel } from '../engine';
import { computeAutoRabbetDimensions } from '../utils/storage';
import type {
  BackMode,
  BaseMode,
  BottomMode,
  CabinetConfig,
  CabinetPartRole,
  CarcassJointId,
  DowelMode,
  EdgeBandingSpec,
  EdgeBandingThicknessMm,
  JoineryMethod,
  JointVisibility,
  MaterialItem,
  PanelCncEdges,
  PanelGrainOrientation,
  TopMode,
} from '../types/cabinet';
import { MaterialSampleSwatches } from './MaterialPicker';

interface CarcassConfigFormProps {
  cabinet: CabinetConfig;
  carcassMaterial: MaterialItem;
  backMaterial: MaterialItem;
  calculatedPanels: CalculatedPanel[];
  selectedPanelId?: string;
  onClearSelectedPanel?: () => void;
  onChange: (updated: CabinetConfig) => void;
  onOpenCarcassMaterialPicker: () => void;
  onOpenBackMaterialPicker: () => void;
}

const EDGE_OPTIONS: EdgeBandingThicknessMm[] = [0, 0.4, 0.45, 1, 2];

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
  { role: 'sokl', label: 'Sokl' },
];

const JOINT_LABELS: Array<{ id: CarcassJointId; label: string; topModeOnly?: TopMode }> = [
  { id: 'dno-levy', label: 'Dno ↔ Bok levý' },
  { id: 'dno-pravy', label: 'Dno ↔ Bok pravý' },
  { id: 'puda-levy', label: 'Půda ↔ Bok levý' },
  { id: 'puda-pravy', label: 'Půda ↔ Bok pravý' },
  { id: 'trnoz-predni-levy', label: 'Trnož přední ↔ Bok levý', topModeOnly: 'trnože' },
  { id: 'trnoz-predni-pravy', label: 'Trnož přední ↔ Bok pravý', topModeOnly: 'trnože' },
  { id: 'trnoz-zadni-levy', label: 'Trnož zadní ↔ Bok levý', topModeOnly: 'trnože' },
  { id: 'trnoz-zadni-pravy', label: 'Trnož zadní ↔ Bok pravý', topModeOnly: 'trnože' },
];

export function CarcassConfigForm({
  cabinet,
  carcassMaterial,
  backMaterial,
  calculatedPanels,
  selectedPanelId,
  onClearSelectedPanel,
  onChange,
  onOpenCarcassMaterialPicker,
  onOpenBackMaterialPicker,
}: CarcassConfigFormProps) {
  const [selectedEdgePanelKey, setSelectedEdgePanelKey] = useState<string>('bok-levy');
  const [forceCustomAbsCabId, setForceCustomAbsCabId] = useState<string | null>(null);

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
    if (joint.topModeOnly === 'trnože') return cabinet.topMode === 'trnože';
    if (joint.id.startsWith('puda-')) return cabinet.topMode !== 'trnože';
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
    <div className="space-y-2.5 p-2.5 text-xs">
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
                value={cabinet.panelGrainOverrides[selectedEntry.panel.role] ?? 'DEFAULT'}
                onChange={(e) => {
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
                <option value="DEFAULT">Výchozí ({selectedEntry.panel.grainOrientation})</option>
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
          </div>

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
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  { field: 'hrana1Mm', label: 'Hrana 1' },
                  { field: 'hrana2Mm', label: 'Hrana 2' },
                  { field: 'hrana3Mm', label: 'Hrana 3' },
                  { field: 'hrana4Mm', label: 'Hrana 4' },
                ] as const
              ).map(({ field, label }) => {
                const overrideVal = cabinet.panelEdgeOverrides?.[selectedEntry.key]?.[field];
                const effectiveVal = selectedEntry.panel.edges[field];
                return (
                  <div key={field}>
                    <label
                      className="block text-[10px] text-slate-600"
                      htmlFor={`selected-panel-${field}`}
                    >
                      {label} ({effectiveVal} mm)
                    </label>
                    <select
                      id={`selected-panel-${field}`}
                      value={overrideVal === undefined ? 'DEFAULT' : String(overrideVal)}
                      onChange={(e) =>
                        handlePanelEdgeOverrideChange(selectedEntry.key, field, e.target.value)
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="DEFAULT">Auto ({effectiveVal})</option>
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

          {/* Material section for selected part */}
          <div className="mt-2.5 border-t border-emerald-200/80 pt-2">
            {selectedEntry.panel.role === 'zada' ? (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      Materiál zad (samostatný)
                    </div>
                    <div className="font-semibold text-slate-900">{backMaterial.name}</div>
                  </div>
                  <MaterialSampleSwatches material={backMaterial} size="sm" />
                </div>
                <button
                  type="button"
                  onClick={onOpenBackMaterialPicker}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
                >
                  Změnit materiál zad dílce
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      Materiál dílce (sdílený korpus)
                    </div>
                    <div className="font-semibold text-slate-900">{carcassMaterial.name}</div>
                  </div>
                  <MaterialSampleSwatches material={carcassMaterial} size="sm" />
                </div>
                <button
                  type="button"
                  onClick={onOpenCarcassMaterialPicker}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
                >
                  Změnit materiál korpusu dílce
                </button>
                <p className="text-[10px] text-slate-600">
                  Samostatný jiný materiál jen pro jeden dílec korpusu zatím výpočetní jádro
                  nepodporuje (vyžaduje rozšíření mimo Part 03).
                </p>
              </div>
            )}
          </div>
        </section>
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
        <h3 className="text-sm font-semibold text-slate-900">Materiál korpusu a zad</h3>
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
  );
}
