import {
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  Music,
  Upload,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useAuth } from '../context/AuthContext';
import {
  MEDIA_MAX_BYTES,
  MEDIA_NOTE_MAX,
  MEDIA_TITLE_MAX,
  VISITOR_FREE_LIMIT,
  createMediaItem,
  generateMediaId,
  inferMediaType,
  type MediaItem,
  type MediaType,
  type MediaVisibility,
} from '../firebase/mediaService';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
} from '../firebase/settingsService';
import {
  deleteMediaBlob,
  formatBytes,
  saveMediaBlob,
} from '../stillwater/mediaBlobStore';
import {
  FillingPondProgress,
  type FillingPondHandle,
  type FillingPondStatus,
} from './FillingPondProgress';

interface UploadComposerProps {
  variant?: 'room' | 'modal';
  myCount: number;
  settings?: AppSettings;
  isAdmin?: boolean;
  autoPickRequest?: { accept: string; nonce: number } | null;
  onUploaded: (item: MediaItem, blob: Blob) => void;
  onFocusOnPond?: (item: MediaItem) => void;
  onOpenUpgrade?: () => void;
}

function fileExt(name: string): string {
  const parts = name.split('.');
  if (parts.length < 2) return 'FILE';
  return parts[parts.length - 1].toUpperCase().slice(0, 6);
}

function titleFromFileName(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return (stem || name).slice(0, MEDIA_TITLE_MAX);
}

function isTextPreviewable(file: File): boolean {
  if (file.type.startsWith('text/')) return true;
  if (file.type === 'application/json') return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ['txt', 'md', 'csv', 'json', 'log'].includes(ext);
}

function readFileAsBlob(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => {
      reject(reader.error ?? new Error('Could not read the selected file.'));
    };
    reader.onload = () => {
      const buf = reader.result;
      if (!(buf instanceof ArrayBuffer)) {
        reject(new Error('Unexpected file data format.'));
        return;
      }
      resolve(new Blob([buf], { type: file.type || 'application/octet-stream' }));
    };
    reader.readAsArrayBuffer(file);
  });
}

/**
 * DEMO ONLY: Smoothly animates setProgress(percent) from startPct to endPct
 * over durationMs so the filling-pond bowl glides evenly over ~2 seconds.
 * Replace this helper with real backend upload byte callbacks later.
 */
function simulateProgressRange(
  startPct: number,
  endPct: number,
  durationMs: number,
  onTick: (percent: number) => void,
  cancelled: () => boolean,
): Promise<void> {
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const totalMs = reduced ? 120 : durationMs;

  return new Promise((resolve) => {
    const startTime = performance.now();
    const step = (now: number) => {
      if (cancelled()) {
        resolve();
        return;
      }
      const t = Math.min(1, (now - startTime) / totalMs);
      // Smooth ease-out curve
      const eased = 1 - Math.pow(1 - t, 2);
      onTick(startPct + (endPct - startPct) * eased);
      if (t < 1) {
        window.requestAnimationFrame(step);
      } else {
        resolve();
      }
    };
    window.requestAnimationFrame(step);
  });
}

export function UploadComposer({
  variant = 'room',
  myCount,
  settings = DEFAULT_APP_SETTINGS,
  isAdmin: isAdminProp,
  autoPickRequest,
  onUploaded,
  onFocusOnPond,
  onOpenUpgrade,
}: UploadComposerProps) {
  const { user, profile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pondRef = useRef<FillingPondHandle>(null);
  const lastNonceRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const lastBatchRef = useRef<File[]>([]);

  const [dragActive, setDragActive] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [detectedType, setDetectedType] = useState<MediaType>('photo');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [textSnippet, setTextSnippet] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<MediaVisibility>('private');

  const [uploading, setUploading] = useState(false);
  const [pondPercent, setPondPercent] = useState(0);
  const [pondStatus, setPondStatus] = useState<FillingPondStatus>('idle');
  const [pondLabel, setPondLabel] = useState('');
  const [filesLabel, setFilesLabel] = useState<string | undefined>(undefined);
  const [pondError, setPondError] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [lastUploaded, setLastUploaded] = useState<MediaItem | null>(null);

  const role = profile?.role ?? 'visitor';
  const isAdmin =
    isAdminProp ?? (role === 'admin' && Boolean(user?.emailVerified));
  const visitorLimit = settings.visitorFreeLimit ?? VISITOR_FREE_LIMIT;
  const maxBytes = Math.min(
    MEDIA_MAX_BYTES,
    (settings.maxUploadMb ?? 50) * 1024 * 1024,
  );
  const uploadsPaused = !settings.uploadsEnabled && !isAdmin;
  const atVisitorLimit = role === 'visitor' && myCount >= visitorLimit;
  const primaryFile = selectedFiles[0] ?? null;

  /**
   * Single entry point that updates the Filling Pond animation (0–100).
   * Connect a real backend upload listener directly to this function later.
   */
  const setProgress = (percent: number) => {
    const clamped = Math.max(0, Math.min(100, percent));
    setPondPercent(clamped);
    pondRef.current?.setProgress(clamped);
  };

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!autoPickRequest) return;
    if (lastNonceRef.current === autoPickRequest.nonce) return;
    lastNonceRef.current = autoPickRequest.nonce;
    const input = fileInputRef.current;
    if (!input) return;
    input.accept = autoPickRequest.accept;
    input.click();
  }, [autoPickRequest]);

  const clearPreview = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setImageDims(null);
    setTextSnippet(null);
  };

  const resetFormFields = () => {
    clearPreview();
    setSelectedFiles([]);
    setTitle('');
    setNote('');
    setVisibility('private');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.accept = 'image/*,audio/*,*/*';
    }
  };

  const resetComposer = () => {
    resetFormFields();
    setProgress(0);
    setPondStatus('idle');
    setPondLabel('');
    setFilesLabel(undefined);
    setPondError(null);
  };

  const pickFiles = (incomingList: FileList | File[] | null | undefined) => {
    const list = incomingList ? Array.from(incomingList) : [];
    if (list.length === 0) return;

    setError(null);
    setLastUploaded(null);
    setPondError(null);
    setPondStatus('idle');
    setProgress(0);
    setPondLabel('');
    setFilesLabel(undefined);

    // Strict validation checks — rejected files NEVER trigger the pond animation
    if (uploadsPaused) {
      setError('New uploads are currently paused by an administrator.');
      return;
    }

    if (role === 'visitor') {
      const remaining = Math.max(0, visitorLimit - myCount);
      if (remaining === 0) {
        setError(
          `Visitor accounts can keep up to ${visitorLimit} items. Upgrade to Member for expanded space.`,
        );
        return;
      }
      if (list.length > remaining) {
        setError(
          `You selected ${list.length} files, but only ${remaining} free ${
            remaining === 1 ? 'slot remains' : 'slots remain'
          } (limit ${visitorLimit}).`,
        );
        return;
      }
    }

    for (const file of list) {
      if (file.size === 0) {
        setError(`“${file.name}” is empty and cannot be uploaded.`);
        return;
      }
      if (file.size > maxBytes) {
        setError(
          `“${file.name}” exceeds the ${formatBytes(maxBytes)} upload limit.`,
        );
        return;
      }
    }

    clearPreview();
    setSelectedFiles(list);

    const first = list[0];
    const nextType = inferMediaType(first);
    setDetectedType(nextType);

    if (list.length === 1) {
      if (nextType === 'photo' || nextType === 'music') {
        setPreviewUrl(URL.createObjectURL(first));
      } else if (isTextPreviewable(first)) {
        void first
          .slice(0, 640)
          .text()
          .then((txt) => {
            const clean = txt.trim();
            if (clean) {
              setTextSnippet(
                clean.length > 420 ? `${clean.slice(0, 420)}…` : clean,
              );
            }
          })
          .catch(() => {});
      }
      setTitle(titleFromFileName(first.name));
    } else {
      setTitle('');
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    pickFiles(e.dataTransfer.files);
  };

  const runUploadBatch = async (filesToUpload: File[]) => {
    if (!user || filesToUpload.length === 0) return;

    // Re-check limits before animating
    if (uploadsPaused) {
      setError('New uploads are currently paused by an administrator.');
      return;
    }
    if (role === 'visitor' && myCount + filesToUpload.length > visitorLimit) {
      setError(
        `Visitor accounts can keep up to ${visitorLimit} items. Upgrade to Member for expanded space.`,
      );
      return;
    }
    for (const file of filesToUpload) {
      if (file.size === 0 || file.size > maxBytes) {
        setError(
          file.size === 0
            ? `“${file.name}” is empty and cannot be uploaded.`
            : `“${file.name}” exceeds the ${formatBytes(maxBytes)} upload limit.`,
        );
        return;
      }
    }

    lastBatchRef.current = filesToUpload;
    setError(null);
    setLastUploaded(null);
    setPondError(null);
    setUploading(true);
    setPondStatus('uploading');
    setProgress(0);

    const total = filesToUpload.length;
    const ownerName =
      profile?.displayName?.trim() ||
      user.displayName?.trim() ||
      user.email?.split('@')[0] ||
      'Visitor';

    const perFileDuration = Math.max(650, Math.round(2000 / total)); // DEMO ONLY: ~2s total curve
    let lastItem: MediaItem | null = null;
    let completed = 0;

    try {
      for (let i = 0; i < total; i++) {
        const file = filesToUpload[i];
        const fileType = inferMediaType(file);
        const startPct = (i / total) * 100;
        const midPct = ((i + 0.78) / total) * 100;
        const endPct = ((i + 1) / total) * 100;

        setFilesLabel(
          total > 1 ? `${i + 1} of ${total} files` : undefined,
        );
        setPondLabel(
          total > 1 ? `Uploading ${file.name}…` : 'Filling pond…',
        );

        // DEMO ONLY: simulates smooth ~2s upload curve; replace with real
        // backend progress events calling setProgress(percent).
        const simPromise = simulateProgressRange(
          startPct,
          midPct,
          perFileDuration,
          (pct) => setProgress(pct),
          () => cancelledRef.current,
        );

        const id = generateMediaId();
        let blobSaved = false;

        try {
          const blob = await readFileAsBlob(file);
          await saveMediaBlob(id, blob);
          blobSaved = true;

          const itemTitle =
            total === 1 && title.trim()
              ? title.trim()
              : titleFromFileName(file.name);

          const item = await createMediaItem({
            id,
            ownerId: user.uid,
            ownerName,
            type: fileType,
            title: itemTitle,
            note: note.trim() || undefined,
            visibility,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
          });

          await simPromise;
          setProgress(endPct);
          onUploaded(item, blob);
          lastItem = item;
          completed += 1;
        } catch (err) {
          if (blobSaved) await deleteMediaBlob(id);
          throw err;
        }
      }

      setProgress(100);
      setPondStatus('done');
      setPondLabel('Uploaded');
      setFilesLabel(total > 1 ? `${total} of ${total} files` : undefined);
      setLastUploaded(lastItem);
      resetFormFields();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not save this upload. Please try again.';
      setPondStatus('error');
      setPondError(msg);
      setFilesLabel(
        total > 1 ? `${completed} of ${total} files` : undefined,
      );
      setError(msg);
      // Keep failed batch intact so Retry works cleanly
      setSelectedFiles(filesToUpload.slice(completed));
    } finally {
      setUploading(false);
    }
  };

  const handleUpload = (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (selectedFiles.length === 0) {
      setError('Choose a photo, music track, or document to upload.');
      return;
    }
    if (selectedFiles.length === 1 && !title.trim()) {
      setError('Give this item a title before placing it on the pond.');
      return;
    }
    void runUploadBatch(selectedFiles);
  };

  const handleRetry = () => {
    const batch =
      selectedFiles.length > 0 ? selectedFiles : lastBatchRef.current;
    if (batch.length === 0) return;
    void runUploadBatch(batch);
  };

  const titleInputId = `upload-title-${variant}`;
  const noteInputId = `upload-note-${variant}`;
  const showBowl = pondStatus !== 'idle';

  const renderPreview = () => {
    if (selectedFiles.length === 0) {
      return (
        <>
          <div className="up-drop-icon">
            <Upload size={variant === 'room' ? 24 : 18} aria-hidden="true" />
          </div>
          <div className="up-drop-copy">
            <strong>
              {uploadsPaused
                ? 'Uploads are paused'
                : 'Drop photos, songs, or documents'}
            </strong>
            <span>
              {uploadsPaused
                ? 'An administrator has temporarily paused new uploads.'
                : `Select one or more files (up to ${Math.round(maxBytes / (1024 * 1024))} MB each)`}
            </span>
          </div>
        </>
      );
    }

    if (selectedFiles.length > 1) {
      const totalSize = selectedFiles.reduce((acc, f) => acc + f.size, 0);
      return (
        <div className="up-preview-wrap">
          <ul className="up-multi-list" onClick={(e) => e.stopPropagation()}>
            {selectedFiles.slice(0, 6).map((f) => {
              const kind = inferMediaType(f);
              return (
                <li key={`${f.name}-${f.size}-${f.lastModified}`}>
                  {kind === 'photo' ? (
                    <ImageIcon size={14} aria-hidden="true" />
                  ) : kind === 'music' ? (
                    <Music size={14} aria-hidden="true" />
                  ) : (
                    <FileText size={14} aria-hidden="true" />
                  )}
                  <span className="up-multi-name">{f.name}</span>
                  <span className="up-mono up-multi-size">
                    {formatBytes(f.size)}
                  </span>
                </li>
              );
            })}
            {selectedFiles.length > 6 && (
              <li className="up-multi-more">
                +{selectedFiles.length - 6} more files
              </li>
            )}
          </ul>
          <div className="up-drop-copy">
            <strong>{selectedFiles.length} files ready</strong>
            <span>
              {formatBytes(totalSize)} total · Click to replace selection
            </span>
          </div>
        </div>
      );
    }

    return (
      <div className="up-preview-wrap">
        {detectedType === 'photo' && previewUrl && (
          <img
            src={previewUrl}
            alt="Selected photo preview"
            className="up-preview-img"
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setImageDims({ w: img.naturalWidth, h: img.naturalHeight });
              }
            }}
          />
        )}

        {detectedType === 'music' && previewUrl && (
          <div
            className="up-preview-audio"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="up-preview-audio-head">
              <Music size={18} aria-hidden="true" />
              <span>Audio preview</span>
            </div>
            <audio controls preload="metadata" src={previewUrl} />
          </div>
        )}

        {detectedType === 'file' && primaryFile && (
          <div className="up-preview-doc">
            <div className="up-preview-doc-head">
              <FileText size={18} aria-hidden="true" />
              <span className="up-mono">{fileExt(primaryFile.name)}</span>
              {primaryFile.type && (
                <span className="up-doc-mime">{primaryFile.type}</span>
              )}
            </div>
            {textSnippet && (
              <pre className="up-doc-snippet">{textSnippet}</pre>
            )}
          </div>
        )}

        {primaryFile && (
          <div className="up-drop-copy">
            <strong>{primaryFile.name}</strong>
            <span>
              {detectedType}
              {' · '}
              {formatBytes(primaryFile.size)}
              {imageDims ? ` · ${imageDims.w}×${imageDims.h} px` : ''}
              {' · Click to replace'}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`up-root is-${variant}`}>
      {error && pondStatus !== 'error' && (
        <div className="auth-alert is-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {lastUploaded && pondStatus === 'done' && (
        <div className="auth-alert is-ok" role="status">
          <span>
            {filesLabel
              ? `${filesLabel} saved as ${lastUploaded.visibility} and added to your pond.`
              : `“${lastUploaded.title}” saved as ${lastUploaded.visibility} and added to your pond.`}
          </span>
          {onFocusOnPond && (
            <button
              type="button"
              className="link"
              onClick={() => onFocusOnPond(lastUploaded)}
            >
              View on pond
            </button>
          )}
        </div>
      )}

      <form
        className={variant === 'room' ? 'room-upload-grid' : 'lib-upload'}
        onSubmit={handleUpload}
      >
        <div
          className={`up-dropzone is-${variant} ${dragActive ? 'is-drag' : ''} ${selectedFiles.length > 0 ? 'has-file' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => {
            if (!uploading && !uploadsPaused) fileInputRef.current?.click();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (
              (e.key === 'Enter' || e.key === ' ') &&
              !uploading &&
              !uploadsPaused
            ) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr"
            accept="image/*,audio/*,*/*"
            disabled={uploading || uploadsPaused}
            onChange={(e) => pickFiles(e.target.files)}
          />
          {showBowl ? (
            <div onClick={(e) => e.stopPropagation()}>
              <FillingPondProgress
                ref={pondRef}
                uid={variant}
                percent={pondPercent}
                status={pondStatus}
                label={pondLabel}
                filesLabel={filesLabel}
                errorMessage={pondError}
                onRetry={handleRetry}
              />
            </div>
          ) : (
            renderPreview()
          )}
        </div>

        {(variant === 'room' || selectedFiles.length > 0) && (
          <div className="up-fields">
            {selectedFiles.length <= 1 && (
              <div className="auth-field">
                <label htmlFor={titleInputId}>Title</label>
                <input
                  id={titleInputId}
                  type="text"
                  maxLength={MEDIA_TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Give it a quiet name"
                  disabled={uploading}
                  required={selectedFiles.length === 1}
                />
              </div>
            )}

            <div className="auth-field">
              <label htmlFor={noteInputId}>Note (optional)</label>
              <input
                id={noteInputId}
                type="text"
                maxLength={MEDIA_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Place, date, mood, or short context"
                disabled={uploading}
              />
            </div>

            <div className="auth-field">
              <label>Visibility</label>
              <div
                className="lib-vis-toggle"
                role="group"
                aria-label="Visibility"
              >
                <button
                  type="button"
                  disabled={uploading}
                  className={visibility === 'private' ? 'is-active' : undefined}
                  aria-pressed={visibility === 'private'}
                  onClick={() => setVisibility('private')}
                >
                  <Lock size={14} aria-hidden="true" />
                  Private
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  className={visibility === 'public' ? 'is-active' : undefined}
                  aria-pressed={visibility === 'public'}
                  onClick={() => setVisibility('public')}
                >
                  <Globe size={14} aria-hidden="true" />
                  Public
                </button>
              </div>
              <span className="up-vis-hint">
                {visibility === 'public'
                  ? 'Appears on the shared pond and in Explore for everyone.'
                  : 'Only visible to you and authorized admins.'}
              </span>
            </div>

            <p className="room-upload-note">
              {uploadsPaused ? (
                'New uploads are temporarily paused by an administrator. Existing items remain accessible.'
              ) : atVisitorLimit ? (
                <>
                  Free limit reached ({myCount} / {visitorLimit}).{' '}
                  {onOpenUpgrade && (
                    <button
                      type="button"
                      className="auth-inline-link"
                      onClick={onOpenUpgrade}
                    >
                      Upgrade membership
                    </button>
                  )}
                </>
              ) : role === 'visitor' ? (
                'Visitor uploads can be set Public or Private. Upgrade to Member to delete uploaded items.'
              ) : (
                'File data stays stored locally in this browser while details and visibility sync to your account.'
              )}
            </p>

            <div className="lib-composer-acts">
              <button
                type="submit"
                className="solid"
                disabled={
                  uploading ||
                  uploadsPaused ||
                  atVisitorLimit ||
                  selectedFiles.length === 0
                }
              >
                {uploading ? (
                  <>
                    <Loader2
                      size={15}
                      className="auth-spin"
                      aria-hidden="true"
                    />
                    Uploading…
                  </>
                ) : selectedFiles.length > 1 ? (
                  `Float ${selectedFiles.length} files`
                ) : (
                  'Float on pond'
                )}
              </button>
              {(selectedFiles.length > 0 || showBowl) && !uploading && (
                <button
                  type="button"
                  className="link"
                  onClick={resetComposer}
                >
                  {pondStatus === 'done' ? 'Upload more' : 'Clear'}
                </button>
              )}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
