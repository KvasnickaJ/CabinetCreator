import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectCalculationResult } from '../engine';
import type { HardwareItem, MaterialItem, Project } from '../types/cabinet';
import {
  buildPortalOrderPayload,
  comparePortalOrderWithProject,
  parsePortalCncListHtml,
  parsePortalDilceListHtml,
  parsePortalFittingsCartHtml,
  type PortalActualOrderState,
  type PortalParsedCncOp,
  type PortalVerificationResult,
} from '../utils/portalSync';
import type { OrderEntryProgress } from '../utils/storage';

interface PortalBridgeStatus {
  available: boolean;
  browserOpen: boolean;
  onPortal: boolean;
  loggedIn: boolean;
  url: string | null;
  openOrderId: string | null;
  openOrderName: string | null;
  busy: boolean;
  activeOperation: 'idle' | 'uploading' | 'verifying';
  lastError: string | null;
}

interface PortalReadBackResponse {
  idZakazka?: string;
  orderName?: string;
  dilceHtml?: string;
  cncHtmlByPanelId?: Record<string, string>;
  fittingsCartHtml?: string;
  hranaThicknessById?: Record<string, number>;
}

interface PortalLogEntry {
  id: number;
  level: 'info' | 'warn' | 'ok' | 'error';
  message: string;
}

export interface PortalSyncPanelProps {
  project: Project;
  calculation: ProjectCalculationResult;
  materials?: MaterialItem[];
  hardwareCatalog?: HardwareItem[];
  onApplyVerifiedProgress?: (verified: OrderEntryProgress) => void;
}

type BridgeAvailability = 'checking' | 'available' | 'unavailable';

function buildActualStateFromReadBack(readBack: PortalReadBackResponse): PortalActualOrderState {
  const panels = parsePortalDilceListHtml(
    readBack.dilceHtml ?? '',
    readBack.hranaThicknessById,
  );
  const cncByPanelId: Record<string, PortalParsedCncOp[]> = {};
  for (const [panelId, html] of Object.entries(readBack.cncHtmlByPanelId ?? {})) {
    cncByPanelId[panelId] = parsePortalCncListHtml(html);
  }
  const hardware = parsePortalFittingsCartHtml(readBack.fittingsCartHtml ?? '');
  return {
    idZakazka: readBack.idZakazka,
    orderName: readBack.orderName,
    panels,
    cncByPanelId,
    hardware,
  };
}

export function PortalSyncPanel({
  project,
  calculation,
  materials,
  hardwareCatalog,
  onApplyVerifiedProgress,
}: PortalSyncPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [availability, setAvailability] = useState<BridgeAvailability>('checking');
  const [status, setStatus] = useState<PortalBridgeStatus | null>(null);
  const [uploadMode, setUploadMode] = useState<'new' | 'existing'>('new');
  const [orderNameInput, setOrderNameInput] = useState<string>(
    () => project.name.trim() || 'Zakázka skříněk',
  );
  const [manualOrderId, setManualOrderId] = useState<string>('');
  const [includeHardware, setIncludeHardware] = useState(true);

  const [isLaunching, setIsLaunching] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [logs, setLogs] = useState<PortalLogEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);
  const [verification, setVerification] = useState<PortalVerificationResult | null>(null);
  const [showDiffDetails, setShowDiffDetails] = useState(true);
  const [appliedFeedback, setAppliedFeedback] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const nextLogIdRef = useRef(1);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOrderNameInput(project.name.trim() || 'Zakázka skříněk');
  }, [project.name]);

  const appendLog = useCallback((level: PortalLogEntry['level'], message: string) => {
    const entry: PortalLogEntry = {
      id: nextLogIdRef.current++,
      level,
      message,
    };
    setLogs((prev) => [...prev.slice(-199), entry]);
  }, []);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  const payload = useMemo(
    () =>
      buildPortalOrderPayload(project, calculation, {
        materials,
        hardware: hardwareCatalog,
      }),
    [project, calculation, materials, hardwareCatalog],
  );

  const fetchStatus = useCallback(async (signal?: AbortSignal) => {
    if (typeof globalThis.fetch !== 'function') {
      setAvailability('unavailable');
      return;
    }
    try {
      const res = await globalThis.fetch('/__portal/status', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok) {
        if (res.status >= 500 && contentType.includes('application/json')) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          setAvailability('available');
          setErrorMessage(
            errData.error ?? `Lokální most vrátil chybu (HTTP ${res.status}).`,
          );
          return;
        }
        setAvailability('unavailable');
        setStatus(null);
        return;
      }
      if (!contentType.includes('application/json')) {
        setAvailability('unavailable');
        setStatus(null);
        return;
      }
      const data = (await res.json()) as Partial<PortalBridgeStatus>;
      if (data && data.available === true) {
        setAvailability('available');
        setStatus({
          available: true,
          browserOpen: Boolean(data.browserOpen),
          onPortal: Boolean(data.onPortal),
          loggedIn: Boolean(data.loggedIn),
          url: data.url ?? null,
          openOrderId: data.openOrderId ?? null,
          openOrderName: data.openOrderName ?? null,
          busy: Boolean(data.busy),
          activeOperation: data.activeOperation ?? 'idle',
          lastError: data.lastError ?? null,
        });
        if (data.openOrderId) {
          setManualOrderId((prev) => prev || String(data.openOrderId));
        }
      } else {
        setAvailability('unavailable');
        setStatus(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setAvailability('unavailable');
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchStatus(controller.signal);
    return () => controller.abort();
  }, [fetchStatus]);

  useEffect(() => {
    if (availability !== 'available' || !status?.browserOpen || status.loggedIn || isUploading || isVerifying) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [availability, status?.browserOpen, status?.loggedIn, isUploading, isVerifying, fetchStatus]);

  const handleLaunchPortal = async () => {
    setIsExpanded(true);
    setErrorMessage(null);
    setIsLaunching(true);
    try {
      const res = await globalThis.fetch('/__portal/launch', {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const data = (await res.json()) as Partial<PortalBridgeStatus> & { error?: string };
      if (!res.ok || data.error) {
        throw new Error(data.error ?? `Nepodařilo se otevřít okno prohlížeče (HTTP ${res.status}).`);
      }
      setStatus({
        available: true,
        browserOpen: Boolean(data.browserOpen),
        onPortal: Boolean(data.onPortal),
        loggedIn: Boolean(data.loggedIn),
        url: data.url ?? null,
        openOrderId: data.openOrderId ?? null,
        openOrderName: data.openOrderName ?? null,
        busy: Boolean(data.busy),
        activeOperation: data.activeOperation ?? 'idle',
        lastError: data.lastError ?? null,
      });
      appendLog(
        'info',
        'Otevřeno okno Chromium s portálem truhlarske-prirezy.cz. Přihlaste se prosím ručně.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nepodařilo se spustit okno prohlížeče.';
      setErrorMessage(msg);
      appendLog('error', msg);
    } finally {
      setIsLaunching(false);
    }
  };

  const handleClosePortal = async () => {
    setErrorMessage(null);
    try {
      await globalThis.fetch('/__portal/close', { method: 'POST' });
      appendLog('info', 'Okno prohlížeče portálu bylo zavřeno.');
      await fetchStatus();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Nepodařilo se zavřít prohlížeč.');
    }
  };

  const runVerificationFromReadBack = useCallback(
    (readBack: PortalReadBackResponse) => {
      const actual = buildActualStateFromReadBack(readBack);
      const result = comparePortalOrderWithProject(payload, actual);
      setVerification(result);
      setShowDiffDetails(!result.isExactMatch);
      setAppliedFeedback(null);
      if (readBack.idZakazka) {
        setLastOrderId(readBack.idZakazka);
        setManualOrderId(readBack.idZakazka);
      }
      appendLog(
        result.isExactMatch ? 'ok' : 'warn',
        result.isExactMatch
          ? `Ověření 1:1 úspěšné — všechny dílce (${result.summary.matchedPanels}/${result.summary.expectedPanels}), CNC (${result.summary.matchedCncOps}/${result.summary.expectedCncOps}) i kování (${result.summary.matchedHardware}/${result.summary.expectedHardware}) přesně souhlasí.`
          : `Ověření 1:1 našlo ${result.discrepancies.length} rozdílů oproti projektu.`,
      );
    },
    [payload, appendLog],
  );

  const handleUploadOrder = async () => {
    setIsExpanded(true);
    setErrorMessage(null);
    setAppliedFeedback(null);
    setVerification(null);
    setUploadPercent(0);
    setLogs([]);
    setIsUploading(true);

    const targetOrderId = (manualOrderId.trim() || status?.openOrderId || '').trim();
    const requestPayload = includeHardware ? payload : { ...payload, hardware: [] };

    try {
      const res = await globalThis.fetch('/__portal/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: requestPayload,
          mode: uploadMode,
          idZakazka: uploadMode === 'existing' ? targetOrderId : undefined,
          orderName: orderNameInput.trim() || payload.orderName,
          includeHardware,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error ?? `Nahrávání selhalo (HTTP ${res.status}).`);
      }

      const processLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        const event = JSON.parse(trimmed) as {
          type?: string;
          percent?: number;
          level?: PortalLogEntry['level'];
          message?: string;
          idZakazka?: string;
          readBack?: PortalReadBackResponse;
        };
        if (event.type === 'progress') {
          if (typeof event.percent === 'number') {
            setUploadPercent(event.percent);
          }
          if (event.message) {
            appendLog(event.level ?? 'info', event.message);
          }
        } else if (event.type === 'complete') {
          setUploadPercent(100);
          if (event.idZakazka) {
            setLastOrderId(event.idZakazka);
            setManualOrderId(event.idZakazka);
          }
          if (event.readBack) {
            runVerificationFromReadBack(event.readBack);
          }
        } else if (event.type === 'error') {
          throw new Error(event.message ?? 'Během nahrávání na portál došlo k chybě.');
        }
      };

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            processLine(line);
          }
        }
        if (buffer.trim()) {
          processLine(buffer);
        }
      } else {
        const text = await res.text();
        for (const line of text.split('\n')) {
          processLine(line);
        }
      }

      await fetchStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chyba při nahrávání na portál.';
      setErrorMessage(msg);
      setLogs((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.level === 'error' && last.message === msg) return prev;
        return [...prev.slice(-199), { id: nextLogIdRef.current++, level: 'error', message: msg }];
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleVerifyStandalone = async () => {
    setIsExpanded(true);
    setErrorMessage(null);
    setAppliedFeedback(null);
    setIsVerifying(true);
    try {
      const targetOrderId = (manualOrderId.trim() || lastOrderId || status?.openOrderId || '').trim();
      const res = await globalThis.fetch('/__portal/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idZakazka: targetOrderId || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        readBack?: PortalReadBackResponse;
      };
      if (!res.ok || !data.ok || !data.readBack) {
        throw new Error(data.error ?? `Ověření shody selhalo (HTTP ${res.status}).`);
      }
      runVerificationFromReadBack(data.readBack);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nepodařilo se ověřit zakázku na portálu.';
      setErrorMessage(msg);
      appendLog('error', msg);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleApplyVerified = () => {
    if (!verification || !onApplyVerifiedProgress) return;
    onApplyVerifiedProgress(verification.verifiedProgress);
    const panelsCount = Object.keys(verification.verifiedProgress.enteredPanels).length;
    const cncCount = Object.keys(verification.verifiedProgress.enteredCncOps).length;
    const hwCount = Object.keys(verification.verifiedProgress.enteredHardware).length;
    setAppliedFeedback(
      `Označeno jako Zadáno: ${panelsCount} dílců, ${cncCount} CNC operací, ${hwCount} položek kování.`,
    );
  };

  const handleExportPortalJson = () => {
    const json = JSON.stringify(payload, null, 2);
    const safeName =
      payload.orderName
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'zakazka-portal';
    const fileName = `${safeName}-portal.json`;

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
    setExportFeedback(
      `Exportován balíček „${fileName}“. Pro nahrání z terminálu spusťte: npm run portal-upload -- ${fileName}`,
    );
  };

  const verifiedTotalCount = verification
    ? Object.keys(verification.verifiedProgress.enteredPanels).length +
      Object.keys(verification.verifiedProgress.enteredCncOps).length +
      Object.keys(verification.verifiedProgress.enteredHardware).length
    : 0;

  const sessionBadge = (() => {
    if (availability === 'checking') {
      return {
        label: 'Kontroluji lokální most…',
        cls: 'border-slate-200 bg-slate-100 text-slate-600',
      };
    }
    if (availability === 'unavailable') {
      return {
        label: 'Statický režim (export JSON)',
        cls: 'border-slate-300 bg-slate-100 text-slate-700',
      };
    }
    if (status?.loggedIn) {
      return {
        label: status.openOrderId
          ? `Přihlášeno · Zakázka #${status.openOrderId}`
          : 'Přihlášeno na portálu',
        cls: 'border-emerald-300 bg-emerald-100 text-emerald-900',
      };
    }
    if (status?.browserOpen) {
      return {
        label: 'Chromium otevřeno · Čeká na přihlášení',
        cls: 'border-amber-300 bg-amber-100 text-amber-900',
      };
    }
    return {
      label: 'Lokální most připraven',
      cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    };
  })();

  const isBusy = isLaunching || isUploading || isVerifying;

  return (
    <div
      className="rounded-xl border border-emerald-200 bg-emerald-50/40 shadow-xs"
      aria-label="Automatický přenos na truhlarske-prirezy.cz"
    >
      {/* Compact collapsible header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Automatický přenos a 1:1 ověření (truhlarske-prirezy.cz)
          </h3>
          <span
            data-testid="portal-bridge-status-badge"
            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${sessionBadge.cls}`}
          >
            {sessionBadge.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availability === 'unavailable' && (
            <button
              type="button"
              onClick={handleExportPortalJson}
              className="rounded-lg border border-emerald-700 bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Exportovat balíček (.json) pro portál
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {isExpanded ? 'Sbalit přenos' : 'Rozbalit přenos'}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="space-y-3 border-t border-emerald-200/80 bg-white px-4 py-3.5 rounded-b-xl">
          <p className="text-xs text-slate-600">
            Přihlášení probíhá ručně v lokálním okně Chromium — hesla ani cookies se nikam
            neukládají. Nástroj vytvoří nebo doplní rozpracovanou zakázku,{' '}
            <strong>nikdy neklikne na „Objednat“ ani objednávku neodešle</strong>.
          </p>

          {availability === 'unavailable' ? (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <p>
                Lokální Playwright most (<code>/__portal/status</code>) není v tomto statickém
                náhledu dostupný. Spusťte aplikaci přes <code>npm run dev</code>, nebo exportujte
                balíček zakázky a nahrajte jej z terminálu příkazem{' '}
                <code>npm run portal-upload -- &lt;soubor.json&gt;</code>.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPortalJson}
                  className="rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Exportovat balíček (.json) pro portál
                </button>
                <span className="text-[11px] text-slate-500">
                  Obsahuje {payload.summary.panelGroups} skupin dílců ({payload.summary.totalPieces}{' '}
                  ks), {payload.summary.totalCncOps} CNC operací a {payload.summary.hardwareSkus}{' '}
                  položek kování.
                </span>
              </div>
              {exportFeedback && (
                <div
                  role="status"
                  className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-900"
                >
                  {exportFeedback}
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 lg:grid-cols-3">
              {/* Step 1 */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-xs font-bold text-slate-900">
                  1. Otevřít portál a přihlásit se
                </div>
                <div className="space-y-1 text-[11px] text-slate-600">
                  <div>
                    Stav okna:{' '}
                    <strong className="text-slate-900">
                      {status?.browserOpen ? 'Otevřeno (Chromium)' : 'Zavřeno'}
                    </strong>
                  </div>
                  <div>
                    Přihlášení:{' '}
                    <strong className={status?.loggedIn ? 'text-emerald-800' : 'text-amber-800'}>
                      {status?.loggedIn ? 'Přihlášeno' : 'Čeká na ruční přihlášení'}
                    </strong>
                  </div>
                  {status?.openOrderId && (
                    <div>
                      Otevřená zakázka:{' '}
                      <strong className="text-slate-900">
                        #{status.openOrderId}
                        {status.openOrderName ? ` (${status.openOrderName})` : ''}
                      </strong>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleLaunchPortal}
                    className="rounded-lg border border-emerald-700 bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isLaunching ? 'Otevírám…' : '1. Otevřít portál a přihlásit se'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void fetchStatus()}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Obnovit stav
                  </button>
                  {status?.browserOpen && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleClosePortal}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Zavřít okno
                    </button>
                  )}
                </div>
              </div>

              {/* Step 2 */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-xs font-bold text-slate-900">
                  2. Nahrát zakázku na portál
                </div>

                <div className="space-y-1.5 text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5 text-slate-700">
                    <input
                      type="radio"
                      name="portal-upload-mode"
                      checked={uploadMode === 'new'}
                      onChange={() => setUploadMode('new')}
                      className="accent-emerald-700"
                    />
                    Vytvořit novou zakázku
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5 text-slate-700">
                    <input
                      type="radio"
                      name="portal-upload-mode"
                      checked={uploadMode === 'existing'}
                      onChange={() => setUploadMode('existing')}
                      className="accent-emerald-700"
                    />
                    Nahrát do otevřené zakázky
                  </label>
                </div>

                {uploadMode === 'new' ? (
                  <div>
                    <label
                      htmlFor="portal-order-name"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Název zakázky na portálu
                    </label>
                    <input
                      id="portal-order-name"
                      type="text"
                      value={orderNameInput}
                      onChange={(e) => setOrderNameInput(e.target.value)}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="portal-order-id"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      ID otevřené zakázky
                    </label>
                    <input
                      id="portal-order-id"
                      type="text"
                      value={manualOrderId}
                      onChange={(e) => setManualOrderId(e.target.value)}
                      placeholder={status?.openOrderId ?? 'např. 12345'}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                )}

                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeHardware}
                    onChange={(e) => setIncludeHardware(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Vložit také kování do košíku ({payload.summary.hardwareSkus} položek)
                </label>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={isBusy || payload.panels.length === 0}
                    onClick={handleUploadOrder}
                    className="rounded-lg border border-emerald-700 bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isUploading ? 'Nahrávám…' : '2. Nahrát zakázku na portál'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportPortalJson}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Exportovat balíček (.json) pro portál
                  </button>
                </div>
              </div>

              {/* Step 3 */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-xs font-bold text-slate-900">
                  3. Ověřit shodu 1:1 s portálem
                </div>
                <p className="text-[11px] text-slate-600">
                  Načte zpět uložené dílce, ABS hrany, CNC operace i kování a porovná je s
                  konfigurátorem (tolerance ±0,1 mm).
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleVerifyStandalone}
                    className="rounded-lg border border-slate-800 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isVerifying ? 'Ověřuji…' : '3. Ověřit shodu 1:1 s portálem'}
                  </button>
                </div>
                {lastOrderId && (
                  <div className="text-[11px] text-slate-600">
                    Poslední ověřená zakázka: <strong className="text-slate-900">#{lastOrderId}</strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {exportFeedback && availability === 'available' && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900"
            >
              {exportFeedback}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
            >
              {errorMessage}
            </div>
          )}

          {/* Upload progress bar & scrollable log */}
          {(isUploading || logs.length > 0) && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">Průběh přenosu na portál</span>
                <span className="font-semibold tabular-nums text-emerald-800">
                  {uploadPercent} %
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Průběh nahrávání na portál"
                aria-valuenow={uploadPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
              >
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                  style={{ width: `${uploadPercent}%` }}
                />
              </div>
              <div
                ref={logContainerRef}
                aria-label="Protokol komunikace s portálem"
                className="max-h-36 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px]"
              >
                {logs.map((entry) => (
                  <div
                    key={entry.id}
                    className={
                      entry.level === 'error'
                        ? 'text-rose-700'
                        : entry.level === 'warn'
                          ? 'text-amber-800'
                          : entry.level === 'ok'
                            ? 'text-emerald-800'
                            : 'text-slate-700'
                    }
                  >
                    {entry.message}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 1:1 Verification Result Card */}
          {verification && (
            <div
              data-testid="portal-verification-result"
              className={`space-y-2.5 rounded-lg border p-3 ${
                verification.isExactMatch
                  ? 'border-emerald-300 bg-emerald-50/70'
                  : 'border-amber-300 bg-amber-50/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div
                    className={`text-xs font-bold ${
                      verification.isExactMatch ? 'text-emerald-900' : 'text-amber-950'
                    }`}
                  >
                    {verification.isExactMatch
                      ? '✓ Shoda 1:1 s portálem potvrzena'
                      : `Nalezeno rozdílů oproti portálu: ${verification.discrepancies.length}`}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700 tabular-nums">
                    <span>
                      Dílce:{' '}
                      <strong>
                        {verification.summary.matchedPanels} / {verification.summary.expectedPanels}
                      </strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      CNC:{' '}
                      <strong>
                        {verification.summary.matchedCncOps} / {verification.summary.expectedCncOps}
                      </strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      Kování:{' '}
                      <strong>
                        {verification.summary.matchedHardware} /{' '}
                        {verification.summary.expectedHardware}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {verification.discrepancies.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDiffDetails((prev) => !prev)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {showDiffDetails ? 'Skrýt seznam rozdílů' : 'Zobrazit rozdíly'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={verifiedTotalCount === 0 || !onApplyVerifiedProgress}
                    onClick={handleApplyVerified}
                    className="rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Označit ověřené položky jako Zadáno
                  </button>
                </div>
              </div>

              {appliedFeedback && (
                <div
                  role="status"
                  className="rounded border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-900"
                >
                  {appliedFeedback}
                </div>
              )}

              {verification.discrepancies.length > 0 && showDiffDetails && (
                <ul
                  aria-label="Seznam rozdílů oproti portálu"
                  className="max-h-48 list-disc space-y-1 overflow-y-auto rounded border border-amber-200 bg-white py-2 pr-3 pl-6 text-xs text-slate-800"
                >
                  {verification.discrepancies.map((diff, idx) => (
                    <li key={`${diff.category}-${idx}`}>{diff.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
