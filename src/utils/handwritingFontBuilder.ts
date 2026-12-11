import { Font, Glyph, Path as OpenTypePath } from 'opentype.js';
import type { Point2D } from './graphTikz';

/**
 * Normalized drawing box geometry [0..1] x [0..1]
 */
export const GUIDE_ASCENDER_Y = 0.14;
export const GUIDE_XHEIGHT_Y = 0.44;
export const GUIDE_BASELINE_Y = 0.76;
export const GUIDE_DESCENDER_Y = 0.96;

export interface PenStroke {
  points: Point2D[]; // normalized [0..1] x [0..1]
  radius: number; // normalized stroke half-width, e.g. 0.022
}

export interface GlyphDrawing {
  strokes: PenStroke[];
  /** Optional closed vector contours (from scanned A4 sheet tracing), normalized [0..1] x [0..1] */
  contours?: Point2D[][];
}

/**
 * Maps character string (e.g. 'а') -> array of up to 3 variants [v0, v1, v2].
 */
export type HandwritingGlyphMap = Record<string, Array<GlyphDrawing | null>>;

export interface CharGroup {
  id: string;
  label: string;
  chars: string[];
}

export const CHAR_GROUPS: CharGroup[] = [
  {
    id: 'ru-lower',
    label: 'Русские строчные',
    chars: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'.split(''),
  },
  {
    id: 'ru-upper',
    label: 'Русские заглавные',
    chars: 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'.split(''),
  },
  {
    id: 'digits-math',
    label: 'Цифры и знаки',
    chars: '0123456789.,!?:;-+=()/*'.split(''),
  },
  {
    id: 'en-lower',
    label: 'Латиница (a–z)',
    chars: 'abcdefghijklmnopqrstuvwxyz'.split(''),
  },
  {
    id: 'en-upper',
    label: 'Латиница (A–Z)',
    chars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  },
];

/**
 * Sheet character layout for printable A4 handwriting scan template (88 most essential chars).
 */
export const PRINTABLE_SHEET_CHARS: string[] = [
  ...'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'.split(''),
  ...'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'.split(''),
  ...'0123456789.,!?:;-+=()'.split(''),
];

/**
 * Deterministic PUA codepoint mapping for alternate variants (v1, v2).
 * Matches the Lua variant rotator in templates.ts!
 */
export function getVariantCodepoint(ch: string, variantIdx: number): number | null {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return null;
  if (variantIdx === 0) return cp;
  if (variantIdx === 1) {
    if (cp >= 0x0021 && cp <= 0x007e) return 0xe000 + (cp - 0x0020);
    if (cp >= 0x0400 && cp <= 0x045f) return 0xe100 + (cp - 0x0400);
  }
  if (variantIdx === 2) {
    if (cp >= 0x0021 && cp <= 0x007e) return 0xe200 + (cp - 0x0020);
    if (cp >= 0x0400 && cp <= 0x045f) return 0xe300 + (cp - 0x0400);
  }
  return null;
}

export function isDrawingEmpty(drawing: GlyphDrawing | null | undefined): boolean {
  if (!drawing) return true;
  const hasStrokes = drawing.strokes.some((s) => s.points.length > 0);
  const hasContours = Boolean(drawing.contours && drawing.contours.some((c) => c.length >= 3));
  return !hasStrokes && !hasContours;
}

// ================= STROKE-TO-CLOSED-OUTLINE VECTORIZER =================

const FONT_UNITS_SCALE = 1050;

function toFontCoords(p: Point2D): Point2D {
  return {
    x: p.x * FONT_UNITS_SCALE,
    y: (GUIDE_BASELINE_Y - p.y) * FONT_UNITS_SCALE,
  };
}

function smoothPolyline(pts: Point2D[]): Point2D[] {
  if (pts.length <= 2) return pts;
  const out: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    out.push({
      x: (pts[i - 1].x + 2 * pts[i].x + pts[i + 1].x) / 4,
      y: (pts[i - 1].y + 2 * pts[i].y + pts[i + 1].y) / 4,
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function dedupeNearby(pts: Point2D[], minDist: number): Point2D[] {
  if (pts.length === 0) return [];
  const out: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const last = out[out.length - 1];
    if (Math.hypot(pts[i].x - last.x, pts[i].y - last.y) >= minDist) {
      out.push(pts[i]);
    }
  }
  if (pts.length > 1) {
    const end = pts[pts.length - 1];
    const last = out[out.length - 1];
    if (Math.hypot(end.x - last.x, end.y - last.y) > 0.5) {
      out.push(end);
    }
  }
  return out;
}

function buildDotPolygon(center: Point2D, r: number, segments = 12): Point2D[] {
  const poly: Point2D[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (2 * Math.PI * i) / segments;
    poly.push({
      x: center.x + Math.cos(angle) * r,
      y: center.y + Math.sin(angle) * r,
    });
  }
  return poly;
}

/**
 * Expands a single open pen stroke into a closed outline polygon with rounded endcaps
 * in font coordinates (Y pointing up).
 */
export function expandStrokeToFontContour(stroke: PenStroke): Point2D[] {
  const fontPts = dedupeNearby(
    smoothPolyline(stroke.points.map(toFontCoords)),
    4.0
  );
  const r = Math.max(10, stroke.radius * FONT_UNITS_SCALE);

  if (fontPts.length === 0) return [];
  if (fontPts.length === 1) {
    return buildDotPolygon(fontPts[0], r * 1.05, 12);
  }

  const leftSide: Point2D[] = [];
  const rightSide: Point2D[] = [];

  for (let i = 0; i < fontPts.length; i++) {
    const prev = fontPts[Math.max(0, i - 1)];
    const next = fontPts[Math.min(fontPts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    // Left normal (-dy/len, dx/len)
    const nx = -dy / len;
    const ny = dx / len;

    leftSide.push({ x: fontPts[i].x + nx * r, y: fontPts[i].y + ny * r });
    rightSide.push({ x: fontPts[i].x - nx * r, y: fontPts[i].y - ny * r });
  }

  // Semicircular endcap at the end of stroke
  const pEnd = fontPts[fontPts.length - 1];
  const pEndPrev = fontPts[fontPts.length - 2];
  const endAngle = Math.atan2(pEnd.y - pEndPrev.y, pEnd.x - pEndPrev.x);
  const endCap: Point2D[] = [];
  const capSteps = 5;
  for (let k = 1; k < capSteps; k++) {
    const a = endAngle + Math.PI / 2 - (Math.PI * k) / capSteps;
    endCap.push({ x: pEnd.x + Math.cos(a) * r, y: pEnd.y + Math.sin(a) * r });
  }

  // Semicircular endcap at the start of stroke
  const pStart = fontPts[0];
  const pStartNext = fontPts[1];
  const startAngle = Math.atan2(pStart.y - pStartNext.y, pStart.x - pStartNext.x);
  const startCap: Point2D[] = [];
  for (let k = 1; k < capSteps; k++) {
    const a = startAngle + Math.PI / 2 - (Math.PI * k) / capSteps;
    startCap.push({ x: pStart.x + Math.cos(a) * r, y: pStart.y + Math.sin(a) * r });
  }

  return [...leftSide, ...endCap, ...rightSide.reverse(), ...startCap];
}

function appendContourToPath(
  pathObj: OpenTypePath,
  contour: Point2D[],
  shiftX: number
): void {
  if (contour.length < 3) return;
  const rx = (v: number) => Math.round(v - shiftX);
  const ry = (v: number) => Math.round(v);

  pathObj.moveTo(rx(contour[0].x), ry(contour[0].y));
  for (let i = 1; i < contour.length; i++) {
    pathObj.lineTo(rx(contour[i].x), ry(contour[i].y));
  }
  pathObj.close();
}

function glyphNameForCodepoint(cp: number): string {
  if (cp === 0x0020) return 'space';
  return `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

export interface CompiledFontOutput {
  otfBytes: Uint8Array;
  charCount: number;
  variantGlyphCount: number;
}

/**
 * Compiles all drawn characters and their variants (v0, v1, v2) into a real OpenType (.otf) font.
 */
export function compileHandwritingOtf(
  familyName: string,
  glyphMap: HandwritingGlyphMap
): CompiledFontOutput {
  const glyphs: Glyph[] = [];

  // 1. Required .notdef glyph
  const notdefPath = new OpenTypePath();
  notdefPath.moveTo(80, 0);
  notdefPath.lineTo(80, 680);
  notdefPath.lineTo(460, 680);
  notdefPath.lineTo(460, 0);
  notdefPath.close();
  glyphs.push(
    new Glyph({
      name: '.notdef',
      unicode: 0,
      advanceWidth: 540,
      path: notdefPath,
    })
  );

  // 2. Space glyph (U+0020)
  glyphs.push(
    new Glyph({
      name: 'space',
      unicode: 0x0020,
      advanceWidth: 360,
      path: new OpenTypePath(),
    })
  );

  let charCount = 0;
  let variantGlyphCount = 0;
  const usedCodepoints = new Set<number>([0, 0x0020]);

  for (const [ch, variants] of Object.entries(glyphMap)) {
    if (!variants || variants.length === 0) continue;

    // Collect non-empty variants (if user drew v1 without v0, promote first non-empty to primary v0!)
    const nonEmpty = variants.filter((d): d is GlyphDrawing => !isDrawingEmpty(d));
    if (nonEmpty.length === 0) continue;
    charCount++;

    nonEmpty.forEach((drawing, vIdx) => {
      if (vIdx > 2) return;
      const cp = getVariantCodepoint(ch, vIdx);
      if (cp === null || usedCodepoints.has(cp)) return;
      usedCodepoints.add(cp);

      const fontContours: Point2D[][] = [];
      for (const stroke of drawing.strokes) {
        const c = expandStrokeToFontContour(stroke);
        if (c.length >= 3) fontContours.push(c);
      }
      if (drawing.contours) {
        for (const normContour of drawing.contours) {
          if (normContour.length >= 3) {
            fontContours.push(normContour.map(toFontCoords));
          }
        }
      }
      if (fontContours.length === 0) return;

      let minX = Infinity;
      let maxX = -Infinity;
      for (const c of fontContours) {
        for (const p of c) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
        }
      }

      const lsb = 48;
      const rsb = 56;
      const shiftX = minX - lsb;
      const advanceWidth = Math.max(180, Math.round(maxX - minX + lsb + rsb));

      const pathObj = new OpenTypePath();
      for (const c of fontContours) {
        appendContourToPath(pathObj, c, shiftX);
      }

      glyphs.push(
        new Glyph({
          name: glyphNameForCodepoint(cp),
          unicode: cp,
          advanceWidth,
          leftSideBearing: lsb,
          path: pathObj,
        })
      );
      variantGlyphCount++;
    });
  }

  const safeFamily = familyName.replace(/[^\w\s-]/g, '').trim() || 'MyHandwriting';

  // Ensure hyphen (U+002D) exists so LuaTeX line-breaking never logs missing-hyphen warnings
  if (!usedCodepoints.has(0x002d)) {
    const hyphenPath = new OpenTypePath();
    hyphenPath.moveTo(60, 240);
    hyphenPath.lineTo(280, 245);
    hyphenPath.lineTo(280, 200);
    hyphenPath.lineTo(60, 195);
    hyphenPath.close();
    glyphs.push(
      new Glyph({
        name: 'hyphen',
        unicode: 0x002d,
        advanceWidth: 340,
        leftSideBearing: 60,
        path: hyphenPath,
      })
    );
  }

  const font = new Font({
    familyName: safeFamily,
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 820,
    descender: -240,
    glyphs,
  });

  const arrayBuf = font.toArrayBuffer();
  return {
    otfBytes: new Uint8Array(arrayBuf),
    charCount,
    variantGlyphCount,
  };
}

// ================= PRINTABLE A4 SHEET GENERATOR & SCAN VECTORIZER =================

const SHEET_COLS = 8;
const SHEET_ROWS = Math.ceil(PRINTABLE_SHEET_CHARS.length / SHEET_COLS); // 11 rows

/**
 * Generates a high-resolution A4 PNG template sheet (1654 x 2339 px @ 200 DPI)
 * with 4 registration corner markers and pale-blue baseline guides inside every cell.
 */
export function renderPrintableSheetDataUrl(): string {
  const W = 1654;
  const H = 2339;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('Overleaf Without Limits — Бланк вашего почерка', 90, 82);
  ctx.fillStyle = '#64748b';
  ctx.font = '20px sans-serif';
  ctx.fillText(
    'Напишите каждый символ тёмной ручкой внутри ячейки (ориентируясь на голубую линию строки), затем сфотографируйте или отсканируйте лист.',
    90,
    118
  );

  // Grid region
  const gridX = 90;
  const gridY = 170;
  const gridW = W - 180;
  const gridH = H - 250;
  const cellW = gridW / SHEET_COLS;
  const cellH = gridH / SHEET_ROWS;
  const labelH = 34;

  // 4 black corner registration squares
  const mk = 24;
  ctx.fillStyle = '#000000';
  ctx.fillRect(gridX - 36, gridY - 36, mk, mk);
  ctx.fillRect(gridX + gridW + 12, gridY - 36, mk, mk);
  ctx.fillRect(gridX - 36, gridY + gridH + 12, mk, mk);
  ctx.fillRect(gridX + gridW + 12, gridY + gridH + 12, mk, mk);

  // Cells
  for (let idx = 0; idx < PRINTABLE_SHEET_CHARS.length; idx++) {
    const r = Math.floor(idx / SHEET_COLS);
    const c = idx % SHEET_COLS;
    const x = gridX + c * cellW;
    const y = gridY + r * cellH;

    // Header label bar (pale blue so threshold ignores it)
    ctx.fillStyle = '#eff6ff';
    ctx.fillRect(x, y, cellW, labelH);

    // Cell border (pale blue)
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, cellW, cellH);

    // Character label
    ctx.fillStyle = '#1d4ed8';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(PRINTABLE_SHEET_CHARS[idx], x + cellW / 2, y + labelH / 2 + 1);

    // Writing area pale-blue x-height & baseline guides
    const drawY = y + labelH;
    const drawH = cellH - labelH;
    ctx.strokeStyle = '#bfdbfe';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(x + 8, drawY + drawH * GUIDE_XHEIGHT_Y);
    ctx.lineTo(x + cellW - 8, drawY + drawH * GUIDE_XHEIGHT_Y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = '#93c5fd';
    ctx.beginPath();
    ctx.moveTo(x + 8, drawY + drawH * GUIDE_BASELINE_Y);
    ctx.lineTo(x + cellW - 8, drawY + drawH * GUIDE_BASELINE_Y);
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}

// ================= PURE-JS MARCHING SQUARES SCAN CONTOUR TRACER =================

function rdpContour(pts: Point2D[], eps: number): Point2D[] {
  if (pts.length <= 3) return pts;
  let maxD = 0;
  let idx = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < pts.length - 1; i++) {
    let d: number;
    if (lenSq === 0) {
      d = Math.hypot(pts[i].x - a.x, pts[i].y - a.y);
    } else {
      const t = ((pts[i].x - a.x) * dx + (pts[i].y - a.y) * dy) / lenSq;
      d = Math.hypot(pts[i].x - (a.x + t * dx), pts[i].y - (a.y + t * dy));
    }
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }

  if (maxD > eps) {
    const left = rdpContour(pts.slice(0, idx + 1), eps);
    const right = rdpContour(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

function rdpClosedLoop(loop: Point2D[], eps: number): Point2D[] {
  if (loop.length <= 4) return loop;
  // Drop duplicate closing endpoint before finding the farthest point from loop[0]
  const pts =
    Math.hypot(loop[0].x - loop[loop.length - 1].x, loop[0].y - loop[loop.length - 1].y) < 1e-6
      ? loop.slice(0, -1)
      : loop;
  if (pts.length <= 3) return pts;

  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }

  const half1 = rdpContour(pts.slice(0, farIdx + 1), eps);
  const half2 = rdpContour([...pts.slice(farIdx), pts[0]], eps);
  return [...half1.slice(0, -1), ...half2.slice(0, -1)];
}

function traceBinaryMaskContours(mask: Uint8Array, w: number, h: number): Point2D[][] {
  // Collect directed Marching Squares segments between dark pixels (1) and light pixels (0)
  const segMap = new Map<string, Point2D[]>();
  const keyOf = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
    const k = keyOf(x1, y1);
    const arr = segMap.get(k);
    if (arr) arr.push({ x: x2, y: y2 });
    else segMap.set(k, [{ x: x2, y: y2 }]);
  };

  const at = (x: number, y: number) =>
    x >= 0 && x < w && y >= 0 && y < h ? mask[y * w + x] : 0;

  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = at(x, y);
      const tr = at(x + 1, y);
      const br = at(x + 1, y + 1);
      const bl = at(x, y + 1);
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;

      const top = { x: x + 0.5, y: y };
      const right = { x: x + 1, y: y + 0.5 };
      const bottom = { x: x + 0.5, y: y + 1 };
      const left = { x: x, y: y + 0.5 };

      switch (code) {
        case 1: addSeg(left.x, left.y, bottom.x, bottom.y); break;
        case 2: addSeg(bottom.x, bottom.y, right.x, right.y); break;
        case 3: addSeg(left.x, left.y, right.x, right.y); break;
        case 4: addSeg(right.x, right.y, top.x, top.y); break;
        case 5:
          addSeg(left.x, left.y, top.x, top.y);
          addSeg(right.x, right.y, bottom.x, bottom.y);
          break;
        case 6: addSeg(bottom.x, bottom.y, top.x, top.y); break;
        case 7: addSeg(left.x, left.y, top.x, top.y); break;
        case 8: addSeg(top.x, top.y, left.x, left.y); break;
        case 9: addSeg(top.x, top.y, bottom.x, bottom.y); break;
        case 10:
          addSeg(top.x, top.y, right.x, right.y);
          addSeg(bottom.x, bottom.y, left.x, left.y);
          break;
        case 11: addSeg(top.x, top.y, right.x, right.y); break;
        case 12: addSeg(right.x, right.y, left.x, left.y); break;
        case 13: addSeg(right.x, right.y, bottom.x, bottom.y); break;
        case 14: addSeg(bottom.x, bottom.y, left.x, left.y); break;
      }
    }
  }

  // Stitch directed segments into closed loops
  const loops: Point2D[][] = [];
  for (const [startKey] of segMap) {
    while (true) {
      const nextList = segMap.get(startKey);
      if (!nextList || nextList.length === 0) break;

      const [sx2, sy2] = startKey.split(',').map(Number);
      const loop: Point2D[] = [{ x: sx2 / 2, y: sy2 / 2 }];
      let curr = nextList.pop()!;
      let safety = 0;

      while (safety++ < 4000) {
        loop.push(curr);
        const k = keyOf(curr.x, curr.y);
        if (k === startKey) break;
        const adj = segMap.get(k);
        if (!adj || adj.length === 0) break;
        curr = adj.pop()!;
      }

      if (loop.length >= 6) {
        const simplified = rdpClosedLoop(loop, 0.45);
        if (simplified.length >= 3) {
          loops.push(simplified.map((p) => ({ x: p.x / w, y: p.y / h })));
        }
      }
    }
  }

  return loops;
}

/**
 * Extracts handwritten glyphs from a scanned or photographed A4 template sheet.
 * Automatically ignores pale-blue guide lines and traces dark ink into vector contours.
 */
export async function extractGlyphsFromScanFile(
  imageFile: File
): Promise<{ glyphs: Record<string, GlyphDrawing>; extractedCount: number; markersFound: boolean }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(imageFile);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = dataUrl;
  });

  // Normalize working resolution to match A4 template proportions
  const W = 1654;
  const H = 2339;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, W, H);
  const fullData = ctx.getImageData(0, 0, W, H).data;

  // Locate registration markers near the 4 corners to compensate for slight scan margins
  const findDarkCenter = (x0: number, y0: number, x1: number, y1: number) => {
    let sx = 0;
    let sy = 0;
    let cnt = 0;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        const idx = (y * W + x) * 4;
        const r = fullData[idx];
        const g = fullData[idx + 1];
        const b = fullData[idx + 2];
        if (r < 70 && g < 70 && b < 70) {
          sx += x;
          sy += y;
          cnt++;
        }
      }
    }
    return cnt > 80 ? { x: sx / cnt, y: sy / cnt } : null;
  };

  const tl = findDarkCenter(10, 95, 130, 210);
  const tr = findDarkCenter(W - 130, 95, W - 10, 210);
  const bl = findDarkCenter(10, H - 140, 130, H - 10);

  let gridX = 90;
  let gridY = 170;
  let gridW = W - 180;
  let gridH = H - 250;

  const markersFound = Boolean(tl && tr && bl);
  if (tl && tr && bl) {
    gridX = tl.x + 24;
    gridY = tl.y + 24;
    gridW = tr.x - tl.x - 48;
    gridH = bl.y - tl.y - 48;
  }

  const cellW = gridW / SHEET_COLS;
  const cellH = gridH / SHEET_ROWS;
  const labelFrac = 34 / cellH;

  const glyphs: Record<string, GlyphDrawing> = {};
  let extractedCount = 0;

  for (let i = 0; i < PRINTABLE_SHEET_CHARS.length; i++) {
    const ch = PRINTABLE_SHEET_CHARS[i];
    const r = Math.floor(i / SHEET_COLS);
    const c = i % SHEET_COLS;

    // Crop slightly inside the cell border to exclude pale-blue frame lines
    const cx = Math.floor(gridX + c * cellW + cellW * 0.08);
    const cy = Math.floor(gridY + r * cellH + cellH * (labelFrac + 0.06));
    const cw = Math.max(16, Math.floor(cellW * 0.84));
    const chPx = Math.max(16, Math.floor(cellH * (1 - labelFrac - 0.12)));

    // Compute local cell background luminance (adaptive to phone photo shadows!)
    const mw = 80;
    const mh = 80;
    const lumas = new Float32Array(mw * mh);
    const isBlueGuide = new Uint8Array(mw * mh);
    let lumaSum = 0;

    for (let my = 0; my < mh; my++) {
      const sy = Math.min(H - 1, cy + Math.floor((my / mh) * chPx));
      for (let mx = 0; mx < mw; mx++) {
        const sx = Math.min(W - 1, cx + Math.floor((mx / mw) * cw));
        const idx = (sy * W + sx) * 4;
        const red = fullData[idx];
        const grn = fullData[idx + 1];
        const blu = fullData[idx + 2];
        const luma = 0.299 * red + 0.587 * grn + 0.114 * blu;
        const pos = my * mw + mx;
        lumas[pos] = luma;
        lumaSum += luma;
        if (blu > 165 && blu - red > 22 && luma > 145) {
          isBlueGuide[pos] = 1;
        }
      }
    }

    const avgLuma = lumaSum / (mw * mh);
    const threshold = Math.min(165, avgLuma - 38);

    const mask = new Uint8Array(mw * mh);
    let darkPixels = 0;
    for (let p = 0; p < mw * mh; p++) {
      if (!isBlueGuide[p] && lumas[p] < threshold) {
        mask[p] = 1;
        darkPixels++;
      }
    }

    // Require enough dark pixels and ignore overly filled noisy cells (>45% dark)
    if (darkPixels < 18 || darkPixels > mw * mh * 0.45) continue;

    const contours = traceBinaryMaskContours(mask, mw, mh);
    if (contours.length > 0) {
      glyphs[ch] = { strokes: [], contours };
      extractedCount++;
    }
  }

  return { glyphs, extractedCount, markersFound };
}
