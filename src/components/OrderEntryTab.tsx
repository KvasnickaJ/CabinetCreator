import { Fragment, useMemo, useState } from 'react';
import type { MergedCutListItem, ProjectCalculationResult } from '../engine';
import {
  CNC_TABLE_HEADERS,
  type EdgeBandingThicknessMm,
  type HardwareItem,
  type MaterialItem,
  type Project,
} from '../types/cabinet';
import { PortalSyncPanel } from './PortalSyncPanel';
import {
  copyTextToClipboard,
  formatCncCell,
  formatCncRowForCopy,
  formatCncTableForCopy,
  formatEdgesForCopy,
  formatEdgesSummary,
} from '../utils/clipboard';
import {
  buildCncOpProgressKey,
  computeOrderEntryProgressStats,
  countEnteredCncOpsForItem,
  createEmptyOrderEntryProgress,
  formatCutListCabinetBreakdown,
  getCutListCabinetBreakdown,
  type OrderEntryProgress,
} from '../utils/storage';

interface OrderEntryTabProps {
  project?: Project;
  calculation: ProjectCalculationResult;
  materials?: MaterialItem[];
  hardwareCatalog?: HardwareItem[];
  progress?: OrderEntryProgress;
  onTogglePanelEntered?: (panelSignature: string) => void;
  onToggleCncOpEntered?: (cncOpKey: string) => void;
  onApplyVerifiedProgress?: (verified: OrderEntryProgress) => void;
  onResetOrderEntryProgress?: () => void;
  onPrintDocumentation?: () => void;
  onInspectPanel?: (cabinetId: string, panelId: string) => void;
}

function getEdgeBadgeClass(thickness: EdgeBandingThicknessMm): string {
  if (thickness === 2) return 'bg-emerald-100 text-emerald-800 border-emerald-300';
  if (thickness === 1) return 'bg-blue-100 text-blue-800 border-blue-300';
  if (thickness === 0.45 || thickness === 0.4) return 'bg-rose-100 text-rose-800 border-rose-300';
  return 'bg-slate-100 text-slate-500 border-slate-200';
}

function formatGrainText(grain: MergedCutListItem['grainOrientation']): string {
  if (grain === 'svisle') return 'Svisle';
  if (grain === 'vodorovne') return 'Vodorovně';
  return 'Libovolně';
}

export function OrderEntryTab({
  project,
  calculation,
  materials,
  hardwareCatalog,
  progress,
  onTogglePanelEntered,
  onToggleCncOpEntered,
  onApplyVerifiedProgress,
  onResetOrderEntryProgress,
  onPrintDocumentation,
  onInspectPanel,
}: OrderEntryTabProps) {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [hideEntered, setHideEntered] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);

  const safeProgress = progress ?? createEmptyOrderEntryProgress();

  const stats = useMemo(
    () =>
      computeOrderEntryProgressStats(
        calculation.cutList,
        calculation.bom.hardware,
        safeProgress,
      ),
    [calculation.cutList, calculation.bom.hardware, safeProgress],
  );

  const sourceBreakdownBySig = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of calculation.cutList) {
      map.set(
        item.signature,
        formatCutListCabinetBreakdown(
          getCutListCabinetBreakdown(item, calculation.cabinets),
        ),
      );
    }
    return map;
  }, [calculation.cutList, calculation.cabinets]);

  const groupedByMaterial = useMemo(() => {
    const groups = new Map<
      number,
      {
        materialId: number;
        materialName: string;
        thicknessMm: number;
        items: MergedCutListItem[];
        totalPieces: number;
      }
    >();

    for (const item of calculation.cutList) {
      const existing = groups.get(item.materialId);
      if (existing) {
        existing.items.push(item);
        existing.totalPieces += item.quantity;
      } else {
        groups.set(item.materialId, {
          materialId: item.materialId,
          materialName: item.materialName,
          thicknessMm: item.thicknessMm,
          items: [item],
          totalPieces: item.quantity,
        });
      }
    }

    return Array.from(groups.values());
  }, [calculation.cutList]);

  const visibleGroups = useMemo(() => {
    return groupedByMaterial
      .map((group) => ({
        ...group,
        visibleItems: hideEntered
          ? group.items.filter((item) => !safeProgress.enteredPanels[item.signature])
          : group.items,
      }))
      .filter((group) => !hideEntered || group.visibleItems.length > 0);
  }, [groupedByMaterial, hideEntered, safeProgress.enteredPanels]);

  const totalTasks = stats.totalPanelsCount + stats.totalCncOpsCount;
  const completedTasks = stats.enteredPanelsCount + stats.enteredCncOpsCount;
  const progressPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const handleCopy = async (label: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    setCopiedFeedback(
      ok
        ? `Zkopírováno (${label}): ${value.length > 48 ? `${value.slice(0, 48)}…` : value}`
        : 'Nepodařilo se zkopírovat do schránky.',
    );
  };

  const toggleRow = (sig: string) => {
    setExpandedRows((prev) => ({ ...prev, [sig]: !prev[sig] }));
  };

  const expandAll = (expanded: boolean) => {
    const next: Record<string, boolean> = {};
    for (const item of calculation.cutList) {
      next[item.signature] = expanded;
    }
    setExpandedRows(next);
  };

  return (
    <section
      className="space-y-4"
      aria-label="Zadání do truhlarske-prirezy.cz"
    >
      <PortalSyncPanel
        project={project ?? calculation.project}
        calculation={calculation}
        materials={materials}
        hardwareCatalog={hardwareCatalog}
        onApplyVerifiedProgress={onApplyVerifiedProgress}
      />

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Zadání do truhlarske-prirezy.cz
            </h2>
            <p className="text-xs text-slate-600">
              Dílce jsou sloučené podle materiálu, rozměrů, orientace vláken, ABS hran a CNC
              operací. Tlačítky jedním kliknutím zkopírujete hodnoty přímo do formuláře objednávky.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={hideEntered}
                onChange={(e) => setHideEntered(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-700"
              />
              Skrýt zadané
            </label>
            <button
              type="button"
              onClick={() => onResetOrderEntryProgress?.()}
              disabled={stats.enteredPanelsCount === 0 && stats.enteredCncOpsCount === 0}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Vynulovat stav zadání
            </button>
            <button
              type="button"
              onClick={() => expandAll(true)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Rozbalit všechna CNC
            </button>
            <button
              type="button"
              onClick={() => expandAll(false)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Sbalit všechna CNC
            </button>
            <button
              type="button"
              onClick={() => (onPrintDocumentation ? onPrintDocumentation() : window.print())}
              className="rounded-lg border border-emerald-700 bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Tisk dokumentace
            </button>
          </div>
        </div>

        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-medium text-slate-700">
              <span>
                Zadáno dílců:{' '}
                <strong className="tabular-nums text-slate-900">
                  {stats.enteredPanelsCount} / {stats.totalPanelsCount}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                Zadáno CNC operací:{' '}
                <strong className="tabular-nums text-slate-900">
                  {stats.enteredCncOpsCount} / {stats.totalCncOpsCount}
                </strong>
              </span>
            </div>
            <span className="font-semibold tabular-nums text-emerald-800">
              {progressPct} % dokončeno
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Průběh zadání dílců a CNC"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
          >
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {copiedFeedback && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900"
        >
          {copiedFeedback}
        </div>
      )}

      {hideEntered && visibleGroups.length === 0 && calculation.cutList.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-900">
          Všechny dílce jsou označené jako zadané ({stats.enteredPanelsCount} /{' '}
          {stats.totalPanelsCount}).
        </div>
      )}

      {visibleGroups.map((group) => {
        const bomMat = calculation.bom.materials.find((m) => m.materialId === group.materialId);
        return (
          <div
            key={group.materialId}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {group.materialName}{' '}
                  <span className="font-normal text-slate-500">(tl. {group.thicknessMm} mm)</span>
                </h3>
                <p className="text-xs text-slate-600">
                  Skupin dílců: {group.items.length} · Celkem kusů: {group.totalPieces}
                  {bomMat
                    ? ` · Čistá plocha: ${bomMat.netAreaM2.toFixed(2)} m² (odhad s prořezem: ${bomMat.estimatedGrossAreaM2.toFixed(2)} m²)`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    `Skupina ${group.materialName}`,
                    group.items
                      .map(
                        (item) =>
                          `${item.name}\t${item.lengthMm}\t${item.widthMm}\t${item.quantity}\t${formatEdgesForCopy(item.edges)}`,
                      )
                      .join('\n'),
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Kopírovat celý materiál (TSV)
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-[11px] uppercase text-slate-500">
                    <th className="w-14 px-3 py-2 text-center">Zadáno</th>
                    <th className="px-3 py-2">Název dílce</th>
                    <th className="px-3 py-2">Ks</th>
                    <th className="px-3 py-2">Délka (X)</th>
                    <th className="px-3 py-2">Šířka (Y)</th>
                    <th className="px-3 py-2">Vlákna</th>
                    <th className="px-3 py-2">ABS hrany (H1 / H2 / H3 / H4)</th>
                    <th className="px-3 py-2 text-right">CNC a akce</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {group.visibleItems.map((item) => {
                    const isExpanded = Boolean(expandedRows[item.signature]);
                    const isPanelEntered = Boolean(safeProgress.enteredPanels[item.signature]);
                    const enteredCncForPanel = countEnteredCncOpsForItem(
                      item,
                      safeProgress.enteredCncOps,
                    );
                    const totalCncForPanel = item.cncOperations.length;
                    const sourceText = sourceBreakdownBySig.get(item.signature) ?? '';

                    const edgeEntries: Array<{ label: string; value: EdgeBandingThicknessMm }> = [
                      { label: 'H1', value: item.edges.hrana1Mm },
                      { label: 'H2', value: item.edges.hrana2Mm },
                      { label: 'H3', value: item.edges.hrana3Mm },
                      { label: 'H4', value: item.edges.hrana4Mm },
                    ];

                    const visibleCncEntries = item.cncOperations
                      .map((op, opIndex) => ({
                        op,
                        opIndex,
                        opKey: buildCncOpProgressKey(item.signature, opIndex, op),
                      }))
                      .filter(
                        (entry) => !hideEntered || !safeProgress.enteredCncOps[entry.opKey],
                      );

                    return (
                      <Fragment key={item.signature}>
                        <tr
                          className={
                            isPanelEntered
                              ? 'bg-emerald-50/40 text-slate-500 transition-colors'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="px-3 py-2 text-center align-top">
                            <input
                              type="checkbox"
                              checked={isPanelEntered}
                              onChange={() => onTogglePanelEntered?.(item.signature)}
                              aria-label={`Zadáno dílec ${item.name}`}
                              className="mt-0.5 h-4 w-4 cursor-pointer accent-emerald-700"
                            />
                          </td>

                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={
                                  isPanelEntered
                                    ? 'font-semibold text-slate-500 line-through decoration-emerald-600/60'
                                    : 'font-semibold text-slate-900'
                                }
                              >
                                {item.name}
                              </span>
                              {isPanelEntered && (
                                <span className="rounded border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  Zadáno
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopy('Název', item.name)}
                                title="Kopírovat název dílce"
                                aria-label={`Kopírovat název ${item.name}`}
                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200"
                              >
                                Kop. název
                              </button>
                            </div>
                            {sourceText && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                Skříňky: {sourceText}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-2 font-semibold tabular-nums text-slate-900">
                            {item.quantity}
                          </td>

                          <td className="px-3 py-2 tabular-nums">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={
                                  isPanelEntered
                                    ? 'font-semibold text-slate-500'
                                    : 'font-semibold text-slate-900'
                                }
                              >
                                {item.lengthMm} mm
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy('Délka', String(item.lengthMm))}
                                title="Kopírovat délku"
                                aria-label={`Kopírovat délku ${item.lengthMm}`}
                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200"
                              >
                                Kop. délku
                              </button>
                            </div>
                          </td>

                          <td className="px-3 py-2 tabular-nums">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={
                                  isPanelEntered
                                    ? 'font-semibold text-slate-500'
                                    : 'font-semibold text-slate-900'
                                }
                              >
                                {item.widthMm} mm
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy('Šířka', String(item.widthMm))}
                                title="Kopírovat šířku"
                                aria-label={`Kopírovat šířku ${item.widthMm}`}
                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200"
                              >
                                Kop. šířku
                              </button>
                            </div>
                          </td>

                          <td className="px-3 py-2 text-slate-600">
                            {formatGrainText(item.grainOrientation)}
                          </td>

                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1">
                              {edgeEntries.map((edge) => (
                                <span
                                  key={edge.label}
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${getEdgeBadgeClass(edge.value)}`}
                                >
                                  {edge.label}: {edge.value}
                                </span>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(
                                    'Hrany',
                                    `${formatEdgesSummary(item.edges)}`,
                                  )
                                }
                                title="Kopírovat ABS hrany"
                                aria-label={`Kopírovat hrany ${item.name}`}
                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200"
                              >
                                Kop. hrany
                              </button>
                            </div>
                          </td>

                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {totalCncForPanel > 0 && (
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                    enteredCncForPanel === totalCncForPanel
                                      ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                                      : enteredCncForPanel > 0
                                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                                        : 'border-slate-200 bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {enteredCncForPanel}/{totalCncForPanel} CNC
                                </span>
                              )}
                              {onInspectPanel && item.cabinetIds[0] && item.sourcePanelIds[0] && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onInspectPanel(item.cabinetIds[0], item.sourcePanelIds[0])
                                  }
                                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  CNC SVG
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleRow(item.signature)}
                                aria-expanded={isExpanded}
                                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                  isExpanded
                                    ? 'bg-emerald-700 text-white'
                                    : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                }`}
                              >
                                CNC ({totalCncForPanel})
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={8} className="px-4 py-3">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-800">
                                    CNC operace pro dílec „{item.name}“ ({totalCncForPanel})
                                  </span>
                                  {item.cncRotated90 && totalCncForPanel > 0 && (
                                    <span
                                      data-testid="order-cnc-rotated-90-notice"
                                      className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                                    >
                                      CNC otočeno o 90°: {item.cncLengthMm} × {item.cncWidthMm} mm
                                      (stroj truhlarske-prirezy.cz) · Řez dle let: {item.lengthMm}{' '}
                                      × {item.widthMm} mm
                                    </span>
                                  )}
                                </div>
                                {totalCncForPanel > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopy(
                                        `CNC tabulka ${item.name}`,
                                        formatCncTableForCopy(item.cncOperations),
                                      )
                                    }
                                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    Kopírovat všechny CNC řádky
                                  </button>
                                )}
                              </div>

                              {totalCncForPanel === 0 ? (
                                <p className="text-slate-500">
                                  Tento dílec nemá žádné CNC operace.
                                </p>
                              ) : visibleCncEntries.length === 0 ? (
                                <p className="text-emerald-800">
                                  Všechny CNC operace tohoto dílce jsou označené jako zadané (
                                  {enteredCncForPanel} / {totalCncForPanel}).
                                </p>
                              ) : (
                                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                  <table className="w-full border-collapse text-left text-xs">
                                    <thead>
                                      <tr className="border-b border-slate-200 bg-slate-100 text-[11px] font-semibold text-slate-700">
                                        <th className="w-14 px-2.5 py-1.5 text-center">Zadáno</th>
                                        {CNC_TABLE_HEADERS.map((col) => (
                                          <th key={col} className="px-2.5 py-1.5">
                                            {col}
                                          </th>
                                        ))}
                                        <th className="px-2.5 py-1.5 text-right">Kopírovat</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 tabular-nums">
                                      {visibleCncEntries.map(({ op, opIndex, opKey }) => {
                                        const isOpEntered = Boolean(
                                          safeProgress.enteredCncOps[opKey],
                                        );
                                        return (
                                          <tr
                                            key={opKey}
                                            className={
                                              isOpEntered
                                                ? 'bg-emerald-50/40 text-slate-400 line-through decoration-emerald-600/60'
                                                : 'hover:bg-slate-50'
                                            }
                                          >
                                            <td className="px-2.5 py-1.5 text-center">
                                              <input
                                                type="checkbox"
                                                checked={isOpEntered}
                                                onChange={() => onToggleCncOpEntered?.(opKey)}
                                                aria-label={`Zadáno CNC ${item.name} #${opIndex + 1} (${op.Typ})`}
                                                className="h-3.5 w-3.5 cursor-pointer accent-emerald-700"
                                              />
                                            </td>
                                            <td className="px-2.5 py-1.5 font-medium">
                                              {op.Plocha}
                                            </td>
                                            <td className="px-2.5 py-1.5">{op.Typ}</td>
                                            <td className="px-2.5 py-1.5">
                                              {formatCncCell(op.Ø)}
                                            </td>
                                            <td className="px-2.5 py-1.5">{op.X}</td>
                                            <td className="px-2.5 py-1.5">{op.Y}</td>
                                            <td className="px-2.5 py-1.5">
                                              {formatCncCell(op.Z)}
                                            </td>
                                            <td className="px-2.5 py-1.5">
                                              {formatCncCell(op.Šířka)}
                                            </td>
                                            <td className="px-2.5 py-1.5">
                                              {formatCncCell(op['d / hl'])}
                                            </td>
                                            <td className="px-2.5 py-1.5">
                                              {formatCncCell(op.Hrana)}
                                            </td>
                                            <td className="px-2.5 py-1.5 text-right">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleCopy(
                                                    `CNC ${op.Typ}`,
                                                    formatCncRowForCopy(op),
                                                  )
                                                }
                                                className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200"
                                              >
                                                Kop. řádek
                                              </button>
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </section>
  );
}
