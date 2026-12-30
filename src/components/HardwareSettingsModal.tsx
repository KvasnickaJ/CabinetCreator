import { useEffect, useState } from 'react';
import {
  DEFAULT_HARDWARE_CODES,
  DEFAULT_HARDWARE_PROFILES,
  resolveProfileHardwareItems,
} from '../data/hardwareProfiles';
import { listHingeOptions } from '../engine';
import type {
  DrawerSystemKind,
  HardwareItem,
  HardwareProfile,
  SharedDividerPinMode,
} from '../types/cabinet';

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
  const hingeOptions = listHingeOptions(hardwareCatalog);
  const plateOptions = hardwareCatalog.filter(
    (h) => h.category === 'Panty' && h.name.toLowerCase().includes('podložka'),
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

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <h3 className="font-semibold text-slate-900">Panty, podložky a výsuvy zásuvek</h3>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-slate-600" htmlFor="hw-hinge-overlay">
                  Pant naložený ({resolved.hingeOverlay?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  id="hw-hinge-overlay"
                  value={draft.hingeOverlayCode}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, hingeOverlayCode: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {hingeOptions.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600" htmlFor="hw-hinge-half-overlay">
                  Pant polonaložený ({resolved.hingeHalfOverlay?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  id="hw-hinge-half-overlay"
                  value={draft.hingeHalfOverlayCode}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, hingeHalfOverlayCode: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {hingeOptions.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600" htmlFor="hw-hinge-inset">
                  Pant vložený ({resolved.hingeInset?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  id="hw-hinge-inset"
                  value={draft.hingeInsetCode}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, hingeInsetCode: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {hingeOptions.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.code} — {h.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600" htmlFor="hw-default-drawer-system">
                  Výchozí systém zásuvek
                </label>
                <select
                  id="hw-default-drawer-system"
                  value={draft.defaultDrawerSystem}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      defaultDrawerSystem: e.target.value as DrawerSystemKind,
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="strongbox">StrongBox (16 mm DTDL)</option>
                  <option value="strongroll">Výsuv kolečkový Strong</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600" htmlFor="hw-hinge-plate-h0">
                  Podložka pantu H0 ({resolved.hingePlateH0?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  id="hw-hinge-plate-h0"
                  value={draft.hingePlateH0Code}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, hingePlateH0Code: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {plateOptions.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600" htmlFor="hw-hinge-plate-h2">
                  Podložka pantu H2 ({resolved.hingePlateH2?.priceExclVat ?? '—'} Kč)
                </label>
                <select
                  id="hw-hinge-plate-h2"
                  value={draft.hingePlateH2Code}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, hingePlateH2Code: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  {plateOptions.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <label className="block" htmlFor="hw-hinge-cup-dia">
                <span className="text-slate-600">Miska Ø (mm)</span>
                <input
                  id="hw-hinge-cup-dia"
                  type="number"
                  min="20"
                  step="0.5"
                  value={draft.hingeCupDiameterMm}
                  onChange={(e) => updateNum('hingeCupDiameterMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>

              <label className="block" htmlFor="hw-hinge-cup-depth">
                <span className="text-slate-600">Hloubka misky</span>
                <input
                  id="hw-hinge-cup-depth"
                  type="number"
                  min="5"
                  step="0.5"
                  value={draft.hingeCupDepthMm}
                  onChange={(e) => updateNum('hingeCupDepthMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>

              <label className="block" htmlFor="hw-hinge-cup-edge">
                <span className="text-slate-600">Osa misky (mm)</span>
                <input
                  id="hw-hinge-cup-edge"
                  type="number"
                  min="15"
                  step="0.5"
                  value={draft.hingeCupEdgeDistanceMm}
                  onChange={(e) => updateNum('hingeCupEdgeDistanceMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>

              <label className="block" htmlFor="hw-hinge-plate-setback">
                <span className="text-slate-600">Podložka od hrany</span>
                <input
                  id="hw-hinge-plate-setback"
                  type="number"
                  min="20"
                  step="1"
                  value={draft.hingePlateSetbackMm}
                  onChange={(e) => updateNum('hingePlateSetbackMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>

              <label className="block" htmlFor="hw-hinge-edge-offset">
                <span className="text-slate-600">Krajní pant (mm)</span>
                <input
                  id="hw-hinge-edge-offset"
                  type="number"
                  min="40"
                  step="5"
                  value={draft.hingeEdgeOffsetMm}
                  onChange={(e) => updateNum('hingeEdgeOffsetMm', e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>
            </div>

            <label className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={draft.includeHingeCaps}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, includeHingeCaps: e.target.checked }))
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
              />
              Výchozí přidání krytek pantů ({draft.hingeCupCapCode} + {draft.hingeArmCapCode})
            </label>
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
