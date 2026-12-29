import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseHtml } from 'node-html-parser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, '..');

const MATERIALS_HTML_PATH = resolve(ROOT_DIR, 'materials.html');
const KATALOG_HAR_PATH = resolve(ROOT_DIR, 'katalog.har');
const MATERIALS_JSON_PATH = resolve(ROOT_DIR, 'src/data/materials.json');
const HARDWARE_JSON_PATH = resolve(ROOT_DIR, 'src/data/hardware.json');

const KNOWN_MATERIAL_CATEGORIES = new Set([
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
]);

const KNOWN_MANUFACTURERS = [
  'Sonae Arauco',
  'Egger',
  'Kronospan',
  'Pfleiderer',
  'Fundermax',
  'TRESPA',
  'Shinnoki',
  'Saviola',
  'Kaindl',
  'Cleaf',
  'SMart',
  'DDL',
];

const WOOD_OR_LINEAR_KEYWORDS = [
  'dub',
  'buk',
  'ořech',
  'orech',
  'bříza',
  'briza',
  'javor',
  'třešeň',
  'tresen',
  'olše',
  'olse',
  'jilm',
  'borovice',
  'smrk',
  'kaštan',
  'kastan',
  'akát',
  'akat',
  'modřín',
  'modrin',
  'jasan',
  'habr',
  'topol',
  'wenge',
  'teak',
  'mahagon',
  'eben',
  'bambus',
  'hickory',
  'oregon',
  'ferrara',
  'tiepolo',
  'coco bolo',
  'wood',
  'oak',
  'fineline',
  'kartáčovaný',
  'kartacovany',
  'kartáčovaná',
  'len ',
  'juta',
  'textilie',
  'acapulco',
  'paraná',
  'endgrain',
  'dřevo',
  'drevo',
  'přírodní dýha',
];

const HTML_ENTITY_MAP = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&([a-zA-Z]+);/g, (full, name) => HTML_ENTITY_MAP[name] ?? full)
    .replace(/\u00a0/g, ' ');
}

function normalizeSpace(text) {
  return decodeHtmlEntities(text).replace(/\s+/g, ' ').trim();
}

function extractMaterialNote(rawName) {
  const patterns = [
    /(?:^|\s)[-+]\s*(NA OBJEDNÁVKU)\s*$/i,
    /(?:^|\s)(\+\s*\d+\s*TÝDN[ŮY]\s*DODÁNÍ)\s*$/i,
    /(?:^|\s)[-+]\s*(\d+\s*TÝDN[ŮY])\s*$/i,
    /(?:^|\s)(Dodání\s+\d+\.?týdnů\+příplatek)\s*$/i,
  ];
  for (const re of patterns) {
    const m = rawName.match(re);
    if (m) {
      return m[1].replace(/\s+/g, ' ').trim();
    }
  }
  return null;
}

function stripMaterialSuffixes(rawName) {
  return rawName
    .replace(/(?:\s*-\s*|\s+)NEDOSTUPNÉ\s*$/i, '')
    .replace(/\s*-\s*NA OBJEDNÁVKU\s*$/i, '')
    .replace(/\s*\+\s*\d+\s*TÝDN[ŮY]\s*DODÁNÍ\s*$/i, '')
    .replace(/\s*-\s*\d+\s*TÝDN[ŮY]\s*$/i, '')
    .replace(/\s+Dodání\s+\d+\.?týdnů\+příplatek\s*$/i, '')
    .trim();
}

function extractManufacturerAndDecor(category, restText) {
  let manufacturer = null;
  let afterBrand = restText;

  for (const brand of KNOWN_MANUFACTURERS) {
    const re = new RegExp(`(^|\\s)${brand}(\\s|$)`, 'i');
    const m = restText.match(re);
    if (m) {
      manufacturer = brand;
      if (m.index === 0) {
        afterBrand = restText.slice(m[0].length).trim();
      }
      break;
    }
  }

  // Handle MDF entries with Egger decor codes where "Egger" was omitted
  if (!manufacturer && category === 'MDF' && /^(F\d+|W\d+|U\d+|H\d+)\b/i.test(restText)) {
    manufacturer = 'Egger';
    afterBrand = restText;
  }

  // Strip optional "LAK" or "Acrylic Gloss" prefix before decor code
  const decorSearch = afterBrand
    .replace(/^LAK\s+/i, '')
    .replace(/^Acrylic\s+Gloss\s+/i, '')
    .trim();

  let decorCode = null;
  if (category === 'ZAS') {
    const codes = [];
    for (const seg of decorSearch.split('/')) {
      const m = seg.trim().match(/^([A-Z]?\d{2,5})\b/i);
      if (m) codes.push(m[1].toUpperCase());
    }
    if (codes.length > 0) {
      decorCode = codes.join(' / ');
    }
  } else if (manufacturer && !/^surová$/i.test(decorSearch)) {
    if (manufacturer === 'TRESPA') {
      decorCode = null;
    } else if (manufacturer === 'Shinnoki') {
      decorCode = null;
    } else {
      const dual = decorSearch.match(/^(\d{3,4})\s+[A-Z]{2}\s*\/\s*(\d{3,4})\s+[A-Z]{2}\b/);
      if (dual) {
        decorCode = `${dual[1]} / ${dual[2]}`;
      } else {
        const m = decorSearch.match(/^([A-Z]{1,2}\d{2,5}|\d{3,5})\b/i);
        if (m) {
          decorCode = m[1].toUpperCase();
        }
      }
    }
  }

  return { manufacturer, decorCode };
}

function inferDefaultGrainDirection(category, name, manufacturer, decorCode) {
  if (category === 'SPÁROVKA' || category === 'PT' || category === 'PV') {
    return 'po-delce';
  }
  if (category === 'DTDS') {
    return 'libovolne';
  }
  const lower = name.toLowerCase();
  if (category === 'MDF' && lower.includes('surová')) {
    return 'libovolne';
  }

  // Egger letter-prefixed decors: H = wood/natural, U = unicolor, W = whites
  if (manufacturer === 'Egger' && decorCode) {
    const primary = decorCode.split('/')[0].trim();
    if (/^H\d/i.test(primary)) return 'po-delce';
    if (/^[UW]\d/i.test(primary)) return 'libovolne';
  }

  // Pfleiderer U-codes are unicolors
  if (manufacturer === 'Pfleiderer' && decorCode && /^U\d/i.test(decorCode)) {
    return 'libovolne';
  }

  // Explicit wood/linear keywords across brands (Kronospan, HDF wood decors, Shinnoki, Cleaf, etc.)
  if (WOOD_OR_LINEAR_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'po-delce';
  }

  // Unfinished/solid HDF decors and solid unicolors default to 'libovolne'
  return 'libovolne';
}

export function parseMaterialsHtml(htmlContent) {
  const root = parseHtml(htmlContent);
  const itemNodes = root.querySelectorAll('.materialList .item');

  const materials = itemNodes.map((node) => {
    const id = Number(node.getAttribute('data-material-id'));
    const maxX = Number(node.getAttribute('data-material-x'));
    const maxY = Number(node.getAttribute('data-material-y'));

    const nameEl = node.querySelector('.name');
    const priceEl = node.querySelector('.price');
    if (!nameEl || !priceEl) {
      throw new Error(`Missing .name or .price for material id=${id}`);
    }

    const name = normalizeSpace(nameEl.text);
    const isFeatured = Boolean(nameEl.querySelector('b'));
    const available = !/nedostupné/i.test(name);
    const note = extractMaterialNote(name);

    const priceText = normalizeSpace(priceEl.text);
    const priceMatch = priceText.match(/^([\d\s.,]+)\s*Kč\s*\/\s*(m2|bm)$/i);
    if (!priceMatch) {
      throw new Error(`Unrecognized price format "${priceText}" for material id=${id}`);
    }
    const priceExclVat = Number(priceMatch[1].replace(/\s+/g, '').replace(',', '.'));
    const unit = priceMatch[2].toLowerCase();

    const cleanedName = stripMaterialSuffixes(name);
    const tokens = cleanedName.split(/\s+/);
    const category = tokens[0];
    if (!KNOWN_MATERIAL_CATEGORIES.has(category)) {
      throw new Error(`Unknown material category "${category}" in "${name}"`);
    }

    const thicknessMm = Number((tokens[1] ?? '').replace(',', '.'));
    if (!Number.isFinite(thicknessMm) || thicknessMm <= 0) {
      throw new Error(`Invalid thickness "${tokens[1]}" in "${name}"`);
    }

    const restText = tokens.slice(2).join(' ');
    const { manufacturer, decorCode } = extractManufacturerAndDecor(category, restText);
    const defaultGrainDirection = inferDefaultGrainDirection(
      category,
      cleanedName,
      manufacturer,
      decorCode,
    );

    const record = {
      id,
      name,
      category,
      thicknessMm,
      maxX,
      maxY,
      priceExclVat,
      unit,
      isFeatured,
      available,
      manufacturer,
      decorCode,
      defaultGrainDirection,
    };

    if (note) {
      record.note = note;
    }

    return record;
  });

  return materials;
}

function classifyHardwareCategory(name) {
  const lower = name.toLowerCase();
  if (lower.startsWith('kolečko') || lower.includes('kolečko ')) {
    return 'Kolečka';
  }
  if (
    lower.startsWith('kluzák') ||
    lower.startsWith('noha ') ||
    lower.startsWith('příchytka soklu')
  ) {
    return 'Nožky a kluzáky';
  }
  if (
    lower.startsWith('pant ') ||
    lower.startsWith('krytka ') ||
    lower.startsWith('podložka pantu')
  ) {
    return 'Panty';
  }
  if (lower.startsWith('průchodka') || lower.startsWith('rohový element')) {
    return 'Plastové komponenty';
  }
  if (lower.startsWith('excentr ') || lower.startsWith('kolík') || lower.startsWith('konfirmát')) {
    return 'Spojovací kování a materiál';
  }
  if (lower.startsWith('knopka') || lower.startsWith('madlo') || lower.startsWith('úchytka')) {
    return 'Úchytky a madla';
  }
  if (lower.startsWith('výsuv')) {
    return 'Výsuvy';
  }
  if (lower.startsWith('zámek') || lower.startsWith('protiplech zámku')) {
    return 'Zámky';
  }
  return 'Ostatní';
}

function toNumber(str) {
  return Number(str.replace(',', '.'));
}

function extractHardwareSpecs(name, description, category) {
  const specs = {};
  const combined = `${name} ${description}`.trim();

  // Diameter parsing
  const diamEq = description.match(/Průměr\s*=\s*(\d+(?:[.,]\d+)?)\s*mm/i);
  const diamOtvor = description.match(/Otvor\s+průměr\s+(\d+(?:[.,]\d+)?)\s*mm/i);
  const diamThread = description.match(/průměr\s+otvoru\s+pro\s+závit\s+(\d+(?:[.,]\d+)?)\s*mm/i);
  const diamName = name.match(/(?:prům\.|průměr)\s*(\d+(?:[.,]\d+)?)\s*mm/i);
  const diamWheelOrGrommet =
    category === 'Kolečka' || category === 'Plastové komponenty'
      ? name.match(/(\d+(?:[.,]\d+)?)\s*mm/i)
      : null;
  const dimPair = name.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)(?:\s*mm)?/i);

  if (diamEq) {
    specs.diameterMm = toNumber(diamEq[1]);
  } else if (diamOtvor) {
    specs.diameterMm = toNumber(diamOtvor[1]);
  } else if (diamName) {
    specs.diameterMm = toNumber(diamName[1]);
  } else if (diamWheelOrGrommet) {
    specs.diameterMm = toNumber(diamWheelOrGrommet[1]);
  } else if (dimPair && (name.includes('Kolík') || name.includes('Konfirmát'))) {
    specs.diameterMm = toNumber(dimPair[1]);
    specs.lengthMm = toNumber(dimPair[2]);
  }

  if (diamThread) {
    specs.threadHoleDiameterMm = toNumber(diamThread[1]);
  }

  const lenEq = description.match(/\bL\s*=\s*(\d+(?:[.,]\d+)?)\s*mm/i);
  if (lenEq) {
    specs.lengthMm = toNumber(lenEq[1]);
  }

  const threadLen = description.match(/délka\s+závitu\s+(\d+(?:[.,]\d+)?)\s*mm/i);
  if (threadLen) {
    specs.threadLengthMm = toNumber(threadLen[1]);
  }

  // Cam drilling offset I = 9/9,5
  const camOffset = description.match(/\bI\s*=\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/i);
  if (camOffset) {
    specs.camOffsetMm = [toNumber(camOffset[1]), toNumber(camOffset[2])];
  }

  // Board thickness (e.g., 18/20 mm or o tloušťce 16 mm)
  const boardMulti = description.match(/Tloušťka\s+desky\s*-\s*(\d+)\s*\/\s*(\d+)\s*mm/i);
  const boardSingle = description.match(/o\s+tloušťce\s+(\d+(?:[.,]\d+)?)\s*mm/i);
  if (boardMulti) {
    specs.boardThicknessMm = [Number(boardMulti[1]), Number(boardMulti[2])];
  } else if (boardSingle) {
    specs.boardThicknessMm = [toNumber(boardSingle[1])];
  }

  // Mounting / drilling spacing
  const spacingMatch = combined.match(
    /Rozteč(?:\s+vrtání)?(?:\s+i\s*=)?\s*(\d+(?:[.,]\d+)?)\s*mm/i,
  );
  if (spacingMatch) {
    specs.mountingSpacingMm = toNumber(spacingMatch[1]);
  } else if (category === 'Úchytky a madla') {
    const handleSpacing = name.match(/,\s*(\d+)\s*mm/i);
    if (handleSpacing) {
      specs.mountingSpacingMm = Number(handleSpacing[1]);
    }
  }

  // Foot / glide heights
  if (category === 'Nožky a kluzáky') {
    const heightMatch = name.match(/(\d+(?:[.,]\d+)?)\s*mm/i);
    if (heightMatch) {
      specs.heightMm = toNumber(heightMatch[1]);
    }
  }

  // Knob depth
  const depthOnly = description.match(/^Hloubka\s+(\d+(?:[.,]\d+)?)\s*mm/i);
  if (depthOnly) {
    specs.depthMm = toNumber(depthOnly[1]);
  }

  // Milling dimensions (e.g., 170 x 42,3 x 14,2 mm)
  const milling = description.match(
    /zahloubení\/frézování\s+(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*mm/i,
  );
  if (milling) {
    specs.millingSizeMm = {
      length: toNumber(milling[1]),
      width: toNumber(milling[2]),
      depth: toNumber(milling[3]),
    };
  }

  // Drawer slide length / side height
  if (category === 'Výsuvy') {
    const slashDims = name.match(/(\d+)\s*\/\s*(\d+)/);
    if (slashDims) {
      specs.lengthMm = Number(slashDims[1]);
      specs.sideHeightMm = Number(slashDims[2]);
    }
    const drawerDepth = description.match(/(?:Délka\s+výsuvu|Hloubka\s+zásuvky)\s+(\d+)\s*mm/i);
    if (drawerDepth && specs.lengthMm == null) {
      specs.lengthMm = Number(drawerDepth[1]);
    }
    const sideHeight = description.match(/(?:výška\s+bočnice|hloubka)\s+(\d+)\s*mm/i);
    if (sideHeight && specs.sideHeightMm == null) {
      specs.sideHeightMm = Number(sideHeight[1]);
    }
    if (/bez reling/i.test(description)) {
      specs.railCount = 0;
    } else if (/jedním reling/i.test(description)) {
      specs.railCount = 1;
    } else if (/dvěma reling/i.test(description)) {
      specs.railCount = 2;
    }
  }

  // Hinge angle & base plate height
  if (category === 'Panty') {
    const angle = name.match(/úhel\s+(\d+)\s*°/i);
    if (angle) {
      specs.openingAngleDeg = Number(angle[1]);
    }
    const plateH = name.match(/\bH(\d+)\b/);
    if (plateH) {
      specs.mountingPlateHeightMm = Number(plateH[1]);
    }
  }

  // Related SKUs mentioned in description
  const related = Array.from(new Set(description.match(/M\d{7}/g) ?? []));
  if (related.length > 0) {
    specs.relatedCodes = related;
  }

  return specs;
}

export function parseHardwareHar(harJsonString) {
  const har = JSON.parse(harJsonString);
  const entries = har?.log?.entries ?? [];

  const items = entries.map((entry, idx) => {
    const rawText = entry?.response?.content?.text;
    if (!rawText) {
      throw new Error(`Missing response.content.text at HAR entry ${idx}`);
    }

    const payload = JSON.parse(rawText);
    if (payload.status !== 'OK' || !payload.html) {
      throw new Error(`Invalid HAR payload status at entry ${idx}: ${payload.status}`);
    }

    const root = parseHtml(payload.html);
    const nameText = normalizeSpace(root.querySelector('.name')?.text ?? '');
    const codeMatch = nameText.match(/^([A-Z0-9]+)\s*-\s*(.+)$/);
    if (!codeMatch) {
      throw new Error(`Cannot split code and name from "${nameText}"`);
    }
    const code = codeMatch[1].trim();
    const name = codeMatch[2].trim();

    const priceText = normalizeSpace(root.querySelector('.price')?.text ?? '');
    const priceMatch = priceText.match(/^([\d\s.,]+)\s*Kč\s+bez\s+DPH\s*\/\s*(\S+)$/i);
    if (!priceMatch) {
      throw new Error(`Invalid hardware price "${priceText}" for ${code}`);
    }
    const priceExclVat = Number(priceMatch[1].replace(/\s+/g, '').replace(',', '.'));
    const unit = priceMatch[2];

    const stockText = normalizeSpace(root.querySelector('.stock')?.text ?? '');
    const stockMatch = stockText.match(/Skladem\s+([\d.,]+)\s*ks/i);
    if (!stockMatch) {
      throw new Error(`Invalid stock text "${stockText}" for ${code}`);
    }
    const stockQty = Number(stockMatch[1].replace(',', '.'));

    const addInput = root.querySelector('.addToCart input[rel]');
    const itemId = addInput ? Number(addInput.getAttribute('rel')) : idx + 1;

    const descEl = root.querySelector('.description');
    let description = '';
    if (descEl) {
      const paragraphs = descEl.querySelectorAll('p');
      if (paragraphs.length > 0) {
        description = paragraphs
          .map((p) => normalizeSpace(p.text))
          .filter(Boolean)
          .join('\n');
      } else {
        description = normalizeSpace(descEl.text);
      }
    }

    const category = classifyHardwareCategory(name);
    const specs = extractHardwareSpecs(name, description, category);

    return {
      id: itemId,
      code,
      name,
      category,
      priceExclVat,
      unit,
      stockQty,
      description,
      specs,
    };
  });

  return items;
}

function runCli() {
  const materialsHtml = readFileSync(MATERIALS_HTML_PATH, 'utf8');
  const materials = parseMaterialsHtml(materialsHtml);
  mkdirSync(dirname(MATERIALS_JSON_PATH), { recursive: true });
  writeFileSync(MATERIALS_JSON_PATH, `${JSON.stringify(materials, null, 2)}\n`, 'utf8');

  const harRaw = readFileSync(KATALOG_HAR_PATH, 'utf8');
  const hardware = parseHardwareHar(harRaw);
  mkdirSync(dirname(HARDWARE_JSON_PATH), { recursive: true });
  writeFileSync(HARDWARE_JSON_PATH, `${JSON.stringify(hardware, null, 2)}\n`, 'utf8');

  const hardwareJsonText = readFileSync(HARDWARE_JSON_PATH, 'utf8');
  if (/zakazkaId|cookie|request\.headers/i.test(hardwareJsonText)) {
    throw new Error('Sanitization check failed: sensitive key detected in hardware.json');
  }

  const matCategories = materials.reduce((acc, item) => {
    acc[item.category] = (acc[item.category] ?? 0) + 1;
    return acc;
  }, {});
  const hwCategories = hardware.reduce((acc, item) => {
    acc[item.category] = (acc[item.category] ?? 0) + 1;
    return acc;
  }, {});

  console.log(`Parsed materials: ${materials.length}`);
  console.log('Material categories:', JSON.stringify(matCategories));
  console.log('Sample materials (3):', JSON.stringify(materials.slice(0, 3), null, 2));

  console.log(`Parsed hardware: ${hardware.length}`);
  console.log('Hardware categories:', JSON.stringify(hwCategories));
  console.log('Sample hardware (3):', JSON.stringify(hardware.slice(0, 3), null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  runCli();
}
