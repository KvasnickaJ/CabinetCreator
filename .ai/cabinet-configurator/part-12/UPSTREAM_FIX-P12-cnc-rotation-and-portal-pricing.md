# Upstream Fix Handoff — Part 12: Portal CNC Short-X Rotation (`sirka < vyska`) & Accurate `truhlarske-prirezy.cz` Pricing Model

## Summary
During the live Human / Bench Gate test of **Part 12** against `truhlarske-prirezy.cz` (draft order `#53778`, *Kuchyňská sestava 1*), two upstream defects / model gaps outside Part 12's Scope (`src/engine/` and BOM pricing) were verified with real portal output:

1. **CRITICAL CNC Geometry Defect (`sirka < vyska` on fixed-grain panels, e.g., wide doors):**
   - `truhlarske-prirezy.cz`'s CNC coordinate system **always** orients the longer panel edge along `X` (`dilec_x = max(sirka, vyska)`) and the shorter edge along `Y` (`dilec_y = min(sirka, vyska)`), **even when `letaDekoru = 1` (`Po délce`) and `sirka < vyska`**.
   - Upstream `src/engine/` currently rotates `lengthMm < widthMm` **only** when `grainOrientation === 'libovolne'` (`shouldRotateForLibovolne`), leaving fixed-grain panels like wide short doors (`1908 mm` wide × `470.5 mm` tall, `svisle` grain) with `lengthMm = 470.5`, `widthMm = 1908`, and CNC coordinates along `X ∈ [0, 470.5]`.
   - When entered on `truhlarske-prirezy.cz` (either manually from `OrderEntryTab` / `CncPartViewerSvg` OR via Part 12's auto-uploader), the portal renders **`1908 x 470.5 x 18 mm - Horní plocha`** and drills both Ø35 hinge cups at `(100, 21.5)` and `(370.5, 21.5)` clustered on the **1908 mm long edge** instead of spanning the **470.5 mm hinged short edge**.

2. **BOM & Price Estimation Gap (`src/engine/bom.ts`, `src/utils/clipboard.ts`, `src/components/HardwareBomTab.tsx`):**
   - Live quote from `truhlarske-prirezy.cz` on the exact same project (`Kuchyňská sestava 1`, 11 panel groups / 14 pcs, 132 CNC ops, 6 hardware SKUs) revealed the portal's real pricing structure (`11 052,13 Kč bez DPH`), exposing three systematic inaccuracies in the current configurator BOM estimate:
     1. **Stock (`isFeatured: true`, green) vs. Non-Stock (`isFeatured: false`) board billing:** Currently `computeWholeBoardTotals` charges whole sheets for *all* materials. In reality, `truhlarske-prirezy.cz` bills green stock (`isFeatured: true`) boards by fractional used sheet area (`Prořez (odpad): neplatíte`), and bills whole sheets **only** for non-stock (`isFeatured: false`) materials (confirmed by portal banner: *"V zakázce máte použitý materiál, který není skladový... v ceně jej účtujeme vždy po celých tabulích."*).
     2. **Missing ABS edge tape material cost:** Currently ABS edges show `bm` only with `0 Kč`.
     3. **Missing portal labor / machining & dispatch fees (`Cena práce`):** Cutting (`Řezání`), edge banding (`Hranování`), CNC machining (`CNC obrábění do plochy`), and packaging/dispatch (`Balení a expedice`) are currently omitted from BOM totals.

---

## Observed Evidence & Verbatim Portal Output

### 1. CNC Short-X Rotation Defect (`dilec-121501`, `Dvířka` in order `#53778`)
Verbatim read-back from `POST /__portal/verify` (`idZakazka: "53778"`):
```text
ORDER: 53778
PANEL: 121501 name= Dvířka sirka= 470.5 vyska= 1908.0
  letaDekoru: ['<option value="1" selected>', '<option value="2" >']
  CNC HTML:
    Horní | Neprůchozí | Ø35 | X=100   | Y=21.5 | hl=12.5
    Horní | Neprůchozí | Ø35 | X=370.5 | Y=21.5 | hl=12.5
```
Live portal CNC preview rendering for `dilec-121501`:
- Caption: **`1908 x 470.5 x 18 mm - Horní plocha`** (`Hrana 1` bottom & `Hrana 3` top = `1908 mm`; `Hrana 4` left & `Hrana 2` right = `470.5 mm`).
- Both Ø35 hinge cups rendered along `Hrana 1` (`1908 mm` bottom edge) at `X=100` and `X=370.5`, instead of along the `470.5 mm` vertical hinge edge.
- Meanwhile, configurator `CncPartViewerSvg` drew `470.5 × 1908 × 18 mm` (`H1` bottom = `470.5 mm`) with hinge cups along `H1`, disagreeing with the live portal CNC coordinate frame.
- Other panels in `#53778` with `sirka < vyska`: `Dno zásuvky 1 / 2` (`443.0 × 1839.0`), `Záda` (`938.0 × 1938.0`). Any fixed-grain panel (`svisle` or `vodorovne`) whose grain-axis dimension is shorter than its cross-grain dimension hits this exact bug whenever it has CNC operations.

### 2. Live Portal Quote Breakdown (`Kuchyňská sestava 1`, Order `#53778`)

**Materiál (bez DPH):**
| Portal Line | Portal Qty | Waste Rule | Portal Price (bez DPH) | Derived Rate (bez DPH) | Configurator BOM Comparison |
| --- | --- | --- | --- | --- | --- |
| **DTDL 18 Egger W960 SM Bílá, 2800×2070×18** *(green / `isFeatured: true`)* | `1.26 ks` | `neplatíte` | `1 857,45 Kč` | ~`1 474,17 Kč/deska` (`254,34 Kč/m²`; net `6.39 m²` × ~`1.14` = `1.26` sheets) | Configurator billed 2 whole sheets (`3 590,74 Kč` s DPH) instead of fractional stock area |
| **DTDL 12 Egger W960 SM Bílá, 2800×2070×12** *(non-green / `isFeatured: false`)* | `1.00 ks` | `4 %` | `1 672,72 Kč` | `1 672,72 Kč/deska` (whole sheet billed) | Configurator billed 1 whole sheet (`2 019,79 Kč` s DPH) — matches whole-sheet rule |
| **DTDL 16 Egger W960 SM Bílá, 2800×2070×16** *(green / `isFeatured: true`)* | `0.41 ks` | `neplatíte` | `667,60 Kč` | ~`1 628,29 Kč/deska` (`280,93 Kč/m²`; net `1.88 m²` × ~`1.26` = `0.41` sheets) | Configurator billed 1 whole sheet (`2 068,88 Kč` s DPH) instead of fractional stock area |
| **ABS 0,45×22 HU10113 Bílá Hladká 100** | `11.59 m` | — | `111,46 Kč` | **`9,62 Kč/bm`** (`111.46 / 11.59`) | Matches net `7.94 + 3.65 = 11.59 bm` exactly; currently priced at `0 Kč` |
| **ABS 2×22 HU10113 Bílá Hladká 100** | `23.47 m` | — | `374,05 Kč` | **`15,94 Kč/bm`** (`374.05 / 23.47`) | Matches net `23.47 bm` exactly; currently priced at `0 Kč` |
| **M0901956** Excentr táhlo, eurozávit | `20.00 ks` | — | `35,00 Kč` | `1,75 Kč/ks` | Configurator: `1,80 Kč/ks` (`36,00 Kč`) |
| **M0900133** Excentr matice | `20.00 ks` | — | `32,20 Kč` | `1,61 Kč/ks` | Configurator: `1,60 Kč/ks` (`32,00 Kč`) |
| **M1200015** Kolík, 8×35 mm, buk | `25.00 ks` | — | `5,25 Kč` | `0,21 Kč/ks` | Configurator: `0,20 Kč/ks` (`5,00 Kč`) |
| **M0900275** Pant vložený Strong 110° | `2.00 ks` | — | `35,86 Kč` | `17,93 Kč/ks` | Configurator: `17,90 Kč/ks` (`35,80 Kč`) |
| **M0900272** Podložka pantu Strong H2 | `2.00 ks` | — | `5,44 Kč` | `2,72 Kč/ks` | Configurator: `2,70 Kč/ks` (`5,40 Kč`) |
| **M0900149** Výsuv StrongBox 450/86 bílý | `2.00 ks` | — | `734,08 Kč` | `367,04 Kč/ks` | Configurator: `367,00 Kč/ks` (`734,00 Kč`) |

**Cena práce (bez DPH):**
| Labor Item | Portal Qty | Portal Price (bez DPH) | Derived Unit Rate (bez DPH) |
| --- | --- | --- | --- |
| **Řezání** (cutting) | `51.38 m` | `1 654,44 Kč` | **`32,20 Kč/m`** (`1654.44 / 51.38 = 32.2001`) |
| **Hranování** (edge banding labor) | `35.06 m` | `1 227,79 Kč` | **`35,02 Kč/m`** (`1227.79 / 35.06 = 35.0197`; qty = exact net ABS `11.59 + 23.47 = 35.06 m`) |
| **CNC obrábění do plochy** | `132.00 operací` | `1 977,08 Kč` | **`14,98 Kč/operace`** (`1977.08 / 132 = 14.9779`) |
| **Balení a expedice** | `1.00 zakázka` | `661,71 Kč` | **`661,71 Kč/zakázka`** (fixed per order) |
| **Celková cena materiálu a práce (bez dopravy)** | — | **`11 052,13 Kč bez DPH`** (`13 373,08 Kč` s 21% DPH) | — |

---

## Suspected Upstream Modules / Files (Outside Part 12 Scope)
- **CNC Orientation / Coordinate Frame (Part 2 / Part 4 / Part 6 / Part 10):**
  - `src/engine/cnc.ts` (panel frame / `shouldRotateForLibovolne` / CNC projection when `lengthMm < widthMm`)
  - `src/engine/fronts.ts` (door/drawer panel `lengthMm` vs `widthMm` & hinge/handle CNC projection)
  - `src/engine/carcass.ts`, `src/engine/interior.ts`, `src/engine/joinery.ts` (any fixed-grain panel with `lengthMm < widthMm`)
  - `src/components/CncPartViewerSvg.tsx` & `src/components/WorkshopPrintSheet.tsx` (CNC drawing display & orientation note when cut `sirka < vyska` differs from CNC `X ≥ Y` machine frame)
- **BOM & Price Calculation (Part 2 / Part 4 / Part 10):**
  - `src/engine/bom.ts` (`buildProjectBom`, `ProjectBomSummary`, `BomTotals` — add `isFeatured`-aware board billing, ABS tape material cost, and portal labor/machining/dispatch estimate breakdown)
  - `src/utils/clipboard.ts` (`computeWholeBoardTotals` — differentiate `isFeatured: true` fractional stock boards vs `isFeatured: false` whole-sheet boards, plus estimated labor/ABS totals)
  - `src/components/HardwareBomTab.tsx` & `src/App.tsx` (display accurate breakdown of stock vs non-stock boards, ABS tape material, cutting/edge-banding/CNC/packaging labor estimates, and updated header summary total)

---

## Required Upstream Fixes

### Fix 1 — Exact `truhlarske-prirezy.cz` CNC Axis Mapping when `sirka < vyska`
1. Verify on `truhlarske-prirezy.cz` (using one test panel with `sirka < vyska` and asymmetrical ABS edges, e.g. H1=2 mm, H2=1 mm, H3=0.45 mm, H4=0) the exact 90° rotation/mapping that `cnc.php` applies to `Hrana 1..4`, `X`, `Y`, `Z`, and groove directions (`X+`/`Y+`) when `sirka < vyska`.
2. Update `src/engine/` (and `CncPartViewerSvg` / `OrderEntryTab` / `WorkshopPrintSheet`) so that:
   - Cut list dimensions (`Délka / sirka`, `Šířka / vyska`, `letaDekoru`) remain faithful to the selected grain orientation (`svisle`/`vodorovne`/`libovolne`), **AND**
   - CNC operation coordinates (`Plocha`, `X`, `Y`, `Z`, `Hrana`) match `truhlarske-prirezy.cz`'s actual CNC frame (`X = max(sirka, vyska)`, `Y = min(sirka, vyska)`) whenever `sirka < vyska`, with a clear Czech UI note on the CNC drawing when the CNC machine frame is rotated 90° relative to cut grain!
   - Add unit tests in `src/engine/__tests__/` covering fixed-grain wide doors (`width > height`, `svisle` grain) and fixed-grain panels where `lengthMm < widthMm` verifying hinge/dowel/groove coordinates match the portal's `max × min` CNC frame.

### Fix 2 — Accurate `truhlarske-prirezy.cz` Pricing & Labor Model in BOM
1. In `src/engine/bom.ts` (and `src/utils/clipboard.ts` / `src/components/HardwareBomTab.tsx` / `src/App.tsx`):
   - **Boards:** Respect `material.isFeatured`:
     - `isFeatured === true` (green stock materials — *"skladové, neplatíte prořez"*): bill by actual used sheet fraction / estimated gross area (`netAreaM2 * ~1.15`, not whole sheets).
     - `isFeatured === false` (non-stock materials): bill by whole sheets (`estimatedSheetsCount * sheetAreaM2 * unitPriceExclVat`), with clear Czech label indicating whole-sheet billing.
   - **ABS Edge Material (`bm`):** Add configurable/default unit rates based on live portal quote:
     - `0.4` / `0.45 mm`: `~9.62 Kč/bm` bez DPH
     - `1 mm`: interpolate/configurable (e.g., `~12.50 Kč/bm` bez DPH)
     - `2 mm`: `~15.94 Kč/bm` bez DPH
   - **Portal Labor & Dispatch (`Cena práce`, clearly marked as *orientační odhad dle ceníku portálu*):**
     - `Řezání`: `~32.20 Kč/m` bez DPH × estimated cutting meters (e.g., sum of panel half-perimeters + trim cuts, calibrated against `51.38 m` on the 14-piece benchmark order).
     - `Hranování`: `~35.02 Kč/m` bez DPH × `totalNetEdgeLengthBm`.
     - `CNC obrábění`: `~14.98 Kč/operace` bez DPH × total CNC operation count across all pieces (`sum(panel.cncOperations.length * panel.quantity)`).
     - `Balení a expedice`: `~661.71 Kč` bez DPH per order (when order has ≥ 1 panel).
   - Surface both **Materiál + kování** and **Celkový odhad včetně práce a expedice (bez DPH / s 21% DPH)** cleanly in `HardwareBomTab` and the top summary bar, updating unit and UI tests accordingly.

---

## Post-Fix Re-Run Prep Needed for Part 12
- Part 12's implementation (`src/utils/portalSync.ts`, `src/utils/__tests__/portalSync.test.ts`, `scripts/portal-bridge.mjs`, `src/components/PortalSyncPanel.tsx`, `vite.config.ts`, `OrderEntryTab.tsx`, `App.tsx`, `app.test.tsx`) already passes all 81 automated tests, typecheck, lint, and production build, and successfully uploaded 11/11 panels, 132/132 CNC ops (including `X+` grooves via `type`), and 6/6 hardware SKUs on live order `#53778`.
- After upstream Fix 1 & Fix 2 land:
  1. Re-run/resume **Part 12** (reset `part-12/status.json` to `pending` or resume cleanly):
     - Add `/moje-zakazky/<id>` URL parsing to `inspectPortalPageState` in `scripts/portal-bridge.mjs` (minor polish found during `#53778` test).
     - Verify `buildPortalOrderPayload` and `comparePortalOrderWithProject` align 1:1 with the updated upstream `src/engine/` CNC frame for `sirka < vyska` panels (such as wide `svisle` doors).
     - Re-run Fast Gate (`npm run typecheck && npm run lint && npm test && npm run build`) and live Human / Bench Gate on a dummy draft `Zakázka` confirming 100% 1:1 match AND correct visual hinge placement on wide doors.
