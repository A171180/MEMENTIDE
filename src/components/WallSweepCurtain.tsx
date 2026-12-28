import { useEffect, useRef, type RefObject } from 'react';
import type {
  StillwaterController,
  WallCardSnapshot,
} from '../stillwater/createStillwaterScene';

export type WallSweepPhase = 'closed' | 'opening' | 'open' | 'closing';

interface WallSweepCurtainProps {
  phase: WallSweepPhase;
  durationMs: number;
  ctrlRef: RefObject<StillwaterController | null>;
}

const ATLAS_COLS = 6;
const ATLAS_CELL_W = 680;
const ATLAS_CELL_H = 384;

function clamp(v: number, min = 0, max = 1): number {
  return v < min ? min : v > max ? max : v;
}

function easeOutCubic(t: number): number {
  const k = 1 - clamp(t);
  return 1 - k * k * k;
}

function easeInOutQuad(t: number): number {
  const k = clamp(t);
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
}

export function WallSweepCurtain({
  phase,
  durationMs,
  ctrlRef,
}: WallSweepCurtainProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snapshotsRef = useRef<WallCardSnapshot[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    if (prefersReduced || phase === 'closed' || phase === 'open') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (phase === 'closed') {
        snapshotsRef.current = [];
      }
      return;
    }

    const ctrl = ctrlRef.current;
    const atlas = ctrl?.getWallAtlasCanvas() ?? null;
    if (!ctrl || !atlas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    // Capture fresh snapshots on open; reuse them on close for a symmetrical return swoop
    if (phase === 'opening' || snapshotsRef.current.length === 0) {
      const snaps = ctrl.getWallCardSnapshots();
      // Layer cards back-to-front so peeling inner/left cards sweep convincingly over outer ones
      snaps.sort((a, b) => a.ring - b.ring || a.sx - b.sx);
      // Cap at ~110 cards for silky 60fps across mobile & desktop
      if (snaps.length > 110) {
        const step = snaps.length / 110;
        const sampled: WallCardSnapshot[] = [];
        for (let i = 0; i < 110; i++) {
          sampled.push(snaps[Math.floor(i * step)]);
        }
        snapshotsRef.current = sampled;
      } else {
        snapshotsRef.current = snaps;
      }
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);

    const cards = snapshotsRef.current;
    const isClosing = phase === 'closing';
    const startTime = performance.now();
    let rafId = 0;

    const renderFrame = (now: number) => {
      const raw = clamp((now - startTime) / Math.max(200, durationMs));
      const p = isClosing ? 1 - raw : raw;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        const nx = clamp(c.sx / vw, 0, 1);
        const ny = clamp(c.sy / vh, 0, 1);

        // Stagger start: left/inner cards peel free first, sweeping rightward across the modal (video 00:02 -> 00:03)
        const delay = clamp(
          nx * 0.24 + (1 - c.ring) * 0.14 + c.seed * 0.09,
          0,
          0.44,
        );
        const span = 1 - delay;
        const local = clamp((p - delay) / span);
        if (local >= 1) continue;

        const move = easeInOutQuad(local);
        const lift = easeOutCubic(clamp(local * 1.35));

        // Sweep strongly rightward across the center and fan gently outward
        const dx =
          move *
          vw *
          (0.56 + (1 - nx) * 0.36 + c.ring * 0.2 + (c.seed - 0.5) * 0.18);
        const dy =
          move *
          vh *
          ((ny - 0.48) * 0.28 + (c.seed - 0.45) * 0.22 + Math.sin(move * 3.1 + c.seed * 5) * 0.04);

        const drawX = c.sx + dx;
        const drawY = c.sy + dy;
        if (drawX < -c.w * 2 || drawX > vw + c.w * 2) continue;

        // 3D card flutter & foreshortening as prints peel and fly past the camera
        const twistAngle = move * (0.68 + c.seed * 0.62) * (c.seed > 0.42 ? 1 : -1);
        const scaleXFactor = 0.38 + 0.62 * Math.abs(Math.cos(twistAngle));
        const bloom = 1 + lift * (0.28 + (1 - c.ring) * 0.22) - move * 0.06;
        const cardW = c.w * bloom;
        const cardH = c.h * bloom;
        const rot =
          c.rot +
          move * (0.38 + c.seed * 0.45) * (ny > 0.5 ? 1 : -1);
        const skewY = Math.sin(twistAngle) * 0.26;

        // Fade in quickly on launch (seamless off the 3D well wall), sweep across modal, fade out at exit
        const entryAlpha = clamp(p / 0.08);
        const exitAlpha = local > 0.62 ? clamp(1 - (local - 0.62) / 0.38) : 1;
        const alpha = entryAlpha * exitAlpha * clamp(0.84 + c.shade * 0.16);
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(drawX, drawY);
        ctx.rotate(rot);
        ctx.transform(scaleXFactor, skewY, 0, 1, 0, 0);

        // Soft contact shadow so foreground cards visibly float above the Login modal (video 00:03)
        ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
        ctx.shadowBlur = 18 + lift * 16;
        ctx.shadowOffsetX = -6 * lift;
        ctx.shadowOffsetY = 10 * lift;

        // Cream print border matching the Stillwater wall shader
        const padX = Math.max(2.5, cardW * 0.032);
        const padY = Math.max(2.5, cardH * 0.052);
        const tone = Math.round(lerpNum(162, 212, c.shade));
        ctx.fillStyle = `rgb(${tone}, ${tone - 3}, ${tone - 18})`;
        ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);

        // Disable shadow before drawing the inner photo texture for speed & crispness
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;

        const col = c.cell % ATLAS_COLS;
        const row = Math.floor(c.cell / ATLAS_COLS);
        const srcX = col * ATLAS_CELL_W + 10;
        const srcY = row * ATLAS_CELL_H + 8;
        const srcW = ATLAS_CELL_W - 20;
        const srcH = ATLAS_CELL_H - 16;

        ctx.drawImage(
          atlas,
          srcX,
          srcY,
          srcW,
          srcH,
          -cardW / 2 + padX,
          -cardH / 2 + padY,
          cardW - padX * 2,
          cardH - padY * 2,
        );

        // Subtle atmospheric darkening on lower-ring cards
        if (c.shade < 0.92) {
          ctx.fillStyle = `rgba(3, 14, 11, ${(1 - c.shade) * 0.42})`;
          ctx.fillRect(
            -cardW / 2 + padX,
            -cardH / 2 + padY,
            cardW - padX * 2,
            cardH - padY * 2,
          );
        }

        ctx.restore();
      }

      if (raw < 1) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        ctx.clearRect(0, 0, vw, vh);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [phase, durationMs, ctrlRef]);

  return (
    <canvas
      ref={canvasRef}
      className="wall-sweep-curtain"
      aria-hidden="true"
    />
  );
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
