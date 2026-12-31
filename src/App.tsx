import { useEffect, useMemo, useRef, useState } from 'react';
import { CabinetList } from './components/CabinetList';
import {
  CabinetPreview2D,
  type PreviewViewMode,
  SetAssemblyPreview,
} from './components/CabinetPreview2D';
import { CarcassConfigForm, type InspectorTab } from './components/CarcassConfigForm';
import { CncPartViewerSvg } from './components/CncPartViewerSvg';
import { HardwareBomTab } from './components/HardwareBomTab';
import { HardwareSettingsModal } from './components/HardwareSettingsModal';
import { MaterialPicker } from './components/MaterialPicker';
import { OrderEntryTab } from './components/OrderEntryTab';
import { ValidationBanner } from './components/ValidationBanner';
import { WorkshopPrintSheet } from './components/WorkshopPrintSheet';
import {
  calculateProject,
  getDefaultHardwareCatalog,
  getDefaultMaterialsCatalog,
} from './engine';
import type { CabinetConfig, HardwareProfile, MaterialItem, Project } from './types/cabinet';
import { computeWholeBoardTotals, formatCurrencyCz } from './utils/clipboard';
import {
  arrangeCabinetsInRow,
  type CabinetPlacement,
  computeAutoRabbetDimensions,
  createDefaultCabinet,
  createDefaultWorkspaceState,
  createEmptyOrderEntryProgress,
  duplicateCabinet,
  ensureCabinetPlacements,
  loadWorkspaceState,
  type OrderEntryProgress,
  parseImportedProjectJson,
  saveWorkspaceState,
  serializeProjectForExport,
  syncCabinetAutoBackParams,
  toggleProgressRecordKey,
  type WorkspaceState,
} from './utils/storage';

type MainTab = 'configurator' | 'order' | 'bom';
type CanvasMode = 'overview' | 'set' | 'cnc';
type MaterialPickerTarget =
  | 'carcass'
  | 'front'
  | 'back'
  | 'drawer'
  | {
      kind: 'panel';
      panelKey: string;
      panelName: string;
      currentMaterialId: number;
      inheritedMaterialId: number;
      suggestedThicknessMm?: number;
    };

export default function App() {
  const materials = useMemo(() => getDefaultMaterialsCatalog(), []);
  const hardwareCatalog = useMemo(() => getDefaultHardwareCatalog(), []);

  const [workspace, setWorkspace] = useState<WorkspaceState>(() => loadWorkspaceState());
  const [activeTab, setActiveTab] = useState<MainTab>('configurator');
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('overview');
  const [overviewMode, setOverviewMode] = useState<PreviewViewMode>('3d');
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('cabinet');
  const [selectedPanelId, setSelectedPanelId] = useState<string>('');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('zone-root');
  const [materialPickerTarget, setMaterialPickerTarget] = useState<MaterialPickerTarget | null>(
    null,
  );
  const [hideFronts, setHideFronts] = useState(false);
  const [showTextures, setShowTextures] = useState(true);
  const [isHardwareModalOpen, setIsHardwareModalOpen] = useState(false);
  const [importStatus, setImportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    saveWorkspaceState(workspace);
  }, [workspace]);

  const effectiveProject = useMemo(
    () => ({
      ...workspace.project,
      cabinets: workspace.project.cabinets.map((cab) =>
        syncCabinetAutoBackParams(cab, materials),
      ),
    }),
    [workspace.project, materials],
  );

  const cabinetPlacements = useMemo(
    () => ensureCabinetPlacements(effectiveProject.cabinets, workspace.cabinetPlacements),
    [effectiveProject.cabinets, workspace.cabinetPlacements],
  );

  const calculation = useMemo(
    () =>
      calculateProject(effectiveProject, {
        materials,
        hardware: hardwareCatalog,
        profiles: workspace.hardwareProfiles,
      }),
    [effectiveProject, workspace.hardwareProfiles, materials, hardwareCatalog],
  );

  const wholeTotals = useMemo(() => computeWholeBoardTotals(calculation.bom), [calculation.bom]);

  const activeCabinetCalc =
    calculation.cabinets.find((c) => c.cabinet.id === workspace.selectedCabinetId) ??
    calculation.cabinets[0];

  const activeCabinet = activeCabinetCalc.cabinet;

  const effectiveSelectedPanelId = activeCabinetCalc.panels.some(
    (p) => p.id === selectedPanelId,
  )
    ? selectedPanelId
    : '';

  const effectiveSelectedZoneId = activeCabinetCalc.zones.some((z) => z.id === selectedZoneId)
    ? selectedZoneId
    : (activeCabinetCalc.zones[0]?.id ?? 'zone-root');

  const updateProject = (updater: (prev: Project) => Project, nextSelectedCabinetId?: string) => {
    setWorkspace((prev) => {
      const nextProject = {
        ...updater(prev.project),
        updatedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        project: nextProject,
        selectedCabinetId: nextSelectedCabinetId ?? prev.selectedCabinetId,
        cabinetPlacements: ensureCabinetPlacements(nextProject.cabinets, prev.cabinetPlacements),
      };
    });
  };

  const handleChangePlacement = (cabinetId: string, placement: CabinetPlacement) => {
    setWorkspace((prev) => ({
      ...prev,
      cabinetPlacements: {
        ...ensureCabinetPlacements(prev.project.cabinets, prev.cabinetPlacements),
        [cabinetId]: placement,
      },
    }));
  };

  const handleArrangeCabinetsInRow = () => {
    setWorkspace((prev) => ({
      ...prev,
      cabinetPlacements: arrangeCabinetsInRow(prev.project.cabinets, prev.cabinetPlacements),
    }));
  };

  const handleUpdateProjectMeta = (
    patch: Partial<Pick<Project, 'name' | 'customerNote'>>,
  ) => {
    updateProject((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateCabinet = (updated: CabinetConfig) => {
    updateProject((prev) => ({
      ...prev,
      cabinets: prev.cabinets.map((cab) => (cab.id === updated.id ? updated : cab)),
    }));
  };

  const handleAddCabinet = () => {
    const nextIndex = workspace.project.cabinets.length + 1;
    const added = createDefaultCabinet(
      nextIndex,
      workspace.project.defaultHardwareProfileId,
      materials,
    );
    updateProject(
      (prev) => ({
        ...prev,
        cabinets: [...prev.cabinets, added],
      }),
      added.id,
    );
  };

  const handleDuplicateCabinet = (cabinetId: string) => {
    const source = workspace.project.cabinets.find((c) => c.id === cabinetId);
    if (!source) return;
    const copy = duplicateCabinet(source);
    updateProject(
      (prev) => ({
        ...prev,
        cabinets: [...prev.cabinets, copy],
      }),
      copy.id,
    );
  };

  const handleDeleteCabinet = (cabinetId: string) => {
    if (workspace.project.cabinets.length <= 1) return;
    const remaining = workspace.project.cabinets.filter((c) => c.id !== cabinetId);
    const nextSelected =
      workspace.selectedCabinetId === cabinetId
        ? remaining[0].id
        : workspace.selectedCabinetId;
    updateProject(
      (prev) => ({
        ...prev,
        cabinets: remaining,
      }),
      nextSelected,
    );
  };

  const orderEntryProgress = workspace.orderEntryProgress ?? createEmptyOrderEntryProgress();

  const handleTogglePanelEntered = (panelSignature: string) => {
    setWorkspace((prev) => {
      const current = prev.orderEntryProgress ?? createEmptyOrderEntryProgress();
      return {
        ...prev,
        orderEntryProgress: {
          ...current,
          enteredPanels: toggleProgressRecordKey(current.enteredPanels, panelSignature),
        },
      };
    });
  };

  const handleToggleCncOpEntered = (cncOpKey: string) => {
    setWorkspace((prev) => {
      const current = prev.orderEntryProgress ?? createEmptyOrderEntryProgress();
      return {
        ...prev,
        orderEntryProgress: {
          ...current,
          enteredCncOps: toggleProgressRecordKey(current.enteredCncOps, cncOpKey),
        },
      };
    });
  };

  const handleResetOrderEntryProgress = () => {
    setWorkspace((prev) => {
      const current = prev.orderEntryProgress ?? createEmptyOrderEntryProgress();
      return {
        ...prev,
        orderEntryProgress: {
          ...current,
          enteredPanels: {},
          enteredCncOps: {},
        },
      };
    });
  };

  const handleToggleHardwareEntered = (code: string) => {
    setWorkspace((prev) => {
      const current = prev.orderEntryProgress ?? createEmptyOrderEntryProgress();
      return {
        ...prev,
        orderEntryProgress: {
          ...current,
          enteredHardware: toggleProgressRecordKey(current.enteredHardware, code),
        },
      };
    });
  };

  const handleResetHardwareProgress = () => {
    setWorkspace((prev) => {
      const current = prev.orderEntryProgress ?? createEmptyOrderEntryProgress();
      return {
        ...prev,
        orderEntryProgress: {
          ...current,
          enteredHardware: {},
        },
      };
    });
  };

  const handleApplyVerifiedProgress = (verified: OrderEntryProgress) => {
    setWorkspace((prev) => {
      const current = prev.orderEntryProgress ?? createEmptyOrderEntryProgress();
      return {
        ...prev,
        orderEntryProgress: {
          enteredPanels: { ...current.enteredPanels, ...verified.enteredPanels },
          enteredCncOps: { ...current.enteredCncOps, ...verified.enteredCncOps },
          enteredHardware: { ...current.enteredHardware, ...verified.enteredHardware },
        },
      };
    });
  };

  const handlePrintDocumentation = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const handleExportJson = () => {
    const json = serializeProjectForExport(
      effectiveProject,
      workspace.hardwareProfiles,
      cabinetPlacements,
      orderEntryProgress,
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeName =
      workspace.project.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'projekt-skrinky';

    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeName}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const imported = parseImportedProjectJson(content);
      setWorkspace({
        project: imported.project,
        hardwareProfiles: imported.hardwareProfiles,
        selectedCabinetId: imported.project.cabinets[0].id,
        cabinetPlacements: imported.cabinetPlacements,
        orderEntryProgress: imported.orderEntryProgress,
      });
      setSelectedPanelId('');
      setSelectedZoneId('zone-root');
      setImportStatus({ kind: 'ok', text: `Načteno: ${file.name}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nepodařilo se načíst soubor JSON.';
      setImportStatus({ kind: 'err', text: msg });
    } finally {
      event.target.value = '';
    }
  };

  const handleResetProject = () => {
    setWorkspace(createDefaultWorkspaceState());
    setSelectedPanelId('');
    setSelectedZoneId('zone-root');
    setImportStatus(null);
  };

  const handleSelectMaterial = (material: MaterialItem) => {
    if (materialPickerTarget === 'carcass') {
      const { rabbetWidthMm, rabbetDepthMm } = computeAutoRabbetDimensions(
        material.thicknessMm,
        activeCabinetCalc.backMaterial.thicknessMm,
      );
      handleUpdateCabinet({
        ...activeCabinet,
        carcassMaterialId: material.id,
        back: {
          ...activeCabinet.back,
          rabbetWidthMm,
          rabbetDepthMm,
        },
      });
    } else if (materialPickerTarget === 'front') {
      handleUpdateCabinet({
        ...activeCabinet,
        frontMaterialId: material.id,
      });
    } else if (materialPickerTarget === 'drawer') {
      handleUpdateCabinet({
        ...activeCabinet,
        drawerMaterialId: material.id,
      });
    } else if (materialPickerTarget === 'back') {
      const { rabbetWidthMm, rabbetDepthMm } = computeAutoRabbetDimensions(
        activeCabinetCalc.carcassMaterial.thicknessMm,
        material.thicknessMm,
      );
      handleUpdateCabinet({
        ...activeCabinet,
        backMaterialId: material.id,
        back: {
          ...activeCabinet.back,
          materialId: material.id,
          grooveWidthMm: material.thicknessMm,
          grooveDepthMm: 12,
          rabbetWidthMm,
          rabbetDepthMm,
        },
      });
    } else if (materialPickerTarget && materialPickerTarget.kind === 'panel') {
      const nextOverrides = { ...(activeCabinet.panelMaterialOverrides ?? {}) };
      if (material.id === materialPickerTarget.inheritedMaterialId) {
        delete nextOverrides[materialPickerTarget.panelKey];
      } else {
        nextOverrides[materialPickerTarget.panelKey] = material.id;
      }
      handleUpdateCabinet({
        ...activeCabinet,
        panelMaterialOverrides: nextOverrides,
      });
    }
  };

  const handleResetPanelMaterial = (panelKey: string) => {
    if (
      !activeCabinet.panelMaterialOverrides ||
      !(panelKey in activeCabinet.panelMaterialOverrides)
    ) {
      return;
    }
    const nextOverrides = { ...activeCabinet.panelMaterialOverrides };
    delete nextOverrides[panelKey];
    handleUpdateCabinet({
      ...activeCabinet,
      panelMaterialOverrides: nextOverrides,
    });
  };

  const handleSaveHardwareProfile = (updatedProfile: HardwareProfile, applyToAll: boolean) => {
    setWorkspace((prev) => {
      const exists = prev.hardwareProfiles.some((p) => p.id === updatedProfile.id);
      const nextProfiles = exists
        ? prev.hardwareProfiles.map((p) => (p.id === updatedProfile.id ? updatedProfile : p))
        : [...prev.hardwareProfiles, updatedProfile];

      const nextCabinets = applyToAll
        ? prev.project.cabinets.map((cab) => ({
            ...cab,
            hardwareProfileId: updatedProfile.id,
            joinery: {
              ...cab.joinery,
              hardwareProfileId: updatedProfile.id,
              dowelEdgeDepthMm: updatedProfile.defaultDowelEdgeDepthMm,
              fastenerDowelSpacingMm: updatedProfile.system32PitchMm,
            },
          }))
        : prev.project.cabinets;

      return {
        ...prev,
        hardwareProfiles: nextProfiles,
        project: {
          ...prev.project,
          defaultHardwareProfileId: applyToAll
            ? updatedProfile.id
            : prev.project.defaultHardwareProfileId,
          cabinets: nextCabinets,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const totalPieces = calculation.cutList.reduce((acc, item) => acc + item.quantity, 0);

  const isConfiguratorTab = activeTab === 'configurator';

  return (
    <>
      <div
        className={
          isConfiguratorTab
            ? 'flex min-h-screen flex-col bg-slate-100 text-slate-900 lg:h-dvh lg:overflow-hidden print:hidden'
            : 'flex min-h-screen flex-col bg-slate-100 text-slate-900 print:hidden'
        }
      >
      {/* Row 1: Set Name + Main Section Selector + Project JSON Actions */}
      <header className="shrink-0 border-b border-slate-300 bg-white">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="sr-only">Konfigurátor skříněk</h1>
            <span className="text-xs font-bold tracking-tight text-emerald-700">
              Konfigurátor skříněk
            </span>
            <span className="text-slate-300">|</span>

            <label className="sr-only" htmlFor="project-name-input">
              Název projektu
            </label>
            <input
              id="project-name-input"
              type="text"
              aria-label="Název projektu"
              value={workspace.project.name}
              onChange={(e) => handleUpdateProjectMeta({ name: e.target.value })}
              className="w-44 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
            />

            <label className="sr-only" htmlFor="project-note-input">
              Poznámka k zakázce
            </label>
            <input
              id="project-note-input"
              type="text"
              aria-label="Poznámka k zakázce"
              value={workspace.project.customerNote ?? ''}
              placeholder="Poznámka k zakázce..."
              onChange={(e) => handleUpdateProjectMeta({ customerNote: e.target.value })}
              className="hidden w-40 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 focus:border-emerald-600 focus:bg-white focus:outline-none sm:block"
            />
          </div>

          <nav
            className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5"
            role="tablist"
            aria-label="Hlavní sekce konfigurátoru"
          >
            {(
              [
                { id: 'configurator', label: 'Konfigurátor a 2D / CNC náhled' },
                { id: 'order', label: 'Zadání do truhlarske-prirezy.cz' },
                { id: 'bom', label: 'Seznam kování' },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition ${
                    selected
                      ? 'bg-emerald-700 text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrintDocumentation}
              className="rounded border border-emerald-700 bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
            >
              Tisk dokumentace
            </button>
            <button
              type="button"
              onClick={() => setIsHardwareModalOpen(true)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Nastavení kování projektu
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Export .json
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Import .json
            </button>
            <button
              type="button"
              onClick={handleResetProject}
              className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
            >
              Nový projekt
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
              aria-label="Importovat projekt ze souboru JSON"
            />
          </div>
        </div>

        {/* Row 2: Compact Price & Validation Bar */}
        <div className="border-t border-slate-200 bg-slate-50 px-3 py-1 text-[11px] sm:px-4">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <span className="font-medium text-emerald-900">
                  Odhad celé desky + kování s 21% DPH:
                </span>
                <strong className="font-bold tabular-nums text-emerald-950">
                  {formatCurrencyCz(wholeTotals.totalWholeBoardsAndHardwareInclVat)}
                </strong>
                <span className="text-slate-500">
                  (bez DPH {formatCurrencyCz(wholeTotals.totalWholeBoardsAndHardwareExclVat)})
                </span>
              </div>

              <span className="hidden text-slate-300 md:inline">|</span>
              <span className="hidden text-slate-600 md:inline">
                Skladová čistá plocha + kování:{' '}
                <strong className="tabular-nums text-slate-800">
                  {formatCurrencyCz(calculation.bom.totals.totalInclVat)}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {importStatus && (
                <span
                  role={importStatus.kind === 'err' ? 'alert' : 'status'}
                  className={
                    importStatus.kind === 'err' ? 'text-rose-700' : 'text-emerald-700'
                  }
                >
                  {importStatus.text}
                </span>
              )}
              <span className="text-slate-600">
                {workspace.project.cabinets.length} skř. / {totalPieces} přířezů
              </span>
              <span
                className={`rounded border px-2 py-0.5 font-semibold ${
                  calculation.validation.errors.length > 0
                    ? 'border-rose-300 bg-rose-50 text-rose-800'
                    : calculation.validation.warnings.length > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {calculation.validation.errors.length > 0
                  ? `Chyby: ${calculation.validation.errors.length}`
                  : calculation.validation.warnings.length > 0
                    ? `Upozornění: ${calculation.validation.warnings.length}`
                    : '✓ Validace bez chyb'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Row 3: Cabinets in Project as Page Tabs */}
      <CabinetList
        project={workspace.project}
        calculation={calculation}
        selectedCabinetId={activeCabinet.id}
        onSelectCabinet={(cabId) => {
          setWorkspace((prev) => ({ ...prev, selectedCabinetId: cabId }));
          setSelectedPanelId('');
          setSelectedZoneId('zone-root');
        }}
        onAddCabinet={handleAddCabinet}
        onDuplicateCabinet={handleDuplicateCabinet}
        onDeleteCabinet={handleDeleteCabinet}
      />

      <main
        className={`mx-auto flex w-full max-w-[1600px] flex-1 flex-col px-3 pb-3 sm:px-4 ${
          isConfiguratorTab ? 'lg:min-h-0' : ''
        }`}
      >
        {activeTab === 'configurator' && (
          <div className="flex flex-1 flex-col overflow-hidden rounded-b-xl rounded-tr-xl border border-slate-300 bg-white shadow-xs lg:min-h-0">
            {/* Fusion 360-style Viewport & Inspector Header */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-3 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5"
                  role="group"
                  aria-label="Hlavní režim náhledu"
                >
                  <button
                    type="button"
                    aria-pressed={canvasMode === 'overview'}
                    onClick={() => setCanvasMode('overview')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      canvasMode === 'overview'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Přehled skříňky
                  </button>
                  <button
                    type="button"
                    aria-pressed={canvasMode === 'set'}
                    onClick={() => {
                      setCanvasMode('set');
                      setSelectedPanelId('');
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      canvasMode === 'set'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Přehled sestavy
                  </button>
                  <button
                    type="button"
                    aria-pressed={canvasMode === 'cnc'}
                    onClick={() => setCanvasMode('cnc')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      canvasMode === 'cnc'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    CNC výkres dílce
                  </button>
                </div>

                {canvasMode === 'overview' && (
                  <div
                    className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5"
                    role="group"
                    aria-label="Přepnutí pohledu skříňky"
                  >
                    {(
                      [
                        { id: '3d', label: '3D pohled' },
                        { id: 'both-2d', label: '2D oba pohledy' },
                      ] as const
                    ).map((mode) => {
                      const active = overviewMode === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setOverviewMode(mode.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                            active
                              ? 'bg-emerald-700 text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {mode.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {canvasMode !== 'cnc' && (
                  <>
                    <div
                      className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5"
                      role="group"
                      aria-label="Režim zobrazení materiálů"
                    >
                      <button
                        type="button"
                        aria-pressed={showTextures}
                        onClick={() => setShowTextures(true)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                          showTextures
                            ? 'bg-emerald-700 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Reálné textury
                      </button>
                      <button
                        type="button"
                        aria-pressed={!showTextures}
                        onClick={() => setShowTextures(false)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                          !showTextures
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Technický pohled
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-pressed={hideFronts}
                      onClick={() => setHideFronts((prev) => !prev)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        hideFronts
                          ? 'border-amber-400 bg-amber-100 text-amber-950'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Skrýt dvířka a čela
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden text-[11px] font-medium text-slate-600 md:inline">
                  {activeCabinet.name} · {activeCabinet.widthMm} × {activeCabinet.heightMm} ×{' '}
                  {activeCabinet.depthMm} mm
                </span>
                <button
                  type="button"
                  onClick={() => setIsInspectorOpen((open) => !open)}
                  aria-expanded={isInspectorOpen}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {isInspectorOpen ? 'Skrýt parametry' : 'Zobrazit parametry'}
                </button>
              </div>
            </div>

            {/* Unified Viewport + Docked Right Inspector */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
              <div className="flex h-[min(62dvh,520px)] min-h-[280px] min-w-0 flex-col overflow-hidden bg-slate-50/70 lg:h-full lg:min-h-0 lg:flex-1">
                {canvasMode === 'overview' ? (
                  <CabinetPreview2D
                    calculation={activeCabinetCalc}
                    materialsCatalog={materials}
                    selectedPanelId={effectiveSelectedPanelId}
                    onSelectPanel={(panelId) => setSelectedPanelId(panelId)}
                    selectedZoneId={effectiveSelectedZoneId}
                    onSelectZone={(zoneId) => {
                      setSelectedZoneId(zoneId);
                      setSelectedPanelId('');
                      setInspectorTab((prev) => (prev === 'fronts' ? 'fronts' : 'interior'));
                    }}
                    hideFronts={hideFronts}
                    showTextures={showTextures}
                    onToggleShowTextures={() => setShowTextures((prev) => !prev)}
                    viewMode={overviewMode}
                    onViewModeChange={setOverviewMode}
                  />
                ) : canvasMode === 'set' ? (
                  <SetAssemblyPreview
                    cabinets={calculation.cabinets}
                    materialsCatalog={materials}
                    placements={cabinetPlacements}
                    selectedCabinetId={activeCabinet.id}
                    hideFronts={hideFronts}
                    showTextures={showTextures}
                    onToggleShowTextures={() => setShowTextures((prev) => !prev)}
                    onSelectCabinet={(cabId) => {
                      setWorkspace((prev) => ({ ...prev, selectedCabinetId: cabId }));
                      setSelectedPanelId('');
                    }}
                    onChangePlacement={handleChangePlacement}
                    onArrangeInRow={handleArrangeCabinetsInRow}
                  />
                ) : (
                  <CncPartViewerSvg
                    panels={activeCabinetCalc.panels}
                    selectedPanelId={effectiveSelectedPanelId}
                    onSelectPanel={(panelId) => setSelectedPanelId(panelId)}
                    validation={activeCabinetCalc.validation}
                  />
                )}

                {activeCabinetCalc.validation.issues.length > 0 && (
                  <div className="max-h-36 shrink-0 overflow-y-auto border-t border-slate-200 bg-white px-3 py-2">
                    <ValidationBanner
                      validation={activeCabinetCalc.validation}
                      cabinetId={activeCabinet.id}
                      title={`Kontrola skříňky „${activeCabinet.name}“`}
                      compact
                      onSelectPanel={(panelId) => {
                        setSelectedPanelId(panelId);
                        setCanvasMode('cnc');
                      }}
                    />
                  </div>
                )}
              </div>

              {isInspectorOpen && (
                <aside
                  aria-label="Boční panel nastavení skříňky"
                  className="w-full shrink-0 border-t border-slate-200 bg-slate-50/90 lg:h-full lg:min-h-0 lg:w-[410px] lg:overflow-y-auto lg:border-t-0 lg:border-l xl:w-[440px]"
                >
                  <CarcassConfigForm
                    cabinet={activeCabinet}
                    carcassMaterial={activeCabinetCalc.carcassMaterial}
                    frontMaterial={activeCabinetCalc.frontMaterial}
                    backMaterial={activeCabinetCalc.backMaterial}
                    drawerMaterial={activeCabinetCalc.drawerMaterial}
                    materialsCatalog={materials}
                    calculatedPanels={activeCabinetCalc.panels}
                    zones={activeCabinetCalc.zones}
                    hardwareProfile={activeCabinetCalc.hardwareProfile}
                    hardwareCatalog={hardwareCatalog}
                    selectedZoneId={effectiveSelectedZoneId}
                    activeTab={inspectorTab}
                    onTabChange={(tab) => {
                      setInspectorTab(tab);
                      setSelectedPanelId('');
                    }}
                    onSelectZone={(zoneId) => {
                      setSelectedZoneId(zoneId);
                      setSelectedPanelId('');
                    }}
                    onSelectPanel={(panelId) => setSelectedPanelId(panelId)}
                    selectedPanelId={effectiveSelectedPanelId}
                    onClearSelectedPanel={() => setSelectedPanelId('')}
                    onChange={handleUpdateCabinet}
                    onOpenCarcassMaterialPicker={() => setMaterialPickerTarget('carcass')}
                    onOpenFrontMaterialPicker={() => setMaterialPickerTarget('front')}
                    onOpenBackMaterialPicker={() => setMaterialPickerTarget('back')}
                    onOpenDrawerMaterialPicker={() => setMaterialPickerTarget('drawer')}
                    onOpenPanelMaterialPicker={(target) =>
                      setMaterialPickerTarget({ kind: 'panel', ...target })
                    }
                    onResetPanelMaterial={handleResetPanelMaterial}
                  />
                </aside>
              )}
            </div>
          </div>
        )}

        {activeTab === 'order' && (
          <div className="rounded-b-xl rounded-tr-xl border border-slate-300 bg-white p-4 shadow-xs space-y-4">
            <ValidationBanner
              validation={calculation.validation}
              title="Kontrola celého projektu před zadáním"
              compact
            />
            <OrderEntryTab
              project={effectiveProject}
              calculation={calculation}
              materials={materials}
              hardwareCatalog={hardwareCatalog}
              progress={orderEntryProgress}
              onTogglePanelEntered={handleTogglePanelEntered}
              onToggleCncOpEntered={handleToggleCncOpEntered}
              onApplyVerifiedProgress={handleApplyVerifiedProgress}
              onResetOrderEntryProgress={handleResetOrderEntryProgress}
              onPrintDocumentation={handlePrintDocumentation}
              onInspectPanel={(cabId, panelId) => {
                setWorkspace((prev) => ({ ...prev, selectedCabinetId: cabId }));
                setSelectedPanelId(panelId);
                setCanvasMode('cnc');
                setActiveTab('configurator');
              }}
            />
          </div>
        )}

        {activeTab === 'bom' && (
          <div className="rounded-b-xl rounded-tr-xl border border-slate-300 bg-white p-4 shadow-xs">
            <HardwareBomTab
              calculation={calculation}
              progress={orderEntryProgress}
              onToggleHardwareEntered={handleToggleHardwareEntered}
              onResetHardwareProgress={handleResetHardwareProgress}
              onPrintDocumentation={handlePrintDocumentation}
            />
          </div>
        )}
      </main>

      <footer className="shrink-0 border-t border-slate-200 bg-white px-3 py-1 text-[11px] text-slate-500 sm:px-4">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
          <span>
            © 2026 Jaroslav Kvasnička ·{' '}
            <a
              href="https://builds.cz"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-emerald-700 hover:underline"
            >
              builds.cz
            </a>
          </span>
          <span title="Otevřená licence MIT: volné užití, úpravy a šíření pouze při zachování uvedení autora (Jaroslav Kvasnička) a textu licence.">
            Open-source <strong className="font-semibold text-slate-700">licence MIT</strong> —
            volné užití a úpravy s uvedením autora
          </span>
        </div>
      </footer>

      <MaterialPicker
        key={
          materialPickerTarget === null
            ? 'closed'
            : typeof materialPickerTarget === 'string'
              ? materialPickerTarget
              : `panel:${materialPickerTarget.panelKey}`
        }
        isOpen={materialPickerTarget !== null}
        title={
          materialPickerTarget === 'back'
            ? 'Výběr materiálu zad skříňky'
            : materialPickerTarget === 'front'
              ? 'Výběr materiálu dvířek a čel'
              : materialPickerTarget === 'drawer'
                ? 'Výběr materiálu zásuvek (16 mm)'
                : materialPickerTarget && typeof materialPickerTarget === 'object'
                  ? `Výběr materiálu dílce: ${materialPickerTarget.panelName}`
                  : 'Výběr materiálu korpusu'
        }
        materials={materials}
        selectedMaterialId={
          materialPickerTarget === 'back'
            ? activeCabinetCalc.backMaterial.id
            : materialPickerTarget === 'front'
              ? activeCabinetCalc.frontMaterial.id
              : materialPickerTarget === 'drawer'
                ? activeCabinetCalc.drawerMaterial.id
                : materialPickerTarget && typeof materialPickerTarget === 'object'
                  ? materialPickerTarget.currentMaterialId
                  : activeCabinetCalc.carcassMaterial.id
        }
        initialThicknessFilter={
          materialPickerTarget === 'drawer'
            ? 16
            : materialPickerTarget && typeof materialPickerTarget === 'object'
              ? (materialPickerTarget.suggestedThicknessMm ?? 'ALL')
              : 'ALL'
        }
        onSelect={handleSelectMaterial}
        onClose={() => setMaterialPickerTarget(null)}
      />

      <HardwareSettingsModal
        isOpen={isHardwareModalOpen}
        profiles={workspace.hardwareProfiles}
        activeProfileId={workspace.project.defaultHardwareProfileId}
        hardwareCatalog={hardwareCatalog}
        onSaveProfile={handleSaveHardwareProfile}
        onClose={() => setIsHardwareModalOpen(false)}
      />
      </div>
      <WorkshopPrintSheet calculation={calculation} />
    </>
  );
}
