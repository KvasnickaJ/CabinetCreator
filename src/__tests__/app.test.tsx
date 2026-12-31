import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import {
  addShelfToZone,
  calculateProject,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createEmptyInteriorZone,
  setZoneFront,
  splitZoneNode,
  updateDividerJointOverride,
  updateZoneSystem32,
} from '../engine';
import { buildPortalOrderPayload } from '../utils/portalSync';
import {
  createDefaultProject,
  loadWorkspaceState,
  parseImportedProjectJson,
  resolveFloorWallDragPosition,
  serializeProjectForExport,
  snapCabinetPlacement,
  WORKSPACE_STORAGE_KEY,
} from '../utils/storage';

describe('Cabinet Configurator App UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Fusion 360 layout, 3D/2D technical drawing switcher, and zoomable CNC Horní/Spodní SVG diagrams', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Konfigurátor skříněk' })).toBeInTheDocument();
    expect(screen.getByLabelText('Název projektu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nastavení kování projektu' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Profil kování')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Viditelnost spojů')).not.toBeInTheDocument();
    expect(screen.queryByText(/bez chyb a kolizí/i)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Seznam kování' })).toBeInTheDocument();
    expect(screen.getByLabelText('Boční panel nastavení skříňky')).toBeInTheDocument();

    // Open project hardware settings from header; verify no default leg length clutter
    fireEvent.click(screen.getByRole('button', { name: 'Nastavení kování projektu' }));
    const hwDialog = screen.getByRole('dialog', { name: 'Nastavení kování projektu' });
    expect(within(hwDialog).queryByText('Výchozí soklová noha')).not.toBeInTheDocument();
    fireEvent.click(within(hwDialog).getByRole('button', { name: 'Zavřít' }));

    // Overview selector has ONLY 3D pohled and 2D oba pohledy (technical drawing with front & side)
    expect(screen.getByRole('button', { name: '3D pohled' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2D oba pohledy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pohled zepředu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Boční řez' })).not.toBeInTheDocument();

    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    expect(threeDSvg).toBeInTheDocument();
    expect(screen.queryByTestId('cnc-face-view-Horní')).not.toBeInTheDocument();

    // Nothing selected initially; clicking a 3D part shows part joinery/dowels/cam face and hides cabinet settings
    expect(screen.queryByLabelText(/Parametry vybraného dílce/i)).not.toBeInTheDocument();
    expect(screen.getByText('Rozměry a označení skříňky')).toBeInTheDocument();
    const dnoPartGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('· Dno:'),
    );
    expect(dnoPartGroup).toBeDefined();
    if (dnoPartGroup) {
      fireEvent.click(dnoPartGroup);
      expect(screen.getByLabelText(/Parametry vybraného dílce/i)).toBeInTheDocument();
      expect(screen.getByLabelText('Směr vláken dílce')).toBeInTheDocument();
      expect(screen.getByLabelText('Typ spojení dílce')).toBeInTheDocument();
      expect(screen.getByLabelText('Režim kolíků')).toBeInTheDocument();
      expect(screen.getByLabelText('Plocha pro matici excentru')).toBeInTheDocument();
      expect(screen.queryByText('Rozměry a označení skříňky')).not.toBeInTheDocument();

      // Setting cam housing face to Horní displays visible Excentr cam nuts on Dno in 3D view
      fireEvent.change(screen.getByLabelText('Plocha pro matici excentru'), {
        target: { value: 'horni' },
      });
      expect(
        threeDSvg.querySelectorAll('[data-connection-kind="excentr"]').length,
      ).toBeGreaterThan(0);
      fireEvent.change(screen.getByLabelText('Plocha pro matici excentru'), {
        target: { value: 'auto' },
      });

      fireEvent.click(threeDSvg);
      expect(screen.queryByLabelText(/Parametry vybraného dílce/i)).not.toBeInTheDocument();
      expect(screen.getByText('Rozměry a označení skříňky')).toBeInTheDocument();
    }

    // Switching joinery method to Konfirmát shows visible screw heads on outer panel in 3D view
    fireEvent.change(screen.getByLabelText('Výchozí způsob spojení skříňky'), {
      target: { value: 'konfirmat' },
    });
    expect(
      threeDSvg.querySelectorAll('[data-connection-kind="konfirmat"]').length,
    ).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Výchozí způsob spojení skříňky'), {
      target: { value: 'excentr-kolik' },
    });

    fireEvent.click(screen.getByRole('button', { name: '2D oba pohledy' }));
    expect(screen.getByRole('img', { name: /Technický výkres 2D/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Pohled zepředu na skříňku/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Boční řez skříňkou/i })).toBeInTheDocument();

    // Material cards display 2 sample images (Textura + Struktura) with hover zoom popup
    const textureSwatches = screen.getAllByRole('img', { name: /Textura materiálu/i });
    expect(textureSwatches.length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('img', { name: /Struktura povrchu/i }).length).toBeGreaterThanOrEqual(2);
    const firstSwatchFigure = textureSwatches[0].closest('figure');
    expect(firstSwatchFigure).not.toBeNull();
    if (firstSwatchFigure) {
      fireEvent.mouseEnter(firstSwatchFigure);
      expect(screen.getByRole('tooltip')).toHaveTextContent('Zvětšená textura dekoru');
      fireEvent.mouseLeave(firstSwatchFigure);
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    }

    // Switch primary selector to CNC výkres dílce -> renders Horní and Spodní side-by-side with zoom
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    expect(screen.queryByRole('img', { name: /Technický výkres 2D/i })).not.toBeInTheDocument();

    const horniView = screen.getByTestId('cnc-face-view-Horní');
    const spodniView = screen.getByTestId('cnc-face-view-Spodní');
    expect(within(horniView).getByRole('img', { name: /CNC pohled Horní/i })).toBeInTheDocument();
    expect(within(spodniView).getByRole('img', { name: /CNC pohled Spodní/i })).toBeInTheDocument();
    expect(within(horniView).getAllByText('[0,0]').length).toBeGreaterThan(0);
    expect(within(spodniView).getAllByText('[0,0]').length).toBeGreaterThan(0);
    expect(within(horniView).getByText(/H1: 0.45 mm/)).toBeInTheDocument();
    expect(within(horniView).getByText(/H2: 2 mm/)).toBeInTheDocument();
    expect(within(horniView).getByText(/H3: 2 mm/)).toBeInTheDocument();
    expect(within(horniView).getByText(/H4: 2 mm/)).toBeInTheDocument();

    // Verify CNC zoom works
    expect(screen.getByText('100 %')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Přiblížit CNC výkres' }));
    expect(screen.getByText('125 %')).toBeInTheDocument();

    // Inspector toggle hides & restores settings panel inside overview
    fireEvent.click(screen.getByRole('button', { name: 'Skrýt parametry' }));
    expect(screen.queryByLabelText('Boční panel nastavení skříňky')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit parametry' }));
    expect(screen.getByLabelText('Boční panel nastavení skříňky')).toBeInTheDocument();
  });

  it('supports adding, confirming duplication/deletion of cabinets, and live recalculation', () => {
    render(<App />);

    expect(screen.getByText(/Skříňky v projektu \(1\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Přidat skříňku' }));
    expect(screen.getByText(/Skříňky v projektu \(2\)/)).toBeInTheDocument();

    const widthInput = screen.getByLabelText('Šířka (mm)') as HTMLInputElement;
    fireEvent.change(widthInput, { target: { value: '800' } });
    expect(screen.getAllByText(/800 × 820 × 560 mm/).length).toBeGreaterThan(0);

    // Cancel duplicate confirmation first
    const duplicateBtns = screen.getAllByRole('button', { name: /Duplikovat/i });
    fireEvent.click(duplicateBtns[0]);
    const dupDialog = screen.getByRole('dialog', { name: 'Potvrzení duplikace skříňky' });
    fireEvent.click(within(dupDialog).getByRole('button', { name: 'Zrušit' }));
    expect(screen.getByText(/Skříňky v projektu \(2\)/)).toBeInTheDocument();

    // Confirm duplicate
    fireEvent.click(screen.getAllByRole('button', { name: /Duplikovat/i })[0]);
    const dupDialogConfirm = screen.getByRole('dialog', { name: 'Potvrzení duplikace skříňky' });
    fireEvent.click(within(dupDialogConfirm).getByRole('button', { name: 'Ano, duplikovat' }));
    expect(screen.getByText(/Skříňky v projektu \(3\)/)).toBeInTheDocument();

    // Confirm delete
    fireEvent.click(screen.getAllByRole('button', { name: /Smazat/i })[2]);
    const delDialog = screen.getByRole('dialog', { name: 'Potvrzení smazání skříňky' });
    fireEvent.click(within(delDialog).getByRole('button', { name: 'Ano, smazat' }));
    expect(screen.getByText(/Skříňky v projektu \(2\)/)).toBeInTheDocument();
  });

  it('filters materials by search, thickness, category, and hides NEDOSTUPNÉ items', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál korpusu' }));
    const dialog = screen.getByRole('dialog', { name: 'Výběr materiálu korpusu' });

    expect(within(dialog).getAllByRole('img', { name: /Textura materiálu/i }).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByRole('img', { name: /Struktura povrchu/i }).length).toBeGreaterThan(0);

    const searchInput = within(dialog).getByLabelText('Hledat materiál');
    fireEvent.change(searchInput, { target: { value: 'W980' } });
    expect(within(dialog).getAllByText(/Platinově bílá - NEDOSTUPNÉ/i).length).toBeGreaterThan(0);

    const hideUnavailableCheckbox = within(dialog).getByLabelText('Skrýt NEDOSTUPNÉ');
    fireEvent.click(hideUnavailableCheckbox);
    expect(within(dialog).queryByText(/Platinově bílá - NEDOSTUPNÉ/i)).not.toBeInTheDocument();

    // Filter by thickness 18 mm and select Dub Bardolino
    fireEvent.change(searchInput, { target: { value: 'H1145' } });
    fireEvent.change(within(dialog).getByLabelText('Filtr tloušťky'), { target: { value: '18' } });
    fireEvent.change(within(dialog).getByLabelText('Filtr kategorie materiálu'), {
      target: { value: 'DTDL' },
    });

    const selectBtn = within(dialog).getByRole('button', { name: 'Vybrat' });
    fireEvent.click(selectBtn);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByText(/H1145 ST10 Dub Bardolino/i).length).toBeGreaterThan(0);
  });

  it('displays grouped order entry with 9-column CNC table and hardware BOM with VAT & copy', async () => {
    render(<App />);

    // Open Order Entry tab
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    expect(
      screen.getByRole('heading', { name: /DTDL 18 Egger W960 SM Bílá/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /HDF 3 Kronospan LAK 101 PE Bílá/i }),
    ).toBeInTheDocument();

    // Expand CNC operations for the first panel
    const cncButtons = screen.getAllByRole('button', { name: /CNC \(\d+\)/i });
    expect(cncButtons.length).toBeGreaterThan(0);
    fireEvent.click(cncButtons[0]);

    for (const header of ['Plocha', 'Typ', 'Ø', 'X', 'Y', 'Z', 'Šířka', 'd / hl', 'Hrana']) {
      expect(screen.getAllByRole('columnheader', { name: header }).length).toBeGreaterThan(0);
    }

    // Copy a length value
    const copyLenBtns = screen.getAllByRole('button', { name: /Kopírovat délku/i });
    fireEvent.click(copyLenBtns[0]);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();

    // Open Hardware BOM tab
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomSection = screen.getByLabelText('Seznam kování a materiálový rozpis');
    expect(within(bomSection).getByText('M0901956')).toBeInTheDocument();
    expect(within(bomSection).getByText('M0900133')).toBeInTheDocument();
    expect(within(bomSection).getByText('M1200015')).toBeInTheDocument();
    expect(
      within(bomSection).getAllByText(/Odhad celé desky \+ kování \(s 21% DPH\)/i).length,
    ).toBeGreaterThan(0);
    expect(within(bomSection).getAllByText(/Celé desky s 21% DPH/i).length).toBeGreaterThan(0);

    fireEvent.click(within(bomSection).getByRole('button', { name: 'Kopírovat kód M0901956' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('M0901956');
  });

  it('persists workspace in localStorage and round-trips project JSON cleanly', () => {
    const project = createDefaultProject();
    project.name = 'Testovací sestava';
    project.cabinets[0].widthMm = 750;
    project.cabinets[0].panelEdgeOverrides = {
      'bok-levy': { hrana1Mm: 2, hrana3Mm: 0 },
    };

    const json = serializeProjectForExport(project);
    const parsed = parseImportedProjectJson(json);

    expect(parsed.project.name).toBe('Testovací sestava');
    expect(parsed.project.cabinets[0].widthMm).toBe(750);
    expect(parsed.project.cabinets[0].panelEdgeOverrides?.['bok-levy']).toEqual({
      hrana1Mm: 2,
      hrana3Mm: 0,
    });

    window.localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        project: parsed.project,
        hardwareProfiles: parsed.hardwareProfiles,
        selectedCabinetId: parsed.project.cabinets[0].id,
      }),
    );

    const reloaded = loadWorkspaceState();
    expect(reloaded.project.name).toBe('Testovací sestava');
    expect(reloaded.project.cabinets[0].widthMm).toBe(750);
  });

  it('updates CNC SVG tooltips, auto back groove, custom ABS mode, joinery modes, and validation alerts live', () => {
    render(<App />);

    // Automatic groove width (3 mm for HDF 3) and fixed 12 mm depth, with editable inset
    expect(screen.getByTestId('back-groove-width-auto')).toHaveTextContent('3 mm');
    expect(screen.getByTestId('back-groove-depth-fixed')).toHaveTextContent('12 mm');
    fireEvent.change(screen.getByLabelText('Odsazení zezadu (mm)'), {
      target: { value: '20' },
    });

    // Change back material to 16 mm board and verify groove width auto-updates to 16 mm while depth stays 12 mm
    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál zad' }));
    const backDialog = screen.getByRole('dialog', { name: 'Výběr materiálu zad skříňky' });
    fireEvent.change(within(backDialog).getByLabelText('Filtr tloušťky'), { target: { value: '16' } });
    fireEvent.click(within(backDialog).getAllByRole('button', { name: 'Vybrat' })[0]);
    expect(screen.getByTestId('back-groove-width-auto')).toHaveTextContent('16 mm');
    expect(screen.getByTestId('back-groove-depth-fixed')).toHaveTextContent('12 mm');

    // Enabling polodrážka (falc) locks rabbet width to back thickness (16 mm) and depth to carcass - 6 mm (12 mm)
    const rabbetCheckbox = screen.getByLabelText('Polodrážka (falc) v hraně') as HTMLInputElement;
    fireEvent.click(rabbetCheckbox);
    expect(screen.getByTestId('back-rabbet-width-auto')).toHaveTextContent('16 mm (dle tl. zad)');
    expect(screen.getByTestId('back-rabbet-depth-auto')).toHaveTextContent(
      '12 mm (tl. korpusu − 6 mm)',
    );
    fireEvent.click(rabbetCheckbox);
    expect(screen.getByTestId('back-groove-width-auto')).toHaveTextContent('16 mm');

    // Switch to CNC view to inspect pink markers, tooltips, and ABS edges
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    const horniView = screen.getByTestId('cnc-face-view-Horní');
    const firstHoleTooltip = horniView.querySelector('svg title');
    expect(firstHoleTooltip?.textContent).toMatch(/Plocha:.*X=.*Y=/);
    const interactiveMarker = horniView.querySelector('svg g[tabindex="0"]');
    expect(interactiveMarker).not.toBeNull();
    if (interactiveMarker) {
      fireEvent.mouseEnter(interactiveMarker);
      expect(screen.getByText(/Ø— \| X=6 Y=28 Z=12 \| Šířka=16/)).toBeInTheDocument();
    }

    // Custom ABS inputs are hidden until "Vlastní nastavení ABS hran" is selected
    expect(screen.queryByLabelText(/Přední hrana \(mm\)/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Režim ABS hran'), { target: { value: 'custom' } });
    expect(screen.getByLabelText(/Přední hrana \(mm\)/i)).toBeInTheDocument();

    // Override Hrana 1 ABS edge on Bok levý and verify CNC SVG updates to H1: 2 mm
    fireEvent.change(screen.getByLabelText(/Hrana 1 \(spodní Y=0\)/i), {
      target: { value: '2' },
    });
    expect(within(horniView).getByText(/H1: 2 mm/)).toBeInTheDocument();

    // Switching back to default restores 0.45 mm on rear edge and hides custom inputs
    fireEvent.change(screen.getByLabelText('Režim ABS hran'), { target: { value: 'default' } });
    expect(screen.queryByLabelText(/Přední hrana \(mm\)/i)).not.toBeInTheDocument();
    expect(within(horniView).getByText(/H1: 0.45 mm/)).toBeInTheDocument();

    // Select a panel in CNC selector to inspect part joinery params and switch dowel mode
    const cncPanelSelect = screen.getByLabelText('Dílec:') as HTMLSelectElement;
    const dnoOption = Array.from(cncPanelSelect.options).find((o) =>
      o.textContent?.includes('Dno'),
    );
    expect(dnoOption).toBeDefined();
    if (dnoOption) {
      fireEvent.change(cncPanelSelect, { target: { value: dnoOption.value } });
    }
    fireEvent.change(screen.getByLabelText('Režim kolíků'), {
      target: { value: 'kolik-installed' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rozbalit všechna CNC' }));
    expect(screen.getAllByText('Kolík 8x35').length).toBeGreaterThan(0);

    // Hardware BOM should omit M1200015 when dowels are factory-installed
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    expect(screen.queryByText('M1200015')).not.toBeInTheDocument();

    // Return to Configurator tab, deselect part, and verify baseMode / bottomMode constraint
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zrušit výběr' }));

    // Switch baseMode to boky-na-zem and verify bottomMode resets to vložené and naložené is disabled
    const baseSelect = screen.getByLabelText('Základna') as HTMLSelectElement;
    const bottomSelect = screen.getByLabelText('Umístění dna') as HTMLSelectElement;
    fireEvent.change(bottomSelect, { target: { value: 'naložené' } });
    expect(bottomSelect.value).toBe('naložené');
    fireEvent.change(baseSelect, { target: { value: 'boky-na-zem' } });
    expect(bottomSelect.value).toBe('vložené');
    const overlaidBottomOption = within(bottomSelect).getByRole('option', {
      name: 'Dno naložené (pod boky)',
    }) as HTMLOptionElement;
    expect(overlaidBottomOption.disabled).toBe(true);

    // Switch back to nozky so following validation triggers test cleanly
    fireEvent.change(baseSelect, { target: { value: 'nozky' } });
    expect(overlaidBottomOption.disabled).toBe(false);

    // Trigger oversize width and verify inline Czech validation alert appears in Configurator & CNC viewer
    fireEvent.change(screen.getByLabelText('Šířka (mm)'), {
      target: { value: '3500' },
    });
    expect(screen.getAllByText('PANEL_EXCEEDS_MAX_DIMENSIONS').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/překračuje maximální rozměr desky materiálu/i).length).toBeGreaterThan(0);
  });

  it('snaps cabinets side-by-side and stacked on top in Přehled sestavy and persists placements', () => {
    const baseBox = {
      id: 'cab-1',
      name: 'Spodní skříňka 1',
      minX: 0,
      maxX: 600,
      minY: 0,
      maxY: 820,
      minZ: 0,
      maxZ: 560,
    };

    // Snap side-by-side next to cab-1 + align Z front/rear
    const sideSnap = snapCabinetPlacement({
      movingSize: { widthMm: 500, heightMm: 820, depthMm: 560 },
      raw: { xMm: 582, yMm: 0, zMm: 14, rotationDeg: 0 },
      others: [baseBox],
      axisMode: 'xz',
      snapEnabled: true,
    });
    expect(sideSnap.placement.xMm).toBe(600);
    expect(sideSnap.placement.zMm).toBe(0);
    expect(sideSnap.guides.some((g) => g.axis === 'x' && g.valueMm === 600)).toBe(true);

    // Snap vertically on top of cab-1 + align left edge X=0
    const topSnap = snapCabinetPlacement({
      movingSize: { widthMm: 600, heightMm: 720, depthMm: 320 },
      raw: { xMm: 12, yMm: 805, zMm: 0, rotationDeg: 0 },
      others: [baseBox],
      axisMode: 'xy',
      snapEnabled: true,
    });
    expect(topSnap.placement.xMm).toBe(0);
    expect(topSnap.placement.yMm).toBe(820);
    expect(topSnap.guides.some((g) => g.axis === 'y' && g.valueMm === 820)).toBe(true);

    // Push cabinet past the rear wall (Z = 0) -> transitions to climbing UP the wall onto cab-1
    const wallPush = resolveFloorWallDragPosition({
      startPlacement: { xMm: 10, yMm: 0, zMm: 100, rotationDeg: 0 },
      grabOffset: { x: 0, y: 0, z: 0 },
      hitFloor: { x: 10, z: -80 },
      hitWall: { x: 10, y: 810 },
    });
    expect(wallPush.wallClimbed).toBe(true);
    expect(wallPush.rawZ).toBe(0);
    expect(wallPush.effectiveAxis).toBe('xy');
    const wallClimbedSnap = snapCabinetPlacement({
      movingSize: { widthMm: 600, heightMm: 720, depthMm: 320 },
      raw: {
        xMm: wallPush.rawX,
        yMm: wallPush.rawY,
        zMm: wallPush.rawZ,
        rotationDeg: 0,
      },
      others: [baseBox],
      axisMode: wallPush.effectiveAxis,
      snapEnabled: true,
    });
    expect(wallClimbedSnap.placement).toEqual({
      xMm: 0,
      yMm: 820,
      zMm: 0,
      rotationDeg: 0,
    });

    // UI flow: setting quantity=2 renders 2 separate instances in Přehled sestavy
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Přehled sestavy' }));
    expect(screen.getByText(/Sestava: Š 600 × V 820 × H 560 mm \(1 ks\)/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Počet ks'), { target: { value: '2' } });
    expect(screen.getByText(/Sestava: Š 1200 × V 820 × H 560 mm \(2 ks\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '#1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '#2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '#2' }));
    expect((screen.getByLabelText('Pozice X v sestavě (mm)') as HTMLInputElement).value).toBe(
      '600',
    );

    fireEvent.change(screen.getByLabelText('Výška Y v sestavě (mm)'), {
      target: { value: '820' },
    });
    fireEvent.change(screen.getByLabelText('Pozice X v sestavě (mm)'), {
      target: { value: '0' },
    });
    expect(screen.getByText(/Sestava: Š 600 × V 1640 × H 560 mm \(2 ks\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Otočit \+90°/ }));
    expect(screen.getByRole('button', { name: /Otočit \+90° \(90°\)/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Srovnat do řady' }));
    expect((screen.getByLabelText('Výška Y v sestavě (mm)') as HTMLInputElement).value).toBe('0');
  });

  it('supports vertical/horizontal interior splits, fixed/adjustable shelves, System 32, and contextual inspector', () => {
    render(<App />);

    // Inspector separates cabinet parameters and interior layout into distinct tabs
    const inspectorTabs = screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' });
    expect(within(inspectorTabs).getByRole('tab', { name: 'Skříňka' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByLabelText('Vnitřní členění skříňky')).not.toBeInTheDocument();

    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Vnitřní členění/i }));
    const interiorSection = screen.getByLabelText('Vnitřní členění skříňky');
    expect(interiorSection).toBeInTheDocument();
    expect(screen.queryByText('Rozměry a označení skříňky')).not.toBeInTheDocument();
    expect(within(interiorSection).getByText(/Zóny: 1/)).toBeInTheDocument();

    // Split vertically (Příčka 1) and verify sizing mode ratio -> fixed-mm
    fireEvent.click(within(interiorSection).getByRole('button', { name: 'Přidat příčku' }));
    expect(within(interiorSection).getByText(/Zóny: 2/)).toBeInTheDocument();
    expect(within(interiorSection).getByText(/Příčky\/přepážky: 1/)).toBeInTheDocument();

    const splitModeSelect = within(interiorSection).getByLabelText(
      /Režim velikostí:/i,
    ) as HTMLSelectElement;
    fireEvent.change(splitModeSelect, { target: { value: 'fixed-mm' } });
    const col1Input = within(interiorSection).getByLabelText(
      /Sloupec 1 \(mm\)/i,
    ) as HTMLInputElement;
    fireEvent.change(col1Input, { target: { value: '250' } });
    expect(within(interiorSection).getByText(/Zbytek:\s*296 mm/)).toBeInTheDocument();

    // Select Z2 and split horizontally (Pevná přepážka 1) -> 3 zones
    fireEvent.click(within(interiorSection).getByRole('button', { name: /Z2 ·/ }));
    fireEvent.click(
      within(interiorSection).getByRole('button', { name: 'Přidat pevnou přepážku' }),
    );
    expect(within(interiorSection).getByText(/Zóny: 3/)).toBeInTheDocument();
    expect(within(interiorSection).getByText(/Příčky\/přepážky: 2/)).toBeInTheDocument();

    // Remove the horizontal split cleanly -> back to 2 zones
    fireEvent.click(
      within(interiorSection).getByRole('button', {
        name: /Odstranit dělení Vodorovné dělení/i,
      }),
    );
    expect(within(interiorSection).getByText(/Zóny: 2/)).toBeInTheDocument();

    // Add fixed & adjustable shelves in Z1 and configure setback, clearance, pin SKU, System 32
    fireEvent.click(within(interiorSection).getByRole('button', { name: /Z1 ·/ }));
    fireEvent.click(within(interiorSection).getByRole('button', { name: '+ Pevná police' }));
    fireEvent.click(
      within(interiorSection).getByRole('button', { name: '+ Přestavitelná police' }),
    );
    expect(within(interiorSection).getByText(/Pevné police: 1/)).toBeInTheDocument();
    expect(within(interiorSection).getAllByText(/Přestavitelné: 1/).length).toBeGreaterThanOrEqual(
      1,
    );

    fireEvent.change(within(interiorSection).getByLabelText('Odsazení zepředu (mm)'), {
      target: { value: '10' },
    });
    fireEvent.change(within(interiorSection).getByLabelText('Boční vůle / strana (mm)'), {
      target: { value: '2' },
    });
    fireEvent.change(within(interiorSection).getByLabelText('Typ podpěrky police'), {
      target: { value: 'M0100203' },
    });

    // Test shelf drilling presets: 0 (shelf only), ±1, ±2, then System 32 full-zone
    const rangeSelect = within(interiorSection).getByLabelText('Rozsah otvorů');
    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });

    fireEvent.change(rangeSelect, { target: { value: 'around-0' } });
    const count0 = threeDSvg.querySelectorAll('[data-connection-kind="sys32"]').length;
    fireEvent.change(rangeSelect, { target: { value: 'around-1' } });
    const count1 = threeDSvg.querySelectorAll('[data-connection-kind="sys32"]').length;
    fireEvent.change(rangeSelect, { target: { value: 'around-2' } });
    const count2 = threeDSvg.querySelectorAll('[data-connection-kind="sys32"]').length;
    expect(count0).toBeGreaterThan(0);
    expect(count1).toBeGreaterThan(count0);
    expect(count2).toBeGreaterThan(count1);

    // Switch System 32 to full-zone and shared divider mode to through
    fireEvent.change(rangeSelect, {
      target: { value: 'full-zone' },
    });
    fireEvent.change(within(interiorSection).getByLabelText('Sdílená příčka (Systém 32)'), {
      target: { value: 'through' },
    });

    // Verify 3D view renders System 32 holes, shelf pins (M0100203), and does NOT misclassify Ø5 through pins as konfirmat
    expect(threeDSvg.querySelectorAll('[data-connection-kind="sys32"]').length).toBeGreaterThan(
      count2,
    );
    expect(threeDSvg.querySelectorAll('[data-connection-kind="konfirmat"]').length).toBe(0);
    expect(
      threeDSvg.querySelectorAll('[data-hardware-kind="shelf-pin"][data-pin-code="M0100203"]')
        .length,
    ).toBeGreaterThan(0);

    // Click interior panel Příčka 1 in 3D BSP -> opens contextual Vybraný dílec inspector with isolated grain & joinery overrides
    const dividerGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('· Příčka 1:'),
    );
    expect(dividerGroup).toBeDefined();
    if (dividerGroup) {
      fireEvent.click(dividerGroup);
      const partCard = screen.getByLabelText(/Parametry vybraného dílce Příčka 1/i);
      expect(partCard).toBeInTheDocument();
      fireEvent.change(within(partCard).getByLabelText('Směr vláken dílce'), {
        target: { value: 'vodorovne' },
      });
      expect(
        (within(partCard).getByLabelText('Směr vláken dílce') as HTMLSelectElement).value,
      ).toBe('vodorovne');
      expect(within(partCard).getByLabelText('Typ spojení dílce')).toBeInTheDocument();
      expect(within(partCard).getByLabelText('Plocha pro matici excentru')).toBeInTheDocument();
      fireEvent.click(within(partCard).getByRole('button', { name: 'Zrušit výběr' }));
    }

    // Click adjustable shelf via inspector "Dílec" shortcut -> verifies adjustable shelf contextual card & System 32 controls
    const interiorAfterClose = screen.getByLabelText('Vnitřní členění skříňky');
    const shelfPartBtns = within(interiorAfterClose).getAllByRole('button', { name: 'Dílec' });
    fireEvent.click(shelfPartBtns[1]);
    const adjCard = screen.getByLabelText(/Parametry vybraného dílce Přestavitelná police 1/i);
    expect(adjCard).toBeInTheDocument();
    expect(within(adjCard).getByLabelText('Typ podpěrky police')).toBeInTheDocument();
    expect(within(adjCard).getByLabelText('Rozsah děr')).toBeInTheDocument();
    fireEvent.click(within(adjCard).getByRole('button', { name: 'Zrušit výběr' }));

    // Verify 2D technical elevation shows interior dividers, shelves, System 32 rows, shelf pins, and clickable zone badges
    fireEvent.click(screen.getByRole('button', { name: '2D oba pohledy' }));
    const techSvg = screen.getByRole('img', { name: /Technický výkres 2D/i });
    expect(techSvg.querySelectorAll('[data-connection-kind="sys32"]').length).toBeGreaterThan(0);
    expect(
      techSvg.querySelectorAll('[data-hardware-kind="shelf-pin"][data-pin-code="M0100203"]')
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByTestId('selected-zone-highlight-2d')).toBeInTheDocument();
    fireEvent.click(within(techSvg).getByRole('button', { name: 'Vybrat zónu Z2' }));
    expect(screen.getByLabelText('Vnitřní členění skříňky')).toHaveTextContent(/Vybraná zóna Z2/);

    // Verify CNC SVG shows System 32 holes on Bok levý & Příčka 1
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    const cncSelect = screen.getByLabelText('Dílec:') as HTMLSelectElement;
    const prickaOption = Array.from(cncSelect.options).find((o) =>
      o.textContent?.includes('Příčka 1'),
    );
    expect(prickaOption).toBeDefined();
    if (prickaOption) {
      fireEvent.change(cncSelect, { target: { value: prickaOption.value } });
    }
    const horniSvg = screen.getByTestId('cnc-face-view-Horní');
    expect(horniSvg.querySelectorAll('svg circle').length).toBeGreaterThan(4);
    const hasSys32Tooltip = Array.from(horniSvg.querySelectorAll('svg title')).some((t) =>
      t.textContent?.includes('Ø 5 mm'),
    );
    expect(hasSys32Tooltip).toBe(true);

    // Order Entry tab lists interior panels & System 32 Ø5 rows
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderSection = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    expect(within(orderSection).getByText('Příčka 1')).toBeInTheDocument();
    expect(within(orderSection).getByText('Pevná police 1')).toBeInTheDocument();
    expect(within(orderSection).getByText('Přestavitelná police 1')).toBeInTheDocument();
    fireEvent.click(within(orderSection).getByRole('button', { name: 'Rozbalit všechna CNC' }));
    expect(within(orderSection).getAllByText('Průchozí').length).toBeGreaterThan(0);

    // Hardware BOM lists locking shelf pin M0100203 (4 ks) with 21% VAT totals
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomSection = screen.getByLabelText('Seznam kování a materiálový rozpis');
    const pinRow = within(bomSection).getByText('M0100203').closest('tr');
    expect(pinRow).not.toBeNull();
    if (pinRow) {
      expect(within(pinRow).getByText('4 ks')).toBeInTheDocument();
      expect(within(pinRow).getByText(/10,65\s*Kč/)).toBeInTheDocument();
    }
  });

  it('edits System 32 shelf-pin profile defaults in HardwareSettingsModal', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Nastavení kování projektu' }));
    const hwDialog = screen.getByRole('dialog', { name: 'Nastavení kování projektu' });

    const pinSelect = within(hwDialog).getByLabelText(
      /Výchozí podpěrka police/i,
    ) as HTMLSelectElement;
    const sharedSelect = within(hwDialog).getByLabelText(
      /Vrtání sdílené příčky/i,
    ) as HTMLSelectElement;
    const diaInput = within(hwDialog).getByLabelText(
      /Průměr otvoru podpěrky/i,
    ) as HTMLInputElement;
    const depthInput = within(hwDialog).getByLabelText(
      /Hloubka otvoru podpěrky/i,
    ) as HTMLInputElement;

    expect(pinSelect.value).toBe('M0100121');
    expect(sharedSelect.value).toBe('shallow-8mm');
    expect(diaInput.value).toBe('5');
    expect(depthInput.value).toBe('10');

    fireEvent.change(pinSelect, { target: { value: 'M0100203' } });
    fireEvent.change(sharedSelect, { target: { value: 'stagger-z' } });
    fireEvent.change(depthInput, { target: { value: '12' } });
    fireEvent.click(within(hwDialog).getByRole('button', { name: 'Uložit pro celý projekt' }));

    fireEvent.click(screen.getByRole('button', { name: 'Nastavení kování projektu' }));
    const reopened = screen.getByRole('dialog', { name: 'Nastavení kování projektu' });
    expect(
      (within(reopened).getByLabelText(/Výchozí podpěrka police/i) as HTMLSelectElement).value,
    ).toBe('M0100203');
    expect(
      (within(reopened).getByLabelText(/Vrtání sdílené příčky/i) as HTMLSelectElement).value,
    ).toBe('stagger-z');
    expect(
      (within(reopened).getByLabelText(/Hloubka otvoru podpěrky/i) as HTMLInputElement).value,
    ).toBe('12');
  });

  it('migrates legacy Stage 1 localStorage/JSON without interior and round-trips full Stage 2 layouts', () => {
    const legacyProject = createDefaultProject();
    delete legacyProject.cabinets[0].interior;
    delete legacyProject.cabinets[0].panelKeyGrainOverrides;

    const legacyJson = JSON.stringify(legacyProject);
    const migrated = parseImportedProjectJson(legacyJson);
    expect(migrated.project.cabinets[0].interior).toEqual({
      id: 'zone-root',
      kind: 'zone',
      shelves: [],
    });
    expect(migrated.project.cabinets[0].panelKeyGrainOverrides).toEqual({});

    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, legacyJson);
    const loadedLegacy = loadWorkspaceState();
    expect(loadedLegacy.project.cabinets[0].interior).toEqual({
      id: 'zone-root',
      kind: 'zone',
      shelves: [],
    });

    // Build rich Stage 2 layout and verify JSON export/import round-trip
    let tree = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
      sizingMode: 'fixed-mm',
      sizes: [260, 1],
      splitId: 'sv-1',
    });
    tree = updateDividerJointOverride(tree, 'sv-1', 0, {
      visibility: 'Viditelná',
      camHousingFace: 'Spodní',
    });
    tree = splitZoneNode(tree, 'sv-1-z2', 'horizontal', {
      sizingMode: 'ratio',
      sizes: [1, 2],
      splitId: 'sh-1',
    });
    tree = addShelfToZone(tree, 'sv-1-z1', {
      id: 'adj-1',
      kind: 'adjustable',
      positionMode: 'from-bottom-mm',
      positionMm: 220,
      sideClearanceMm: 1.5,
      setbackFrontMm: 8,
      shelfPinCode: 'M0100203',
    });
    tree = updateZoneSystem32(tree, 'sv-1-z1', {
      enabled: true,
      rangeMode: 'full-zone',
      sharedDividerPinMode: 'stagger-z',
      frontOffsetMm: 45,
    });

    const stage2Project = createDefaultProject();
    stage2Project.cabinets[0].interior = tree;
    stage2Project.cabinets[0].panelKeyGrainOverrides = { 'pricka-1': 'vodorovne' };

    const exported = serializeProjectForExport(stage2Project);
    const reimported = parseImportedProjectJson(exported);
    expect(reimported.project.cabinets[0].interior).toEqual(tree);
    expect(reimported.project.cabinets[0].panelKeyGrainOverrides).toEqual({
      'pricka-1': 'vodorovne',
    });
  });

  it('configures 4-side doors and StrongBox/StrongRoll drawers, front/drawer materials, Skrýt dvířka a čela toggle, CNC SVG, order/BOM tabs', () => {
    render(<App />);

    // Split cabinet vertically into Z1 and Z2, then jump from Interior tab via compact "Upravit čelo"
    const inspectorTabs = screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' });
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Vnitřní členění/i }));
    const interiorSection = screen.getByLabelText('Vnitřní členění skříňky');
    fireEvent.click(within(interiorSection).getByRole('button', { name: 'Přidat příčku' }));
    fireEvent.click(within(interiorSection).getByRole('button', { name: /Z1 ·/ }));
    fireEvent.click(within(interiorSection).getByRole('button', { name: 'Upravit čelo' }));

    const frontsSection = screen.getByLabelText('Dvířka a zásuvky po zónách');
    expect(frontsSection).toBeInTheDocument();

    // Configure 4-side door in Z1 (defaults to 3 mm gap and polonaložená on shared divider right edge)
    fireEvent.click(within(frontsSection).getByRole('button', { name: 'Dvířka' }));
    expect(
      (within(frontsSection).getByLabelText('Spára / mezera (mm)') as HTMLInputElement).value,
    ).toBe('3');
    expect(
      (within(frontsSection).getByLabelText('Pravá hrana') as HTMLSelectElement).value,
    ).toBe('polonaložená');
    expect(
      (within(frontsSection).getByLabelText('Levá hrana') as HTMLSelectElement).value,
    ).toBe('naložená');
    fireEvent.click(within(frontsSection).getByRole('button', { name: '2 dvířka (dvoukřídlá)' }));
    expect(within(frontsSection).getByRole('button', { name: 'dvirka-1-leva' })).toBeInTheDocument();
    expect(
      within(frontsSection).getByRole('button', { name: 'dvirka-1-prava' }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(frontsSection).getByRole('button', { name: '1 dvířka (jednokřídlá)' }),
    );
    fireEvent.change(within(frontsSection).getByLabelText('Otevírání dvířek'), {
      target: { value: 'levá' },
    });
    fireEvent.change(within(frontsSection).getByLabelText('Horní hrana'), {
      target: { value: 'polonaložená' },
    });
    fireEvent.change(within(frontsSection).getByLabelText('Úchytka dvířek'), {
      target: { value: 'M0901623' },
    });

    // Interior tab shows compact badge for attached door on Z1
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Vnitřní členění/i }));
    expect(
      within(screen.getByLabelText('Vnitřní členění skříňky')).getAllByText(/Dvířka \(levá\)/)
        .length,
    ).toBeGreaterThanOrEqual(1);

    // Return to Fronts tab and configure StrongBox drawers in Z2 (auto-polonaložená on shared left divider, 3 mm gap)
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Dvířka a zásuvky/i }));
    const frontsAgain = screen.getByLabelText('Dvířka a zásuvky po zónách');
    fireEvent.click(within(frontsAgain).getByRole('button', { name: /Z2 ·/ }));
    fireEvent.click(within(frontsAgain).getByRole('button', { name: 'Zásuvky' }));
    expect(
      (within(frontsAgain).getByLabelText('Spára mezi čely (mm)') as HTMLInputElement).value,
    ).toBe('3');
    expect(
      (within(frontsAgain).getByLabelText('Levá hrana') as HTMLSelectElement).value,
    ).toBe('polonaložená');

    expect(
      within(frontsAgain).getByDisplayValue(/StrongBox \(kovová bočnice/i),
    ).toBeInTheDocument();
    expect(within(frontsAgain).getAllByText(/Výsuv: M0900833 · NL 500 mm/i).length).toBeGreaterThan(
      0,
    );

    // Switch drawer system to StrongRoll (140 -> closest 150 = M0900519) and back to StrongBox
    fireEvent.change(within(frontsAgain).getByLabelText('Systém výsuvů zásuvek'), {
      target: { value: 'strongroll' },
    });
    expect(within(frontsAgain).getAllByText(/Výsuv: M0900519 · NL 500 mm/i).length).toBeGreaterThan(
      0,
    );
    fireEvent.change(within(frontsAgain).getByLabelText('Systém výsuvů zásuvek'), {
      target: { value: 'strongbox' },
    });

    // Set drawer handle M0900613
    fireEvent.change(within(frontsAgain).getByLabelText('Úchytka čel zásuvek'), {
      target: { value: 'M0900613' },
    });

    // Verify 3D view renders doors, drawer fronts, drawer rails, and handles
    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    expect(
      threeDSvg.querySelectorAll('[data-hardware-kind="handle"][data-handle-code="M0901623"]').length,
    ).toBe(1);
    expect(
      threeDSvg.querySelectorAll('[data-hardware-kind="handle"][data-handle-code="M0900613"]').length,
    ).toBe(3);

    // Click Dvířka panel in 3D view -> activates contextual Vybraný dílec card
    const doorGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('· Dvířka:'),
    );
    expect(doorGroup).toBeDefined();
    if (doorGroup) {
      fireEvent.click(doorGroup);
      const selectedDoorCard = screen.getByLabelText(/Parametry vybraného dílce Dvířka/i);
      expect(selectedDoorCard).toBeInTheDocument();
      expect(within(selectedDoorCard).getByLabelText('Otevírání')).toBeInTheDocument();
      expect(within(selectedDoorCard).getByLabelText('Úchytka dvířek')).toBeInTheDocument();
      fireEvent.click(within(selectedDoorCard).getByRole('button', { name: 'Zrušit výběr' }));
    }

    // Toggle Skrýt dvířka a čela -> hides door & drawer fronts/handles while exposing drawer boxes/rails
    const hideFrontsBtn = screen.getByRole('button', { name: 'Skrýt dvířka a čela' });
    expect(hideFrontsBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(hideFrontsBtn);
    expect(hideFrontsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(threeDSvg.querySelectorAll('[data-hardware-kind="handle"]').length).toBe(0);
    const drawerBottomGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('Dno zásuvky'),
    );
    expect(drawerBottomGroup).toBeDefined();

    // Switch to 2D oba pohledy while fronts hidden -> rails visible, then unhide -> handles & swing visible
    fireEvent.click(screen.getByRole('button', { name: '2D oba pohledy' }));
    const techSvg = screen.getByRole('img', { name: /Technický výkres 2D/i });
    expect(techSvg.querySelectorAll('[data-hardware-kind="drawer-slide"]').length).toBeGreaterThan(
      0,
    );
    expect(techSvg.querySelectorAll('[data-hardware-kind="handle"]').length).toBe(0);

    fireEvent.click(hideFrontsBtn);
    expect(techSvg.querySelectorAll('[data-hardware-kind="handle"]').length).toBeGreaterThan(0);
    expect(techSvg.querySelectorAll('[data-hardware-kind="hinge-swing"]').length).toBe(1);

    // Change Materiál dvířek a čel and Materiál zásuvek (16 mm) from Skříňka tab
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: 'Skříňka' }));
    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál dvířek a čel' }));
    const frontMatDialog = screen.getByRole('dialog', { name: 'Výběr materiálu dvířek a čel' });
    fireEvent.change(within(frontMatDialog).getByLabelText('Hledat materiál'), {
      target: { value: 'H1145' },
    });
    fireEvent.change(within(frontMatDialog).getByLabelText('Filtr tloušťky'), {
      target: { value: '18' },
    });
    fireEvent.click(within(frontMatDialog).getByRole('button', { name: 'Vybrat' }));
    expect(screen.getAllByText(/H1145 ST10 Dub Bardolino/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál zásuvek' }));
    const drawerMatDialog = screen.getByRole('dialog', {
      name: 'Výběr materiálu zásuvek (16 mm)',
    });
    expect(
      (within(drawerMatDialog).getByLabelText('Filtr tloušťky') as HTMLSelectElement).value,
    ).toBe('16');
    fireEvent.change(within(drawerMatDialog).getByLabelText('Hledat materiál'), {
      target: { value: 'U708' },
    });
    fireEvent.click(within(drawerMatDialog).getByRole('button', { name: 'Vybrat' }));
    expect(screen.getAllByText(/DTDL 16 Egger U708 ST9 Světle šedá/i).length).toBeGreaterThan(0);

    // Switch to CNC výkres dílce -> verify Dvířka has Ø 35 cup + Ø 5 handle holes
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    const cncSelect = screen.getByLabelText('Dílec:') as HTMLSelectElement;
    const dvirkaOpt = Array.from(cncSelect.options).find((o) =>
      o.textContent?.includes('Dvířka'),
    );
    expect(dvirkaOpt).toBeDefined();
    if (dvirkaOpt) {
      fireEvent.change(cncSelect, { target: { value: dvirkaOpt.value } });
    }
    const horniView = screen.getByTestId('cnc-face-view-Horní');
    const horniTitles = Array.from(horniView.querySelectorAll('svg title')).map(
      (t) => t.textContent ?? '',
    );
    expect(horniTitles.some((t) => t.includes('Ø 35 mm'))).toBe(true);
    expect(horniTitles.some((t) => t.includes('Ø 5 mm'))).toBe(true);

    // Verify Order Entry lists door & drawer panels under updated materials + CNC rows
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderSection = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    expect(
      within(orderSection).getByRole('heading', { name: /H1145 ST10 Dub Bardolino/i }),
    ).toBeInTheDocument();
    expect(
      within(orderSection).getByRole('heading', { name: /DTDL 16 Egger U708 ST9 Světle šedá/i }),
    ).toBeInTheDocument();
    expect(within(orderSection).getByText('Dvířka')).toBeInTheDocument();
    expect(within(orderSection).getByText(/Čelo zásuvky 1/)).toBeInTheDocument();
    expect(within(orderSection).getByText(/Dno zásuvky 1/)).toBeInTheDocument();
    expect(within(orderSection).getByText(/Záda zásuvky 1/)).toBeInTheDocument();
    expect(within(orderSection).getByText('Záda zásuvky 3')).toBeInTheDocument();
    fireEvent.click(within(orderSection).getByRole('button', { name: 'Rozbalit všechna CNC' }));
    expect(within(orderSection).getAllByText('35').length).toBeGreaterThan(0);

    // Verify Hardware BOM includes hinges, plates, drawer slides, and handles
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomSection = screen.getByLabelText('Seznam kování a materiálový rozpis');
    expect(within(bomSection).getByText('M0900296')).toBeInTheDocument();
    expect(within(bomSection).getByText('M0900297')).toBeInTheDocument();
    expect(within(bomSection).getByText('M0900833')).toBeInTheDocument();
    expect(within(bomSection).getByText('M0900149')).toBeInTheDocument();
    expect(within(bomSection).getByText('M0901623')).toBeInTheDocument();
    expect(within(bomSection).getByText('M0900613')).toBeInTheDocument();

    // Return to Configurator -> Fronts tab and delete all 3 drawers including the last remaining drawer
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' })).getByRole('tab', {
        name: /Dvířka a zásuvky/i,
      }),
    );
    const frontsTabForDel = screen.getByLabelText('Dvířka a zásuvky po zónách');
    fireEvent.click(within(frontsTabForDel).getByRole('button', { name: /Z2 ·/ }));
    fireEvent.click(within(frontsTabForDel).getByRole('button', { name: 'Smazat zásuvku #3' }));
    fireEvent.click(within(frontsTabForDel).getByRole('button', { name: 'Smazat zásuvku #2' }));
    fireEvent.click(within(frontsTabForDel).getByRole('button', { name: 'Smazat zásuvku #1' }));
    expect(
      within(frontsTabForDel).getByRole('button', { name: 'Bez čela' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('edits Stage 3 hinge & drawer defaults in HardwareSettingsModal and migrates Stage 2 JSON cleanly', () => {
    render(<App />);

    // Edit Stage 3 defaults in HardwareSettingsModal
    fireEvent.click(screen.getByRole('button', { name: 'Nastavení kování projektu' }));
    const hwDialog = screen.getByRole('dialog', { name: 'Nastavení kování projektu' });
    fireEvent.change(within(hwDialog).getByLabelText(/Výchozí systém zásuvek/i), {
      target: { value: 'strongroll' },
    });
    fireEvent.change(within(hwDialog).getByLabelText(/Miska Ø \(mm\)/i), {
      target: { value: '35' },
    });
    fireEvent.change(within(hwDialog).getByLabelText(/Podložka od hrany/i), {
      target: { value: '38' },
    });
    fireEvent.click(within(hwDialog).getByLabelText(/Výchozí přidání krytek pantů/i));
    fireEvent.click(within(hwDialog).getByRole('button', { name: 'Uložit pro celý projekt' }));

    fireEvent.click(screen.getByRole('button', { name: 'Nastavení kování projektu' }));
    const reopened = screen.getByRole('dialog', { name: 'Nastavení kování projektu' });
    expect(
      (within(reopened).getByLabelText(/Výchozí systém zásuvek/i) as HTMLSelectElement).value,
    ).toBe('strongroll');
    expect(
      (within(reopened).getByLabelText(/Podložka od hrany/i) as HTMLInputElement).value,
    ).toBe('38');
    expect(
      (within(reopened).getByLabelText(/Výchozí přidání krytek pantů/i) as HTMLInputElement)
        .checked,
    ).toBe(true);
    fireEvent.click(within(reopened).getByRole('button', { name: 'Zavřít' }));

    // Migrate Stage 2 JSON without drawerMaterialId or zone.front
    const stage2Project = createDefaultProject();
    delete stage2Project.cabinets[0].drawerMaterialId;
    stage2Project.cabinets[0].interior = splitZoneNode(
      createEmptyInteriorZone(),
      'zone-root',
      'vertical',
      { splitId: 'sv-legacy' },
    );
    const stage2Migrated = parseImportedProjectJson(JSON.stringify(stage2Project));
    expect(stage2Migrated.project.cabinets[0].drawerMaterialId).toBe(32);

    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(stage2Project));
    const reloadedLegacy = loadWorkspaceState();
    expect(reloadedLegacy.project.cabinets[0].drawerMaterialId).toBe(32);

    // Round-trip Stage 3 JSON with 4-side doors + StrongBox drawers + custom drawerMaterialId
    const stage3Project = createDefaultProject();
    stage3Project.cabinets[0].drawerMaterialId = 410;
    stage3Project.cabinets[0].frontMaterialId = 195;
    let tree = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
      splitId: 'sv-stage3',
    });
    tree = setZoneFront(
      tree,
      'sv-stage3-z1',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        overlays: {
          ...createDefaultFourSideOverlay('naložená'),
          top: 'vložená',
        },
        handle: { handleCode: 'M0901623', orientation: 'svisle', position: 'horni-roh' },
      }),
    );
    tree = setZoneFront(
      tree,
      'sv-stage3-z2',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        handle: { handleCode: 'M0900613', orientation: 'vodorovne', position: 'stred' },
      }),
    );
    stage3Project.cabinets[0].interior = tree;

    const exported = serializeProjectForExport(stage3Project);
    const reimported = parseImportedProjectJson(exported);
    expect(reimported.project.cabinets[0].drawerMaterialId).toBe(410);
    expect(reimported.project.cabinets[0].frontMaterialId).toBe(195);
    expect(reimported.project.cabinets[0].interior).toEqual(tree);
  });

  it('supports outer carcass per-side framing presets, recessed cut-list depths, 1-click ZoneFrontsEditor sync, and JSON round-trip', () => {
    render(<App />);

    const inspectorTabs = screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' });

    // Split horizontally (bottom doors + top drawers) so both outer walls and shared divider are tested
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Vnitřní členění/i }));
    const interiorSection = screen.getByLabelText('Vnitřní členění skříňky');
    fireEvent.click(
      within(interiorSection).getByRole('button', { name: 'Přidat pevnou přepážku' }),
    );

    // Attach doors to Z1 (bottom) and drawers to Z2 (top)
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Dvířka a zásuvky/i }));
    const frontsSection = screen.getByLabelText('Dvířka a zásuvky po zónách');
    fireEvent.click(within(frontsSection).getByRole('button', { name: /Z1 ·/ }));
    fireEvent.click(within(frontsSection).getByRole('button', { name: 'Dvířka' }));
    fireEvent.click(within(frontsSection).getByRole('button', { name: /Z2 ·/ }));
    fireEvent.click(within(frontsSection).getByRole('button', { name: 'Zásuvky' }));

    // Switch back to Skříňka tab and apply preset "Boky vložené · Půda/Dno naložené"
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: 'Skříňka' }));
    const framingRegion = screen.getByRole('region', {
      name: 'Uložení čel v korpusu (vložené / naložené)',
    });
    const presetBtn = within(framingRegion).getByRole('button', {
      name: 'Boky vložené · Půda/Dno naložené',
    });
    fireEvent.click(presetBtn);
    expect(presetBtn).toHaveAttribute('aria-pressed', 'true');
    expect((within(framingRegion).getByLabelText('Bok levý') as HTMLSelectElement).value).toBe(
      'vložená',
    );
    expect((within(framingRegion).getByLabelText('Bok pravý') as HTMLSelectElement).value).toBe(
      'vložená',
    );
    expect((within(framingRegion).getByLabelText('Půda') as HTMLSelectElement).value).toBe(
      'naložená',
    );
    expect((within(framingRegion).getByLabelText('Dno') as HTMLSelectElement).value).toBe(
      'naložená',
    );

    // Zero 3D collision validation errors
    expect(screen.queryAllByText('PANEL_3D_COLLISION')).toHaveLength(0);

    // Order Entry tab must show recessed 540 mm depth for Půda & Dno while Bok levý stays 560 mm
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderSection = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    const pudaRow = within(orderSection).getByText('Půda').closest('tr');
    const dnoRow = within(orderSection).getByText('Dno').closest('tr');
    const bokLevyRow = within(orderSection).getByText('Bok levý').closest('tr');
    expect(pudaRow).not.toBeNull();
    expect(dnoRow).not.toBeNull();
    expect(bokLevyRow).not.toBeNull();
    expect(pudaRow!.textContent).toContain('540');
    expect(dnoRow!.textContent).toContain('540');
    expect(bokLevyRow!.textContent).toContain('560');

    // Return to Configurator -> Fronts tab: verify synced overlays and test 1-click framing sync
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' })).getByRole('tab', {
        name: /Dvířka a zásuvky/i,
      }),
    );
    const frontsAfterSync = screen.getByLabelText('Dvířka a zásuvky po zónách');
    fireEvent.click(within(frontsAfterSync).getByRole('button', { name: /Z2 ·/ }));
    expect(
      (within(frontsAfterSync).getByLabelText('Levá hrana') as HTMLSelectElement).value,
    ).toBe('vložená');
    expect(
      (within(frontsAfterSync).getByLabelText('Dolní hrana') as HTMLSelectElement).value,
    ).toBe('polonaložená');

    // Manually set Horní hrana to vložená (mismatching frontFraming.top = naložená)
    fireEvent.change(within(frontsAfterSync).getByLabelText('Horní hrana'), {
      target: { value: 'vložená' },
    });
    const syncBtn = within(frontsAfterSync).getByRole('button', {
      name: 'Přizpůsobit korpus tomuto uložení',
    });
    expect(syncBtn).toBeInTheDocument();
    fireEvent.click(syncBtn);
    expect(
      within(frontsAfterSync).queryByRole('button', {
        name: 'Přizpůsobit korpus tomuto uložení',
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryAllByText('PANEL_3D_COLLISION')).toHaveLength(0);

    // Verify Půda in Skříňka tab updated to vložená
    fireEvent.click(
      within(screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' })).getByRole('tab', {
        name: 'Skříňka',
      }),
    );
    const framingRegionAfter = screen.getByRole('region', {
      name: 'Uložení čel v korpusu (vložené / naložené)',
    });
    expect((within(framingRegionAfter).getByLabelText('Půda') as HTMLSelectElement).value).toBe(
      'vložená',
    );

    // Click Bok levý in 3D view and verify contextual Vybraný dílec exposes Uložení čela na dílci
    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    const bokLevyGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('· Bok levý:'),
    );
    expect(bokLevyGroup).toBeDefined();
    if (bokLevyGroup) {
      fireEvent.click(bokLevyGroup);
      const partCard = screen.getByLabelText(/Parametry vybraného dílce Bok levý/i);
      const framingSelect = within(partCard).getByLabelText(
        'Uložení čela na dílci',
      ) as HTMLSelectElement;
      expect(framingSelect.value).toBe('vložená');
      fireEvent.click(within(partCard).getByRole('button', { name: 'Zrušit výběr' }));
    }

    // Verify JSON export/import and localStorage round-trip preserve frontFraming
    const proj = createDefaultProject();
    proj.cabinets[0].frontFraming = {
      top: 'naložená',
      bottom: 'naložená',
      left: 'vložená',
      right: 'vložená',
    };
    const exportedFraming = serializeProjectForExport(proj);
    const parsedFraming = parseImportedProjectJson(exportedFraming);
    expect(parsedFraming.project.cabinets[0].frontFraming).toEqual({
      top: 'naložená',
      bottom: 'naložená',
      left: 'vložená',
      right: 'vložená',
    });
    window.localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        project: parsedFraming.project,
        hardwareProfiles: parsedFraming.hardwareProfiles,
        selectedCabinetId: parsedFraming.project.cabinets[0].id,
      }),
    );
    expect(loadWorkspaceState().project.cabinets[0].frontFraming).toEqual({
      top: 'naložená',
      bottom: 'naložená',
      left: 'vložená',
      right: 'vložená',
    });
  });

  it('renders real manufacturer decor/surface swatches with SVG fallback in MaterialPicker', () => {
    render(<App />);

    // Default cabinet swatches render real Egger W960 SM img tags and fall back cleanly on error
    const inlineTextures = screen.getAllByRole('img', { name: /Textura materiálu/i });
    const firstImg = inlineTextures.find((el) => el.tagName.toLowerCase() === 'img');
    expect(firstImg).toBeDefined();
    expect(firstImg).toHaveAttribute('src', '/textures/decors/egger-w960.jpg');

    if (firstImg) {
      fireEvent.error(firstImg);
      const afterError = screen.getAllByRole('img', { name: /Textura materiálu/i });
      expect(afterError[0].tagName.toLowerCase()).toBe('svg');
    }

    // Open MaterialPicker and inspect ST10 wood pore surface swatch + Czech tooltip label
    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál korpusu' }));
    const dialog = screen.getByRole('dialog', { name: 'Výběr materiálu korpusu' });
    const searchInput = within(dialog).getByLabelText('Hledat materiál');
    fireEvent.change(searchInput, { target: { value: 'H1145' } });

    const pickerTexImg = within(dialog)
      .getAllByRole('img', { name: /Textura materiálu/i })
      .find((el) => el.tagName.toLowerCase() === 'img');
    expect(pickerTexImg).toHaveAttribute('src', '/textures/decors/egger-h1145.jpg');

    const pickerSurfImg = within(dialog)
      .getAllByRole('img', { name: /Struktura povrchu/i })
      .find((el) => el.tagName.toLowerCase() === 'img');
    expect(pickerSurfImg).toHaveAttribute('src', '/textures/surfaces/egger-st10.jpg');

    const surfFigure = pickerSurfImg?.closest('figure');
    expect(surfFigure).not.toBeNull();
    if (surfFigure) {
      fireEvent.mouseEnter(surfFigure);
      expect(screen.getByRole('tooltip')).toHaveTextContent(/Hluboká přírodní struktura \(ST10\)/);
      fireEvent.mouseLeave(surfFigure);
    }

    // Raw DTDS board uses procedural SVG fallback without broken img elements
    fireEvent.change(searchInput, { target: { value: 'Surová dřevotříska' } });
    const rawSwatches = within(dialog).getAllByRole('img', { name: /Textura materiálu/i });
    expect(rawSwatches.length).toBeGreaterThan(0);
    expect(rawSwatches.every((el) => el.tagName.toLowerCase() === 'svg')).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Zavřít' }));
  });

  it('renders textured 3D/2D/Set SVG layers with grain orientation and toggles cleanly to Technický pohled', () => {
    render(<App />);

    const realTexBtn = screen.getByRole('button', { name: 'Reálné textury' });
    const techViewBtn = screen.getByRole('button', { name: 'Technický pohled' });
    expect(realTexBtn).toHaveAttribute('aria-pressed', 'true');
    expect(techViewBtn).toHaveAttribute('aria-pressed', 'false');

    // Select textured wood decor for carcass so grain matrix rotation is exercised
    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál korpusu' }));
    const dialog = screen.getByRole('dialog', { name: 'Výběr materiálu korpusu' });
    fireEvent.change(within(dialog).getByLabelText('Hledat materiál'), {
      target: { value: 'H1145' },
    });
    fireEvent.change(within(dialog).getByLabelText('Filtr tloušťky'), { target: { value: '18' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Vybrat' }));

    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    expect(threeDSvg).toHaveAttribute('data-textured-mode', 'textures');
    const texturedFaces = threeDSvg.querySelectorAll('[data-textured-face="image"]');
    expect(texturedFaces.length).toBeGreaterThan(0);
    const firstImage = texturedFaces[0].querySelector('image');
    expect(firstImage).toHaveAttribute('href', '/textures/decors/egger-h1145.jpg');
    expect(firstImage?.getAttribute('transform')).toMatch(/^matrix\(/);

    // Click Bok levý broad face and verify rotating grain from svisle -> vodorovně updates transform matrix
    const findBokLevyTexturedFace = () =>
      Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find(
        (g) =>
          g.querySelector('title')?.textContent?.includes('· Bok levý:') &&
          g.querySelector('[data-textured-face="image"]') !== null,
      );
    const bokLevyGroup = findBokLevyTexturedFace();
    expect(bokLevyGroup).toBeDefined();
    if (bokLevyGroup) {
      const beforeTransform = bokLevyGroup.querySelector('image')?.getAttribute('transform');
      expect(beforeTransform).toBeDefined();
      fireEvent.click(bokLevyGroup);
      const grainSelect = screen.getByLabelText('Směr vláken dílce') as HTMLSelectElement;
      fireEvent.change(grainSelect, { target: { value: 'vodorovne' } });

      const bokLevyAfter = findBokLevyTexturedFace();
      const afterTransform = bokLevyAfter?.querySelector('image')?.getAttribute('transform');
      expect(afterTransform).toBeDefined();
      expect(afterTransform).not.toBe(beforeTransform);
    }

    // 2D elevation mode renders textured front elements
    fireEvent.click(screen.getByRole('button', { name: '2D oba pohledy' }));
    const twoDSvg = screen.getByRole('img', { name: /Technický výkres 2D/i });
    expect(twoDSvg).toHaveAttribute('data-textured-mode', 'textures');
    expect(twoDSvg.querySelectorAll('[data-textured-2d="true"]').length).toBeGreaterThan(0);

    // Toggle to Technický pohled -> removes textured overlays in 2D, 3D, and Přehled sestavy
    fireEvent.click(techViewBtn);
    expect(techViewBtn).toHaveAttribute('aria-pressed', 'true');
    expect(realTexBtn).toHaveAttribute('aria-pressed', 'false');
    expect(twoDSvg).toHaveAttribute('data-textured-mode', 'technical');

    fireEvent.click(screen.getByRole('button', { name: '3D pohled' }));
    const threeDSvgTech = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    expect(threeDSvgTech).toHaveAttribute('data-textured-mode', 'technical');
    expect(threeDSvgTech.querySelectorAll('[data-textured-face="image"]')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Přehled sestavy' }));
    const setSvgTech = screen.getByRole('img', { name: /Přehled celé sestavy skříněk/i });
    expect(setSvgTech).toHaveAttribute('data-textured-mode', 'technical');

    fireEvent.click(realTexBtn);
    expect(setSvgTech).toHaveAttribute('data-textured-mode', 'textures');
    expect(setSvgTech.querySelectorAll('[data-textured-face="image"]').length).toBeGreaterThan(0);
  });

  it('persists "Zadáno" checkboxes across reload and JSON export/import, auto-resets changed panels, and filters Order Entry & Hardware BOM', () => {
    render(<App />);

    // Set quantity=2 so cabinet source breakdown displays 2×
    fireEvent.change(screen.getByLabelText('Počet ks'), { target: { value: '2' } });

    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderSection = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');

    expect(
      within(orderSection).getAllByText(/Skříňky: Spodní skříňka 1 \(2×\)/).length,
    ).toBeGreaterThan(0);
    expect(within(orderSection).getByText(/Zadáno dílců:/)).toBeInTheDocument();

    // Check Bok levý and Půda as Zadáno
    const bokCheck = within(orderSection).getByLabelText(
      'Zadáno dílec Bok levý',
    ) as HTMLInputElement;
    const pudaCheck = within(orderSection).getByLabelText('Zadáno dílec Půda') as HTMLInputElement;
    fireEvent.click(bokCheck);
    fireEvent.click(pudaCheck);
    expect(bokCheck.checked).toBe(true);
    expect(pudaCheck.checked).toBe(true);

    // Expand CNC for Bok levý and Půda, tick CNC operations, and verify 9-column copy format stays clean
    const bokRow = bokCheck.closest('tr')!;
    fireEvent.click(within(bokRow).getByRole('button', { name: /CNC \(\d+\)/ }));
    const cncCheckboxes = within(orderSection).getAllByLabelText(/Zadáno CNC Bok levý #/i);
    expect(cncCheckboxes.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(cncCheckboxes[0]);
    fireEvent.click(cncCheckboxes[1]);
    expect(within(bokRow).getByText(/^2\/\d+ CNC$/)).toBeInTheDocument();

    const pudaRow = pudaCheck.closest('tr')!;
    fireEvent.click(within(pudaRow).getByRole('button', { name: /CNC \(\d+\)/ }));
    const pudaCncCheckboxes = within(orderSection).getAllByLabelText(/Zadáno CNC Půda #/i);
    expect(pudaCncCheckboxes.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(pudaCncCheckboxes[0]);
    expect(within(pudaRow).getByText(/^1\/\d+ CNC$/)).toBeInTheDocument();

    fireEvent.click(
      within(orderSection).getAllByRole('button', { name: 'Kopírovat všechny CNC řádky' })[0],
    );
    const copiedCncText = vi.mocked(navigator.clipboard.writeText).mock.calls.at(-1)?.[0] ?? '';
    expect(copiedCncText.split('\n')[0].split('\t')).toHaveLength(9);

    // Tick M0901956 in Hardware BOM tab
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomSection = screen.getByLabelText('Seznam kování a materiálový rozpis');
    const hwCheck = within(bomSection).getByLabelText('Zadáno kování M0901956') as HTMLInputElement;
    fireEvent.click(hwCheck);
    expect(hwCheck.checked).toBe(true);

    // Reload app from localStorage -> all checked states persist
    cleanup();
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const reloadedOrder = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    expect(
      (within(reloadedOrder).getByLabelText('Zadáno dílec Bok levý') as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (within(reloadedOrder).getByLabelText('Zadáno dílec Půda') as HTMLInputElement).checked,
    ).toBe(true);

    const reloadedBokRow = within(reloadedOrder)
      .getByLabelText('Zadáno dílec Bok levý')
      .closest('tr')!;
    expect(within(reloadedBokRow).getByText(/^2\/\d+ CNC$/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const reloadedBom = screen.getByLabelText('Seznam kování a materiálový rozpis');
    expect(
      (within(reloadedBom).getByLabelText('Zadáno kování M0901956') as HTMLInputElement).checked,
    ).toBe(true);

    // Verify JSON export/import round-trip & backward compatibility for legacy JSON without orderEntryProgress
    const savedState = loadWorkspaceState();
    expect(Object.keys(savedState.orderEntryProgress?.enteredPanels ?? {}).length).toBe(2);
    expect(Object.keys(savedState.orderEntryProgress?.enteredCncOps ?? {}).length).toBe(3);
    expect(savedState.orderEntryProgress?.enteredHardware.M0901956).toBe(true);

    const exportedJson = serializeProjectForExport(
      savedState.project,
      savedState.hardwareProfiles,
      savedState.cabinetPlacements,
      savedState.orderEntryProgress,
    );
    const reimported = parseImportedProjectJson(exportedJson);
    expect(reimported.orderEntryProgress).toEqual(savedState.orderEntryProgress);

    const legacyPayload = JSON.parse(exportedJson) as Record<string, unknown>;
    delete legacyPayload.orderEntryProgress;
    const legacyImported = parseImportedProjectJson(JSON.stringify(legacyPayload));
    expect(legacyImported.orderEntryProgress).toEqual({
      enteredPanels: {},
      enteredCncOps: {},
      enteredHardware: {},
    });

    // Modify cabinet width -> Půda (and its CNC ops) change signature & auto-reset to unchecked, while Bok levý stays checked!
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    fireEvent.change(screen.getByLabelText('Šířka (mm)'), { target: { value: '750' } });

    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const afterResizeOrder = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    const afterResizePudaCheck = within(afterResizeOrder).getByLabelText(
      'Zadáno dílec Půda',
    ) as HTMLInputElement;
    const afterResizeBokCheck = within(afterResizeOrder).getByLabelText(
      'Zadáno dílec Bok levý',
    ) as HTMLInputElement;
    expect(afterResizePudaCheck.checked).toBe(false);
    expect(afterResizeBokCheck.checked).toBe(true);
    expect(within(afterResizePudaCheck.closest('tr')!).getByText(/^0\/\d+ CNC$/)).toBeInTheDocument();
    expect(within(afterResizeBokCheck.closest('tr')!).getByText(/^2\/\d+ CNC$/)).toBeInTheDocument();

    // Enable "Skrýt zadané" in OrderEntryTab -> hides checked Bok levý, keeps Půda visible & accurate counter
    const hideOrderToggle = within(afterResizeOrder).getByLabelText('Skrýt zadané');
    fireEvent.click(hideOrderToggle);
    expect(
      within(afterResizeOrder).queryByLabelText('Zadáno dílec Bok levý'),
    ).not.toBeInTheDocument();
    expect(within(afterResizeOrder).getByLabelText('Zadáno dílec Půda')).toBeInTheDocument();
    expect(within(afterResizeOrder).getByText(/Zadáno dílců:/).textContent).toContain('1 / 6');

    // Reset Order Entry progress -> restores unchecked state & shows Bok levý again when filter cleared
    fireEvent.click(within(afterResizeOrder).getByRole('button', { name: 'Vynulovat stav zadání' }));
    fireEvent.click(hideOrderToggle);
    expect(
      (within(afterResizeOrder).getByLabelText('Zadáno dílec Bok levý') as HTMLInputElement)
        .checked,
    ).toBe(false);

    // Hardware BOM search, category filter, Skrýt zadané, and Vynulovat stav zadání keep totals unchanged
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomTab = screen.getByLabelText('Seznam kování a materiálový rozpis');
    const totalBeforeFilter = within(bomTab)
      .getByText(/Odhad celé desky \+ kování \(s 21% DPH\)/i)
      .closest('div')!
      .parentElement!.textContent;

    fireEvent.change(within(bomTab).getByLabelText('Hledat kování'), {
      target: { value: 'M0901956' },
    });
    fireEvent.change(within(bomTab).getByLabelText('Filtr kategorie kování'), {
      target: { value: 'Spojovací kování a materiál' },
    });
    expect(within(bomTab).getByText('M0901956')).toBeInTheDocument();
    expect(within(bomTab).queryByText('M0900133')).not.toBeInTheDocument();
    const totalDuringFilter = within(bomTab)
      .getByText(/Odhad celé desky \+ kování \(s 21% DPH\)/i)
      .closest('div')!
      .parentElement!.textContent;
    expect(totalDuringFilter).toBe(totalBeforeFilter);

    fireEvent.change(within(bomTab).getByLabelText('Hledat kování'), { target: { value: '' } });
    fireEvent.change(within(bomTab).getByLabelText('Filtr kategorie kování'), {
      target: { value: 'ALL' },
    });

    const hideHwToggle = within(bomTab).getByLabelText('Skrýt zadané');
    fireEvent.click(hideHwToggle);
    expect(within(bomTab).queryByText('M0901956')).not.toBeInTheDocument();
    expect(within(bomTab).getByText('M0900133')).toBeInTheDocument();
    expect(within(bomTab).getByText(/Zadáno kování:/).parentElement?.textContent).toContain('1 /');

    fireEvent.click(within(bomTab).getByRole('button', { name: 'Vynulovat stav zadání' }));
    fireEvent.click(hideHwToggle);
    expect(
      (within(bomTab).getByLabelText('Zadáno kování M0901956') as HTMLInputElement).checked,
    ).toBe(false);
  });

  it('renders ink-friendly WorkshopPrintSheet with all 4 sections and triggers window.print() via Tisk dokumentace', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    render(<App />);

    fireEvent.change(screen.getByLabelText('Název projektu'), {
      target: { value: 'Kuchyň Brno' },
    });
    fireEvent.change(screen.getByLabelText('Poznámka k zakázce'), {
      target: { value: 'Montáž v pátek ráno' },
    });
    fireEvent.change(screen.getByLabelText('Počet ks'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Přidat skříňku' }));

    // Trigger Tisk dokumentace from header, Order Entry tab, and Hardware BOM tab
    fireEvent.click(screen.getAllByRole('button', { name: 'Tisk dokumentace' })[0]);
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderPrintTab = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    fireEvent.click(within(orderPrintTab).getByRole('button', { name: 'Tisk dokumentace' }));
    expect(printSpy).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomPrintTab = screen.getByLabelText('Seznam kování a materiálový rozpis');
    fireEvent.click(within(bomPrintTab).getByRole('button', { name: 'Tisk dokumentace' }));
    expect(printSpy).toHaveBeenCalledTimes(3);

    // Interactive shell uses print:hidden and WorkshopPrintSheet uses hidden print:block
    const printSheet = screen.getByLabelText('Tisková dílenská dokumentace');
    expect(printSheet).toHaveClass('hidden', 'print:block');
    expect(printSheet.previousElementSibling).toHaveClass('print:hidden');

    // 1. Přehled projektu a skříněk
    expect(
      within(printSheet).getByRole('heading', { name: 'Kuchyň Brno' }),
    ).toBeInTheDocument();
    expect(within(printSheet).getByText(/Montáž v pátek ráno/)).toBeInTheDocument();
    expect(
      within(printSheet).getByRole('heading', { name: '1. Přehled projektu a skříněk' }),
    ).toBeInTheDocument();
    expect(within(printSheet).getAllByText('Spodní skříňka 1').length).toBeGreaterThan(0);
    expect(within(printSheet).getAllByText('Spodní skříňka 2').length).toBeGreaterThan(0);

    // 2. Nářezový plán a ABS hrany
    expect(
      within(printSheet).getByRole('heading', { name: '2. Nářezový plán a ABS hrany' }),
    ).toBeInTheDocument();
    expect(within(printSheet).getAllByText('☐').length).toBeGreaterThan(0);
    expect(
      within(printSheet).getAllByText(/Spodní skříňka 1 \(2×\), Spodní skříňka 2 \(1×\)/).length,
    ).toBeGreaterThan(0);

    // 3. CNC výrobní karty (non-interactive printMode SVG + 9-column CNC table)
    expect(
      within(printSheet).getByRole('heading', { name: /3\. CNC výrobní karty/ }),
    ).toBeInTheDocument();
    expect(within(printSheet).getAllByTestId('cnc-print-face-view-Horní').length).toBeGreaterThan(
      0,
    );
    expect(within(printSheet).getAllByTestId('cnc-print-face-view-Spodní').length).toBeGreaterThan(
      0,
    );
    for (const col of ['Plocha', 'Typ', 'Ø', 'X', 'Y', 'Z', 'Šířka', 'd / hl', 'Hrana']) {
      expect(within(printSheet).getAllByRole('columnheader', { name: col }).length).toBeGreaterThan(
        0,
      );
    }

    // 4. Seznam kování a materiálový rozpis
    expect(
      within(printSheet).getByRole('heading', {
        name: '4. Seznam kování a materiálový rozpis',
      }),
    ).toBeInTheDocument();
    expect(within(printSheet).getByText('M0901956')).toBeInTheDocument();
    expect(within(printSheet).getByText('Rozpis deskového materiálu')).toBeInTheDocument();
    expect(within(printSheet).getByText('Rozpis ABS hran (bm)')).toBeInTheDocument();

    printSpy.mockRestore();
  });

  it('decouples carcass material from front material and supports isolated per-panel overrides with reset and BOM/cut-list split', () => {
    render(<App />);

    // Add double doors on root zone so frontMaterialId and per-leaf door overrides are exercised
    const inspectorTabs = screen.getByRole('tablist', { name: 'Sekce parametrů skříňky' });
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: /Dvířka a zásuvky/i }));
    const frontsSection = screen.getByLabelText('Dvířka a zásuvky po zónách');
    fireEvent.click(within(frontsSection).getByRole('button', { name: 'Dvířka' }));
    fireEvent.click(within(frontsSection).getByRole('button', { name: '2 dvířka (dvoukřídlá)' }));

    // Return to Skříňka tab: initially both carcass & front are W960 Bílá (ID 33)
    fireEvent.click(within(inspectorTabs).getByRole('tab', { name: 'Skříňka' }));

    // Change ONLY Materiál korpusu -> Dub Bardolino (196); front material must remain W960 Bílá!
    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál korpusu' }));
    const carcassDialog = screen.getByRole('dialog', { name: 'Výběr materiálu korpusu' });
    fireEvent.change(within(carcassDialog).getByLabelText('Hledat materiál'), {
      target: { value: 'H1145' },
    });
    fireEvent.change(within(carcassDialog).getByLabelText('Filtr tloušťky'), {
      target: { value: '18' },
    });
    fireEvent.click(within(carcassDialog).getByRole('button', { name: 'Vybrat' }));

    const stateAfterCarcassChange = loadWorkspaceState();
    expect(stateAfterCarcassChange.project.cabinets[0].carcassMaterialId).toBe(196);
    expect(stateAfterCarcassChange.project.cabinets[0].frontMaterialId).toBe(33);

    // Tick Bok levý & Bok pravý (and 1 CNC op on each) as "Zadáno" in Order Entry so we can verify signature invalidation
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderInitial = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    expect(
      within(orderInitial).getByRole('heading', { name: /H1145 ST10 Dub Bardolino/i }),
    ).toBeInTheDocument();
    expect(
      within(orderInitial).getByRole('heading', { name: /DTDL 18 Egger W960 SM Bílá/i }),
    ).toBeInTheDocument();
    const bokLevyInitialCheck = within(orderInitial).getByLabelText('Zadáno dílec Bok levý');
    const bokPravyInitialCheck = within(orderInitial).getByLabelText('Zadáno dílec Bok pravý');
    fireEvent.click(bokLevyInitialCheck);
    fireEvent.click(bokPravyInitialCheck);
    fireEvent.click(within(bokLevyInitialCheck.closest('tr')!).getByRole('button', { name: /CNC \(\d+\)/ }));
    fireEvent.click(within(bokPravyInitialCheck.closest('tr')!).getByRole('button', { name: /CNC \(\d+\)/ }));
    fireEvent.click(within(orderInitial).getAllByLabelText(/Zadáno CNC Bok levý #/i)[0]);
    fireEvent.click(within(orderInitial).getAllByLabelText(/Zadáno CNC Bok pravý #/i)[0]);

    // Return to Configurator -> click Bok pravý in 3D view
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    const bokPravyGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('· Bok pravý:'),
    );
    expect(bokPravyGroup).toBeDefined();
    fireEvent.click(bokPravyGroup!);

    const partCard = screen.getByLabelText(/Parametry vybraného dílce Bok pravý/i);
    expect(within(partCard).getByText('Zděděný materiál')).toBeInTheDocument();
    expect(
      within(partCard).queryByText(/zatím výpočetní jádro nepodporuje/i),
    ).not.toBeInTheDocument();
    expect(
      within(partCard).getByRole('button', { name: 'Změnit sdílený materiál korpusu' }),
    ).toBeInTheDocument();

    // Override ONLY Bok pravý to U708 Světle šedá (ID 411)
    fireEvent.click(
      within(partCard).getByRole('button', { name: 'Změnit materiál jen tohoto dílce' }),
    );
    const panelDialog = screen.getByRole('dialog', {
      name: 'Výběr materiálu dílce: Bok pravý',
    });
    fireEvent.change(within(panelDialog).getByLabelText('Hledat materiál'), {
      target: { value: 'U708' },
    });
    fireEvent.change(within(panelDialog).getByLabelText('Filtr tloušťky'), {
      target: { value: '18' },
    });
    fireEvent.click(within(panelDialog).getByRole('button', { name: 'Vybrat' }));

    // Inspector shows Vlastní materiál dílce + reset button; 3D view updates ONLY Bok pravý material ID
    const updatedCard = screen.getByLabelText(/Parametry vybraného dílce Bok pravý/i);
    expect(within(updatedCard).getByText('Vlastní materiál dílce')).toBeInTheDocument();
    expect(
      within(updatedCard).getByText(/DTDL 18 Egger U708 ST9 Světle šedá/i),
    ).toBeInTheDocument();
    expect(
      within(updatedCard).getByRole('button', { name: 'Obnovit výchozí materiál' }),
    ).toBeInTheDocument();

    const bokPravyAfter = Array.from(threeDSvg.querySelectorAll('g[data-panel-id]')).find((g) =>
      g.getAttribute('data-panel-id')?.endsWith(':bok-pravy'),
    );
    const bokLevyAfter = Array.from(threeDSvg.querySelectorAll('g[data-panel-id]')).find((g) =>
      g.getAttribute('data-panel-id')?.endsWith(':bok-levy'),
    );
    expect(bokPravyAfter).toHaveAttribute('data-panel-material-id', '411');
    expect(bokLevyAfter).toHaveAttribute('data-panel-material-id', '196');

    // Also override ONLY Dvířka levá to Dub Bardolino (196), leaving Dvířka pravá on W960 Bílá (33)
    const leftDoorGroup = Array.from(threeDSvg.querySelectorAll('g[data-panel-id]')).find((g) =>
      g.getAttribute('data-panel-id')?.endsWith(':dvirka-1-leva'),
    );
    expect(leftDoorGroup).toBeDefined();
    fireEvent.click(leftDoorGroup!);
    const doorCard = screen.getByLabelText(/Parametry vybraného dílce Dvířka levá/i);
    expect(within(doorCard).getByText('Zděděný materiál')).toBeInTheDocument();
    fireEvent.click(
      within(doorCard).getByRole('button', { name: 'Změnit materiál jen tohoto dílce' }),
    );
    const doorDialog = screen.getByRole('dialog', {
      name: 'Výběr materiálu dílce: Dvířka levá',
    });
    fireEvent.change(within(doorDialog).getByLabelText('Hledat materiál'), {
      target: { value: 'H1145' },
    });
    fireEvent.change(within(doorDialog).getByLabelText('Filtr tloušťky'), {
      target: { value: '18' },
    });
    fireEvent.click(within(doorDialog).getByRole('button', { name: 'Vybrat' }));

    const leftDoorAfter = Array.from(threeDSvg.querySelectorAll('g[data-panel-id]')).find((g) =>
      g.getAttribute('data-panel-id')?.endsWith(':dvirka-1-leva'),
    );
    const rightDoorAfter = Array.from(threeDSvg.querySelectorAll('g[data-panel-id]')).find((g) =>
      g.getAttribute('data-panel-id')?.endsWith(':dvirka-1-prava'),
    );
    expect(leftDoorAfter).toHaveAttribute('data-panel-material-id', '196');
    expect(rightDoorAfter).toHaveAttribute('data-panel-material-id', '33');

    // Verify 2D elevation also renders individual per-panel material IDs
    fireEvent.click(screen.getByRole('button', { name: '2D oba pohledy' }));
    const twoDSvg = screen.getByRole('img', { name: /Technický výkres 2D/i });
    const leftDoor2D = Array.from(twoDSvg.querySelectorAll('rect[data-panel-id]')).find((r) =>
      r.getAttribute('data-panel-id')?.endsWith(':dvirka-1-leva'),
    );
    const rightDoor2D = Array.from(twoDSvg.querySelectorAll('rect[data-panel-id]')).find((r) =>
      r.getAttribute('data-panel-id')?.endsWith(':dvirka-1-prava'),
    );
    expect(leftDoor2D).toHaveAttribute('data-panel-material-id', '196');
    expect(rightDoor2D).toHaveAttribute('data-panel-material-id', '33');

    // Order Entry splits U708 into its own material section and auto-invalidates "Zadáno" (panel + CNC ops) on Bok pravý only
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderAfter = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    expect(
      within(orderAfter).getByRole('heading', { name: /DTDL 18 Egger U708 ST9 Světle šedá/i }),
    ).toBeInTheDocument();
    const bokPravyAfterCheck = within(orderAfter).getByLabelText(
      'Zadáno dílec Bok pravý',
    ) as HTMLInputElement;
    const bokLevyAfterCheck = within(orderAfter).getByLabelText(
      'Zadáno dílec Bok levý',
    ) as HTMLInputElement;
    expect(bokPravyAfterCheck.checked).toBe(false);
    expect(bokLevyAfterCheck.checked).toBe(true);
    expect(within(bokPravyAfterCheck.closest('tr')!).getByText(/^0\/\d+ CNC$/)).toBeInTheDocument();
    expect(within(bokLevyAfterCheck.closest('tr')!).getByText(/^1\/\d+ CNC$/)).toBeInTheDocument();
    fireEvent.click(
      within(bokPravyAfterCheck.closest('tr')!).getByRole('button', { name: /CNC \(\d+\)/ }),
    );
    fireEvent.click(
      within(bokLevyAfterCheck.closest('tr')!).getByRole('button', { name: /CNC \(\d+\)/ }),
    );
    expect(
      (within(orderAfter).getAllByLabelText(/Zadáno CNC Bok pravý #/i)[0] as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(
      (within(orderAfter).getAllByLabelText(/Zadáno CNC Bok levý #/i)[0] as HTMLInputElement)
        .checked,
    ).toBe(true);

    // WorkshopPrintSheet reflects decoupled carcass/front materials and per-panel overrides across all sections
    const printSheet = screen.getByLabelText('Tisková dílenská dokumentace');
    expect(
      within(printSheet).getByText(
        /Vlastní materiál dílců \(2\): Bok pravý → DTDL 18 Egger U708 ST9 Světle šedá, Dvířka levá → DTDL 18 Egger H1145 ST10 Dub Bardolino/i,
      ),
    ).toBeInTheDocument();
    expect(
      within(printSheet).getAllByText(/DTDL 18 Egger U708 ST9 Světle šedá \(tl\. 18 mm\)/i)
        .length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      within(printSheet).getAllByText(/DTDL 18 Egger W960 SM Bílá \(tl\. 18 mm\)/i).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      within(printSheet).getAllByText(/DTDL 18 Egger U708 ST9 Světle šedá/i).length,
    ).toBeGreaterThanOrEqual(3);

    // Hardware BOM lists all 3 18 mm board materials (H1145, W960, U708)
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    const bomTab = screen.getByLabelText('Seznam kování a materiálový rozpis');
    expect(within(bomTab).getAllByText(/DTDL 18 Egger U708 ST9 Světle šedá/i).length).toBeGreaterThan(
      0,
    );

    // Reset Bok pravý back to inherited carcass material via Obnovit výchozí materiál
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    fireEvent.click(screen.getByRole('button', { name: '3D pohled' }));
    const threeDAgain = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    const bokPravyResetTarget = Array.from(threeDAgain.querySelectorAll('g[data-panel-id]')).find(
      (g) => g.getAttribute('data-panel-id')?.endsWith(':bok-pravy'),
    );
    fireEvent.click(bokPravyResetTarget!);
    const cardBeforeReset = screen.getByLabelText(/Parametry vybraného dílce Bok pravý/i);
    fireEvent.click(
      within(cardBeforeReset).getByRole('button', { name: 'Obnovit výchozí materiál' }),
    );
    expect(within(cardBeforeReset).getByText('Zděděný materiál')).toBeInTheDocument();
    expect(
      loadWorkspaceState().project.cabinets[0].panelMaterialOverrides?.['bok-pravy'],
    ).toBeUndefined();
  });

  it('detects local portal bridge, streams upload + 1:1 verification diffs, and applies verified Zadáno items to OrderEntryProgress', async () => {
    const defaultWorkspace = loadWorkspaceState();
    const expectedCalc = calculateProject(defaultWorkspace.project);
    const expectedPayload = buildPortalOrderPayload(defaultWorkspace.project, expectedCalc);

    // Build mock portal read-back HTML where all panels except the last match 1:1, and all hardware matches
    const matchedPanels = expectedPayload.panels.slice(0, -1);
    const dilceHtml = matchedPanels
      .map(
        (panel, idx) => `
          <form id="dilec-${9000 + idx}">
            <input type="hidden" name="idDilec" value="${9000 + idx}" />
            <input type="hidden" name="hlavni-material" value="${panel.materialId}" />
            <input type="text" name="nazevDilce" value="${panel.name}" />
            <input type="text" name="sirka" value="${panel.sirka}" />
            <input type="text" name="vyska" value="${panel.vyska}" />
            <input type="text" name="pocet" value="${panel.pocet}" />
            <select name="letaDekoru">
              <option value="1"${panel.letaDekoru === '1' ? ' selected="selected"' : ''}>Po délce</option>
              <option value="2"${panel.letaDekoru === '2' ? ' selected="selected"' : ''}>Libovolně</option>
            </select>
            <input type="hidden" name="hrana-spodni" value="${panel.edges.hrana1Mm > 0 ? '1' : '0'}" />
            <input type="hidden" name="hrana-prava" value="${panel.edges.hrana2Mm > 0 ? '2' : '0'}" />
            <input type="hidden" name="hrana-horni" value="${panel.edges.hrana3Mm > 0 ? '3' : '0'}" />
            <input type="hidden" name="hrana-leva" value="${panel.edges.hrana4Mm > 0 ? '4' : '0'}" />
            <div class="rowHrana-1 spodni">ABS ${panel.edges.hrana1Mm}x22</div>
            <div class="rowHrana-2 prava">ABS ${panel.edges.hrana2Mm}x22</div>
            <div class="rowHrana-3 horni">ABS ${panel.edges.hrana3Mm}x22</div>
            <div class="rowHrana-4 leva">ABS ${panel.edges.hrana4Mm}x22</div>
          </form>
        `,
      )
      .join('\n');

    const cncHtmlByPanelId: Record<string, string> = {};
    matchedPanels.forEach((panel, idx) => {
      cncHtmlByPanelId[String(9000 + idx)] = panel.cncOperations
        .map(
          (op) => `
            <div class="prgItem">
              <div class="side">${op.plocha}</div>
              <div class="type">${op.portalType}</div>
              <div class="prumer">${op.prumerMm !== null ? `${op.prumerMm} mm` : '-'}</div>
              <div class="x">${op.xMm} mm</div>
              <div class="y">${op.yMm} mm</div>
              <div class="z">${op.zMm !== null ? `${op.zMm} mm` : '0'}</div>
              <div class="sirka">${op.sirkaMm !== null ? `${op.sirkaMm} mm` : '0'}</div>
              <div class="delka">${op.delkaMm !== null ? `${op.delkaMm} mm` : '0'}</div>
              <div class="hrana">${op.hrana ?? '0'}</div>
            </div>
          `,
        )
        .join('\n');
    });

    const fittingsCartHtml = expectedPayload.hardware
      .map(
        (hw) => `
          <div class="cartItem">
            <span class="code">${hw.code}</span>
            <span class="name">${hw.name}</span>
            <span class="ammount">${hw.quantity} ks</span>
          </div>
        `,
      )
      .join('\n');

    const ndjsonLines = [
      JSON.stringify({
        type: 'progress',
        percent: 50,
        level: 'info',
        message: 'Přidán dílec Bok levý (ID #9000).',
      }),
      JSON.stringify({
        type: 'complete',
        idZakazka: '77701',
        orderName: expectedPayload.orderName,
        warnings: [],
        readBack: {
          idZakazka: '77701',
          orderName: expectedPayload.orderName,
          dilceHtml,
          cncHtmlByPanelId,
          fittingsCartHtml,
        },
      }),
    ].join('\n');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/__portal/status')) {
        return new Response(
          JSON.stringify({
            available: true,
            browserOpen: true,
            onPortal: true,
            loggedIn: true,
            url: 'https://www.truhlarske-prirezy.cz/zakazka/?id=77701',
            openOrderId: '77701',
            openOrderName: expectedPayload.orderName,
            busy: false,
            activeOperation: 'idle',
            lastError: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/__portal/upload')) {
        return new Response(ndjsonLines, {
          status: 200,
          headers: { 'Content-Type': 'application/x-ndjson' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
      render(<App />);
      fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));

      const portalCard = screen.getByLabelText('Automatický přenos na truhlarske-prirezy.cz');
      await waitFor(() => {
        expect(within(portalCard).getByTestId('portal-bridge-status-badge')).toHaveTextContent(
          'Přihlášeno · Zakázka #77701',
        );
      });

      // Expand panel and trigger upload -> streams progress and renders 1:1 verification diff
      fireEvent.click(within(portalCard).getByRole('button', { name: 'Rozbalit přenos' }));
      fireEvent.click(
        within(portalCard).getByRole('button', { name: '2. Nahrát zakázku na portál' }),
      );

      const verifBox = await within(portalCard).findByTestId('portal-verification-result');
      expect(verifBox).toHaveTextContent('Nalezeno rozdílů oproti portálu: 1');
      expect(verifBox).toHaveTextContent(
        `Chybějící dílec na portálu: „${expectedPayload.panels[expectedPayload.panels.length - 1].name}“`,
      );

      // Apply verified items to OrderEntryProgress -> checks matched panels, CNC ops, and hardware
      fireEvent.click(
        within(verifBox).getByRole('button', { name: 'Označit ověřené položky jako Zadáno' }),
      );
      expect(verifBox).toHaveTextContent(
        `Označeno jako Zadáno: ${matchedPanels.length} dílců`,
      );

      const orderSection = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
      expect(
        (within(orderSection).getByLabelText(`Zadáno dílec ${matchedPanels[0].name}`) as HTMLInputElement)
          .checked,
      ).toBe(true);
      expect(
        (
          within(orderSection).getByLabelText(
            `Zadáno dílec ${expectedPayload.panels[expectedPayload.panels.length - 1].name}`,
          ) as HTMLInputElement
        ).checked,
      ).toBe(false);

      // Persisted into localStorage (including hardware SKUs)
      const persisted = loadWorkspaceState();
      expect(Object.keys(persisted.orderEntryProgress?.enteredPanels ?? {}).length).toBe(
        matchedPanels.length,
      );
      expect(persisted.orderEntryProgress?.enteredHardware.M0901956).toBe(true);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('gracefully falls back to JSON bundle export in static mode when /__portal/status is unavailable', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('Not Found', { status: 404 }));
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const createObjectUrlMock = vi.fn().mockReturnValue('blob:mock-portal');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectUrlMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectUrlMock,
      configurable: true,
      writable: true,
    });

    try {
      render(<App />);
      fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));

      const portalCard = screen.getByLabelText('Automatický přenos na truhlarske-prirezy.cz');
      await waitFor(() => {
        expect(within(portalCard).getByTestId('portal-bridge-status-badge')).toHaveTextContent(
          'Statický režim (export JSON)',
        );
      });

      fireEvent.click(within(portalCard).getByRole('button', { name: 'Rozbalit přenos' }));
      expect(within(portalCard).getByText(/npm run portal-upload/i)).toBeInTheDocument();

      const exportButtons = within(portalCard).getAllByRole('button', {
        name: 'Exportovat balíček (.json) pro portál',
      });
      fireEvent.click(exportButtons[0]);
      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:mock-portal');
      expect(within(portalCard).getByRole('status')).toHaveTextContent(/Exportován balíček/i);
    } finally {
      fetchMock.mockRestore();
      Object.defineProperty(URL, 'createObjectURL', {
        value: originalCreateObjectUrl,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        value: originalRevokeObjectUrl,
        configurable: true,
        writable: true,
      });
    }
  });

  it('renders rotated max × min CNC machine frame notice for wide fixed-grain door and defaults solid-color panels to Libovolně', () => {
    const project = createDefaultProject();
    const cab = project.cabinets[0];
    // Keep carcass in solid-color W960 SM Bílá (33, defaultGrainDirection === 'libovolne')
    // and set front to directional wood H1145 Dub Bardolino (196, defaultGrainDirection === 'po-delce')
    cab.widthMm = 1912;
    cab.heightMm = 474.5;
    cab.depthMm = 360;
    cab.baseMode = 'boky-na-zem';
    cab.plinth.heightMm = 0;
    cab.plinth.includeFrontPlinthBoard = false;
    cab.carcassMaterialId = 33;
    cab.frontMaterialId = 196;
    cab.grainOrientation = 'svisle';
    cab.interior = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: createDefaultFourSideOverlay('naložená'),
        gapMm: 2,
      }),
    );

    window.localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        project,
        selectedCabinetId: cab.id,
      }),
    );

    render(<App />);

    // 1. CNC SVG viewer: select wide short fixed-grain door (470.5 × 1908 mm) -> draws in 1908 × 470.5 mm with rotated 90° notice
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    const panelSelect = screen.getByLabelText('Dílec:') as HTMLSelectElement;
    const doorOption = Array.from(panelSelect.options).find((o) =>
      o.textContent?.includes('Dvířka'),
    );
    expect(doorOption).toBeDefined();
    if (doorOption) {
      fireEvent.change(panelSelect, { target: { value: doorOption.value } });
    }

    const cncNotice = screen.getByTestId('cnc-rotated-90-notice');
    expect(cncNotice).toHaveTextContent('CNC otočeno o 90°: 1908 × 470.5 mm');
    expect(cncNotice).toHaveTextContent('Řez dle let: 470.5 × 1908 mm');

    const horniView = screen.getByTestId('cnc-face-view-Horní');
    expect(horniView).toHaveTextContent('1908 × 470.5 × 18 mm');

    // 2. Order Entry tab: solid-color carcass panels default to Libovolně while wood door shows Svisle + rotated CNC badge
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    const orderSection = screen.getByLabelText('Zadání do truhlarske-prirezy.cz');
    expect(within(orderSection).getAllByText('Libovolně').length).toBeGreaterThanOrEqual(4);
    expect(within(orderSection).getByText('Svisle')).toBeInTheDocument();

    fireEvent.click(within(orderSection).getByRole('button', { name: 'Rozbalit všechna CNC' }));
    const orderNotice = within(orderSection).getByTestId('order-cnc-rotated-90-notice');
    expect(orderNotice).toHaveTextContent('CNC otočeno o 90°: 1908 × 470.5 mm');

    // 3. Workshop print sheet renders the rotated 90° notice on the printed CNC card
    const printSheet = screen.getByTestId('workshop-print-sheet');
    expect(within(printSheet).getByTestId('print-cnc-rotated-90-notice')).toHaveTextContent(
      'CNC otočeno o 90°: 1908 × 470.5 mm',
    );
  });

  it('renders author copyright, builds.cz link, and MIT license notice in the footer', () => {
    render(<App />);
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent('© 2026 Jaroslav Kvasnička');
    const link = within(footer).getByRole('link', { name: 'builds.cz' });
    expect(link).toHaveAttribute('href', 'https://builds.cz');
    expect(footer).toHaveTextContent(/licence MIT/i);
    expect(footer).toHaveTextContent(/s uvedením autora/i);
  });
});
