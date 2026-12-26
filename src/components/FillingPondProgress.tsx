import { forwardRef, useImperativeHandle, useState } from 'react';

export type FillingPondStatus = 'idle' | 'uploading' | 'done' | 'error';

export interface FillingPondHandle {
  /**
   * Drives the filling-pond water level directly (0 to 100).
   * Connect a real backend upload progress callback here later:
   *   ref.current?.setProgress(Math.round((loaded / total) * 100));
   */
  setProgress: (percent: number) => void;
  setStatus: (status: FillingPondStatus, errorText?: string) => void;
}

interface FillingPondProgressProps {
  /** Controlled progress from 0 to 100 (optional when driving via ref.setProgress) */
  percent?: number;
  /** Current upload state */
  status?: FillingPondStatus;
  /** Optional multi-file counter label, e.g. "2 of 5 files" */
  filesLabel?: string;
  /** Optional subtitle while uploading, e.g. "Uploading..." */
  label?: string;
  /** Clear error message when status === 'error' */
  errorMessage?: string | null;
  /** Called when the user clicks Retry after a failed upload */
  onRetry?: () => void;
  /** Optional unique id suffix when multiple bowls are rendered */
  uid?: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/**
 * Plain helper showing how a single `setProgress(percent)` function maps
 * an upload percentage (0–100) to the water surface Y coordinate in the bowl.
 */
export function computeWaterY(percent: number): number {
  const clamped = clampPercent(percent);
  // Inner bowl spans y=20 (top rim, 100%) down to y=140 (bottom floor, 0%)
  const topY = 18;
  const bottomY = 142;
  return bottomY - (clamped / 100) * (bottomY - topY);
}

/**
 * SVG + CSS "Filling Pond" upload progress bowl for Stillwater.
 * - Starts empty at 0%, fills from the bottom with a gentle moving wave.
 * - Dual-layer clipped percentage stays readable both above and below water.
 * - At 100%, a pink lotus (#E79DB5) blooms petal by petal and text reads "Uploaded".
 * - On error, wave stops, water turns muted, shows error message + Retry button.
 */
export const FillingPondProgress = forwardRef<
  FillingPondHandle,
  FillingPondProgressProps
>(function FillingPondProgress(
  {
    percent: controlledPercent,
    status: controlledStatus,
    filesLabel,
    label,
    errorMessage,
    onRetry,
    uid = 'main',
  },
  ref,
) {
  const [internalPercent, setInternalPercent] = useState(0);
  const [internalStatus, setInternalStatus] =
    useState<FillingPondStatus>('idle');
  const [internalError, setInternalError] = useState<string | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      setProgress(nextPercent: number) {
        const clamped = clampPercent(nextPercent);
        setInternalPercent(clamped);
        if (clamped >= 100) {
          setInternalStatus('done');
        } else if (clamped > 0) {
          setInternalStatus('uploading');
        }
      },
      setStatus(nextStatus: FillingPondStatus, errorText?: string) {
        setInternalStatus(nextStatus);
        setInternalError(errorText ?? null);
      },
    }),
    [],
  );

  const percent = clampPercent(controlledPercent ?? internalPercent);
  const status = controlledStatus ?? internalStatus;
  const activeError = errorMessage ?? internalError;

  const rounded = Math.round(percent);
  const isDone = status === 'done' || rounded >= 100;
  const isError = status === 'error';
  const waterY = computeWaterY(isDone ? 100 : percent);

  const bowlClipId = `pond-bowl-clip-${uid}`;
  const waterClipId = `pond-water-clip-${uid}`;
  const waterGradId = `pond-water-grad-${uid}`;
  const rimGradId = `pond-rim-grad-${uid}`;

  // Two-wavelength seamless path shifted horizontally by CSS animation (-160px)
  const wavePath = `M 0 8 Q 20 0 40 8 T 80 8 T 120 8 T 160 8 T 200 8 T 240 8 T 280 8 T 320 8 L 320 180 L 0 180 Z`;

  const valueText = isError
    ? `Upload failed${activeError ? `: ${activeError}` : ''}`
    : isDone
      ? filesLabel
        ? `Uploaded, ${filesLabel}`
        : 'Uploaded'
      : filesLabel
        ? `${rounded} percent, ${filesLabel}`
        : `${rounded} percent`;

  return (
    <div
      className={`fp-wrap is-${isError ? 'error' : isDone ? 'done' : status}`}
      role="progressbar"
      aria-label="File upload progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={rounded}
      aria-valuetext={valueText}
    >
      <div className="fp-bowl-box">
        <svg
          className="fp-svg"
          viewBox="0 0 160 160"
          width="156"
          height="156"
          aria-hidden="true"
        >
          <defs>
            {/* Circular inner basin */}
            <clipPath id={bowlClipId}>
              <circle cx="80" cy="80" r="61" />
            </clipPath>

            {/* Water-surface clip used for high-contrast text below the wave */}
            <clipPath id={waterClipId}>
              <g
                className="fp-water-lift"
                style={{ transform: `translateY(${waterY}px)` }}
              >
                <path className="fp-wave-path" d={wavePath} />
              </g>
            </clipPath>

            {/* Jade-teal water gradient (switches to muted slate-olive on error) */}
            <linearGradient id={waterGradId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={isError ? '#6B7773' : '#80C4AE'}
              />
              <stop
                offset="55%"
                stopColor={isError ? '#4E5855' : '#4C9B84'}
              />
              <stop
                offset="100%"
                stopColor={isError ? '#323A38' : '#1E614E'}
              />
            </linearGradient>

            {/* Soft parchment ceramic rim highlight */}
            <linearGradient id={rimGradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="rgba(233, 230, 212, 0.56)" />
              <stop offset="50%" stopColor="rgba(233, 230, 212, 0.22)" />
              <stop offset="100%" stopColor="rgba(233, 230, 212, 0.42)" />
            </linearGradient>
          </defs>

          {/* Outer stone bowl rim */}
          <circle
            cx="80"
            cy="80"
            r="68"
            fill="rgba(4, 15, 13, 0.85)"
            stroke={`url(#${rimGradId})`}
            strokeWidth="3.5"
          />
          <circle
            cx="80"
            cy="80"
            r="61.5"
            fill="#051612"
            stroke="rgba(233, 230, 212, 0.14)"
            strokeWidth="1"
          />

          {/* Dry layer: readable above the waterline */}
          <g clipPath={`url(#${bowlClipId})`}>
            <text
              x="80"
              y={isDone ? '106' : '82'}
              textAnchor="middle"
              dominantBaseline="central"
              className="fp-pct fp-pct-dry"
            >
              {isDone ? '100%' : `${rounded}%`}
            </text>

            {/* Rising water fill with gentle moving wave */}
            <g
              className="fp-water-lift"
              style={{ transform: `translateY(${waterY}px)` }}
            >
              <path
                className="fp-wave-back"
                d={wavePath}
                fill={
                  isError
                    ? 'rgba(130, 140, 136, 0.34)'
                    : 'rgba(233, 230, 212, 0.28)'
                }
              />
              <path
                className="fp-wave-path"
                d={wavePath}
                fill={`url(#${waterGradId})`}
              />
            </g>

            {/* Submerged layer: high-contrast dark-jade text clipped to the water */}
            <g clipPath={`url(#${waterClipId})`}>
              <text
                x="80"
                y={isDone ? '106' : '82'}
                textAnchor="middle"
                dominantBaseline="central"
                className="fp-pct fp-pct-wet"
              >
                {isDone ? '100%' : `${rounded}%`}
              </text>
            </g>

            {/* Pink lotus blooms petal-by-petal at 100% */}
            {isDone && !isError && (
              <g className="fp-lotus" transform="translate(80, 66)">
                {/* Outer petals */}
                <path
                  className="fp-petal p1"
                  d="M 0 0 C -18 -8 -26 -24 -12 -32 C -3 -26 0 -14 0 0 Z"
                  fill="#CE7B98"
                />
                <path
                  className="fp-petal p2"
                  d="M 0 0 C 18 -8 26 -24 12 -32 C 3 -26 0 -14 0 0 Z"
                  fill="#CE7B98"
                />
                <path
                  className="fp-petal p3"
                  d="M 0 0 C -26 -2 -34 -12 -24 -22 C -14 -20 -6 -10 0 0 Z"
                  fill="#BC6B88"
                />
                <path
                  className="fp-petal p4"
                  d="M 0 0 C 26 -2 34 -12 24 -22 C 14 -20 6 -10 0 0 Z"
                  fill="#BC6B88"
                />
                {/* Inner petals */}
                <path
                  className="fp-petal p5"
                  d="M 0 0 C -12 -10 -14 -28 -4 -34 C 0 -26 2 -14 0 0 Z"
                  fill="#E79DB5"
                />
                <path
                  className="fp-petal p6"
                  d="M 0 0 C 12 -10 14 -28 4 -34 C 0 -26 -2 -14 0 0 Z"
                  fill="#E79DB5"
                />
                <path
                  className="fp-petal p7"
                  d="M 0 0 C -8 -14 -6 -32 0 -38 C 6 -32 8 -14 0 0 Z"
                  fill="#F3C1D1"
                />
                {/* Soft golden-cream lotus centre */}
                <circle className="fp-lotus-core" cx="0" cy="-7" r="4.8" fill="#E9E6D4" />
                <circle className="fp-lotus-core" cx="0" cy="-7" r="2.6" fill="#E2BA64" />
              </g>
            )}
          </g>

          {/* Subtle glass glint along top-left rim */}
          <path
            d="M 38 44 A 52 52 0 0 1 78 24"
            fill="none"
            stroke="rgba(233, 230, 212, 0.24)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="fp-meta">
        <strong className="fp-status-text">
          {isError ? 'Upload failed' : isDone ? 'Uploaded' : label || 'Filling pond…'}
        </strong>
        {filesLabel && !isError && <span className="fp-files">{filesLabel}</span>}
        {isError && activeError && (
          <p className="fp-error-text" role="alert">
            {activeError}
          </p>
        )}
        {isError && onRetry && (
          <button type="button" className="auth-small-btn fp-retry" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
});
