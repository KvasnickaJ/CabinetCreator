import { useEffect, useState } from 'react';
import {
  DEFAULT_HARDWARE_PROFILES,
  resolveProfileHardwareItems,
} from '../data/hardwareProfiles';
import type { HardwareItem, HardwareProfile } from '../types/cabinet';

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
  const [editingId, setEditingId] = useState(activeProfileId);
  const [draft, setDraft] = useState<HardwareProfile>(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? DEFAULT_HARDWARE_PROFILES[0],
  );

  useEffect(() => {
    if (!isOpen) return;
    const found = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
    if (found) {
      setEditingId(found.id);
      setDraft({ ...found });
    }
  }, [isOpen, activeProfileId, profiles]);

  if (!isOpen) return null;

  const resolved = resolveProfileHardwareItems(draft, hardwareCatalog);
  const joiningHardware = hardwareCatalog.filter(
    (h) => h.category === 'Spojovací kování a materiál',
  );
  const legHardware = hardwareCatalog.filter((h) => h.category === 'Nožky a kluzáky');

  const handleSelectProfile = (profileId: string) => {
    const found = profiles.find((p) => p.id === profileId);
    if (found) {
      setEditingId(found.id);
      setDraft({ ...found });
    }
  };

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
      aria-label="Nastavení profilu kování"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Nastavení profilu kování a CNC vrtání
            </h2>
            <p className="text-xs text-slate-500">
              Úprava katalogových kódů (táhlo, matice, kolík, konfirmát, nožky) a vrtacích parametrů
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
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-medium text-slate-600" htmlFor="hw-profile-select">
                Vybraný profil
              </label>
              <select
                id="hw-profile-select"
                value={editingId}
                onChange={(e) => handleSelectProfile(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600" htmlFor="hw-profile-name">
                Název profilu
              </label>
              <input
                id="hw-profile-name"
                type="text"
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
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

              <div>
                <label className="block text-slate-600">Výchozí soklová noha</label>
                <select
                  value={draft.defaultLegCode}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      defaultLegCode: e.target.value as HardwareProfile['defaultLegCode'],
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {(['M0901147', 'M0901757', 'M0901148'] as const).map((code) => {
                    const item = legHardware.find((h) => h.code === code);
                    return (
                      <option key={code} value={code}>
                        {code} — {item?.name ?? code}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-slate-600">Výchozí příchytka soklu</label>
                <select
                  value={draft.defaultClipCode}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      defaultClipCode: e.target.value as HardwareProfile['defaultClipCode'],
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {(['M0901149', 'M0901150'] as const).map((code) => {
                    const item = legHardware.find((h) => h.code === code);
                    return (
                      <option key={code} value={code}>
                        {code} — {item?.name ?? code}
                      </option>
                    );
                  })}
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
              Uložit a použít pro skříňku
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
