import '@testing-library/jest-dom/vitest';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import materialsJson from '../materials.json';
import hardwareJson from '../hardware.json';
import {
  DEFAULT_DOWEL_EDGE_DEPTH_MM,
  DEFAULT_HARDWARE_CODES,
  DEFAULT_HARDWARE_PROFILES,
  resolveProfileHardwareItems,
} from '../hardwareProfiles';
import {
  CNC_TABLE_HEADERS,
  type HardwareCategory,
  type HardwareItem,
  type MaterialCategory,
  type MaterialItem,
} from '../../types/cabinet';
import App from '../../App';

const materials = materialsJson as MaterialItem[];
const hardware = hardwareJson as HardwareItem[];

const EXPECTED_MATERIAL_CATEGORIES: MaterialCategory[] = [
  'DTDL',
  'DTDS',
  'HDF',
  'HPL',
  'MDF',
  'MDFL',
  'PD',
  'PT',
  'PV',
  'SPÁROVKA',
  'ZAS',
];

const EXPECTED_HARDWARE_CATEGORIES: HardwareCategory[] = [
  'Kolečka',
  'Nožky a kluzáky',
  'Ostatní',
  'Panty',
  'Plastové komponenty',
  'Spojovací kování a materiál',
  'Úchytky a madla',
  'Výsuvy',
  'Zámky',
];

describe('Parsed material catalog (materials.json)', () => {
  it('contains all 528 materials across the 11 Czech categories', () => {
    expect(materials).toHaveLength(528);
    const categories = new Set(materials.map((item) => item.category));
    for (const expected of EXPECTED_MATERIAL_CATEGORIES) {
      expect(categories.has(expected)).toBe(true);
    }
    expect(categories.size).toBe(EXPECTED_MATERIAL_CATEGORIES.length);
  });

  it('preserves full untruncated names, decimal thicknesses, and m2/bm units', () => {
    const bardolino = materials.find((item) => item.id === 196);
    expect(bardolino).toBeDefined();
    expect(bardolino?.name).toBe('DTDL 18 Egger H1145 ST10 Dub Bardolino přírod');
    expect(bardolino?.name.endsWith('...')).toBe(false);
    expect(bardolino?.isFeatured).toBe(true);
    expect(bardolino?.defaultGrainDirection).toBe('po-delce');

    const thicknesses = new Set(materials.map((item) => item.thicknessMm));
    expect(thicknesses.has(18.6)).toBe(true);
    expect(thicknesses.has(9.2)).toBe(true);
    expect(thicknesses.has(2.5)).toBe(true);

    const bmItems = materials.filter((item) => item.unit === 'bm');
    const m2Items = materials.filter((item) => item.unit === 'm2');
    expect(bmItems.length).toBe(33);
    expect(m2Items.length).toBe(495);
    expect(bmItems.every((item) => item.category === 'PD')).toBe(true);
  });

  it('parses availability, delivery notes, and default grain orientation accurately', () => {
    const unavailable = materials.filter((item) => !item.available);
    expect(unavailable.length).toBeGreaterThan(50);
    expect(unavailable.every((item) => /nedostupné/i.test(item.name))).toBe(true);

    const noted = materials.filter((item) => Boolean(item.note));
    expect(noted.some((item) => item.note === 'NA OBJEDNÁVKU')).toBe(true);
    expect(noted.some((item) => item.note === '6 TÝDNŮ')).toBe(true);
    expect(noted.some((item) => item.note === '+ 2 TÝDNY DODÁNÍ')).toBe(true);

    const whiteUni = materials.find((item) => item.id === 32);
    expect(whiteUni?.defaultGrainDirection).toBe('libovolne');

    const rawDtds = materials.find((item) => item.category === 'DTDS');
    expect(rawDtds?.defaultGrainDirection).toBe('libovolne');

    const rawMdf = materials.find(
      (item) => item.category === 'MDF' && item.name.includes('surová'),
    );
    expect(rawMdf?.defaultGrainDirection).toBe('libovolne');

    const solidHdf = materials.find((item) => item.id === 463);
    expect(solidHdf?.defaultGrainDirection).toBe('libovolne');

    const sparovka = materials.find((item) => item.category === 'SPÁROVKA');
    expect(sparovka?.defaultGrainDirection).toBe('po-delce');

    const plywood = materials.find((item) => item.category === 'PT');
    expect(plywood?.defaultGrainDirection).toBe('po-delce');
  });
});

describe('Parsed hardware catalog (hardware.json) and profiles', () => {
  it('contains all 70 items across the 9 Czech categories with zero leaked session data', () => {
    expect(hardware).toHaveLength(70);

    const categories = new Set(hardware.map((item) => item.category));
    for (const expected of EXPECTED_HARDWARE_CATEGORIES) {
      expect(categories.has(expected)).toBe(true);
    }
    expect(categories.size).toBe(EXPECTED_HARDWARE_CATEGORIES.length);

    const serialized = JSON.stringify(hardware);
    expect(serialized).not.toMatch(/zakazkaId/i);
    expect(serialized).not.toMatch(/cookie/i);
    expect(serialized).not.toMatch(/request\.headers/i);
    expect(serialized).not.toMatch(/truhlarske-prirezy\.cz/i);
  });

  it('extracts decoded Czech descriptions and technical specs', () => {
    const camNut = hardware.find((item) => item.code === 'M0900133');
    expect(camNut?.specs.diameterMm).toBe(15);
    expect(camNut?.specs.lengthMm).toBe(13.8);
    expect(camNut?.specs.boardThicknessMm).toEqual([18, 20]);
    expect(camNut?.description).toContain('Průměr = 15 mm');

    const camBolt = hardware.find((item) => item.code === 'M0901956');
    expect(camBolt?.specs.mountingSpacingMm).toBe(24);
    expect(camBolt?.specs.threadHoleDiameterMm).toBe(5);
    expect(camBolt?.specs.threadLengthMm).toBe(11);

    const drawerSlide = hardware.find((item) => item.code === 'M0901331');
    expect(drawerSlide?.category).toBe('Výsuvy');
    expect(drawerSlide?.specs.lengthMm).toBe(350);
    expect(drawerSlide?.specs.sideHeightMm).toBe(204);
    expect(drawerSlide?.specs.railCount).toBe(2);

    const insetHandle = hardware.find((item) => item.code === 'M0903199');
    expect(insetHandle?.specs.mountingSpacingMm).toBe(160);
    expect(insetHandle?.specs.millingSizeMm).toEqual({
      length: 170,
      width: 42.3,
      depth: 14.2,
    });
  });

  it('resolves default hardware profile SKUs and 29 mm dowel pocket default', () => {
    expect(DEFAULT_DOWEL_EDGE_DEPTH_MM).toBe(29);
    expect(CNC_TABLE_HEADERS).toEqual([
      'Plocha',
      'Typ',
      'Ø',
      'X',
      'Y',
      'Z',
      'Šířka',
      'd / hl',
      'Hrana',
    ]);

    const codes = new Set(hardware.map((item) => item.code));
    expect(codes.has(DEFAULT_HARDWARE_CODES.camBolt)).toBe(true);
    expect(codes.has(DEFAULT_HARDWARE_CODES.camNut)).toBe(true);
    expect(codes.has(DEFAULT_HARDWARE_CODES.dowel)).toBe(true);
    expect(codes.has(DEFAULT_HARDWARE_CODES.confirmat)).toBe(true);
    for (const legCode of DEFAULT_HARDWARE_CODES.plinthLegs) {
      expect(codes.has(legCode)).toBe(true);
    }
    for (const clipCode of DEFAULT_HARDWARE_CODES.plinthClips) {
      expect(codes.has(clipCode)).toBe(true);
    }

    for (const profile of DEFAULT_HARDWARE_PROFILES) {
      const resolved = resolveProfileHardwareItems(profile, hardware);
      expect(resolved.camBolt?.code).toBe('M0901956');
      expect(resolved.camNut?.code).toBe('M0900133');
      expect(resolved.dowel?.code).toBe('M1200015');
      expect(resolved.confirmat?.code).toBe('M0100070');
      expect(resolved.plinthLeg).toBeDefined();
      expect(resolved.plinthClip).toBeDefined();
    }
  });
});

describe('Czech catalog verification App', () => {
  it('renders Czech summary counts, CNC headers, and switches to hardware tab', () => {
    render(createElement(App));

    expect(
      screen.getByRole('heading', { name: /Konfigurátor skříněk — Katalog materiálů a kování/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Deskový materiál \(528\)/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Kování \(70\)/i })).toBeInTheDocument();
    expect(screen.getByText(/hl\. 29 mm/i)).toBeInTheDocument();
    expect(screen.getByText('d / hl')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Kování \(70\)/i }));
    expect(screen.getByText('Zobrazeno 70 z 70 položek kování')).toBeInTheDocument();
    expect(screen.getByText('M0901956')).toBeInTheDocument();
  });
});
