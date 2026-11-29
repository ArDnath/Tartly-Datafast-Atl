'use client';

import { useEffect, useRef } from 'react';
import styles from './OnboardingGlobe.module.css';

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const DEG = Math.PI / 180;

const LEVELS = 7;
const TILT = -0.32;
const ROTATE_SPEED = 0.11;

const LATTICE_PER_AREA = 14;
const LATTICE_MIN = 8000;
const LATTICE_MAX = 24000;
const OCEAN_STRIDE = 8;

const MASK_W = 1024;
const MASK_H = 512;
const COAST_MAX = 5000;
const MAP_FILE = '/datamaps.world.json';

const ARC_INTERVAL = 0.32;
const MAX_ARCS = 16;
const ARC_TAIL = 15;
const ARC_STEP = 0.022;
const ARC_HUMP = 0.26;

const PING_LIFE = 1.3;
const PING_REACH = 22;
const PING_MAX = 32;

interface Palette {
  oceanRgb: string;
  landRgb: string;
  coastRgb: string;
  rimRgb: string;
  arcRgb: string;
  pingRgb: string;
  oceanAlpha: [number, number];
  landAlpha: [number, number];
  coastAlpha: [number, number];
  atmosphere: number;
  limb: number;
  disc: number;
}

const PALETTE: { dark: Palette; light: Palette } = {
  dark: {
    oceanRgb: '112, 76, 214',
    landRgb: '203, 188, 255',
    coastRgb: '240, 235, 255',
    rimRgb: '150, 110, 255',
    arcRgb: '224, 214, 255',
    pingRgb: '236, 128, 255',
    oceanAlpha: [0.05, 0.16],
    landAlpha: [0.34, 0.96],
    coastAlpha: [0.22, 0.96],
    atmosphere: 0.16,
    limb: 0.24,
    disc: 0.05,
  },
  light: {
    oceanRgb: '150, 122, 240',
    landRgb: '88, 21, 214',
    coastRgb: '58, 10, 168',
    rimRgb: '98, 25, 243',
    arcRgb: '106, 29, 240',
    pingRgb: '168, 30, 190',
    oceanAlpha: [0.08, 0.2],
    landAlpha: [0.3, 0.82],
    coastAlpha: [0.26, 0.92],
    atmosphere: 0.1,
    limb: 0.18,
    disc: 0.04,
  },
};

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function parseColor(value: string): number {
  const input = value.trim();
  const hex = input.match(/#([0-9a-f]{3,8})/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return Number.parseInt(h.slice(0, 6), 16);
  }
  const rgb = input.match(/rgba?\(([^)]+)\)/i);
  if (rgb) {
    const [r = 0, g = 0, b = 0] = rgb[1].split(',').map(part => Number.parseFloat(part));
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
  }
  return 0x1f1f1f;
}

function isDarkBackground(value: string): boolean {
  const packed = parseColor(value);
  const r = (packed >> 16) & 0xff;
  const g = (packed >> 8) & 0xff;
  const b = packed & 0xff;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}

interface GeoGeometry {
  type: string;
  coordinates: number[][][] | number[][][][];
}

/** Rasterise the country polygons onto an equirectangular land/ocean mask (1 = land). */
function buildLandMask(geo: { features?: { geometry?: GeoGeometry | null }[] }): Uint8Array | null {
  const canvas = document.createElement('canvas');
  canvas.width = MASK_W;
  canvas.height = MASK_H;
  const mctx = canvas.getContext('2d');
  if (!mctx) return null;
  mctx.fillStyle = '#fff';
  mctx.strokeStyle = '#fff';
  mctx.lineWidth = 1;

  const drawRing = (ring: number[][]) => {
    let pen = false;
    let prevLon = 0;
    for (let i = 0; i < ring.length; i += 1) {
      const lon = ring[i][0];
      const lat = ring[i][1];
      const x = ((lon + 180) / 360) * MASK_W;
      const y = ((90 - lat) / 180) * MASK_H;
      if (pen && Math.abs(lon - prevLon) > 180) pen = false;
      if (pen) mctx.lineTo(x, y);
      else mctx.moveTo(x, y);
      pen = true;
      prevLon = lon;
    }
  };

  for (const feature of geo.features ?? []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons = (geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates
        : []) as unknown as number[][][][];
    for (const polygon of polygons) {
      mctx.beginPath();
      for (const ring of polygon) drawRing(ring);
      mctx.closePath();
      mctx.fill('evenodd');
      mctx.stroke();
    }
  }

  const { data } = mctx.getImageData(0, 0, MASK_W, MASK_H);
  const mask = new Uint8Array(MASK_W * MASK_H);
  for (let i = 0; i < mask.length; i += 1) {
    mask[i] = data[i * 4 + 3] > 128 ? 1 : 0;
  }
  return mask;
}

/** Unit vectors for the land/water boundary pixels (longitude wraps; the antimeridian and pole seams are skipped). */
function buildCoast(mask: Uint8Array): Float32Array<ArrayBuffer> {
  const at = (x: number, y: number) => {
    if (y < 0 || y >= MASK_H) return 0;
    const xx = ((x % MASK_W) + MASK_W) % MASK_W;
    return mask[y * MASK_W + xx];
  };

  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (let y = 1; y < MASK_H - 1; y += 1) {
    for (let x = 1; x < MASK_W - 1; x += 1) {
      if (mask[y * MASK_W + x] !== 1) continue;
      if (at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1)) continue;
      const lonR = (((x + 0.5) / MASK_W) * 360 - 180) * DEG;
      const latR = (90 - ((y + 0.5) / MASK_H) * 180) * DEG;
      const cl = Math.cos(latR);
      xs.push(cl * Math.sin(lonR));
      ys.push(Math.sin(latR));
      zs.push(cl * Math.cos(lonR));
    }
  }

  const total = xs.length;
  const stride = Math.max(1, Math.ceil(total / COAST_MAX));
  const kept = Math.ceil(total / stride);
  const out = new Float32Array(kept * 3);
  let w = 0;
  for (let i = 0; i < total; i += stride) {
    out[w] = xs[i];
    out[w + 1] = ys[i];
    out[w + 2] = zs[i];
    w += 3;
  }
  return out;
}

interface Arc {
  a: [number, number, number];
  b: [number, number, number];
  omega: number;
  born: number;
  life: number;
  pingedA: boolean;
  pingedB: boolean;
}

interface Ping {
  vec: [number, number, number];
  born: number;
  source: boolean;
}

export function OnboardingGlobe() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Land points (dense) and ocean points (thinned) live in separate sets so continents read denser.
    let lx = new Float32Array(0);
    let ly = new Float32Array(0);
    let lz = new Float32Array(0);
    let lsx = new Float32Array(0);
    let lsy = new Float32Array(0);
    let llv = new Uint8Array(0);
    let lCnt = 0;

    let ox = new Float32Array(0);
    let oy = new Float32Array(0);
    let oz = new Float32Array(0);
    let osx = new Float32Array(0);
    let osy = new Float32Array(0);
    let olv = new Uint8Array(0);
    let oCnt = 0;

    // Coastline: interlaced unit vectors (x,y,z per point).
    let coast = new Float32Array(0);
    let csx = new Float32Array(0);
    let csy = new Float32Array(0);
    let clv = new Uint8Array(0);
    let cCnt = 0;

    let mask: Uint8Array | null = null;

    let width = 1;
    let height = 1;
    let cx = 0;
    let cy = 0;
    let radius = 1;
    let lattice = 0;
    let rotY = 0;
    let time = 0;
    let spawnTimer = 0;
    let raf = 0;
    let last = 0;
    let lastCosY = 1;
    let lastSinY = 0;
    let lastCosT = 1;
    let lastSinT = 0;

    let oceanStyle: string[] = [];
    let landStyle: string[] = [];
    let coastStyle: string[] = [];
    let oceanSize: number[] = [];
    let landSize: number[] = [];
    let coastSize: number[] = [];
    let rimRgb = '150, 110, 255';
    let arcRgb = '224, 214, 255';
    let pingRgb = '236, 128, 255';
    let atmosphere = 0.16;
    let limb = 0.24;
    let disc = 0.05;

    const arcs: Arc[] = [];
    const pings: Ping[] = [];
    const reducedQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reduced = reducedQuery ? reducedQuery.matches : false;

    function isLandAt(lonRad: number, latRad: number) {
      if (!mask) return false;
      let lonDeg = lonRad / DEG;
      lonDeg = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
      const x = Math.min(MASK_W - 1, Math.max(0, Math.floor(((lonDeg + 180) / 360) * MASK_W)));
      const y = Math.min(MASK_H - 1, Math.max(0, Math.floor(((90 - latRad / DEG) / 180) * MASK_H)));
      return mask[y * MASK_W + x] === 1;
    }

    function buildPoints(total: number) {
      lattice = total;
      const LX: number[] = [];
      const LY: number[] = [];
      const LZ: number[] = [];
      const OX: number[] = [];
      const OY: number[] = [];
      const OZ: number[] = [];
      let ocean = 0;
      for (let i = 0; i < total; i += 1) {
        const y = 1 - (i / (total - 1)) * 2;
        const ring = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = i * GOLDEN_ANGLE;
        const x = Math.cos(theta) * ring;
        const z = Math.sin(theta) * ring;
        const land = isLandAt(Math.atan2(x, z), Math.asin(Math.min(1, Math.max(-1, y))));
        if (land) {
          LX.push(x);
          LY.push(y);
          LZ.push(z);
        } else if (ocean++ % OCEAN_STRIDE === 0) {
          OX.push(x);
          OY.push(y);
          OZ.push(z);
        }
      }

      lx = Float32Array.from(LX);
      ly = Float32Array.from(LY);
      lz = Float32Array.from(LZ);
      lCnt = lx.length;
      lsx = new Float32Array(lCnt);
      lsy = new Float32Array(lCnt);
      llv = new Uint8Array(lCnt);

      ox = Float32Array.from(OX);
      oy = Float32Array.from(OY);
      oz = Float32Array.from(OZ);
      oCnt = ox.length;
      osx = new Float32Array(oCnt);
      osy = new Float32Array(oCnt);
      olv = new Uint8Array(oCnt);

      coast = mask ? buildCoast(mask) : new Float32Array(0);
      cCnt = coast.length / 3;
      csx = new Float32Array(cCnt);
      csy = new Float32Array(cCnt);
      clv = new Uint8Array(cCnt);
    }

    function readPalette() {
      const bg =
        getComputedStyle(document.documentElement).getPropertyValue('--talivia-app-background') ||
        '#1f1f1f';
      const palette = isDarkBackground(bg) ? PALETTE.dark : PALETTE.light;
      oceanStyle = [];
      landStyle = [];
      coastStyle = [];
      oceanSize = [];
      landSize = [];
      coastSize = [];
      for (let l = 0; l < LEVELS; l += 1) {
        const d = l / (LEVELS - 1);
        const a = (pair: [number, number]) => lerp(pair[0], pair[1], d).toFixed(3);
        oceanStyle.push(`rgba(${palette.oceanRgb}, ${a(palette.oceanAlpha)})`);
        landStyle.push(`rgba(${palette.landRgb}, ${a(palette.landAlpha)})`);
        coastStyle.push(`rgba(${palette.coastRgb}, ${a(palette.coastAlpha)})`);
        oceanSize.push(0.9 + 0.8 * d);
        landSize.push(1.3 + 1.6 * d);
        coastSize.push(1.1 + 1.1 * d);
      }
      rimRgb = palette.rimRgb;
      arcRgb = palette.arcRgb;
      pingRgb = palette.pingRgb;
      atmosphere = palette.atmosphere;
      limb = palette.limb;
      disc = palette.disc;
    }

    function resize() {
      const rect = host.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, width > 1000 ? 1.5 : 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      radius = Math.min(width * 0.72, height * 0.7);
      cx = width / 2;
      cy = height - radius * 0.5;

      const target = Math.min(
        LATTICE_MAX,
        Math.max(LATTICE_MIN, Math.round((radius * radius) / LATTICE_PER_AREA)),
      );
      if (lattice === 0 || Math.abs(target - lattice) / lattice > 0.12) buildPoints(target);
    }

    /** z of a land point after the current rotation; > 0 means it faces the viewer. */
    function frontZ(i: number) {
      const z1 = -lx[i] * lastSinY + lz[i] * lastCosY;
      return ly[i] * lastSinT + z1 * lastCosT;
    }

    function pickLand(frontOnly: boolean) {
      for (let t = 0; t < 14; t += 1) {
        const i = (Math.random() * lCnt) | 0;
        if (!frontOnly || frontZ(i) > 0.15) return i;
      }
      return (Math.random() * lCnt) | 0;
    }

    function addPing(vec: [number, number, number], source: boolean) {
      if (pings.length >= PING_MAX) pings.shift();
      pings.push({ vec, born: time, source });
    }

    function spawnArc() {
      if (lCnt < 2 || arcs.length >= MAX_ARCS) return;
      const i = pickLand(true);
      let j = pickLand(true);
      for (let t = 0; t < 6 && j === i; t += 1) j = pickLand(true);
      if (j === i) return;
      const a: [number, number, number] = [lx[i], ly[i], lz[i]];
      const b: [number, number, number] = [lx[j], ly[j], lz[j]];
      const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const omega = Math.acos(Math.min(1, Math.max(-1, dot)));
      if (omega < 0.45 || omega > 2.7) return;
      arcs.push({
        a,
        b,
        omega,
        born: time,
        life: 1.2 + omega * 0.5,
        pingedA: false,
        pingedB: false,
      });
    }

    function drawBody() {
      const glow = ctx.createRadialGradient(cx, cy, radius * 0.9, cx, cy, radius * 1.16);
      glow.addColorStop(0, `rgba(${rimRgb}, ${atmosphere})`);
      glow.addColorStop(1, `rgba(${rimRgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.16, 0, TAU);
      ctx.fill();

      const fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      fill.addColorStop(0, `rgba(${rimRgb}, ${disc})`);
      fill.addColorStop(1, `rgba(${rimRgb}, 0)`);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, radius - 0.5), 0, TAU);
      ctx.strokeStyle = `rgba(${rimRgb}, ${limb})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    function project(
      pxa: Float32Array,
      pya: Float32Array,
      pza: Float32Array,
      sxa: Float32Array,
      sya: Float32Array,
      lva: Uint8Array,
      n: number,
      cut: number,
      cosY: number,
      sinY: number,
      cosT: number,
      sinT: number,
    ) {
      for (let i = 0; i < n; i += 1) {
        const x1 = pxa[i] * cosY + pza[i] * sinY;
        const z1 = -pxa[i] * sinY + pza[i] * cosY;
        const y2 = pya[i] * cosT - z1 * sinT;
        const z2 = pya[i] * sinT + z1 * cosT;
        if (z2 <= cut) {
          lva[i] = 0xff;
          continue;
        }
        sxa[i] = cx + x1 * radius;
        sya[i] = cy - y2 * radius;
        lva[i] = Math.min(LEVELS - 1, (z2 * LEVELS) | 0);
      }
    }

    function paint(
      sxa: Float32Array,
      sya: Float32Array,
      lva: Uint8Array,
      n: number,
      stylesList: string[],
      sizesList: number[],
    ) {
      for (let l = 0; l < LEVELS; l += 1) {
        ctx.fillStyle = stylesList[l];
        const size = sizesList[l];
        const half = size / 2;
        for (let i = 0; i < n; i += 1) {
          if (lva[i] !== l) continue;
          ctx.fillRect(sxa[i] - half, sya[i] - half, size, size);
        }
      }
    }

    function drawPoints(cosY: number, sinY: number, cosT: number, sinT: number) {
      project(ox, oy, oz, osx, osy, olv, oCnt, 0.02, cosY, sinY, cosT, sinT);
      project(lx, ly, lz, lsx, lsy, llv, lCnt, 0.02, cosY, sinY, cosT, sinT);
      paint(osx, osy, olv, oCnt, oceanStyle, oceanSize);
      paint(lsx, lsy, llv, lCnt, landStyle, landSize);
    }

    function drawCoast(cosY: number, sinY: number, cosT: number, sinT: number) {
      if (cCnt === 0) return;
      for (let i = 0; i < cCnt; i += 1) {
        const bx = coast[i * 3];
        const by = coast[i * 3 + 1];
        const bz = coast[i * 3 + 2];
        const x1 = bx * cosY + bz * sinY;
        const z1 = -bx * sinY + bz * cosY;
        const y2 = by * cosT - z1 * sinT;
        const z2 = by * sinT + z1 * cosT;
        if (z2 <= 0.04) {
          clv[i] = 0xff;
          continue;
        }
        csx[i] = cx + x1 * radius;
        csy[i] = cy - y2 * radius;
        clv[i] = Math.min(LEVELS - 1, (z2 * LEVELS) | 0);
      }
      paint(csx, csy, clv, cCnt, coastStyle, coastSize);
    }

    function drawArcs(cosY: number, sinY: number, cosT: number, sinT: number) {
      for (let a = arcs.length - 1; a >= 0; a -= 1) {
        const arc = arcs[a];
        const age = time - arc.born;
        if (age >= arc.life) {
          arcs.splice(a, 1);
          continue;
        }
        const progress = age / arc.life;
        if (!arc.pingedA) {
          arc.pingedA = true;
          addPing(arc.a, true);
        }
        if (!arc.pingedB && progress >= 0.82) {
          arc.pingedB = true;
          addPing(arc.b, false);
        }
        const fade = smoothstep(0, 0.14, progress) * (1 - smoothstep(0.7, 1, progress));
        if (fade <= 0.02) continue;
        const sinOmega = Math.sin(arc.omega);
        for (let k = 0; k < ARC_TAIL; k += 1) {
          const t = progress - k * ARC_STEP;
          if (t <= 0 || t > 1) continue;
          const w1 = Math.sin((1 - t) * arc.omega) / sinOmega;
          const w2 = Math.sin(t * arc.omega) / sinOmega;
          const lift = 1 + ARC_HUMP * Math.sin(Math.PI * t);
          const ux = (arc.a[0] * w1 + arc.b[0] * w2) * lift;
          const uy = (arc.a[1] * w1 + arc.b[1] * w2) * lift;
          const uz = (arc.a[2] * w1 + arc.b[2] * w2) * lift;
          const vx = ux * cosY + uz * sinY;
          const vz1 = -ux * sinY + uz * cosY;
          const vy = uy * cosT - vz1 * sinT;
          const vz = uy * sinT + vz1 * cosT;
          if (vz <= 0.03) continue;
          const screenX = cx + vx * radius;
          const screenY = cy - vy * radius;
          const trail = 1 - k / ARC_TAIL;
          const alpha = fade * trail * 0.92;
          if (alpha <= 0.02) continue;
          const size = k === 0 ? 3.1 : 2.3 - trail * 1.1;
          ctx.fillStyle = `rgba(${arcRgb}, ${alpha.toFixed(3)})`;
          ctx.fillRect(screenX - size / 2, screenY - size / 2, size, size);
        }
      }
    }

    /** A dot lands (bright) or departs (dimmer): an expanding ring plus a hot core that fade out. */
    function drawPings(cosY: number, sinY: number, cosT: number, sinT: number) {
      if (pings.length === 0) return;
      for (let idx = pings.length - 1; idx >= 0; idx -= 1) {
        const ping = pings[idx];
        const t = (time - ping.born) / PING_LIFE;
        if (t >= 1) {
          pings.splice(idx, 1);
          continue;
        }
        const bx = ping.vec[0];
        const by = ping.vec[1];
        const bz = ping.vec[2];
        const x1 = bx * cosY + bz * sinY;
        const z1 = -bx * sinY + bz * cosY;
        const y2 = by * cosT - z1 * sinT;
        const z2 = by * sinT + z1 * cosT;
        if (z2 <= 0.04) continue;
        const px = cx + x1 * radius;
        const py = cy - y2 * radius;
        const eased = 1 - (1 - t) * (1 - t);
        const reach = ping.source ? PING_REACH * 0.62 : PING_REACH;
        const peak = ping.source ? 0.6 : 1;
        const alpha = (1 - t) * (1 - t) * peak;
        if (alpha <= 0.02) continue;

        ctx.beginPath();
        ctx.arc(px, py, 2.6 + eased * reach, 0, TAU);
        ctx.strokeStyle = `rgba(${pingRgb}, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px, py, 2.4 * (1 - t) + 0.6, 0, TAU);
        ctx.fillStyle = `rgba(${pingRgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
    }

    function render() {
      ctx.clearRect(0, 0, width, height);
      drawBody();
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosT = Math.cos(TILT);
      const sinT = Math.sin(TILT);
      lastCosY = cosY;
      lastSinY = sinY;
      lastCosT = cosT;
      lastSinT = sinT;
      drawPoints(cosY, sinY, cosT, sinT);
      drawCoast(cosY, sinY, cosT, sinT);
      drawArcs(cosY, sinY, cosT, sinT);
      drawPings(cosY, sinY, cosT, sinT);
    }

    function tick(ts: number) {
      if (!last) last = ts;
      let dt = (ts - last) / 1000;
      last = ts;
      if (dt > 0.1) dt = 0.1;
      time += dt;
      rotY += ROTATE_SPEED * dt;
      spawnTimer += dt;
      if (spawnTimer >= ARC_INTERVAL) {
        spawnTimer = 0;
        spawnArc();
      }
      render();
      raf = requestAnimationFrame(tick);
    }

    function start() {
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    }

    function stop() {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
    }

    function onVisibility() {
      if (document.hidden) stop();
      else if (!reduced) start();
    }

    function onReduced() {
      reduced = reducedQuery ? reducedQuery.matches : false;
      if (reduced) {
        stop();
        render();
      } else {
        start();
      }
    }

    readPalette();
    resize();
    if (reduced) render();
    else start();

    fetch(MAP_FILE)
      .then(response => (response.ok ? response.json() : null))
      .then(geo => {
        if (!geo) return;
        mask = buildLandMask(geo);
        if (!mask) return;
        buildPoints(lattice || Math.round((radius * radius) / LATTICE_PER_AREA));
        if (reduced) render();
      })
      .catch(() => {
        // The bare dot-sphere is a fine fallback if the map data is unavailable.
      });

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            if (reduced) render();
          })
        : null;
    observer?.observe(host);

    const themeObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            readPalette();
            if (reduced) render();
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });

    document.addEventListener('visibilitychange', onVisibility);
    reducedQuery?.addEventListener?.('change', onReduced);

    return () => {
      stop();
      observer?.disconnect();
      themeObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reducedQuery?.removeEventListener?.('change', onReduced);
    };
  }, []);

  return (
    <div ref={hostRef} className={styles.root} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.canvas} />
    </div>
  );
}

export default OnboardingGlobe;
