import {
  Download,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  Music,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuth } from '../context/AuthContext';
import {
  VISITOR_FREE_LIMIT,
  type MediaItem,
  type MediaType,
  type MediaVisibility,
} from '../firebase/mediaService';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
} from '../firebase/settingsService';
import { formatBytes } from '../stillwater/mediaBlobStore';
import { MUSIC_CARDS, type MusicCardAsset } from '../stillwater/musicCards';
import { UploadComposer } from './UploadComposer';

interface LibraryModalProps {
  open: boolean;
  onClose: () => void;
  items: MediaItem[];
  blobUrls: Record<string, string>;
  loading: boolean;
  settings?: AppSettings;
  onRefresh: () => void;
  onUploaded: (item: MediaItem, blob: Blob) => void;
  onUpdate: (
    id: string,
    patch: { title?: string; note?: string; visibility?: MediaVisibility },
  ) => Promise<void>;
  onDelete: (item: MediaItem) => Promise<void>;
  onFocusOnPond: (item: MediaItem) => void;
  onFocusMusicCard?: (card: MusicCardAsset) => void;
  onOpenAuth?: (view: 'login' | 'account') => void;
}

const TYPE_FILTERS: { id: 'all' | MediaType; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'photo', label: 'Photos' },
  { id: 'music', label: 'Music' },
  { id: 'file', label: 'Files' },
];

const VIS_FILTERS: { id: 'all' | MediaVisibility; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'public', label: 'Public' },
  { id: 'private', label: 'Private' },
];

function fileExt(name: string): string {
  const parts = name.split('.');
  if (parts.length < 2) return 'FILE';
  return parts[parts.length - 1].toUpperCase().slice(0, 6);
}

export function LibraryModal({
  open,
  onClose,
  items,
  blobUrls,
  loading,
  settings = DEFAULT_APP_SETTINGS,
  onRefresh,
  onUploaded,
  onUpdate,
  onDelete,
  onFocusOnPond,
  onFocusMusicCard,
  onOpenAuth,
}: LibraryModalProps) {
  const { user, profile, openModal } = useAuth();

  const [typeFilter, setTypeFilter] = useState<'all' | MediaType>('all');
  const [visFilter, setVisFilter] = useState<'all' | MediaVisibility>('all');
  const [error, setError] = useState<string | null>(null);

  // Per-item action state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const role = profile?.role ?? 'visitor';
  const isAdmin = role === 'admin' && Boolean(user?.emailVerified);
  const visitorLimit = settings.visitorFreeLimit ?? VISITOR_FREE_LIMIT;

  const myCount = useMemo(
    () => (user ? items.filter((item) => item.ownerId === user.uid).length : 0),
    [items, user],
  );

  useEffect(() => {
    document.documentElement.classList.toggle('lib-open', open);
    return () => {
      document.documentElement.classList.remove('lib-open');
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !document.documentElement.classList.contains('admin-open')
      ) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      setPlayingId(null);
      setError(null);
    }
  }, [open]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (visFilter !== 'all' && item.visibility !== visFilter) return false;
      return true;
    });
  }, [items, typeFilter, visFilter]);

  const filteredMusicCards = useMemo(() => {
    if (typeFilter !== 'all' && typeFilter !== 'music') return [];
    if (visFilter === 'private') return [];
    return MUSIC_CARDS;
  }, [typeFilter, visFilter]);

  if (!open) return null;

  const handleToggleVisibility = async (item: MediaItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      await onUpdate(item.id, {
        visibility: item.visibility === 'public' ? 'private' : 'public',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update visibility.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (item: MediaItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      await onDelete(item);
      setConfirmDeleteId(null);
      if (playingId === item.id) setPlayingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete item.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lib-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="auth-panel lib-panel">
        <button
          type="button"
          className="auth-close"
          aria-label="Close library"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>

        <div className="lib-head">
          <div>
            <p className="auth-eyebrow">Personal Archive</p>
            <h2 id="lib-heading" className="auth-title">
              Library
            </h2>
          </div>

          {user && (
            <div className="lib-quota">
              {role === 'visitor' ? (
                <>
                  <span>
                    {myCount} / {visitorLimit} free items
                  </span>
                  <button
                    type="button"
                    className="auth-inline-link"
                    onClick={() => {
                      if (onOpenAuth) onOpenAuth('account');
                      else {
                        onClose();
                        openModal('account');
                      }
                    }}
                  >
                    Upgrade
                  </button>
                </>
              ) : (
                <span>
                  {role === 'admin' ? 'Admin' : 'Member'} · {myCount} uploaded
                </span>
              )}
            </div>
          )}
        </div>

        <p className="auth-subtitle">
          Upload photos, music, and general files. Choose public to float them
          for everyone, or private to keep them only for you. File data stays
          stored locally in this browser while permissions and details sync to
          your account.
        </p>

        {settings.announcement && (
          <p className="adm-notice" role="status">
            {settings.announcement}
          </p>
        )}

        {error && (
          <div className="auth-alert is-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {!user ? (
          <div className="lib-signed-out">
            <p>
              Sign in to upload your own photos, music tracks, and files onto
              the pond. Public uploads from other visitors still float below.
            </p>
            <button
              type="button"
              className="solid"
              onClick={() => {
                if (onOpenAuth) onOpenAuth('login');
                else {
                  onClose();
                  openModal('login');
                }
              }}
            >
              Sign in / Register
            </button>
          </div>
        ) : (
          <UploadComposer
            variant="modal"
            myCount={myCount}
            settings={settings}
            isAdmin={isAdmin}
            onUploaded={onUploaded}
            onFocusOnPond={onFocusOnPond}
            onOpenUpgrade={() => {
              if (onOpenAuth) onOpenAuth('account');
              else {
                onClose();
                openModal('account');
              }
            }}
          />
        )}

        <div className="lib-toolbar">
          <div className="lib-filter-group" role="tablist" aria-label="Filter by type">
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={typeFilter === f.id}
                className={typeFilter === f.id ? 'is-active' : undefined}
                onClick={() => setTypeFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="lib-toolbar-right">
            <div className="lib-vis-filter" role="group" aria-label="Filter by visibility">
              {VIS_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={visFilter === f.id}
                  className={visFilter === f.id ? 'is-active' : undefined}
                  onClick={() => setVisFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="lib-icon-btn"
              aria-label="Refresh library"
              onClick={onRefresh}
              disabled={loading}
            >
              <RefreshCw
                size={14}
                className={loading ? 'auth-spin' : undefined}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {loading && items.length === 0 && filteredMusicCards.length === 0 ? (
          <div className="auth-loading-row lib-empty">
            <Loader2 size={15} className="auth-spin" aria-hidden="true" />
            <span>Loading archive…</span>
          </div>
        ) : filteredItems.length === 0 && filteredMusicCards.length === 0 ? (
          <div className="lib-empty">
            <p>
              {items.length === 0
                ? 'No uploads yet. Add a photo, music track, or file above to see it float on the pond.'
                : 'No items match the current filters.'}
            </p>
          </div>
        ) : (
          <ul className="lib-grid">
            {filteredMusicCards.map((card) => (
              <li key={card.id} className="lib-card">
                <div className="lib-thumb">
                  <img
                    src={card.imageUrl}
                    alt={`${card.title} by ${card.artist}`}
                    className={
                      card.aspect === 'portrait' ? 'lib-thumb-portrait' : undefined
                    }
                  />
                  <span className="lib-vis-tag is-public">
                    <Music size={11} aria-hidden="true" />
                    music
                  </span>
                </div>
                <div className="lib-card-body">
                  <div className="lib-card-title">{card.title}</div>
                  <div className="lib-card-meta">
                    <span>{card.artist}</span>
                    <span>·</span>
                    <span>{card.timestamp}</span>
                  </div>
                  <div className="lib-card-acts">
                    <button
                      type="button"
                      className="auth-small-btn"
                      onClick={() => onFocusMusicCard?.(card)}
                      title="Lift this music card on the pond"
                    >
                      <Waves size={13} aria-hidden="true" />
                      Pond
                    </button>
                    <a
                      className="auth-small-btn"
                      href={card.imageUrl}
                      download={card.fileName}
                      title={`Download ${card.fileName}`}
                    >
                      <Download size={13} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </li>
            ))}
            {filteredItems.map((item) => {
              const url = blobUrls[item.id];
              const canManage =
                Boolean(user) && (item.ownerId === user!.uid || isAdmin);
              const canDelete =
                Boolean(user) &&
                (isAdmin ||
                  (item.ownerId === user!.uid && role === 'member'));
              const isBusy = busyId === item.id;
              const isPlaying = playingId === item.id;

              return (
                <li key={item.id} className="lib-card">
                  <div className="lib-thumb">
                    {item.type === 'photo' && url ? (
                      <img src={url} alt={item.title} />
                    ) : item.type === 'music' ? (
                      <div className="lib-thumb-art is-music">
                        <Music size={22} aria-hidden="true" />
                        <span>AUDIO</span>
                      </div>
                    ) : item.type === 'photo' ? (
                      <div className="lib-thumb-art">
                        <ImageIcon size={20} aria-hidden="true" />
                        <span>PHOTO</span>
                      </div>
                    ) : (
                      <div className="lib-thumb-art">
                        <FileText size={20} aria-hidden="true" />
                        <span>{fileExt(item.fileName)}</span>
                      </div>
                    )}
                    <span className={`lib-vis-tag is-${item.visibility}`}>
                      {item.visibility === 'public' ? (
                        <Globe size={11} aria-hidden="true" />
                      ) : (
                        <Lock size={11} aria-hidden="true" />
                      )}
                      {item.visibility}
                    </span>
                  </div>

                  <div className="lib-card-body">
                    <div className="lib-card-title">{item.title}</div>
                    <div className="lib-card-meta">
                      <span>{formatBytes(item.sizeBytes)}</span>
                      <span>·</span>
                      <span>{item.ownerName}</span>
                    </div>
                    {item.note && <p className="lib-card-note">{item.note}</p>}
                    {!url && (
                      <p className="lib-card-local">
                        Stored on the uploading device
                      </p>
                    )}

                    {item.type === 'music' && url && isPlaying && (
                      <audio
                        className="lib-audio"
                        controls
                        autoPlay
                        preload="metadata"
                        src={url}
                      />
                    )}

                    <div className="lib-card-acts">
                      <button
                        type="button"
                        className="auth-small-btn"
                        onClick={() => onFocusOnPond(item)}
                        title="Catch this item on the pond"
                      >
                        <Waves size={13} aria-hidden="true" />
                        Pond
                      </button>

                      {item.type === 'music' && url && (
                        <button
                          type="button"
                          className="auth-small-btn"
                          onClick={() =>
                            setPlayingId(isPlaying ? null : item.id)
                          }
                        >
                          {isPlaying ? (
                            <Pause size={13} aria-hidden="true" />
                          ) : (
                            <Play size={13} aria-hidden="true" />
                          )}
                          {isPlaying ? 'Hide' : 'Play'}
                        </button>
                      )}

                      {url && (
                        <a
                          className="auth-small-btn"
                          href={url}
                          download={item.fileName}
                          title={`Download ${item.fileName}`}
                        >
                          <Download size={13} aria-hidden="true" />
                        </a>
                      )}

                      {canManage && (
                        <>
                          <button
                            type="button"
                            className="auth-small-btn"
                            disabled={isBusy}
                            onClick={() => void handleToggleVisibility(item)}
                            title={
                              item.visibility === 'public'
                                ? 'Switch to private'
                                : 'Switch to public'
                            }
                          >
                            {item.visibility === 'public' ? (
                              <Lock size={13} aria-hidden="true" />
                            ) : (
                              <Globe size={13} aria-hidden="true" />
                            )}
                          </button>

                          {canDelete &&
                            (confirmDeleteId === item.id ? (
                              <button
                                type="button"
                                className="auth-small-btn lib-danger-confirm"
                                disabled={isBusy}
                                onClick={() => void handleConfirmDelete(item)}
                              >
                                {isBusy ? (
                                  <Loader2
                                    size={13}
                                    className="auth-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  'Confirm'
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="auth-small-btn lib-danger"
                                disabled={isBusy}
                                aria-label={`Delete ${item.title}`}
                                onClick={() => setConfirmDeleteId(item.id)}
                              >
                                <Trash2 size={13} aria-hidden="true" />
                              </button>
                            ))}
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
