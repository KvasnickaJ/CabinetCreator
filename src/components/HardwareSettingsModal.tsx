import { useEffect, useState } from 'react';
import {
  DEFAULT_HARDWARE_CODES,
  DEFAULT_HARDWARE_PROFILES,
  resolveProfileHardwareItems,
} from '../data/hardwareProfiles';
import type { HardwareItem, HardwareProfile, SharedDividerPinMode } from '../types/cabinet';

interface HardwareSettingsModalProps {
  isOpen: boolean;
  profiles: HardwareProfile[];
  activeProfileId: string;
  hardwareCatalog: HardwareItem[];
  onSaveProfile: (updated: HardwareProfile, applyToCabinet: boolean) => void;
  onClose: () => void;
}

export function HardwareSettingsModal({
  isOpen,
  profiles,
  activeProfileId,
  hardwareCatalog,
  onSaveProfile,
  onClose,
}: HardwareSettingsModalProps) {
  const [draft, setDraft] = useState<HardwareProfile>(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? DEFAULT_HARDWARE_PROFILES[0],
  );

  useEffect(() => {
    if (!isOpen) return;
    const found = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
    if (found) {
      setDraft({ ...found });
    }
  }, [isOpen, activeProfileId, profiles]);

  if (!isOpen) return null;

  const resolved = resolveProfileHardwareItems(draft, hardwareCatalog);
  const joiningHardware = hardwareCatalog.filter(
    (h) => h.category === 'Spojovací kování a materiál',
  );
  const shelfPinHardware = hardwareCatalog.filter(
    (h) =>
      h.code === DEFAULT_HARDWARE_CODES.shelfPin ||
      h.code === DEFAULT_HARDWARE_CODES.shelfPinLocking ||
      h.name.toLowerCase().includes('podpěrka police'),
  );

  const handleResetPreset = () => {
    const preset = DEFAULT_HARDWARE_PROFILES.find((p) => p.id === draft.id);
    if (preset) {
      setDraft({ ...preset });
    }
  };

  const updateNum = (field: keyof HardwareProfile, raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    setDraft((prev) => ({ ...prev, [field]: parsed }));
  };

  const isBuiltinPreset = DEFAULT_HARDWARE_PROFILES.some((p) => p.id === draft.id);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Nastavení kování projektu"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Nastavení kování projektu a CNC vrtání
            </h2>
            <p className="text-xs text-slate-500">
              Výchozí kódy spojovacího kování a rozměry CNC vrtání pro celý projekt (délka nožek se
              nastavuje zvlášť u každé skříňky)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Zavřít
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          <div>
            <label className="block font-medium text-slate-600" htmlFor="hw-profile-name">
              Název sady kování projektu
            </label>
            <input
              id="hw-profile-name"
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <h3 className="font-semibold text-slate-900">Katalogové kódy kování</h3>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-slate-600">
                  Táhlo excentru ({resolved.camBolt?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  value={draft.camBoltCode}
                  onChange={(e) => setDraft((prev) => ({ ...prev, camBoltCode: e.target.value }))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {joiningHardware.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600">
                  Matice excentru ({resolved.camNut?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  value={draft.camNutCode}
                  onChange={(e) => setDraft((prev) => ({ ...prev, camNutCode: e.target.value }))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {joiningHardware.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600">
                  Kolík ({resolved.dowel?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  value={draft.dowelCode}
                  onChange={(e) => setDraft((prev) => ({ ...prev, dowelCode: e.target.value }))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {joiningHardware.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600">
                  Konfirmát ({resolved.confirmat?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  value={draft.confirmatCode}
                  onChange={(e) => setDraft((prev) => ({ ...prev, confirmatCode: e.target.value }))}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {joiningHardware.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3">
            <h3 className="font-semibold text-slate-900">Rozměry vrtání a rozteče (mm)</h3>
            <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block">
                <span className="text-slate-600">Kapsa kolíku (hl.)</span>
                <input
                  type="number"
                  step="0.5"
                  value={draft.defaultDowelEdgeDepthMm}
                  onChange={(e) => updateNum('defaultDowelEdgeDepthMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Excentr Ø (mm)</span>
                <input
                  type="number"
                  step="0.5"
                  value={draft.camHoleDiameterMm}
                  onChange={(e) => updateNum('camHoleDiameterMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Excentr hl. (mm)</span>
                <input
                  type="number"
                  step="0.1"
                  value={draft.camHoleDepthMm}
                  onChange={(e) => updateNum('camHoleDepthMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Osa matice od hrany</span>
                <input
                  type="number"
                  step="0.5"
                  value={draft.camBoltEdgeDistanceMm}
                  onChange={(e) => updateNum('camBoltEdgeDistanceMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Závit táhla Ø</span>
                <input
                  type="number"
                  step="0.5"
                  value={draft.camBoltHoleDiameterMm}
                  onChange={(e) => updateNum('camBoltHoleDiameterMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Kolík Ø</span>
                <input
                  type="number"
                  step="0.5"
                  value={draft.dowelDiameterMm}
                  onChange={(e) => updateNum('dowelDiameterMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Konfirmát Ø</span>
                <input
                  type="number"
                  step="0.5"
                  value={draft.confirmatDiameterMm}
                  onChange={(e) => updateNum('confirmatDiameterMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Systém 32 rozteč</span>
                <input
                  type="number"
                  step="1"
                  value={draft.system32PitchMm}
                  onChange={(e) => updateNum('system32PitchMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <h3 className="font-semibold text-slate-900">Systém 32 a podpěrky polic</h3>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-slate-600" htmlFor="hw-shelf-pin-code">
                  Výchozí podpěrka police ({resolved.shelfPin?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  id="hw-shelf-pin-code"
                  value={draft.shelfPinCode}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, shelfPinCode: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {shelfPinHardware.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name} ({h.priceExclVat} Kč)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600" htmlFor="hw-shared-divider-pin-mode">
                  Vrtání sdílené příčky (Systém 32)
                </label>
                <select
                  id="hw-shared-divider-pin-mode"
                  value={draft.sharedDividerPinMode}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      sharedDividerPinMode: e.target.value as SharedDividerPinMode,
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="shallow-8mm">Mělké otvory (max. 8 mm z každé strany)</option>
                  <option value="through">Průchozí otvory skrz příčku</option>
                  <option value="stagger-z">Střídavý posun v ose Z (+32 mm)</option>
                </select>
              </div>

              <label className="block" htmlFor="hw-shelf-pin-diameter">
                <span className="text-slate-600">Průměr otvoru podpěrky Ø (mm)</span>
                <input
                  id="hw-shelf-pin-diameter"
                  type="number"
                  min="3"
                  step="0.5"
                  value={draft.shelfPinHoleDiameterMm}
                  onChange={(e) => updateNum('shelfPinHoleDiameterMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>

              <label className="block" htmlFor="hw-shelf-pin-depth">
                <span className="text-slate-600">Hloubka otvoru podpěrky (mm)</span>
                <input
                  id="hw-shelf-pin-depth"
                  type="number"
                  min="4"
                  step="0.5"
                  value={draft.shelfPinHoleDepthMm}
                  onChange={(e) => updateNum('shelfPinHoleDepthMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
          <div>
            {isBuiltinPreset && (
              <button
                type="button"
                onClick={handleResetPreset}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Obnovit výchozí hodnoty
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Zrušit
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveProfile(draft, true);
                onClose();
              }}
              className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Uložit pro celý projekt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
