// 今晚的 Mira (#23) shell: owns the one snapshot, applies the pure machine's
// effects (lib/tonightSave), and does the only DOM/canvas work of the feature —
// composing the offscreen 2D export and handing the file to the browser.
//
// Snapshot timing: the machine emits 'capture' synchronously inside the viewer's
// press, and this shell runs it in the same task — a forced render followed
// immediately by the read. The renderer keeps preserveDrawingBuffer off, so a read
// in any later task could return a blank frame; reading in the press's own task is
// what makes the snapshot honest (and keeps the permanent cost at zero).
//
// No stacking, by construction: one module-level machine, one snapshot slot, and
// the machine only honours 'open' from idle and 'export' from preview/success.
//
// 双星出画 (#114): each capture reads the pair's screen percents (the scene's
// canvas probes) and the verdict travels with the snapshot. The 回到主视角再存
// press discards the locked still, asks the camera home by the 主视角 mechanism,
// and captures again in the same panel once the view settles.

import { create } from 'zustand';
import {
  fitExportSize,
  fitTonightFontSize,
  formatTonightDate,
  initialTonightSaveState,
  parseScreenPercent,
  tonightFilename,
  tonightPhrase,
  tonightStarsOffscreen,
  tonightTextLayout,
  transition,
} from '../lib/tonightSave';
import type {
  TonightOverlays,
  TonightSaveEffect,
  TonightSaveEvent,
  TonightSaveFailure,
  TonightSavePhase,
  TonightSaveState,
} from '../lib/tonightSave';
import type { Language } from '../constants/translations';
import { pulsationBrightnessAt, pulsationCycleDay } from '../lib/starClock';
import type { SkyState } from '../lib/starClock';
import { useBinaryStar } from './useBinaryStar';

// The locked frame: pixels as pressed (backing resolution), plus the save moment's
// date, sky phase, and language — a snapshot outlives later language switches and clock ticks.
export interface TonightSnapshot {
  dataUrl: string;
  width: number;
  height: number;
  takenAt: Date;
  language: Language;
  sky: SkyState;
}

export type TonightFrameResult =
  | { dataUrl: string; width: number; height: number }
  | 'context-lost'
  | null;

// Imperative bridge into the Canvas (the ambientSpace pattern from #22): Scene
// fills this once mounted, the save flow reads it in the press's own task. Null
// until the scene is up.
export const tonightFrame: { capture: (() => TonightFrameResult) | null } = { capture: null };

interface TonightSaveStore {
  phase: TonightSavePhase;
  failure: TonightSaveFailure | null;
  overlays: TonightOverlays;
  previewUrl: string | null;
  capturedAt: Date | null;
  starsOffscreen: boolean;
  open: () => void;
  close: () => void;
  toggleDate: () => void;
  togglePhrase: () => void;
  save: () => void;
  retry: () => void;
  recapture: () => void;
}

let machine: TonightSaveState = initialTonightSaveState();
let snapshot: TonightSnapshot | null = null;
// The snapshot serial counter lives here (the machine is pure and receives it as an
// event payload): identity only ever moves forward, even across close/reopen.
let nextSnapshotSerial = 1;
// Dev-only e2e seam (same gate as ?epoch=): forces the next compose to fail so the
// failure/retry path is reachable on demand.
let failNextExport = false;
// 回到主视角再存 (#114): the pending recapture's arming mark. Set when the camera
// is asked home, cleared when the fresh capture runs or the flow closes.
let recaptureArm: { inputSeq: number } | null = null;

export const useTonightSave = create<TonightSaveStore>(() => ({
  phase: machine.phase,
  failure: null,
  overlays: machine.overlays,
  previewUrl: null,
  capturedAt: null,
  starsOffscreen: machine.starsOffscreen,
  open: () => dispatch('open'),
  close: () => dispatch('close'),
  toggleDate: () => dispatch('toggle-date'),
  togglePhrase: () => dispatch('toggle-phrase'),
  save: () => dispatch('export'),
  retry: () => dispatch('retry'),
  recapture: () => dispatch('recapture'),
}));

function publish(previewUrl: string | null) {
  useTonightSave.setState({
    phase: machine.phase,
    failure: machine.failure,
    overlays: machine.overlays,
    previewUrl,
    capturedAt: snapshot?.takenAt ?? null,
    starsOffscreen: machine.starsOffscreen,
  });
  // A flow that ended takes no delayed capture with it (#114).
  if (machine.phase === 'idle') recaptureArm = null;
  // The saving hold (#21's documented extension point): while the flow is open the
  // idle takeover stays off, so the locked frame is never reframed behind the panel.
  useBinaryStar.getState().setTonightSaveOpen(machine.phase !== 'idle');
}

function dispatch(event: TonightSaveEvent) {
  const { state, effects } = transition(machine, event);
  machine = state;
  for (const effect of effects) applyEffect(effect);
  publish(useTonightSave.getState().previewUrl);
}

function applyEffect(effect: TonightSaveEffect) {
  switch (effect.type) {
    case 'capture':
      captureNow();
      break;
    case 'export':
      void exportNow();
      break;
    case 'discard':
      snapshot = null;
      useTonightSave.setState({ previewUrl: null, capturedAt: null });
      break;
    case 'return-recapture':
      flyHomeAndRecapture();
      break;
  }
}

// 双星出画 (#114): read the pair's screen percents off the scene's canvas probes.
// The frame loop publishes the pair's two in every build (Scene marks them live),
// so the verdict holds for production viewers exactly as it does in dev. Before
// the first frame there is no reading yet — and no reading makes no claim, the
// panel never invents an absence.
function starsOffscreenNow(): boolean {
  const canvas = document.querySelector('canvas');
  if (!canvas) return false;
  return tonightStarsOffscreen(
    parseScreenPercent(canvas.getAttribute('data-mira-a-screen')),
    parseScreenPercent(canvas.getAttribute('data-mira-b-screen')),
  );
}

// Runs synchronously inside the press: force one real render (post-processing
// included, via R3F's advance) and read the canvas in the same task.
function captureNow() {
  const grab = tonightFrame.capture ? tonightFrame.capture() : null;
  if (grab === 'context-lost') {
    dispatch('context-lost');
    return;
  }
  if (!grab) {
    dispatch('capture-failed');
    return;
  }
  snapshot = {
    ...grab,
    takenAt: new Date(),
    language: useBinaryStar.getState().language,
    sky: useBinaryStar.getState().sky,
  };
  // The verdict is read after the forced frame, so it describes the pixels the
  // snapshot holds (#114).
  dispatch({ type: 'captured', serial: nextSnapshotSerial++, starsOffscreen: starsOffscreenNow() });
  void refreshPreview();
}

// 回到主视角再存 (#114): the press means "take me back, then take the picture
// again". The flight home is the 主视角 mechanism (requestReturnToExplore); the
// arrival is read off the store the frame loop already publishes — the camera is
// home when 「主视角」 is gone. A viewer who grabs the camera mid-flight has taken
// the picture's framing into their own hands: the recapture runs there and then,
// and the fresh capture's own verdict says whether the pair made it back in.
function flyHomeAndRecapture() {
  useBinaryStar.getState().requestReturnToExplore();
  recaptureArm = { inputSeq: useBinaryStar.getState().inputSeq };
  considerRecapture(useBinaryStar.getState());
}

function considerRecapture(state: ReturnType<typeof useBinaryStar.getState>) {
  if (!recaptureArm) return;
  if (machine.phase !== 'capturing') {
    recaptureArm = null;
    return;
  }
  const arrived = !state.awayFromMainView || state.inputSeq !== recaptureArm.inputSeq;
  if (arrived) {
    recaptureArm = null;
    captureNow();
  }
}

// Draw architectural 1px translucent gold border + observatory corner L-brackets.
function drawObservatoryFrame(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const minEdge = Math.min(width, height);
  const inset = Math.max(10, Math.round(minEdge * 0.026));
  const left = inset + 0.5;
  const top = inset + 0.5;
  const right = width - inset - 0.5;
  const bottom = height - inset - 0.5;
  const bracket = Math.max(10, Math.round(minEdge * 0.024));

  ctx.save();
  ctx.lineWidth = 1;

  // Top & bottom translucent champagne-gold hairlines fading toward corners
  const hGrad = ctx.createLinearGradient(left, 0, right, 0);
  hGrad.addColorStop(0, 'rgba(246, 214, 153, 0.06)');
  hGrad.addColorStop(0.5, 'rgba(246, 214, 153, 0.28)');
  hGrad.addColorStop(1, 'rgba(246, 214, 153, 0.06)');
  ctx.strokeStyle = hGrad;
  ctx.beginPath();
  ctx.moveTo(left + bracket, top);
  ctx.lineTo(right - bracket, top);
  ctx.moveTo(left + bracket, bottom);
  ctx.lineTo(right - bracket, bottom);
  ctx.stroke();

  // Left & right vertical hairlines
  const vGrad = ctx.createLinearGradient(0, top, 0, bottom);
  vGrad.addColorStop(0, 'rgba(246, 214, 153, 0.06)');
  vGrad.addColorStop(0.5, 'rgba(246, 214, 153, 0.22)');
  vGrad.addColorStop(1, 'rgba(246, 214, 153, 0.06)');
  ctx.strokeStyle = vGrad;
  ctx.beginPath();
  ctx.moveTo(left, top + bracket);
  ctx.lineTo(left, bottom - bracket);
  ctx.moveTo(right, top + bracket);
  ctx.lineTo(right, bottom - bracket);
  ctx.stroke();

  // Crisp corner observatory L-brackets
  ctx.strokeStyle = 'rgba(246, 214, 153, 0.62)';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(left, top + bracket);
  ctx.lineTo(left, top);
  ctx.lineTo(left + bracket, top);
  // Top-right
  ctx.moveTo(right - bracket, top);
  ctx.lineTo(right, top);
  ctx.lineTo(right, top + bracket);
  // Bottom-left
  ctx.moveTo(left, bottom - bracket);
  ctx.lineTo(left, bottom);
  ctx.lineTo(left + bracket, bottom);
  // Bottom-right
  ctx.moveTo(right - bracket, bottom);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right, bottom - bracket);
  ctx.stroke();

  // Delicate top-center & bottom-center cardinal micro-ticks
  const midX = Math.round(width * 0.5) + 0.5;
  const tick = Math.max(4, Math.round(minEdge * 0.007));
  ctx.strokeStyle = 'rgba(246, 214, 153, 0.45)';
  ctx.beginPath();
  ctx.moveTo(midX, top);
  ctx.lineTo(midX, top + tick);
  ctx.moveTo(midX, bottom - tick);
  ctx.lineTo(midX, bottom);
  ctx.stroke();
  ctx.restore();
}

// Draw the bottom-right Astronomical Observatory Signature Emblem: live 332-day
// pulsation vector plot + glowing dot on tonight's cycle day + epoch metadata.
function drawObservatoryEmblem(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  snap: TonightSnapshot,
  margin: number,
): { emblemW: number; emblemH: number } {
  const minEdge = Math.min(size.width, size.height);
  const emblemW = Math.round(Math.min(size.width * 0.36, Math.max(134, minEdge * 0.25)));
  const plotH = Math.round(emblemW * 0.24);
  const metaSize = Math.max(10, Math.round(minEdge * 0.015));
  const subSize = Math.max(9, Math.round(minEdge * 0.0125));
  const rightX = size.width - margin;
  const leftX = rightX - emblemW;
  const subY = size.height - margin;
  const metaY = subY - Math.round(subSize * 1.45);
  const plotBottom = metaY - Math.round(metaSize * 1.35);
  const plotTop = plotBottom - plotH;

  ctx.save();
  // Faint horizon hairline & extremum reference ticks
  ctx.strokeStyle = 'rgba(246, 214, 153, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(leftX, Math.round(plotBottom) + 0.5);
  ctx.lineTo(rightX, Math.round(plotBottom) + 0.5);
  ctx.moveTo(leftX, plotTop);
  ctx.lineTo(leftX, plotBottom + 2);
  ctx.moveTo(rightX, plotTop);
  ctx.lineTo(rightX, plotBottom + 2);
  ctx.stroke();

  // 332-day pulsation light-curve vector plot
  const steps = 64;
  const curvePts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const ph = i / steps;
    const x = leftX + ph * emblemW;
    const y = plotBottom - 2 - pulsationBrightnessAt(ph) * (plotH - 4);
    curvePts.push({ x, y });
  }

  const fillGrad = ctx.createLinearGradient(0, plotTop, 0, plotBottom);
  fillGrad.addColorStop(0, 'rgba(246, 214, 153, 0.16)');
  fillGrad.addColorStop(1, 'rgba(246, 214, 153, 0.0)');
  ctx.fillStyle = fillGrad;
  ctx.beginPath();
  ctx.moveTo(leftX, plotBottom);
  for (const pt of curvePts) ctx.lineTo(pt.x, pt.y);
  ctx.lineTo(rightX, plotBottom);
  ctx.closePath();
  ctx.fill();

  const strokeGrad = ctx.createLinearGradient(leftX, 0, rightX, 0);
  strokeGrad.addColorStop(0, 'rgba(255, 218, 160, 0.72)');
  strokeGrad.addColorStop(0.55, 'rgba(220, 200, 255, 0.58)');
  strokeGrad.addColorStop(1, 'rgba(255, 218, 160, 0.72)');
  ctx.strokeStyle = strokeGrad;
  ctx.lineWidth = Math.max(1.25, minEdge * 0.0018);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  curvePts.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.stroke();

  // Tonight's exact cycle day marker: warm radial halo + 4-point micro glint + core dot
  const dotX = leftX + snap.sky.pulsationPhase * emblemW;
  const dotY = plotBottom - 2 - snap.sky.brightness * (plotH - 4);
  const haloR = Math.max(6, Math.round(emblemW * 0.055));
  const halo = ctx.createRadialGradient(dotX, dotY, 0, dotX, dotY, haloR);
  halo.addColorStop(0, 'rgba(255, 232, 180, 0.92)');
  halo.addColorStop(0.42, 'rgba(246, 198, 120, 0.36)');
  halo.addColorStop(1, 'rgba(246, 198, 120, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(dotX, dotY, haloR, 0, Math.PI * 2);
  ctx.fill();

  const glintArm = Math.max(3.5, haloR * 0.68);
  ctx.strokeStyle = 'rgba(255, 245, 220, 0.72)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(dotX - glintArm, dotY);
  ctx.lineTo(dotX + glintArm, dotY);
  ctx.moveTo(dotX, dotY - glintArm);
  ctx.lineTo(dotX, dotY + glintArm);
  ctx.stroke();

  ctx.fillStyle = '#fff5dc';
  ctx.beginPath();
  ctx.arc(dotX, dotY, Math.max(2.1, emblemW * 0.017), 0, Math.PI * 2);
  ctx.fill();

  // Right-aligned observatory metadata
  const day = String(pulsationCycleDay(snap.sky)).padStart(3, '0');
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const isoDate = `${snap.takenAt.getFullYear()}.${pad2(snap.takenAt.getMonth() + 1)}.${pad2(snap.takenAt.getDate())}`;

  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 6;

  ctx.font = `400 ${metaSize}px "Mira Serif SC", Georgia, "Times New Roman", serif`;
  ctx.fillStyle = 'rgba(248, 232, 198, 0.90)';
  ctx.fillText(`ο Ceti · Day ${day} / 332`, rightX, metaY);

  ctx.font = `400 ${subSize}px ui-monospace, Consolas, monospace`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.fillText(`02h 19m · −02° 59′ · ${isoDate}`, rightX, subY);
  ctx.restore();

  return { emblemW, emblemH: size.height - margin - plotTop };
}

// Compose the snapshot plus museum-grade framing, observatory signature emblem, and
// optional serif captions on an offscreen 2D canvas. Pure scene pixels in, PNG out.
async function compose(snap: TonightSnapshot, on: TonightOverlays): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts) {
    await document.fonts.ready;
  }
  const image = await loadImage(snap.dataUrl);
  const size = fitExportSize(snap.width, snap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  ctx.drawImage(image, 0, 0, size.width, size.height);

  // Top & bottom museum-grade dark vignette scrims so typography and emblem read cleanly
  // over bright regions of the cosmic river.
  const topScrim = ctx.createLinearGradient(0, 0, 0, size.height * 0.12);
  topScrim.addColorStop(0, 'rgba(4, 3, 10, 0.34)');
  topScrim.addColorStop(1, 'rgba(4, 3, 10, 0)');
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, size.width, size.height * 0.12);

  const scrimTop = Math.floor(size.height * 0.68);
  const bottomScrim = ctx.createLinearGradient(0, scrimTop, 0, size.height);
  bottomScrim.addColorStop(0, 'rgba(4, 3, 10, 0)');
  bottomScrim.addColorStop(0.45, 'rgba(4, 3, 10, 0.30)');
  bottomScrim.addColorStop(0.8, 'rgba(4, 3, 10, 0.60)');
  bottomScrim.addColorStop(1, 'rgba(4, 3, 10, 0.74)');
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, scrimTop, size.width, size.height - scrimTop);

  drawObservatoryFrame(ctx, size.width, size.height);

  const layout = tonightTextLayout(size);
  const emblem = drawObservatoryEmblem(ctx, size, snap, layout.margin);

  if (on.date || on.phrase) {
    const narrowPortrait = size.width < 600;
    const gutter = Math.max(16, Math.round(Math.min(size.width, size.height) * 0.04));
    const textBounds = narrowPortrait
      ? size
      : { width: Math.max(120, size.width - emblem.emblemW - gutter), height: size.height };
    const fontOf = (fontSize: number) =>
      `300 ${fontSize}px "Mira Serif SC", Georgia, "Times New Roman", serif`;
    const lines: string[] = [];
    if (on.phrase) lines.push(tonightPhrase(snap.language));
    if (on.date) lines.push(formatTonightDate(snap.takenAt, snap.language));
    // Measured, never guessed: shrinks until every line provably fits beside the emblem
    // (or across the narrow portrait column above it).
    const fontSize = fitTonightFontSize(lines, textBounds, (line, at) => {
      ctx.font = fontOf(at);
      return ctx.measureText(line).width;
    });
    const lineHeight = Math.round(fontSize * 1.48);
    const baseBottomY = narrowPortrait
      ? size.height - layout.margin - emblem.emblemH - Math.max(10, Math.round(fontSize * 0.65))
      : size.height - layout.margin;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
    ctx.shadowBlur = Math.round(fontSize * 0.55);

    lines.forEach((line, index) => {
      const isDateLine = on.date && index === lines.length - 1;
      const lineFontSize = isDateLine && on.phrase ? Math.max(11, Math.round(fontSize * 0.78)) : fontSize;
      ctx.font = fontOf(lineFontSize);
      ctx.fillStyle = isDateLine ? 'rgba(246, 214, 153, 0.82)' : 'rgba(255, 250, 240, 0.94)';
      ctx.fillText(line, layout.margin, baseBottomY - (lines.length - 1 - index) * lineHeight);
    });
    ctx.restore();
  }
  return canvas;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('snapshot decode failed'));
    image.src = src;
  });
}

async function refreshPreview() {
  const serial = machine.snapshot;
  const snap = snapshot;
  if (serial === null || !snap) return;
  try {
    const canvas = await compose(snap, machine.overlays);
    // A decode can outlive the flow it started in: a close/reopen (or a fresh
    // capture) moves the serial, and a stale compose must never replace the preview
    // of the snapshot the viewer is actually looking at.
    if (machine.snapshot !== serial) return;
    useTonightSave.setState({ previewUrl: canvas.toDataURL('image/png') });
  } catch {
    // A failed preview compose is not a save failure: the raw frame still shows.
    if (machine.snapshot === serial) useTonightSave.setState({ previewUrl: snap.dataUrl });
  }
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png encode failed'))), 'image/png');
  });
}

async function exportNow() {
  const snap = snapshot;
  if (!snap) return; // the machine only exports with a locked snapshot
  // Gesture discipline (mobile): exportNow is invoked synchronously from the press,
  // but the blob only exists after async compose — a window.open issued THEN can be
  // killed by Safari's popup blocker. So when the download-attribute path is
  // unavailable, the fallback window opens NOW (blank, inside the gesture) and is
  // navigated to the blob URL once ready. The download path itself stays as-is.
  const needsPopup = !('download' in document.createElement('a'));
  const popup = needsPopup ? window.open('about:blank', '_blank') : null;
  if (needsPopup && popup === null) {
    // The browser refused even the in-gesture window: fail honestly, retryable.
    dispatch('export-failed');
    return;
  }
  try {
    if (failNextExport) {
      failNextExport = false;
      throw new Error('injected export failure');
    }
    const canvas = await compose(snap, machine.overlays);
    // Closed mid-export: the machine already discarded; deliver nothing.
    if (machine.phase !== 'exporting') {
      popup?.close();
      return;
    }
    const blob = await toBlob(canvas);
    if (machine.phase !== 'exporting') {
      popup?.close();
      return;
    }
    deliver(blob, tonightFilename(snap.takenAt), popup);
    dispatch('exported');
  } catch {
    popup?.close();
    dispatch('export-failed');
  }
}

// Hand the viewer the file. The download attribute is the path every current
// browser (mobile included) supports. Where it is genuinely absent (old embedded
// WebViews) the caller has already opened a blank tab inside the press gesture, and
// this navigates it to the image so the system save/share sheet can take over; a
// tab the viewer closed in the meantime is an honest export failure, not a silent
// success. Either way the viewer leaves with the actual pixels, not a success toast.
function deliver(blob: Blob, filename: string, popup: Window | null) {
  const url = URL.createObjectURL(blob);
  if (popup) {
    if (popup.closed) {
      URL.revokeObjectURL(url);
      throw new Error('the viewer closed the preview tab before the file was ready');
    }
    popup.location.href = url;
  } else {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  }
  // The blob must outlive the navigation/download hand-off; release it later.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Overlay toggles re-compose the same snapshot.
useTonightSave.subscribe((state, previous) => {
  if (state.overlays !== previous.overlays && state.phase !== 'idle' && snapshot) {
    void refreshPreview();
  }
});

// The frame loop publishes the camera facts continuously; an armed recapture (#114)
// only listens for its arrival among them.
useBinaryStar.subscribe(considerRecapture);

// Dev-only e2e seam (same gate as ?epoch= and __miraAmbient): proves the retry
// reuses the same snapshot bytes and lets a spec force an export failure.
if (typeof window !== 'undefined' && !import.meta.env.PROD) {
  (window as unknown as Record<string, unknown>).__miraTonight = {
    failNextExport: () => {
      failNextExport = true;
    },
    snapshotDataUrl: () => snapshot?.dataUrl ?? null,
    phase: () => machine.phase,
  };
}
