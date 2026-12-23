import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { getComponentById } from '@/data/components';
import type { ComponentSlot, ServerBuildSpec } from '@/sim/types';
import { getDevicePixelRatio, snapPixel } from './isoMath';
import { PALETTE, SHADES, hexToRgba } from './palette';
import type { ServerCutawayCanvasProps } from './index';

export interface ExtendedServerCutawayCanvasProps extends ServerCutawayCanvasProps {
  onSlotSelect?: (slot: ComponentSlot) => void;
  temperatureC?: number;
  faulted?: boolean;
}

interface SlotHitBox {
  slot: ComponentSlot;
  x: number;
  y: number;
  w: number;
  h: number;
  priority: number;
  label: string;
}

const SLOT_LABELS: Record<ComponentSlot, string> = {
  chassis: 'CHASSIS',
  motherboard: 'MOTHERBOARD',
  cpu: 'CPU',
  ram: 'RAM',
  gpu: 'GPU / VRAM',
  storage: 'NVMe SSD',
  psu: 'PSU',
  cooling: 'COOLING',
  network: 'NETWORK',
};

function mapSpecKeyToSlot(key: keyof ServerBuildSpec | null | undefined): ComponentSlot | null {
  if (!key) return null;
  switch (key) {
    case 'chassisId':
      return 'chassis';
    case 'motherboardId':
      return 'motherboard';
    case 'cpuId':
    case 'cpuCount':
      return 'cpu';
    case 'ramId':
    case 'ramCount':
      return 'ram';
    case 'gpuId':
    case 'gpuCount':
      return 'gpu';
    case 'storageId':
    case 'storageCount':
      return 'storage';
    case 'psuId':
    case 'psuCount':
      return 'psu';
    case 'coolingId':
      return 'cooling';
    case 'networkId':
      return 'network';
    default:
      return null;
  }
}

function drawFan(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  bladeColor: string,
  accentColor?: string,
): void {
  ctx.save();
  ctx.translate(snapPixel(cx), snapPixel(cy));
  ctx.fillStyle = '#070A12';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accentColor ?? '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.rotate(angle);
  ctx.strokeStyle = bladeColor;
  ctx.lineWidth = Math.max(1.5, radius * 0.24);
  const blades = 5;
  for (let i = 0; i < blades; i++) {
    ctx.rotate((Math.PI * 2) / blades);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(radius * 0.78, radius * 0.14);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2, radius * 0.22), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function ServerCutawayCanvas({
  spec,
  stats,
  valid,
  activeSlot = null,
  className = '',
  onSlotSelect,
  temperatureC,
  faulted = false,
}: ExtendedServerCutawayCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitBoxesRef = useRef<SlotHitBox[]>([]);
  const hoveredSlotRef = useRef<ComponentSlot | null>(null);
  const [selectedLocal, setSelectedLocal] = useState<ComponentSlot | null>(null);

  const effectiveSlot = mapSpecKeyToSlot(activeSlot) ?? selectedLocal;

  const latestRef = useRef({
    spec,
    stats,
    valid,
    effectiveSlot,
    temperatureC,
    faulted,
  });
  latestRef.current = {
    spec,
    stats,
    valid,
    effectiveSlot,
    temperatureC,
    faulted,
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let size = { w: 480, h: 320 };
    const resize = (w: number, h: number) => {
      const nextW = Math.max(260, Math.floor(w));
      const nextH = Math.max(200, Math.floor(h));
      const dpr = getDevicePixelRatio();
      const targetW = Math.round(nextW * dpr);
      const targetH = Math.round(nextH * dpr);
      if (canvas.width === targetW && canvas.height === targetH) {
        size = { w: nextW, h: nextH };
        return;
      }
      size = { w: nextW, h: nextH };
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
    };

    const rect = container.getBoundingClientRect();
    resize(rect.width || 480, rect.height || 320);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      resize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(container);

    let rafId = 0;
    const renderFrame = (timeMs: number) => {
      const cur = latestRef.current;
      const w = size.w;
      const h = size.h;
      const boxes: SlotHitBox[] = [];

      const chassis = getComponentById(cur.spec.chassisId);
      const mobo = getComponentById(cur.spec.motherboardId);
      const cpu = getComponentById(cur.spec.cpuId);
      const ram = getComponentById(cur.spec.ramId);
      const gpu = getComponentById(cur.spec.gpuId);
      const storage = getComponentById(cur.spec.storageId);
      const psu = getComponentById(cur.spec.psuId);
      const cooling = getComponentById(cur.spec.coolingId);
      const network = getComponentById(cur.spec.networkId);

      const formFactor = chassis?.formFactor ?? 'RACK_2U';
      const isTower = formFactor === 'TOWER';
      const isTallChassis = formFactor === 'RACK_4U' || formFactor === 'RACK_6U' || formFactor === 'RACK_8U';
      const maxGpus = Math.max(1, Math.min(8, chassis?.maxGpus ?? mobo?.pcieGpuSlots ?? 2));
      const maxCpuSockets = Math.max(1, Math.min(2, mobo?.cpuSockets ?? 1));
      const maxRamSlots = Math.max(4, Math.min(16, mobo?.ramSlots ?? 4));
      const maxStorageBays = Math.max(3, Math.min(16, chassis?.storageBays ?? 4));
      const maxPsuBays = Math.max(1, Math.min(4, chassis?.psuBays ?? 1));
      const coolingKind = cooling?.coolingKind ?? (cooling?.id === 'cool_cryoflow_liquid' ? 'liquid' : 'air');
      const isLiquid = coolingKind === 'liquid' || coolingKind === 'immersion';
      const isImmersion = coolingKind === 'immersion';
      const isHighFlow = cooling?.id === 'cool_cryoflow_high';
      const displayTemp = cur.temperatureC ?? cur.stats.estimatedLoadTempC;

      ctx.clearRect(0, 0, w, h);

      // Workbench blueprint background
      const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
      bgGrad.addColorStop(0, '#131C30');
      bgGrad.addColorStop(1, '#090E1B');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = hexToRgba(PALETTE.compute, 0.08);
      for (let gy = 12; gy < h; gy += 24) {
        for (let gx = 12; gx < w; gx += 24) {
          ctx.fillRect(gx, gy, 2, 2);
        }
      }

      // Compute outer chassis frame
      const padX = Math.max(24, w * 0.07);
      const padY = Math.max(22, h * 0.09);
      const chW = snapPixel(isTower ? Math.min(w - padX * 2, (h - padY * 2) * 1.48) : w - padX * 2);
      const chH = snapPixel(isTallChassis ? h - padY * 2 : Math.min(h - padY * 2, chW * 0.66));
      const chX = snapPixel((w - chW) / 2);
      const chY = snapPixel((h - chH) / 2);

      // Soft chassis drop shadow
      ctx.fillStyle = hexToRgba('#000000', 0.48);
      ctx.fillRect(chX + 6, chY + 8, chW, chH);

      // Rack ears (for RACK_2U / RACK_4U)
      if (!isTower) {
        const earW = 14;
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = SHADES.outline;
        ctx.lineWidth = 2;
        ctx.fillRect(chX - earW, chY + 6, earW, chH - 12);
        ctx.strokeRect(chX - earW, chY + 6, earW, chH - 12);
        ctx.fillRect(chX + chW, chY + 6, earW, chH - 12);
        ctx.strokeRect(chX + chW, chY + 6, earW, chH - 12);

        // Ear mounting screw holes
        ctx.fillStyle = '#0B1120';
        for (const sy of [chY + 18, chY + chH - 24]) {
          ctx.fillRect(chX - 9, sy, 4, 6);
          ctx.fillRect(chX + chW + 5, sy, 4, 6);
        }
      }

      // Outer chassis body
      ctx.fillStyle = chassis ? '#1E293B' : '#111827';
      ctx.strokeStyle = chassis ? '#64748B' : '#334155';
      ctx.lineWidth = 2;
      ctx.fillRect(chX, chY, chW, chH);
      ctx.strokeRect(chX, chY, chW, chH);

      // Inner dark recessed chassis tray
      const inner = 8;
      const inX = chX + inner;
      const inY = chY + inner;
      const inW = chW - inner * 2;
      const inH = chH - inner * 2;
      ctx.fillStyle = '#0B111E';
      ctx.fillRect(inX, inY, inW, inH);
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      ctx.strokeRect(inX, inY, inW, inH);

      boxes.push({
        slot: 'chassis',
        x: chX,
        y: chY,
        w: chW,
        h: chH,
        priority: 1,
        label: chassis ? `${chassis.brand} ${chassis.name}` : 'Chasis vacío',
      });

      // Front intake airflow chevrons (bottom edge)
      const flowShift = (timeMs * 0.02) % 12;
      ctx.strokeStyle = hexToRgba(PALETTE.pipeCold, 0.3);
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        const ax = inX + inW * (0.2 + i * 0.16);
        const ay = chY + chH - 3 - flowShift * 0.35;
        ctx.beginPath();
        ctx.moveTo(ax - 4, ay + 4);
        ctx.lineTo(ax, ay);
        ctx.lineTo(ax + 4, ay + 4);
        ctx.stroke();
      }

      // Rear exhaust warm chevrons (top edge)
      ctx.strokeStyle = hexToRgba(displayTemp > 78 ? PALETTE.danger : PALETTE.energy, 0.25);
      for (let i = 0; i < 4; i++) {
        const ax = inX + inW * (0.2 + i * 0.16);
        const ay = chY + 2 - flowShift * 0.35;
        ctx.beginPath();
        ctx.moveTo(ax - 4, ay + 4);
        ctx.lineTo(ax, ay);
        ctx.lineTo(ax + 4, ay + 4);
        ctx.stroke();
      }

      // 1. Motherboard PCB region (left/center 74% width)
      const mbX = inX + 6;
      const mbY = inY + 18;
      const mbW = snapPixel(inW * 0.72);
      const mbH = snapPixel(inH - 42);

      if (mobo) {
        ctx.fillStyle = SHADES.pcbDark;
        ctx.fillRect(mbX, mbY, mbW, mbH);
        ctx.strokeStyle = SHADES.pcbTrace;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(mbX, mbY, mbW, mbH);

        // Pixel PCB copper/emerald circuit traces
        ctx.strokeStyle = hexToRgba(SHADES.pcbTrace, 0.55);
        ctx.lineWidth = 1;
        for (let t = 0; t < 6; t++) {
          const ty = mbY + 16 + t * Math.floor((mbH - 32) / 6);
          ctx.beginPath();
          ctx.moveTo(mbX + 8, ty);
          ctx.lineTo(mbX + mbW * 0.32, ty);
          ctx.lineTo(mbX + mbW * 0.38, ty + 8);
          ctx.lineTo(mbX + mbW - 10, ty + 8);
          ctx.stroke();
        }
        // Gold mounting standoffs
        ctx.fillStyle = SHADES.pcbGold;
        for (const [sx, sy] of [
          [mbX + 4, mbY + 4],
          [mbX + mbW - 8, mbY + 4],
          [mbX + 4, mbY + mbH - 8],
          [mbX + mbW - 8, mbY + mbH - 8],
        ]) {
          ctx.fillRect(sx, sy, 4, 4);
        }
        // Chipset heatsink block
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(mbX + mbW - 36, mbY + mbH - 32, 24, 20);
        ctx.strokeStyle = '#64748B';
        ctx.strokeRect(mbX + mbW - 36, mbY + mbH - 32, 24, 20);
        // CMOS battery
        ctx.fillStyle = '#CBD5E1';
        ctx.beginPath();
        ctx.arc(mbX + mbW - 50, mbY + mbH - 18, 5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = hexToRgba(PALETTE.muted, 0.35);
        ctx.strokeRect(mbX, mbY, mbW, mbH);
        ctx.setLineDash([]);
        ctx.fillStyle = hexToRgba(PALETTE.muted, 0.45);
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('NO MOTHERBOARD', mbX + mbW / 2, mbY + mbH / 2);
      }

      boxes.push({
        slot: 'motherboard',
        x: mbX,
        y: mbY,
        w: mbW,
        h: mbH,
        priority: 2,
        label: mobo ? `${mobo.brand} ${mobo.name}` : 'Sin placa base',
      });

      // 2. Network card / Integrated NIC (top-left rear I/O strip)
      const nicX = mbX + 8;
      const nicY = inY + 4;
      const nicW = snapPixel(Math.max(66, mbW * 0.28));
      const nicH = 22;
      ctx.fillStyle = network ? '#0F172A' : '#1E293B';
      ctx.strokeStyle = network ? PALETTE.compute : '#475569';
      ctx.lineWidth = 1.5;
      ctx.fillRect(nicX, nicY, nicW, nicH);
      ctx.strokeRect(nicX, nicY, nicW, nicH);
      const nicPorts = network ? (network.bandwidthGbps && network.bandwidthGbps >= 10 ? 2 : 1) : 1;
      for (let p = 0; p < nicPorts; p++) {
        const px = nicX + 8 + p * 22;
        ctx.fillStyle = '#334155';
        ctx.fillRect(px, nicY + 4, 14, 12);
        const blink = Math.sin(timeMs * 0.008 + p * 1.9) > 0;
        ctx.fillStyle = network ? (blink ? PALETTE.money : PALETTE.energy) : PALETTE.muted;
        ctx.fillRect(px + 2, nicY + 18, 4, 2);
      }
      ctx.fillStyle = network ? PALETTE.compute : PALETTE.muted;
      ctx.font = 'bold 8px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(network ? `${network.bandwidthGbps ?? 1}G` : 'OB', nicX + nicW - 5, nicY + 14);

      boxes.push({
        slot: 'network',
        x: nicX,
        y: nicY,
        w: nicW,
        h: nicH,
        priority: 5,
        label: network ? `${network.brand} ${network.name}` : `NIC integrada (${mobo?.integratedNicGbps ?? 1}G)`,
      });

      // 3. CPU sockets (upper left-middle on motherboard)
      const cpuZoneX = mbX + 12;
      const cpuZoneY = mbY + 18;
      const cpuSize = snapPixel(Math.max(36, Math.min(54, mbH * 0.25)));
      const cpuZoneW = maxCpuSockets === 2 ? cpuSize * 2 + 12 : cpuSize;
      const cpuZoneH = cpuSize;

      for (let i = 0; i < maxCpuSockets; i++) {
        const cx = cpuZoneX + i * (cpuSize + 12);
        const cy = cpuZoneY;
        const populated = Boolean(cpu && i < cur.spec.cpuCount);

        ctx.fillStyle = populated ? '#334155' : '#090D16';
        ctx.strokeStyle = populated ? '#94A3B8' : hexToRgba(PALETTE.muted, 0.4);
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx, cy, cpuSize, cpuSize);
        ctx.strokeRect(cx, cy, cpuSize, cpuSize);

        if (populated) {
          // Brushed metal IHS cap + cooler block plate
          ctx.fillStyle = '#CBD5E1';
          ctx.fillRect(cx + 6, cy + 6, cpuSize - 12, cpuSize - 12);
          ctx.fillStyle = isImmersion ? '#155E75' : isLiquid ? '#0E7490' : '#475569';
          ctx.fillRect(cx + 10, cy + 10, cpuSize - 20, cpuSize - 20);
          if (isLiquid) {
            ctx.fillStyle = PALETTE.compute;
            ctx.fillRect(cx + cpuSize / 2 - 4, cy + cpuSize / 2 - 4, 8, 8);
          }
        } else {
          ctx.fillStyle = hexToRgba('#475569', 0.4);
          ctx.fillRect(cx + 8, cy + 8, cpuSize - 16, cpuSize - 16);
        }
      }

      boxes.push({
        slot: 'cpu',
        x: cpuZoneX,
        y: cpuZoneY,
        w: cpuZoneW,
        h: cpuZoneH,
        priority: 5,
        label: cpu ? `${cur.spec.cpuCount}× ${cpu.brand} ${cpu.name}` : 'Sin CPU',
      });

      // 4. RAM DIMM banks (adjacent to CPU sockets)
      const ramX = cpuZoneX + cpuZoneW + 14;
      const ramY = cpuZoneY;
      const ramRows = maxRamSlots > 8 ? 2 : 1;
      const ramCols = Math.ceil(maxRamSlots / ramRows);
      const stickW = ramCols >= 8 ? 5 : ramCols >= 6 ? 6 : 9;
      const stickGap = ramCols >= 8 ? 2 : 3;
      const ramW = ramCols * (stickW + stickGap) + 4;
      const ramH = cpuSize;
      const stickH = ramRows === 2 ? Math.floor((ramH - 8) / 2) : ramH - 4;

      ctx.fillStyle = '#071F18';
      ctx.fillRect(ramX - 3, ramY - 2, ramW + 4, ramH + 4);

      for (let i = 0; i < maxRamSlots; i++) {
        const col = i % ramCols;
        const row = Math.floor(i / ramCols);
        const sx = ramX + col * (stickW + stickGap);
        const sy = ramY + 2 + row * (stickH + 2);
        const installed = Boolean(ram && i < cur.spec.ramCount);
        ctx.fillStyle = installed
          ? ram?.memoryType === 'DDR5_ECC' || ram?.memoryType === 'HBM_UNIFIED'
            ? PALETTE.money
            : PALETTE.compute
          : '#1E293B';
        ctx.fillRect(sx, sy, stickW, stickH);
        if (installed) {
          ctx.fillStyle = SHADES.pcbGold;
          ctx.fillRect(sx + 1, sy + stickH - 3, Math.max(1, stickW - 2), 2);
          ctx.fillStyle = hexToRgba('#FFFFFF', 0.25);
          ctx.fillRect(sx + 1, sy + 2, Math.max(1, stickW - 2), Math.min(4, stickH - 4));
        }
      }

      boxes.push({
        slot: 'ram',
        x: ramX - 3,
        y: ramY - 2,
        w: ramW + 4,
        h: ramH + 4,
        priority: 5,
        label: ram ? `${cur.spec.ramCount}× ${ram.name}` : 'Sin RAM',
      });

      // 5. GPU Bay (lower portion of motherboard, scaled to maxGpus & gpuCount)
      const gpuBayX = mbX + 12;
      const gpuBayY = cpuZoneY + cpuSize + 18;
      const gpuBayW = mbW - 24;
      const gpuBayH = Math.max(58, mbH - (gpuBayY - mbY) - 10);

      const gpuCardGap = maxGpus > 4 ? 3 : 6;
      const cardH = Math.max(12, Math.floor((gpuBayH - gpuCardGap * (maxGpus - 1)) / maxGpus));
      const actualCardH = Math.min(cardH, isTallChassis ? 34 : 28);
      const gpuAccent = gpu?.brand === 'CompuCore' ? PALETTE.compute : PALETTE.money;

      for (let g = 0; g < maxGpus; g++) {
        const gy = gpuBayY + g * (actualCardH + gpuCardGap);
        if (gy + actualCardH > gpuBayY + gpuBayH + 8) break;
        const installed = Boolean(gpu && g < cur.spec.gpuCount);

        if (installed) {
          // GPU backplate & shroud
          ctx.fillStyle = '#111827';
          ctx.fillRect(gpuBayX, gy, gpuBayW - 14, actualCardH);
          ctx.strokeStyle = gpuAccent;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(gpuBayX, gy, gpuBayW - 14, actualCardH);

          // Glowing LED lightbar strip along GPU edge
          const pulse = 0.72 + 0.28 * Math.sin(timeMs * 0.005 + g * 1.1);
          ctx.fillStyle = hexToRgba(gpuAccent, pulse);
          ctx.fillRect(gpuBayX + 6, gy + 2, gpuBayW - 36, 3);

          // Tiny spinning dual/triple GPU fans
          const fanCount = gpuBayW > 180 ? 3 : 2;
          const fanR = Math.max(6, Math.min(10, actualCardH * 0.34));
          for (let f = 0; f < fanCount; f++) {
            const fx = gpuBayX + 26 + f * (fanR * 2.7 + 10);
            if (fx + fanR < gpuBayX + gpuBayW - 24) {
              drawFan(ctx, fx, gy + actualCardH / 2 + 1, fanR, timeMs * 0.009 + g, '#94A3B8', hexToRgba(gpuAccent, 0.45));
            }
          }

          // VRAM & model stamp on right end of card
          ctx.fillStyle = gpuAccent;
          ctx.font = 'bold 9px ui-monospace, monospace';
          ctx.textAlign = 'right';
          ctx.fillText(`${gpu?.vramGb ?? 0}G`, gpuBayX + gpuBayW - 20, gy + actualCardH / 2 + 3);
        } else {
          // Empty PCIe x16 slot
          ctx.fillStyle = '#071B14';
          ctx.fillRect(gpuBayX, gy + actualCardH * 0.3, gpuBayW - 26, Math.max(6, actualCardH * 0.35));
          ctx.strokeStyle = hexToRgba(PALETTE.muted, 0.28);
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(gpuBayX, gy, gpuBayW - 14, actualCardH);
          ctx.setLineDash([]);
        }
      }

      boxes.push({
        slot: 'gpu',
        x: gpuBayX,
        y: gpuBayY,
        w: gpuBayW,
        h: gpuBayH,
        priority: 6,
        label: gpu ? `${cur.spec.gpuCount}/${maxGpus}× ${gpu.brand} ${gpu.name}` : 'Bahía PCIe vacía',
      });

      // 6. Right column: Cooling Bank (top), Storage NVMe Bays (mid), PSU Block(s) (bottom)
      const sideX = mbX + mbW + 10;
      const sideW = Math.max(68, inX + inW - sideX - 6);

      // Cooling module (top-right radiator / fan array)
      const coolY = inY + 6;
      const coolH = snapPixel(inH * 0.3);
      ctx.fillStyle = cooling ? (isImmersion ? '#0B3A4A' : '#1E293B') : '#0F172A';
      ctx.strokeStyle = cooling
        ? isImmersion
          ? '#67E8F9'
          : isLiquid
            ? PALETTE.compute
            : '#64748B'
        : hexToRgba(PALETTE.muted, 0.35);
      ctx.lineWidth = 1.5;
      ctx.fillRect(sideX, coolY, sideW, coolH);
      ctx.strokeRect(sideX, coolY, sideW, coolH);

      if (cooling) {
        if (isImmersion) {
          const fluidPulse = 0.28 + 0.12 * Math.sin(timeMs * 0.004);
          ctx.fillStyle = hexToRgba('#22D3EE', fluidPulse);
          ctx.fillRect(sideX + 4, coolY + 4, sideW - 8, coolH - 8);
          ctx.fillStyle = hexToRgba('#CFFAFE', 0.35);
          for (let b = 0; b < 5; b++) {
            const bx = sideX + 10 + ((timeMs * 0.02 + b * 17) % Math.max(8, sideW - 20));
            const by = coolY + 10 + ((b * 11 + timeMs * 0.01) % Math.max(8, coolH - 20));
            ctx.fillRect(snapPixel(bx), snapPixel(by), 2, 2);
          }
        }
        const fanNum = isImmersion ? 0 : isLiquid || isHighFlow ? 2 : 1;
        const r = Math.min(sideW * 0.24, coolH * 0.36);
        for (let f = 0; f < fanNum; f++) {
          const fx = fanNum === 1 ? sideX + sideW / 2 : sideX + sideW * (f === 0 ? 0.3 : 0.7);
          drawFan(
            ctx,
            fx,
            coolY + coolH / 2,
            r,
            timeMs * (isHighFlow ? 0.014 : 0.008),
            isLiquid ? PALETTE.compute : '#CBD5E1',
            isLiquid ? PALETTE.compute : '#475569',
          );
        }

        // Liquid cooling glowing cyan braided loop connecting radiator to CPU socket
        if (isLiquid && !isImmersion && cpu) {
          const tubeAlpha = 0.75 + 0.25 * Math.sin(timeMs * 0.006);
          ctx.strokeStyle = hexToRgba(PALETTE.compute, tubeAlpha);
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(sideX, coolY + coolH * 0.35);
          ctx.bezierCurveTo(
            sideX - 28,
            coolY + coolH * 0.1,
            cpuZoneX + cpuSize * 0.7,
            cpuZoneY - 12,
            cpuZoneX + cpuSize * 0.5,
            cpuZoneY + 12,
          );
          ctx.stroke();

          ctx.strokeStyle = hexToRgba(PALETTE.pipeCold, 0.65);
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(sideX, coolY + coolH * 0.68);
          ctx.bezierCurveTo(
            sideX - 18,
            coolY + coolH * 0.9,
            cpuZoneX + cpuSize + 10,
            cpuZoneY + 16,
            cpuZoneX + cpuSize * 0.5,
            cpuZoneY + cpuSize - 12,
          );
          ctx.stroke();
        }

        if (isImmersion) {
          ctx.fillStyle = hexToRgba('#67E8F9', 0.16);
          ctx.fillRect(inX + 2, inY + 2, inW - 4, inH - 4);
        }
      }

      boxes.push({
        slot: 'cooling',
        x: sideX,
        y: coolY,
        w: sideW,
        h: coolH,
        priority: 5,
        label: cooling ? `${cooling.brand} ${cooling.name}` : 'Sin refrigeración',
      });

      // Storage NVMe SSD bay (middle-right)
      const ssdY = coolY + coolH + 10;
      const ssdH = snapPixel(inH * 0.28);
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = storage ? '#94A3B8' : hexToRgba(PALETTE.muted, 0.35);
      ctx.lineWidth = 1.5;
      ctx.fillRect(sideX, ssdY, sideW, ssdH);
      ctx.strokeRect(sideX, ssdY, sideW, ssdH);

      const visibleSlots = Math.min(maxStorageBays, 6);
      const slotH = Math.max(8, Math.floor((ssdH - 12) / visibleSlots) - 2);
      for (let s = 0; s < visibleSlots; s++) {
        const sy = ssdY + 6 + s * (slotH + 2);
        const installed = Boolean(storage && s < cur.spec.storageCount);
        ctx.fillStyle = installed ? '#334155' : '#090D16';
        ctx.fillRect(sideX + 6, sy, sideW - 12, slotH);
        if (installed) {
          ctx.fillStyle = SHADES.pcbGold;
          ctx.fillRect(sideX + 8, sy + 2, 4, Math.max(2, slotH - 4));
          const blink = Math.sin(timeMs * 0.011 + s * 2.1) > 0.2;
          ctx.fillStyle = blink ? PALETTE.money : '#065F46';
          ctx.fillRect(sideX + sideW - 12, sy + Math.floor(slotH / 2) - 1, 3, 2);
        }
      }

      boxes.push({
        slot: 'storage',
        x: sideX,
        y: ssdY,
        w: sideW,
        h: ssdH,
        priority: 5,
        label: storage ? `${cur.spec.storageCount}× ${storage.name}` : 'Sin SSD',
      });

      // PSU block(s) (bottom-right)
      const psuY = ssdY + ssdH + 10;
      const psuH = Math.max(40, inY + inH - psuY - 6);
      ctx.fillStyle = psu ? '#1F2937' : '#0F172A';
      ctx.strokeStyle = psu ? PALETTE.energy : hexToRgba(PALETTE.muted, 0.35);
      ctx.lineWidth = 1.5;
      ctx.fillRect(sideX, psuY, sideW, psuH);
      ctx.strokeRect(sideX, psuY, sideW, psuH);

      if (psu) {
        const unitCount = Math.min(maxPsuBays, Math.max(1, cur.spec.psuCount));
        const unitW = Math.floor((sideW - 12 - (unitCount - 1) * 4) / unitCount);
        for (let p = 0; p < unitCount; p++) {
          const px = sideX + 6 + p * (unitW + 4);
          ctx.fillStyle = '#374151';
          ctx.fillRect(px, psuY + 6, unitW, psuH - 12);
          drawFan(
            ctx,
            px + unitW / 2,
            psuY + psuH / 2,
            Math.max(7, Math.min(unitW * 0.36, (psuH - 18) * 0.42)),
            timeMs * 0.006 + p,
            '#64748B',
            hexToRgba(PALETTE.energy, 0.45),
          );
        }

        // Yellow/black braided power cable harness routing from PSU to GPUs
        ctx.strokeStyle = PALETTE.energy;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sideX, psuY + psuH * 0.4);
        ctx.lineTo(gpuBayX + gpuBayW - 8, gpuBayY + Math.min(gpuBayH - 10, 20));
        ctx.stroke();

        ctx.strokeStyle = '#18181B';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sideX, psuY + psuH * 0.4);
        ctx.lineTo(gpuBayX + gpuBayW - 8, gpuBayY + Math.min(gpuBayH - 10, 20));
        ctx.stroke();
        ctx.setLineDash([]);
      }

      boxes.push({
        slot: 'psu',
        x: sideX,
        y: psuY,
        w: sideW,
        h: psuH,
        priority: 5,
        label: psu ? `${cur.spec.psuCount}× ${psu.brand} ${psu.name}` : 'Sin fuente PSU',
      });

      // Thermal heat tint overlay when hot
      if (displayTemp > 72) {
        const heatRatio = Math.min(1, (displayTemp - 72) / 26);
        const pulse = 0.78 + 0.22 * Math.sin(timeMs * 0.006);
        const hGrad = ctx.createRadialGradient(
          gpuBayX + gpuBayW * 0.45,
          gpuBayY + gpuBayH * 0.45,
          10,
          gpuBayX + gpuBayW * 0.45,
          gpuBayY + gpuBayH * 0.45,
          Math.max(gpuBayW, gpuBayH) * 0.75,
        );
        const col = displayTemp > 86 ? PALETTE.danger : PALETTE.energy;
        hGrad.addColorStop(0, hexToRgba(col, 0.28 * heatRatio * pulse));
        hGrad.addColorStop(1, hexToRgba(col, 0));
        ctx.fillStyle = hGrad;
        ctx.fillRect(chX, chY, chW, chH);
      }

      // Fault / Invalid sparks overlay
      if (!cur.valid || cur.faulted) {
        const flash = 0.55 + 0.45 * Math.sin(timeMs * 0.012);
        ctx.strokeStyle = hexToRgba(PALETTE.danger, flash);
        ctx.lineWidth = 2.5;
        ctx.strokeRect(chX - 2, chY - 2, chW + 4, chH + 4);

        for (let sp = 0; sp < 5; sp++) {
          const t = (timeMs * 0.0018 + sp * 0.21) % 1;
          const sx = chX + chW * (0.2 + ((sp * 0.17) % 0.65));
          const sy = chY + chH * (0.35 + ((sp * 0.23) % 0.4)) - t * 18;
          ctx.fillStyle = hexToRgba(sp % 2 === 0 ? PALETTE.danger : PALETTE.energy, 1 - t);
          ctx.fillRect(snapPixel(sx), snapPixel(sy), 3, 3);
        }
      }

      // Active / Hover slot highlight outline
      const highlightSlot = hoveredSlotRef.current ?? cur.effectiveSlot;
      if (highlightSlot) {
        const target = boxes.find((b) => b.slot === highlightSlot);
        if (target) {
          const isSelected = target.slot === cur.effectiveSlot;
          const color = isSelected ? PALETTE.compute : PALETTE.money;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = isSelected ? 2.5 : 1.5;
          if (!isSelected) ctx.setLineDash([4, 3]);
          ctx.strokeRect(target.x - 2, target.y - 2, target.w + 4, target.h + 4);
          ctx.restore();

          // Corner tooltip pill
          const label = `${SLOT_LABELS[target.slot]} · ${target.label}`;
          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = Math.ceil(ctx.measureText(label).width) + 14;
          const lx = chX + 6;
          const ly = chY + chH - 22;
          ctx.fillStyle = hexToRgba(PALETTE.bg, 0.92);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(lx, ly, Math.min(tw, chW - 12), 17, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = PALETTE.text;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, lx + 7, ly + 8.5, chW - 26);
        }
      }

      // Status strip at top-right corner of frame
      const statusText = cur.faulted
        ? 'FAULT'
        : !cur.valid
          ? 'CHECK'
          : `${Math.round(cur.stats.computeTflops)} TF · ${cur.stats.vramGb} GB VRAM`;
      const statusColor = cur.faulted || !cur.valid ? PALETTE.danger : PALETTE.money;
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const sw = Math.ceil(ctx.measureText(statusText).width) + 12;
      const sx = chX + chW - sw - 6;
      const sy = Math.max(4, chY - 21);
      ctx.fillStyle = hexToRgba(PALETTE.bg, 0.88);
      ctx.strokeStyle = statusColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, 16, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = statusColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(statusText, sx + sw / 2, sy + 8);

      hitBoxesRef.current = boxes;
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const pickSlotAt = (e: MouseEvent<HTMLCanvasElement>): ComponentSlot | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sorted = [...hitBoxesRef.current].sort((a, b) => b.priority - a.priority);
    for (const box of sorted) {
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
        return box.slot;
      }
    }
    return null;
  };

  const handleMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    hoveredSlotRef.current = pickSlotAt(e);
  };

  const handleMouseLeave = () => {
    hoveredSlotRef.current = null;
  };

  const handleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const slot = pickSlotAt(e);
    if (!slot) return;
    setSelectedLocal(slot);
    onSlotSelect?.(slot);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full min-h-[240px] overflow-hidden rounded-lg border border-[#25324D] bg-[#0B1020] ${className || 'h-full'}`}
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block h-full w-full cursor-pointer pixelated"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
      />
    </div>
  );
}
