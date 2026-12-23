export const PALETTE = {
  bg: '#0B1020',
  surface: '#131B2E',
  border: '#25324D',
  active: '#1E2B48',
  money: '#22C55E',
  ai: '#A855F7',
  compute: '#06B6D4',
  energy: '#F59E0B',
  danger: '#EF4444',
  text: '#F8FAFC',
  muted: '#94A3B8',
  garageBrickLight: '#7C3F2C',
  garageBrickDark: '#5A2C1E',
  garageFloor: '#6D6A75',
  garageLamp: '#FBBF24',
  industrialWall: '#2B364E',
  industrialFloor: '#1D273B',
  colocationWall: '#1E3A5F',
  colocationFloor: '#1A2740',
  hyperscaleWall: '#E8EEF6',
  hyperscaleFloor: '#D6E4F0',
  pipeHot: '#DC2626',
  pipeCold: '#0EA5E9',
  powerTray: '#EAB308',
} as const;

export const SHADES = {
  outline: '#090D16',
  outlineSoft: '#161F33',
  // Garage warm tones
  garageFloorAlt: '#64616C',
  garageFloorSeam: '#4E4B55',
  garageFloorSpec: '#7B7883',
  garageBrickMid: '#6C3525',
  garageBrickMortar: '#47281F',
  garageBrickHighlight: '#8D4935',
  garageTrim: '#3A2F2D',
  garageWoodTop: '#8C6239',
  garageWoodLight: '#A4784B',
  garageWoodDark: '#5E3F24',
  garageMetalDoor: '#525866',
  garageMetalLight: '#6F7787',
  garageMetalDark: '#363B47',
  garageRug: '#4C2E45',
  garageRugAccent: '#7C4D63',
  garageSofa: '#384661',
  garageSofaLight: '#4B5C7D',
  cardboard: '#A67C52',
  cardboardDark: '#7D5A38',
  cardboardLight: '#C29B70',
  // Industrial Nave B-1 cool tones
  indFloorAlt: '#212D44',
  indFloorSeam: '#141C2C',
  indFloorVent: '#162033',
  indFloorSpec: '#2B3A57',
  indWallLight: '#364461',
  indWallDark: '#20293D',
  indWallSeam: '#182030',
  indBeam: '#475569',
  indGlassTint: '#0E7490',
  indGlassBright: '#67E8F9',
  // Corporate Office & Lab C sleek slate tones
  corpFloorA: '#1B2436',
  corpFloorB: '#212C42',
  corpFloorVent: '#131D2E',
  corpFloorSeam: '#0F172A',
  corpFloorSpec: '#334155',
  corpWallLight: '#334155',
  corpWallDark: '#1E293B',
  corpWallSeam: '#0F172A',
  corpTrim: '#64748B',
  corpAccent: '#38BDF8',
  corpGlassTint: '#38BDF8',
  // Colocation Metro DC raised-floor slate-blue hall
  coloFloorA: '#1A2740',
  coloFloorB: '#223250',
  coloFloorVent: '#152033',
  coloFloorSeam: '#0E1728',
  coloFloorSpec: '#3B5278',
  coloWallLight: '#2A4A73',
  coloWallDark: '#1A3050',
  coloWallSeam: '#12243C',
  coloTrim: '#4C6A94',
  coloAccent: '#38BDF8',
  coloLed: '#7DD3FC',
  // Hyperscale Campus HQ cleanroom white / cyan
  hyperFloorA: '#D6E4F0',
  hyperFloorB: '#C5D6E8',
  hyperFloorVent: '#B7D4E8',
  hyperFloorSeam: '#8AA4BC',
  hyperFloorSpec: '#F8FBFF',
  hyperWallLight: '#F4F8FC',
  hyperWallDark: '#D5E2EE',
  hyperWallSeam: '#B7C9DA',
  hyperTrim: '#67E8F9',
  hyperAccent: '#06B6D4',
  hyperChill: '#22D3EE',
  // Storytelling props
  whiteboard: '#E2E8F0',
  whiteboardFrame: '#475569',
  sofaBrown: '#7C4A32',
  sofaBrownLight: '#9A6043',
  sofaBrownDark: '#522E1E',
  rugCrimson: '#6B2438',
  rugGold: '#D97706',
  // Hardware & racks
  rackBody: '#1F2937',
  rackSide: '#111827',
  rackTop: '#374151',
  rackRail: '#4B5563',
  rackVent: '#0B1120',
  rack42uBody: '#141B29',
  rack42uSide: '#0B101B',
  rack42uTop: '#263248',
  rack48uBody: '#101826',
  rack48uSide: '#080D16',
  rack48uTop: '#2C3C58',
  upsBody: '#1E2532',
  upsSide: '#121822',
  upsTop: '#2D3748',
  upsMwBody: '#1A2333',
  upsMwSide: '#0E1520',
  upsMwTop: '#334155',
  cduBody: '#CBD5E1',
  cduSide: '#64748B',
  cduTop: '#E2E8F0',
  cduHallBody: '#E2E8F0',
  cduHallSide: '#7C8DA3',
  cduHallTop: '#F8FAFC',
  cyberAlert: '#EC4899',
  upsCyan: '#22D3EE',
  metalLight: '#CBD5E1',
  metalMid: '#94A3B8',
  metalDark: '#475569',
  copper: '#B45309',
  copperLight: '#F59E0B',
  pcbDark: '#0C3B2E',
  pcbMid: '#115E49',
  pcbTrace: '#1B8A6B',
  pcbGold: '#EAB308',
  hazardYellow: '#FACC15',
  hazardBlack: '#18181B',
  // Skin & clothing for founder/tech character
  skin: '#E8B892',
  skinShadow: '#C7926A',
  hair: '#31231B',
  hoodie: '#1E40AF',
  hoodieLight: '#3B82F6',
  pants: '#1E293B',
} as const;

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const a = Number.parseInt(hexA.replace('#', ''), 16);
  const b = Number.parseInt(hexB.replace('#', ''), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * clamped);
  const g = Math.round(ag + (bg - ag) * clamped);
  const bl = Math.round(ab + (bb - ab) * clamped);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}
