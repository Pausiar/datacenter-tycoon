import { getRotatedFootprint } from './isoMath';
import type { EmployeeInstance, EmployeeRole, FacilityInstance, GridItem } from '@/sim/types';
import { HALF_TILE_H, HALF_TILE_W, snapPixel, type CameraState } from './isoMath';
import { PALETTE, SHADES, hexToRgba } from './palette';
import type { CachedSprite } from './sprites';

export type CharacterRole = 'founder' | 'technician' | EmployeeRole;
export type CharacterPose = 'idle' | 'working_desk' | 'walking' | 'inspecting';

export const ALL_EMPLOYEE_CHARACTER_ROLES: readonly EmployeeRole[] = [
  'hardware_eng',
  'ai_eng',
  'researcher',
  'data_scientist',
  'maintenance_tech',
  'sales',
] as const;

export const MAX_VISIBLE_STAFF_BY_THEME: Record<
  'garage' | 'industrial' | 'corporate' | 'colocation' | 'hyperscale',
  number
> = {
  garage: 4,
  industrial: 7,
  corporate: 8,
  colocation: 10,
  hyperscale: 12,
};

export interface CharacterRenderState {
  id: string;
  role: CharacterRole;
  posX: number;
  posY: number;
  pose: CharacterPose;
  /** True when mirroring sprite leftwards on screen */
  flipX: boolean;
  /** True when facing away/up-right toward back-wall monitors or desks */
  backFacing: boolean;
  /** Discrete animation frame index */
  frame: number;
  /** Whether an alert badge / wrench should appear when inspecting */
  hasAlert: boolean;
}

/**
 * World-pixel heights (at zoom = 1) anchored to existing furniture dimensions:
 * - founder_desk desktop = 28px (chair back = 31px, monitors top = 48px)
 * - workbench_rack top = 32px
 * - rack_12u = 44px
 * - rack_24u body = 68px (chimney = 73px)
 * - electrical_panel top = 66px
 *
 * A 45px standing founder is 1.61x the desk height, 1.02x a 12U rack,
 * 0.66x a 24U rack body, and 0.68x the electrical panel top.
 */
export const CHARACTER_METRICS = {
  spriteWidth: 32,
  spriteHeight: 52,
  anchorX: 16,
  anchorY: 47,
  founderHeightPx: 45,
  technicianHeightPx: 46,
  shadowRadiusX: 11,
  shadowRadiusY: 5.5,
} as const;

interface RolePalette {
  hair: string;
  hairLight: string;
  skin: string;
  skinShadow: string;
  skinLight: string;
  topMain: string;
  topLight: string;
  topDark: string;
  vestMain?: string;
  vestLight?: string;
  vestDark?: string;
  vestStripe?: string;
  innerShirt?: string;
  accent?: string;
  pantsMain: string;
  pantsLight: string;
  pantsDark: string;
  shoeMain: string;
  shoeSole: string;
  shoeAccent: string;
  belt: string;
  buckle: string;
  hardHat?: string;
  hardHatLight?: string;
  hardHatDark?: string;
  headset?: string;
  glassesFrame?: string;
  glassesLens?: string;
  propKind:
    | 'tablet'
    | 'screwdriver'
    | 'laptop'
    | 'clipboard'
    | 'chart_tablet'
    | 'phone';
}

const MAINTENANCE_TECH_PALETTE: RolePalette = {
  hair: '#241A15',
  hairLight: '#3E2D24',
  skin: '#DFA983',
  skinShadow: '#BC835E',
  skinLight: '#EDBE9B',
  topMain: '#334155',
  topLight: '#475569',
  topDark: '#1E293B',
  vestMain: '#F59E0B',
  vestLight: '#FACC15',
  vestDark: '#B45309',
  vestStripe: '#E2E8F0',
  pantsMain: '#273244',
  pantsLight: '#3E4C63',
  pantsDark: '#151D2B',
  shoeMain: '#3B281E',
  shoeSole: '#1C1917',
  shoeAccent: '#78350F',
  belt: '#18181B',
  buckle: '#FACC15',
  hardHat: '#FACC15',
  hardHatLight: '#FEF08A',
  hardHatDark: '#CA8A04',
  propKind: 'tablet',
};

const ROLE_PALETTES: Record<CharacterRole, RolePalette> = {
  founder: {
    hair: SHADES.hair,
    hairLight: '#4A372B',
    skin: SHADES.skin,
    skinShadow: SHADES.skinShadow,
    skinLight: '#F3CFAF',
    topMain: SHADES.hoodie,
    topLight: SHADES.hoodieLight,
    topDark: '#172554',
    accent: PALETTE.compute,
    pantsMain: SHADES.pants,
    pantsLight: '#334155',
    pantsDark: '#0F172A',
    shoeMain: '#1E293B',
    shoeSole: '#CBD5E1',
    shoeAccent: PALETTE.compute,
    belt: '#0F172A',
    buckle: '#94A3B8',
    headset: '#334155',
    glassesFrame: '#0F172A',
    glassesLens: '#67E8F9',
    propKind: 'tablet',
  },
  technician: MAINTENANCE_TECH_PALETTE,
  maintenance_tech: MAINTENANCE_TECH_PALETTE,
  hardware_eng: {
    hair: '#3B261C',
    hairLight: '#5C3C2D',
    skin: '#E6B38D',
    skinShadow: '#C28B65',
    skinLight: '#F2C9AA',
    topMain: '#475569',
    topLight: '#64748B',
    topDark: '#312E81',
    vestMain: '#4338CA',
    vestLight: '#6366F1',
    vestDark: '#312E81',
    accent: '#F59E0B',
    pantsMain: '#1E293B',
    pantsLight: '#334155',
    pantsDark: '#0F172A',
    shoeMain: '#36261E',
    shoeSole: '#1E293B',
    shoeAccent: '#D97706',
    belt: '#18181B',
    buckle: '#CBD5E1',
    propKind: 'screwdriver',
  },
  ai_eng: {
    hair: '#1E1B4B',
    hairLight: '#3730A3',
    skin: '#ECC19E',
    skinShadow: '#C89872',
    skinLight: '#F7D6BA',
    topMain: '#0F766E',
    topLight: '#14B8A6',
    topDark: '#134E4A',
    accent: '#A855F7',
    pantsMain: '#1F2937',
    pantsLight: '#374151',
    pantsDark: '#111827',
    shoeMain: '#0F172A',
    shoeSole: '#E2E8F0',
    shoeAccent: '#22D3EE',
    belt: '#0F172A',
    buckle: '#22D3EE',
    glassesFrame: '#083344',
    glassesLens: '#22D3EE',
    propKind: 'laptop',
  },
  researcher: {
    hair: '#292524',
    hairLight: '#57534E',
    skin: '#F0C7A8',
    skinShadow: '#CC9C79',
    skinLight: '#FBE0CB',
    topMain: '#E2E8F0',
    topLight: '#F8FAFC',
    topDark: '#94A3B8',
    innerShirt: '#FEF3C7',
    accent: '#A855F7',
    pantsMain: '#334155',
    pantsLight: '#475569',
    pantsDark: '#1E293B',
    shoeMain: '#1E1B4B',
    shoeSole: '#94A3B8',
    shoeAccent: '#A855F7',
    belt: '#475569',
    buckle: '#CBD5E1',
    glassesFrame: '#1E293B',
    glassesLens: '#CBD5E1',
    propKind: 'clipboard',
  },
  data_scientist: {
    hair: '#3F2718',
    hairLight: '#6B4229',
    skin: '#D9A179',
    skinShadow: '#B57B54',
    skinLight: '#E8B892',
    topMain: '#047857',
    topLight: '#10B981',
    topDark: '#064E3B',
    innerShirt: '#F8FAFC',
    accent: '#3B82F6',
    pantsMain: '#1E293B',
    pantsLight: '#334155',
    pantsDark: '#0F172A',
    shoeMain: '#292524',
    shoeSole: '#CBD5E1',
    shoeAccent: '#10B981',
    belt: '#1C1917',
    buckle: '#94A3B8',
    glassesFrame: '#0F172A',
    glassesLens: '#93C5FD',
    propKind: 'chart_tablet',
  },
  sales: {
    hair: '#1C1917',
    hairLight: '#44403C',
    skin: '#E6B896',
    skinShadow: '#C28F6C',
    skinLight: '#F2CFB5',
    topMain: '#27272A',
    topLight: '#3F3F46',
    topDark: '#18181B',
    innerShirt: '#F8FAFC',
    accent: '#EF4444',
    pantsMain: '#18181B',
    pantsLight: '#27272A',
    pantsDark: '#09090B',
    shoeMain: '#09090B',
    shoeSole: '#27272A',
    shoeAccent: '#71717A',
    belt: '#09090B',
    buckle: '#FACC15',
    propKind: 'phone',
  },
};

export function getCharacterRolePalette(role: CharacterRole): Readonly<RolePalette> {
  return ROLE_PALETTES[role];
}

/**
 * Tiny integer pixel buffer with automatic 1px outer silhouette outlining.
 * Guarantees crisp hi-bit pixel art with zero anti-aliasing artifacts.
 */
class PixelGrid {
  readonly width: number;
  readonly height: number;
  private readonly pixels: Array<string | null>;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Array<string | null>(width * height).fill(null);
  }

  get(x: number, y: number): string | null {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return null;
    return this.pixels[iy * this.width + ix];
  }

  px(x: number, y: number, color: string | null): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    this.pixels[iy * this.width + ix] = color;
  }

  rect(x: number, y: number, w: number, h: number, color: string | null): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w);
    const y1 = y0 + Math.round(h);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.px(px, py, color);
      }
    }
  }

  applyOutline(outlineColor: string): void {
    const toOutline: Array<[number, number]> = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.get(x, y) !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          toOutline.push([x, y]);
        }
      }
    }
    for (const [x, y] of toOutline) {
      this.px(x, y, outlineColor);
    }
  }

  rasterize(flipX: boolean): CachedSprite {
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const color = this.get(x, y);
        if (!color) continue;
        ctx.fillStyle = color;
        const drawX = flipX ? this.width - 1 - x : x;
        ctx.fillRect(drawX, y, 1, 1);
      }
    }

    return {
      canvas,
      width: this.width,
      height: this.height,
      anchorX: CHARACTER_METRICS.anchorX,
      anchorY: CHARACTER_METRICS.anchorY,
    };
  }
}

function drawLegs(
  g: PixelGrid,
  p: RolePalette,
  leftOffsetY: number,
  rightOffsetY: number,
  leftStrideX: number,
  rightStrideX: number,
  backFacing: boolean,
): void {
  const hipY = 30;

  // Back leg first (thigh anchored at hip; calf & shoe stride forward/back)
  const bHipX = 11;
  const bFootX = bHipX + leftStrideX;
  const bLen = 14 + leftOffsetY;
  const bThighLen = Math.floor(bLen / 2);
  const bCalfLen = bLen - bThighLen;
  g.rect(bHipX, hipY, 4, bThighLen, p.pantsDark);
  g.rect(bHipX, hipY, 1, bThighLen, p.pantsMain);
  g.rect(bFootX, hipY + bThighLen, 4, bCalfLen, p.pantsDark);
  g.rect(bFootX, hipY + bThighLen, 1, Math.max(1, bCalfLen - 1), p.pantsMain);
  g.rect(bFootX + 1, hipY + bThighLen, 2, 1, SHADES.outlineSoft);
  // Back shoe / boot
  const bShoeY = hipY + bLen;
  g.rect(bFootX, bShoeY, 4, 2, p.shoeMain);
  g.px(bFootX + 4, bShoeY + 1, p.shoeMain);
  g.px(bFootX + 3, bShoeY + 1, p.shoeAccent);
  g.rect(bFootX, bShoeY + 2, 5, 1, p.shoeSole);

  // Front leg (lit side)
  const fHipX = 16;
  const fFootX = fHipX + rightStrideX;
  const fLen = 14 + rightOffsetY;
  const fThighLen = Math.floor(fLen / 2);
  const fCalfLen = fLen - fThighLen;
  g.rect(fHipX, hipY, 4, fThighLen, p.pantsMain);
  g.rect(fHipX, hipY, 2, fThighLen, p.pantsLight);
  g.rect(fHipX + 3, hipY, 1, fThighLen, p.pantsDark);
  g.rect(fFootX, hipY + fThighLen, 4, fCalfLen, p.pantsMain);
  g.rect(fFootX, hipY + fThighLen, 2, Math.max(1, fCalfLen - 1), p.pantsLight);
  g.rect(fFootX + 3, hipY + fThighLen, 1, Math.max(1, fCalfLen - 1), p.pantsDark);
  g.rect(fFootX, hipY + fThighLen, 2, 1, '#475569');
  // Front shoe / boot
  const fShoeY = hipY + fLen;
  g.rect(fFootX, fShoeY, 4, 2, p.shoeMain);
  g.px(fFootX + 4, fShoeY + 1, p.shoeMain);
  g.px(fFootX + 3, fShoeY + 1, p.shoeAccent);
  g.rect(fFootX, fShoeY + 2, 5, 1, p.shoeSole);

  // Solid pelvis & clean vertical inner leg separation
  g.rect(11, hipY - 1, 9, 3, p.pantsMain);
  g.rect(11, hipY - 1, 4, 2, p.pantsDark);
  if (leftStrideX === 0 && rightStrideX === 0) {
    g.rect(15, hipY + 1, 1, 13, SHADES.outlineSoft);
  } else {
    g.rect(15, hipY + 1, 1, Math.min(bThighLen, fThighLen), SHADES.outlineSoft);
  }
  void backFacing;
}

function drawTorso(
  g: PixelGrid,
  p: RolePalette,
  role: CharacterRole,
  topY: number,
  backFacing: boolean,
): void {
  const isTech = role === 'technician' || role === 'maintenance_tech';

  // Belt / waist hem
  g.rect(11, topY + 12, 10, 2, p.belt);
  if (!backFacing) {
    g.rect(16, topY + 12, 2, 1, p.buckle);
    if (isTech || role === 'hardware_eng') {
      // Utility tool pouch on belt
      g.rect(11, topY + 11, 2, 3, role === 'hardware_eng' ? '#78350F' : '#475569');
      g.px(12, topY + 12, role === 'hardware_eng' ? '#F59E0B' : '#94A3B8');
    }
  }

  // Main upper body (tapered rounded shoulders)
  g.rect(11, topY, 10, 12, p.topMain);
  g.rect(12, topY - 1, 8, 1, p.topMain);
  // Left-side shadow & right-side highlight (consistent with room lighting)
  g.rect(11, topY, 3, 12, p.topDark);
  g.rect(17, topY, 4, 11, p.topLight);
  g.rect(13, topY + 10, 8, 2, p.topDark);

  if (role === 'founder' || role === 'ai_eng') {
    if (backFacing) {
      // Folded hoodie hood draped cleanly on upper back
      g.rect(12, topY - 1, 8, 4, p.topDark);
      g.rect(13, topY, 6, 2, p.topMain);
      g.rect(14, topY, 4, 1, p.topLight);
      // Soft shoulder seam & back fabric fold
      g.rect(13, topY + 5, 1, 4, p.topLight);
      g.rect(16, topY + 6, 1, 3, p.topDark);
      g.rect(18, topY + 4, 2, 4, p.topLight);
    } else {
      // Hoodie collar + drawstrings
      g.rect(13, topY - 1, 6, 2, p.topDark);
      g.px(14, topY + 1, '#E2E8F0');
      g.px(14, topY + 2, '#CBD5E1');
      g.px(14, topY + 3, '#CBD5E1');
      g.px(17, topY + 1, '#E2E8F0');
      g.px(17, topY + 2, '#CBD5E1');
      // Kangaroo pocket seam
      g.rect(13, topY + 7, 6, 3, p.topDark);
      g.rect(14, topY + 8, 4, 2, p.topMain);
      // Subtle startup / AI hoodie emblem
      g.rect(17, topY + 4, 2, 2, p.accent ?? PALETTE.compute);
      g.px(18, topY + 4, role === 'ai_eng' ? '#E9D5FF' : '#67E8F9');
    }
    return;
  }

  if (role === 'hardware_eng') {
    // Work shirt with subtle tool apron/harness accent
    if (!backFacing) {
      g.rect(15, topY + 1, 2, 2, p.topDark);
      g.rect(15, topY + 3, 1, 9, p.topDark);
      // Indigo/slate chest tool pocket + screwdriver clip
      g.rect(16, topY + 4, 3, 3, p.vestMain ?? '#4338CA');
      g.px(17, topY + 3, '#EF4444');
      g.px(18, topY + 3, '#CBD5E1');
      g.rect(12, topY + 5, 2, 2, p.accent ?? '#F59E0B');
    } else {
      g.rect(12, topY + 4, 8, 1, p.topDark);
      g.rect(13, topY + 7, 2, 3, p.vestMain ?? '#4338CA');
    }
    return;
  }

  if (role === 'researcher') {
    // Crisp open lab coat over warm cream sweater
    if (!backFacing) {
      g.rect(14, topY, 4, 11, p.innerShirt ?? '#FEF3C7');
      g.rect(13, topY + 1, 1, 10, '#CBD5E1');
      g.rect(18, topY + 1, 1, 10, '#CBD5E1');
      // Lab coat lapel accents + breast pocket pen
      g.px(13, topY + 1, p.topDark);
      g.px(18, topY + 1, p.topDark);
      g.rect(18, topY + 4, 2, 2, '#CBD5E1');
      g.px(19, topY + 3, p.accent ?? PALETTE.ai);
      // Extended coat tails below waist
      g.rect(11, topY + 12, 3, 3, p.topMain);
      g.rect(18, topY + 12, 3, 3, p.topLight);
    } else {
      g.rect(15, topY + 7, 1, 7, p.topDark);
      g.rect(11, topY + 12, 10, 3, p.topMain);
    }
    return;
  }

  if (role === 'data_scientist') {
    // Emerald cardigan/shirt over crisp white collar
    if (!backFacing) {
      g.rect(14, topY - 1, 4, 2, p.innerShirt ?? '#F8FAFC');
      g.rect(15, topY + 1, 2, 2, p.innerShirt ?? '#F8FAFC');
      // Subtle buttons & data badge
      g.px(15, topY + 4, '#CBD5E1');
      g.px(15, topY + 7, '#CBD5E1');
      g.px(15, topY + 10, '#CBD5E1');
      g.rect(17, topY + 4, 2, 2, p.accent ?? '#3B82F6');
    } else {
      g.rect(12, topY + 3, 8, 1, p.topDark);
    }
    return;
  }

  if (role === 'sales') {
    // Charcoal blazer + crisp white shirt + silk tie + lanyard badge
    if (!backFacing) {
      g.rect(14, topY, 4, 9, p.innerShirt ?? '#F8FAFC');
      // Red/crimson power tie down center
      g.rect(15, topY + 1, 2, 2, p.accent ?? '#EF4444');
      g.rect(15, topY + 3, 1, 6, p.accent ?? '#EF4444');
      // Blazer lapels
      g.rect(13, topY + 1, 1, 5, p.topDark);
      g.rect(18, topY + 1, 1, 5, p.topLight);
      // Gold badge clip
      g.px(18, topY + 5, '#FACC15');
    } else {
      g.rect(15, topY + 8, 1, 4, '#09090B');
    }
    return;
  }

  // High-vis safety vest over dark slate work shirt (maintenance_tech / technician)
  const vm = p.vestMain ?? '#F59E0B';
  const vl = p.vestLight ?? '#FACC15';
  const vd = p.vestDark ?? '#B45309';
  const vs = p.vestStripe ?? '#E2E8F0';
  g.rect(11, topY + 1, 10, 10, vm);
  g.rect(11, topY + 1, 3, 10, vd);
  g.rect(17, topY + 1, 4, 9, vl);
  // Horizontal & vertical reflective silver stripes
  g.rect(11, topY + 8, 10, 1, vs);
  g.rect(11, topY + 5, 10, 1, vs);
  g.rect(13, topY + 1, 1, 8, vs);
  g.rect(18, topY + 1, 1, 8, vs);
  if (!backFacing) {
    // Shirt collar V-neck & zipper line
    g.rect(15, topY + 1, 2, 3, p.topDark);
    g.rect(15, topY + 4, 1, 7, p.topDark);
    // Radio badge clip
    g.rect(12, topY + 3, 2, 2, PALETTE.money);
  }
}

function drawArm(
  g: PixelGrid,
  p: RolePalette,
  shoulderX: number,
  shoulderY: number,
  swingX: number,
  swingY: number,
  isBackArm: boolean,
  raised: boolean,
  tuckedForward = false,
): void {
  const sleeveColor = isBackArm ? p.topDark : p.topMain;
  const sleeveLit = isBackArm ? p.topMain : p.topLight;
  const handColor = isBackArm ? p.skinShadow : p.skin;

  if (raised) {
    if (tuckedForward) {
      // Compact forward-angled arm when typing at desk monitors (no protruding paddle)
      g.rect(shoulderX + (isBackArm ? 1 : 0), shoulderY + 1, 2, 5, sleeveColor);
      g.px(shoulderX + (isBackArm ? 1 : 1), shoulderY + 1, sleeveLit);
      g.rect(shoulderX + (isBackArm ? 0 : 1), shoulderY + 5, 2, 2, handColor);
      return;
    }
    // Bent forward forearm holding diagnostic tablet
    g.rect(shoulderX, shoulderY + 1, 3, 4, sleeveColor);
    g.px(shoulderX + 2, shoulderY + 1, sleeveLit);
    g.rect(shoulderX + 1, shoulderY + 4, 3, 3, sleeveColor);
    g.px(shoulderX + 2, shoulderY + 4, sleeveLit);
    g.rect(shoulderX + 3, shoulderY + 4, 2, 2, handColor);
    return;
  }

  // Hanging / swinging arm with natural rounded shoulder cap
  const hx = shoulderX + swingX;
  const hy = shoulderY + 9 + swingY;
  g.rect(shoulderX + (isBackArm ? 1 : 0), shoulderY, 2, 1, sleeveColor);
  g.rect(shoulderX, shoulderY + 1, 3, 4, sleeveColor);
  g.px(shoulderX + (isBackArm ? 0 : 2), shoulderY + 1, sleeveLit);
  g.rect(Math.round((shoulderX + hx) / 2), shoulderY + 4, 3, 5, sleeveColor);
  g.px(Math.round((shoulderX + hx) / 2) + (isBackArm ? 0 : 2), shoulderY + 5, sleeveLit);
  g.rect(hx, hy - 1, 3, 3, handColor);
  if (!isBackArm) {
    g.px(hx + 2, hy, p.skinLight);
  }
}

function drawHead(
  g: PixelGrid,
  p: RolePalette,
  role: CharacterRole,
  headTopY: number,
  backFacing: boolean,
  lookingDown: boolean,
): void {
  const isTech = role === 'technician' || role === 'maintenance_tech';

  // Neck
  g.rect(14, headTopY + 9, 4, 2, p.skinShadow);

  // Face / skull oval (9px wide, 8px tall interior)
  g.rect(12, headTopY + 1, 9, 7, p.skin);
  g.rect(13, headTopY, 7, 1, p.skin);
  g.rect(13, headTopY + 8, 7, 1, p.skinShadow);
  // 3/4 shading: left cheek shadow, right cheek & brow highlight
  g.rect(12, headTopY + 2, 2, 6, p.skinShadow);
  g.rect(18, headTopY + 2, 2, 3, p.skinLight);

  if (backFacing) {
    // Full back of head hair / helmet
    if (isTech) {
      const hh = p.hardHat ?? '#FACC15';
      const hhl = p.hardHatLight ?? '#FEF08A';
      const hhd = p.hardHatDark ?? '#CA8A04';
      g.rect(12, headTopY + 5, 8, 3, p.hair);
      g.rect(13, headTopY + 8, 6, 1, p.skinShadow);
      // Hard hat back dome & brim
      g.rect(11, headTopY - 2, 10, 6, hh);
      g.rect(12, headTopY - 3, 8, 1, hh);
      g.rect(13, headTopY - 2, 5, 2, hhl);
      g.rect(10, headTopY + 3, 12, 2, hhd);
      g.rect(11, headTopY + 3, 9, 1, hh);
    } else {
      g.rect(11, headTopY - 1, 10, 8, p.hair);
      g.rect(12, headTopY - 2, 8, 1, p.hair);
      g.rect(13, headTopY - 1, 5, 2, p.hairLight);
      // Exposed nape skin
      g.rect(13, headTopY + 7, 6, 2, p.skinShadow);
      if (role === 'founder') {
        // Headset band & ear cups for founder working at monitors
        g.rect(11, headTopY + 2, 2, 4, p.headset ?? '#334155');
        g.rect(20, headTopY + 2, 2, 4, p.headset ?? '#334155');
        g.rect(13, headTopY - 2, 6, 1, '#475569');
        g.px(21, headTopY + 4, PALETTE.compute);
      } else if (role === 'researcher') {
        // Neat hair bun clip at back
        g.rect(14, headTopY + 4, 4, 3, p.hairLight);
      }
    }
    return;
  }

  // Front-3/4 face details (facing slightly right by default)
  // Left ear
  g.rect(11, headTopY + 4, 1, 2, p.skinShadow);

  const eyeY = lookingDown ? headTopY + 5 : headTopY + 4;
  if (isTech) {
    // Technician hair under helmet
    g.rect(11, headTopY + 2, 2, 3, p.hair);
    // Industrial yellow hard hat with center ridge & forward brim
    const hh = p.hardHat ?? '#FACC15';
    const hhl = p.hardHatLight ?? '#FEF08A';
    const hhd = p.hardHatDark ?? '#CA8A04';
    g.rect(11, headTopY - 2, 10, 4, hh);
    g.rect(12, headTopY - 3, 8, 1, hh);
    g.rect(15, headTopY - 3, 2, 3, hhl);
    g.rect(13, headTopY - 2, 4, 2, hhl);
    g.rect(11, headTopY + 1, 10, 1, hhd);
    // Projecting front visor brim
    g.rect(11, headTopY + 2, 12, 1, hh);
    g.rect(18, headTopY + 2, 5, 1, hhl);
    g.rect(11, headTopY + 3, 11, 1, hhd);

    // Clear dark pixel eyes + tiny brow hint
    g.px(15, eyeY - 1, p.hair);
    g.px(19, eyeY - 1, p.hair);
    g.rect(15, eyeY, 1, 2, '#0F172A');
    g.rect(19, eyeY, 1, 2, '#0F172A');
    g.px(15, eyeY, '#334155');
    g.px(19, eyeY, '#334155');
    g.px(17, headTopY + 7, '#9A6549');
    return;
  }

  // Styled hair crown + slight quiff swept right
  g.rect(11, headTopY - 1, 10, 3, p.hair);
  g.rect(12, headTopY - 2, 8, 1, p.hair);
  g.rect(13, headTopY - 2, 5, 1, p.hairLight);
  g.rect(16, headTopY - 1, 5, 1, p.hairLight);
  // Sideburn & swept bangs
  g.rect(11, headTopY + 1, 2, 4, p.hair);
  g.px(13, headTopY + 2, p.hair);
  g.px(19, headTopY + 2, p.hair);

  if (role === 'founder') {
    // Subtle headset ear cup resting on left temple
    g.rect(10, headTopY + 3, 2, 3, p.headset ?? '#334155');
    g.px(11, headTopY + 4, PALETTE.compute);
  } else if (role === 'sales') {
    // Sleek earpiece on left ear
    g.px(11, headTopY + 5, '#CBD5E1');
  } else if (role === 'researcher') {
    // Soft bob side hair hint
    g.rect(11, headTopY + 3, 2, 4, p.hair);
  }

  if (p.glassesFrame && p.glassesLens) {
    // Crisp role-specific glasses (cyan glint for founder/ai_eng, dark academic for researcher, etc.)
    g.rect(14, eyeY, 3, 2, p.glassesFrame);
    g.px(17, eyeY, p.glassesFrame);
    g.rect(18, eyeY, 3, 2, p.glassesFrame);
    g.px(15, eyeY, p.glassesLens);
    g.px(19, eyeY, p.glassesLens);
    if (role === 'founder' || role === 'ai_eng') {
      g.px(15, eyeY + 1, '#0EA5E9');
      g.px(19, eyeY + 1, '#0EA5E9');
    }
  } else {
    // Clean expressive dark eyes for hardware_eng & sales
    g.px(15, eyeY - 1, p.hair);
    g.px(19, eyeY - 1, p.hair);
    g.rect(15, eyeY, 1, 2, '#0F172A');
    g.rect(19, eyeY, 1, 2, '#0F172A');
    g.px(15, eyeY, '#334155');
    g.px(19, eyeY, '#334155');
  }

  // Subtle warm smile / mouth hint
  g.px(17, headTopY + 7, '#A66F52');
  g.px(18, headTopY + 7, '#B57B5D');
}

function drawRoleProp(g: PixelGrid, propKind: RolePalette['propKind'], x: number, y: number, alert: boolean): void {
  switch (propKind) {
    case 'screwdriver':
      // Red insulated handle + crisp silver shaft pointing slightly up-right
      g.rect(x + 1, y + 2, 2, 3, '#DC2626');
      g.px(x + 2, y + 2, '#FCA5A5');
      g.rect(x + 3, y, 1, 3, '#CBD5E1');
      g.px(x + 4, y - 1, '#E2E8F0');
      break;
    case 'laptop':
      // Glowing cyan open mini-laptop
      g.rect(x, y + 3, 7, 2, '#334155');
      g.rect(x + 1, y - 1, 6, 4, '#0F172A');
      g.rect(x + 2, y, 4, 2, '#22D3EE');
      g.px(x + 3, y, '#CFFAFE');
      break;
    case 'clipboard':
      // Light notebook / clipboard with silver clip & scribbled lines
      g.rect(x, y, 6, 6, '#92400E');
      g.rect(x + 1, y + 1, 4, 4, '#F8FAFC');
      g.rect(x + 2, y, 2, 1, '#CBD5E1');
      g.rect(x + 2, y + 2, 2, 1, '#6366F1');
      g.px(x + 2, y + 4, '#94A3B8');
      break;
    case 'chart_tablet':
      // Dark tablet displaying green/blue/purple chart bars
      g.rect(x, y, 6, 5, '#1E293B');
      g.rect(x + 1, y + 1, 4, 3, '#0F172A');
      g.px(x + 1, y + 3, '#10B981');
      g.rect(x + 2, y + 2, 1, 2, '#3B82F6');
      g.rect(x + 4, y + 1, 1, 3, '#A855F7');
      break;
    case 'phone':
      // Sleek smartphone/portfolio screen
      g.rect(x + 1, y, 4, 5, '#09090B');
      g.rect(x + 2, y + 1, 2, 3, '#22C55E');
      g.px(x + 2, y + 1, '#BBF7D0');
      break;
    case 'tablet':
    default:
      // Classic diagnostic tablet
      g.rect(x, y, 6, 5, '#1E293B');
      g.rect(x + 1, y + 1, 4, 3, alert ? '#78350F' : '#083344');
      g.rect(x + 1, y + 1, 3, 1, alert ? PALETTE.energy : PALETTE.compute);
      g.px(x + 2, y + 3, alert ? PALETTE.danger : PALETTE.money);
      g.px(x + 4, y + 2, alert ? PALETTE.energy : '#67E8F9');
      break;
  }
}

function buildCharacterSprite(
  role: CharacterRole,
  pose: CharacterPose,
  flipX: boolean,
  backFacing: boolean,
  frame: number,
): CachedSprite {
  const g = new PixelGrid(CHARACTER_METRICS.spriteWidth, CHARACTER_METRICS.spriteHeight);
  const p = ROLE_PALETTES[role];

  const breathe = pose === 'idle' && frame % 2 === 1 ? -1 : 0;
  const workBob = pose === 'working_desk' && frame % 2 === 1 ? -1 : 0;

  let leftLegY = 0;
  let rightLegY = 0;
  let leftLegX = 0;
  let rightLegX = 0;
  let bodyBob = breathe + workBob;
  let leftArmSwingX = 0;
  let leftArmSwingY = 0;
  let rightArmSwingX = 0;
  let rightArmSwingY = 0;
  let leftArmRaised = false;
  let rightArmRaised = false;
  let holdingTablet = false;
  let lookingDown = false;

  if (pose === 'walking') {
    // 4-frame crisp walk cycle: contact L -> passing -> contact R -> passing
    const f = ((frame % 4) + 4) % 4;
    if (f === 0) {
      leftLegX = -1;
      leftLegY = 0;
      rightLegX = 1;
      rightLegY = -1;
      bodyBob = 0;
      leftArmSwingX = 1;
      leftArmSwingY = -1;
      rightArmSwingX = -1;
      rightArmSwingY = 0;
    } else if (f === 1) {
      leftLegX = 0;
      leftLegY = -1;
      rightLegX = 0;
      rightLegY = 0;
      bodyBob = -1;
      leftArmSwingX = 0;
      rightArmSwingX = 0;
    } else if (f === 2) {
      leftLegX = 1;
      leftLegY = -1;
      rightLegX = -1;
      rightLegY = 0;
      bodyBob = 0;
      leftArmSwingX = -1;
      rightArmSwingX = 1;
      rightArmSwingY = -1;
    } else {
      leftLegX = 0;
      leftLegY = 0;
      rightLegX = 0;
      rightLegY = -1;
      bodyBob = -1;
      leftArmSwingX = 0;
      rightArmSwingX = 0;
    }
  } else if (pose === 'working_desk') {
    rightArmRaised = true;
    leftArmRaised = frame % 2 === 1;
    lookingDown = true;
  } else if (pose === 'inspecting') {
    rightArmRaised = true;
    holdingTablet = true;
    lookingDown = frame % 2 === 1;
  }

  const torsoTop = 17 + bodyBob;
  const headTop = 6 + bodyBob;

  // Draw order: back arm -> legs -> torso -> front arm -> head -> prop -> outline
  const tuckedTyping = pose === 'working_desk';
  if (backFacing) {
    drawLegs(g, p, leftLegY, rightLegY, leftLegX, rightLegX, true);
    drawArm(g, p, 9, torsoTop + 1, leftArmSwingX, leftArmSwingY, true, leftArmRaised, tuckedTyping);
    drawTorso(g, p, role, torsoTop, true);
    drawArm(g, p, 20, torsoTop + 1, rightArmSwingX, rightArmSwingY, false, rightArmRaised, tuckedTyping);
    drawHead(g, p, role, headTop, true, lookingDown);
  } else {
    drawArm(g, p, 9, torsoTop + 1, leftArmSwingX, leftArmSwingY, true, leftArmRaised, tuckedTyping);
    drawLegs(g, p, leftLegY, rightLegY, leftLegX, rightLegX, false);
    drawTorso(g, p, role, torsoTop, false);
    drawArm(g, p, 20, torsoTop + 1, rightArmSwingX, rightArmSwingY, false, rightArmRaised, tuckedTyping);
    drawHead(g, p, role, headTop, false, lookingDown);
    if (holdingTablet) {
      drawRoleProp(g, p.propKind, 22, torsoTop + 4 + (frame % 2 === 1 ? -1 : 0), false);
    }
  }

  g.applyOutline(SHADES.outline);
  return g.rasterize(flipX);
}

const spriteCache = new Map<string, CachedSprite>();

export function getCharacterSprite(
  role: CharacterRole,
  pose: CharacterPose,
  flipX: boolean,
  backFacing: boolean,
  frame: number,
): CachedSprite | null {
  if (typeof document === 'undefined') return null;
  const normFrame = pose === 'walking' ? ((frame % 4) + 4) % 4 : ((frame % 2) + 2) % 2;
  const key = `${role}:${pose}:${flipX ? 'L' : 'R'}:${backFacing ? 'B' : 'F'}:${normFrame}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;

  const sprite = buildCharacterSprite(role, pose, flipX, backFacing, normFrame);
  spriteCache.set(key, sprite);
  return sprite;
}

export function clearCharacterSpriteCache(): void {
  spriteCache.clear();
}

function getItemFrontSpot(item: GridItem): { x: number; y: number } {
  const fp = getRotatedFootprint(item.width, item.height, item.rotation);
  if (item.objectType === 'founder_desk') {
    // Stand comfortably on the woven rug right beside the desk chair so monitors stay readable
    return {
      x: item.gridX + (fp.w >= 2 ? 0.92 : fp.w * 0.5),
      y: item.gridY + fp.h + 0.36,
    };
  }
  if (item.objectType === 'office_glass') {
    // Stand outside the glass door
    return {
      x: item.gridX + 0.85,
      y: item.gridY + fp.h + 0.45,
    };
  }
  return {
    x: item.gridX + Math.min(fp.w - 0.1, fp.w * 0.5),
    y: item.gridY + fp.h + 0.42,
  };
}

function computePatrolState(
  id: string,
  role: CharacterRole,
  spotA: { x: number; y: number },
  spotB: { x: number; y: number },
  poseAtA: CharacterPose,
  poseAtB: CharacterPose,
  hasAlert: boolean,
  timeMs: number,
  phaseOffsetSec: number,
  cycleSecTotal: number,
): CharacterRenderState {
  const cycleSec = ((timeMs / 1000) + phaseOffsetSec) % cycleSecTotal;
  const dwellA = cycleSecTotal * 0.34;
  const walkAB = cycleSecTotal * 0.18;
  const dwellB = cycleSecTotal * 0.30;

  let posX = spotA.x;
  let posY = spotA.y;
  let pose: CharacterPose = poseAtA;
  let flipX = false;
  let backFacing = poseAtA === 'working_desk';
  let frame = Math.floor(timeMs / 480) % 2;

  if (cycleSec < dwellA) {
    posX = spotA.x;
    posY = spotA.y;
    pose = poseAtA;
    // Founder at desk faces back-right toward monitors; inspector faces front-3/4 right
    flipX = false;
    backFacing = poseAtA === 'working_desk';
    frame = Math.floor(timeMs / (poseAtA === 'working_desk' ? 280 : 520)) % 2;
  } else if (cycleSec < dwellA + walkAB) {
    const t = (cycleSec - dwellA) / walkAB;
    posX = spotA.x + (spotB.x - spotA.x) * t;
    posY = spotA.y + (spotB.y - spotA.y) * t;
    const screenDx = ((spotB.x - spotA.x) - (spotB.y - spotA.y)) * HALF_TILE_W;
    const screenDy = ((spotB.x - spotA.x) + (spotB.y - spotA.y)) * HALF_TILE_H;
    pose = 'walking';
    flipX = screenDx < 0;
    // Only show back-facing walk when heading predominantly straight up-screen
    backFacing = screenDy < -24 && Math.abs(screenDx) < Math.abs(screenDy);
    frame = Math.floor(timeMs / 135) % 4;
  } else if (cycleSec < dwellA + walkAB + dwellB) {
    posX = spotB.x;
    posY = spotB.y;
    pose = poseAtB;
    flipX = role === 'founder' ? false : true;
    backFacing = false;
    frame = Math.floor(timeMs / 420) % 2;
  } else {
    const t = (cycleSec - (dwellA + walkAB + dwellB)) / (cycleSecTotal - dwellA - walkAB - dwellB);
    posX = spotB.x + (spotA.x - spotB.x) * t;
    posY = spotB.y + (spotA.y - spotB.y) * t;
    const screenDx = ((spotA.x - spotB.x) - (spotA.y - spotB.y)) * HALF_TILE_W;
    const screenDy = ((spotA.x - spotB.x) + (spotA.y - spotB.y)) * HALF_TILE_H;
    pose = 'walking';
    flipX = screenDx < 0;
    backFacing = screenDy < -24 && Math.abs(screenDx) < Math.abs(screenDy);
    frame = Math.floor(timeMs / 135) % 4;
  }

  return { id, role, posX, posY, pose, flipX, backFacing, frame, hasAlert };
}

/**
 * Returns all animated characters active in the given facility.
 * - When `staff` (`state.employees`) is supplied, spawns live characters for employees
 *   assigned to this facility (capped so big rooms stay readable), always keeping the
 *   founder in the garage or when no staff are assigned yet.
 * - When `staff` is omitted, preserves default preview roster per facility.
 */
export function getFacilityCharacters(
  facility: FacilityInstance,
  hasAlert: boolean,
  timeMs: number,
  staff?: readonly EmployeeInstance[],
): CharacterRenderState[] {
  const desk = facility.gridItems.find((i) => i.objectType === 'founder_desk');
  const office = facility.gridItems.find((i) => i.objectType === 'office_glass');
  const panel = facility.gridItems.find((i) => i.objectType === 'electrical_panel');
  const upsUnits = facility.gridItems.filter(
    (i) =>
      i.objectType === 'ups_basic' ||
      i.objectType === 'ups_industrial' ||
      i.objectType === 'ups_megawatt_bank',
  );
  const racks = facility.gridItems.filter(
    (i) =>
      i.objectType === 'floor_stand' ||
      i.objectType === 'workbench_rack' ||
      i.objectType === 'rack_12u' ||
      i.objectType === 'rack_24u' ||
      i.objectType === 'rack_42u' ||
      i.objectType === 'rack_48u_hd',
  );

  const assignedStaff = staff
    ? staff.filter((e) => e.assignedFacilityId === facility.id)
    : null;

  // Backwards-compatible default roster when caller does not pass state.employees
  if (assignedStaff === null) {
    if (facility.id === 'garage') {
      const spotA = desk ? getItemFrontSpot(desk) : { x: 5.9, y: 2.36 };
      const spotB = racks[0] ? getItemFrontSpot(racks[0]) : { x: 2.0, y: 2.42 };
      return [
        computePatrolState(
          'garage_founder',
          'founder',
          spotA,
          spotB,
          'working_desk',
          'inspecting',
          hasAlert,
          timeMs,
          0,
          16,
        ),
      ];
    }

    if (facility.id === 'metro-dc' || facility.id === 'campus-hq') {
      const hallMid = racks[0]
        ? getItemFrontSpot(racks[0])
        : facility.id === 'campus-hq'
          ? { x: 8.4, y: 6.2 }
          : { x: 7.2, y: 5.4 };
      const panelSpot = panel
        ? { x: panel.gridX + 1.15, y: panel.gridY + 0.55 }
        : { x: 1.6, y: 4.8 };
      const founder = computePatrolState(
        `${facility.id}_founder`,
        'founder',
        hallMid,
        { x: hallMid.x + 2.2, y: hallMid.y + 1.4 },
        'idle',
        'inspecting',
        false,
        timeMs,
        0,
        22,
      );
      const tech = computePatrolState(
        `${facility.id}_tech_preview`,
        'maintenance_tech',
        racks[1] ? getItemFrontSpot(racks[1]) : { x: 4.4, y: 6.6 },
        panelSpot,
        'inspecting',
        'inspecting',
        hasAlert,
        timeMs,
        5,
        19,
      );
      const eng = computePatrolState(
        `${facility.id}_hw_preview`,
        'hardware_eng',
        { x: 3.6, y: 3.8 },
        hallMid,
        'inspecting',
        'idle',
        false,
        timeMs,
        8,
        20,
      );
      return [founder, tech, eng];
    }

    if (facility.id === 'office-c') {
      const officeSpot = office ? getItemFrontSpot(office) : { x: 8.85, y: 2.45 };
      const midAisle = racks[0] ? getItemFrontSpot(racks[0]) : { x: 5.2, y: 4.4 };
      const panelSpot = panel
        ? { x: panel.gridX + 1.15, y: panel.gridY + 0.55 }
        : { x: 1.5, y: 5.5 };
      return [
        computePatrolState(
          'office_founder',
          'founder',
          officeSpot,
          midAisle,
          'idle',
          'inspecting',
          false,
          timeMs,
          0,
          20,
        ),
        computePatrolState(
          'office_researcher_preview',
          'researcher',
          { x: Math.min(11, officeSpot.x + 1.4), y: officeSpot.y + 0.6 },
          { x: 6.4, y: 6.2 },
          'inspecting',
          'idle',
          false,
          timeMs,
          7,
          22,
        ),
        computePatrolState(
          'office_tech_preview',
          'maintenance_tech',
          { x: 3.4, y: 4.6 },
          panelSpot,
          'inspecting',
          'inspecting',
          hasAlert,
          timeMs,
          4,
          19,
        ),
      ];
    }

    // Industrial Nave B-1: founder + hard-hat technician
    const officeSpot = office ? getItemFrontSpot(office) : { x: 9.8, y: 2.5 };
    const midAisle = racks[0] ? getItemFrontSpot(racks[0]) : { x: 6.2, y: 4.5 };
    const founder = computePatrolState(
      'nave_founder',
      'founder',
      officeSpot,
      midAisle,
      'idle',
      'inspecting',
      false,
      timeMs,
      0,
      20,
    );

    const techSpotA =
      racks[1]
        ? getItemFrontSpot(racks[1])
        : racks[0]
          ? getItemFrontSpot(racks[0])
          : { x: 4.2, y: 5.4 };
    const techSpotB = panel
      ? { x: panel.gridX + 1.15, y: panel.gridY + 0.55 }
      : { x: 1.5, y: 4.6 };
    const technician = computePatrolState(
      'nave_tech_1',
      'technician',
      techSpotA,
      techSpotB,
      'inspecting',
      'inspecting',
      hasAlert,
      timeMs,
      6,
      18,
    );

    return [founder, technician];
  }

  // Live roster driven by state.employees
  const result: CharacterRenderState[] = [];
  const isGarage = facility.id === 'garage';
  const isCorp = facility.id === 'office-c';
  const isColo = facility.id === 'metro-dc';
  const isHyper = facility.id === 'campus-hq';
  const maxTileX = isGarage ? 7.2 : isHyper ? 17.2 : isColo ? 15.2 : 11.2;
  const maxTileY = isGarage ? 6.8 : isHyper ? 15.2 : isColo ? 13.2 : 10.8;

  const clampSpot = (pt: { x: number; y: number }): { x: number; y: number } => ({
    x: Math.max(0.6, Math.min(maxTileX, pt.x)),
    y: Math.max(0.6, Math.min(maxTileY, pt.y)),
  });

  // Always show founder in garage, or in active room when no staff assigned yet
  if (isGarage || assignedStaff.length === 0 || isCorp || isColo || isHyper || facility.id === 'nave-b1') {
    const founderA = desk
      ? getItemFrontSpot(desk)
      : office
        ? getItemFrontSpot(office)
        : isGarage
          ? { x: 5.9, y: 2.36 }
          : isHyper
            ? { x: 12.4, y: 3.2 }
            : isColo
              ? { x: 10.6, y: 2.8 }
              : { x: 9.2, y: 2.5 };
    const founderB = racks[0]
      ? getItemFrontSpot(racks[0])
      : isGarage
        ? { x: 2.0, y: 2.42 }
        : isHyper
          ? { x: 8.2, y: 7.4 }
          : isColo
            ? { x: 7.0, y: 6.2 }
            : { x: 5.6, y: 4.5 };
    result.push(
      computePatrolState(
        `${facility.id}_founder`,
        'founder',
        clampSpot(founderA),
        clampSpot(founderB),
        isGarage && desk ? 'working_desk' : 'idle',
        'inspecting',
        hasAlert && assignedStaff.length === 0,
        timeMs,
        0,
        isGarage ? 16 : 20,
      ),
    );
  }

  const maxStaff = isGarage
    ? MAX_VISIBLE_STAFF_BY_THEME.garage
    : isHyper
      ? MAX_VISIBLE_STAFF_BY_THEME.hyperscale
      : isColo
        ? MAX_VISIBLE_STAFF_BY_THEME.colocation
        : isCorp
          ? MAX_VISIBLE_STAFF_BY_THEME.corporate
          : MAX_VISIBLE_STAFF_BY_THEME.industrial;

  const visibleStaff = assignedStaff.slice(0, maxStaff);

  const aisleSlotsGarage: Array<[{ x: number; y: number }, { x: number; y: number }]> = [
    [
      { x: 2.2, y: 3.4 },
      { x: 4.8, y: 3.8 },
    ],
    [
      { x: 1.4, y: 5.2 },
      { x: 3.6, y: 5.0 },
    ],
    [
      { x: 5.8, y: 4.6 },
      { x: 4.2, y: 6.0 },
    ],
    [
      { x: 2.4, y: 2.8 },
      { x: 5.8, y: 3.2 },
    ],
  ];

  const aisleSlotsLarge: Array<[{ x: number; y: number }, { x: number; y: number }]> = [
    [
      { x: 3.2, y: 4.6 },
      { x: 1.4, y: 5.4 },
    ],
    [
      { x: 8.6, y: 3.2 },
      { x: 6.2, y: 5.2 },
    ],
    [
      { x: 4.5, y: 7.4 },
      { x: 8.2, y: 6.8 },
    ],
    [
      { x: 2.6, y: 7.8 },
      { x: 5.6, y: 8.6 },
    ],
    [
      { x: 9.8, y: 4.6 },
      { x: 7.4, y: 8.4 },
    ],
    [
      { x: 6.6, y: 3.6 },
      { x: 3.6, y: 3.6 },
    ],
    [
      { x: 10.2, y: 7.2 },
      { x: 6.8, y: 9.4 },
    ],
    [
      { x: 2.2, y: 2.8 },
      { x: 5.0, y: 6.2 },
    ],
  ];

  const aisleSlotsHall: Array<[{ x: number; y: number }, { x: number; y: number }]> = [
    [
      { x: 3.4, y: 4.8 },
      { x: 1.6, y: 6.2 },
    ],
    [
      { x: 10.4, y: 3.6 },
      { x: 7.2, y: 6.4 },
    ],
    [
      { x: 5.2, y: 8.6 },
      { x: 9.4, y: 7.8 },
    ],
    [
      { x: 2.8, y: 9.4 },
      { x: 6.4, y: 10.2 },
    ],
    [
      { x: 12.2, y: 5.4 },
      { x: 8.8, y: 9.6 },
    ],
    [
      { x: 7.4, y: 4.2 },
      { x: 4.2, y: 4.4 },
    ],
    [
      { x: 13.4, y: 8.8 },
      { x: 9.6, y: 11.2 },
    ],
    [
      { x: 2.6, y: 3.2 },
      { x: 6.2, y: 7.4 },
    ],
    [
      { x: 14.2, y: 4.6 },
      { x: 11.4, y: 7.8 },
    ],
    [
      { x: 4.8, y: 11.4 },
      { x: 8.6, y: 12.2 },
    ],
    [
      { x: 15.2, y: 10.4 },
      { x: 12.6, y: 13.4 },
    ],
    [
      { x: 6.6, y: 13.2 },
      { x: 10.2, y: 14.0 },
    ],
  ];

  visibleStaff.forEach((emp, idx) => {
    const fallbackPair = isGarage
      ? aisleSlotsGarage[idx % aisleSlotsGarage.length]
      : isColo || isHyper
        ? aisleSlotsHall[idx % aisleSlotsHall.length]
        : aisleSlotsLarge[idx % aisleSlotsLarge.length];

    let spotA = fallbackPair[0];
    let spotB = fallbackPair[1];
    let poseA: CharacterPose = 'inspecting';
    let poseB: CharacterPose = 'idle';

    switch (emp.role) {
      case 'maintenance_tech':
        if (upsUnits[idx % Math.max(1, upsUnits.length)]) {
          spotA = getItemFrontSpot(upsUnits[idx % upsUnits.length]);
        } else if (racks[idx % Math.max(1, racks.length)]) {
          spotA = getItemFrontSpot(racks[idx % racks.length]);
        }
        if (panel) {
          spotB = { x: panel.gridX + 1.15, y: panel.gridY + 0.55 };
        }
        poseA = 'inspecting';
        poseB = 'inspecting';
        break;
      case 'hardware_eng':
        if (racks[idx % Math.max(1, racks.length)]) {
          spotA = getItemFrontSpot(racks[idx % racks.length]);
        }
        if (racks[(idx + 1) % Math.max(1, racks.length)]) {
          spotB = getItemFrontSpot(racks[(idx + 1) % racks.length]);
        }
        poseA = 'inspecting';
        poseB = 'inspecting';
        break;
      case 'ai_eng':
        if (racks[idx % Math.max(1, racks.length)]) {
          spotA = getItemFrontSpot(racks[idx % racks.length]);
        }
        if (office) {
          const o = getItemFrontSpot(office);
          spotB = { x: o.x + (idx % 2) * 0.85, y: o.y + 0.45 };
        }
        poseA = 'inspecting';
        poseB = 'idle';
        break;
      case 'researcher':
      case 'data_scientist':
        if (office) {
          const o = getItemFrontSpot(office);
          spotA = { x: o.x + ((idx % 3) * 0.7), y: o.y + 0.5 };
        }
        poseA = 'inspecting';
        poseB = 'idle';
        break;
      case 'sales':
        if (office) {
          const o = getItemFrontSpot(office);
          spotA = { x: o.x + 1.6, y: o.y + 0.6 };
        }
        poseA = 'idle';
        poseB = 'inspecting';
        break;
    }

    const jitter = ((emp.avatarSeed % 7) - 3) * 0.14;
    const clampedA = clampSpot({ x: spotA.x + jitter, y: spotA.y + (idx % 2 === 0 ? 0.15 : -0.15) });
    const clampedB = clampSpot({ x: spotB.x - jitter * 0.7, y: spotB.y + 0.18 });
    const hasRoleAlert = hasAlert && (emp.role === 'maintenance_tech' || emp.role === 'hardware_eng');

    result.push(
      computePatrolState(
        `staff_${emp.id}`,
        emp.role,
        clampedA,
        clampedB,
        poseA,
        poseB,
        hasRoleAlert,
        timeMs,
        (idx + 1) * 3.7 + (emp.avatarSeed % 5),
        17 + (idx % 4) * 3,
      ),
    );
  });

  return result;
}

/**
 * Isometric painter's-algorithm occlusion check.
 * Returns true if a floor-standing grid item should be rendered IN FRONT of
 * (after) a character standing at (px, py).
 */
export function isItemInFrontOfPoint(item: GridItem, px: number, py: number): boolean {
  if (item.wallMounted || item.objectType === 'garage_door') {
    return false;
  }
  const fp = getRotatedFootprint(item.width, item.height, item.rotation);
  const maxX = item.gridX + fp.w;
  const maxY = item.gridY + fp.h;
  // Strictly behind the item's front-facing planes -> item occludes character
  return px < maxX && py < maxY;
}

/**
 * Renders a single grounded hi-bit pixel-art character with soft elliptical contact shadow,
 * subtle tablet screen pulse when inspecting, and optional alert wrench icon.
 */
export function renderCharacter(
  ctx: CanvasRenderingContext2D,
  char: CharacterRenderState,
  camera: CameraState,
  timeMs: number,
): void {
  const worldX = (char.posX - char.posY) * HALF_TILE_W * camera.zoom + camera.offsetX;
  const worldY = (char.posX + char.posY) * HALF_TILE_H * camera.zoom + camera.offsetY;
  const z = camera.zoom;
  const sx = snapPixel(worldX);
  const sy = snapPixel(worldY);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(sx, sy);

  // Grounded soft double-layered elliptical drop shadow
  const walkPulse = char.pose === 'walking' ? 0.92 + 0.08 * Math.abs(Math.sin(timeMs * 0.014)) : 1;
  const rx = Math.max(6, CHARACTER_METRICS.shadowRadiusX * z * walkPulse);
  const ry = Math.max(3, CHARACTER_METRICS.shadowRadiusY * z * walkPulse);

  ctx.fillStyle = hexToRgba('#000000', 0.24);
  ctx.beginPath();
  ctx.ellipse(0, Math.round(z), rx * 1.18, ry * 1.18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = hexToRgba('#000000', 0.42);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx * 0.85, ry * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();

  const sprite = getCharacterSprite(
    char.role,
    char.pose,
    char.flipX,
    char.backFacing,
    char.frame,
  );
  if (sprite) {
    const dx = snapPixel(-sprite.anchorX * z);
    const dy = snapPixel(-sprite.anchorY * z);
    const dw = snapPixel(sprite.width * z);
    const dh = snapPixel(sprite.height * z);
    ctx.drawImage(sprite.canvas, dx, dy, dw, dh);
  }

  // Subtle floating alert wrench when inspecting during a facility alert
  if (char.pose === 'inspecting' && char.hasAlert) {
    const bob = snapPixel(Math.sin(timeMs * 0.008) * 2.5 * z);
    const wy = snapPixel(-(CHARACTER_METRICS.technicianHeightPx + 10) * z) + bob;
    const u = (v: number) => Math.max(1, snapPixel(v * z));
    ctx.fillStyle = SHADES.outline;
    ctx.fillRect(snapPixel(-3 * z), wy - u(2), u(6), u(10));
    ctx.fillStyle = PALETTE.energy;
    ctx.fillRect(snapPixel(-1.5 * z), wy, u(3), u(7));
    ctx.fillRect(snapPixel(-3 * z), wy - u(1.5), u(6), u(2.5));
    ctx.fillStyle = '#FEF08A';
    ctx.fillRect(snapPixel(-1 * z), wy + u(1), u(1.5), u(4));
  }

  ctx.restore();
}
