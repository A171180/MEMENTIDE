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
import { ROLE_META } from '../firebase/authTypes';
import {
  VISITOR_FREE_LIMIT,
  type MediaItem,
  type MediaVisibility,
} from '../firebase/mediaService';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
} from '../firebase/settingsService';
import { MOMENTS } from '../stillwater/data';
import { formatBytes } from '../stillwater/mediaBlobStore';
import { MUSIC_CARDS, type MusicCardAsset } from '../stillwater/musicCards';
import { ExploreView } from './ExploreView';
import { UploadComposer } from './UploadComposer';

export type RoomSection = 'photos' | 'music' | 'files' | 'uploads' | 'explore';

interface PersonalRoomProps {
  open: boolean;
  initialSection?: RoomSection;
  onClose: () => void;
  items: MediaItem[];
  blobUrls: Record<string, string>;
  loading: boolean;
  settings?: AppSettings;
  raining: boolean;
  soundOn: boolean;
  timeVal: number;
  timeName: string;
  onToggleRain: () => void;
  onToggleSound: () => void;
  onTimeChange: (value: number) => void;
  onRefresh: () => void;
  onUploaded: (item: MediaItem, blob: Blob) => void;
  onUpdate: (
    id: string,
    patch: { title?: string; note?: string; visibility?: MediaVisibility },
  ) => Promise<void>;
  onDelete: (item: MediaItem) => Promise<void>;
  onFocusOnPond: (item: MediaItem) => void;
  onFocusMusicCard: (card: MusicCardAsset) => void;
  onFocusMoment: (index: number) => void;
  onOpenAdmin?: () => void;
  onOpenAuth?: (view?: 'login' | 'account') => void;
}

const SECTIONS: { id: RoomSection; label: string }[] = [
  { id: 'explore', label: 'Explore' },
  { id: 'photos', label: 'My Photos' },
  { id: 'music', label: 'My Music' },
  { id: 'files', label: 'My Files' },
  { id: 'uploads', label: 'Uploads' },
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

export function PersonalRoom({
  open,
  initialSection = 'photos',
  onClose,
  items,
  blobUrls,
  loading,
  settings = DEFAULT_APP_SETTINGS,
  raining,
  soundOn,
  timeVal,
  timeName,
  onToggleRain,
  onToggleSound,
  onTimeChange,
  onRefresh,
  onUploaded,
  onUpdate,
  onDelete,
  onFocusOnPond,
  onFocusMusicCard,
  onFocusMoment,
  onOpenAdmin,
  onOpenAuth,
}: PersonalRoomProps) {
  const { user, profile, openModal } = useAuth();

  const [section, setSection] = useState<RoomSection>(initialSection);
  const [visFilter, setVisFilter] = useState<'all' | MediaVisibility>('all');
  const [autoPickRequest, setAutoPickRequest] = useState<{
    accept: string;
    nonce: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Per-item action state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const role = profile?.role ?? 'visitor';
  const isAdmin = role === 'admin' && Boolean(user?.emailVerified);
  const visitorLimit = settings.visitorFreeLimit ?? VISITOR_FREE_LIMIT;
  const displayName =
    profile?.displayName?.trim() ||
    user?.displayName?.trim() ||
    user?.email?.split('@')[0] ||
    'Stillwater';

  useEffect(() => {
    document.documentElement.classList.toggle('room-open', open);
    return () => {
      document.documentElement.classList.remove('room-open');
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setSection(user ? initialSection : 'explore');
      setError(null);
      setConfirmDeleteId(null);
    } else {
      setPlayingId(null);
    }
  }, [open, initialSection, user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !document.documentElement.classList.contains('auth-open') &&
        !document.documentElement.classList.contains('lib-open') &&
        !document.documentElement.classList.contains('admin-open')
      ) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const myItems = useMemo(
    () => (user ? items.filter((item) => item.ownerId === user.uid) : []),
    [items, user],
  );

  const myPhotos = useMemo(
    () =>
      myItems.filter(
        (item) =>
          item.type === 'photo' &&
          (visFilter === 'all' || item.visibility === visFilter),
      ),
    [myItems, visFilter],
  );

  const myMusic = useMemo(
    () =>
      myItems.filter(
        (item) =>
          item.type === 'music' &&
          (visFilter === 'all' || item.visibility === visFilter),
      ),
    [myItems, visFilter],
  );

  const myFiles = useMemo(
    () =>
      myItems.filter(
        (item) =>
          item.type === 'file' &&
          (visFilter === 'all' || item.visibility === visFilter),
      ),
    [myItems, visFilter],
  );

  const publicItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.visibility === 'public' &&
          (item.type === 'photo' || item.type === 'music'),
      ),
    [items],
  );

  if (!open) return null;

  const activeSection: RoomSection = user ? section : 'explore';

  const myPhotoCount = myItems.filter((x) => x.type === 'photo').length;
  const myMusicCount = myItems.filter((x) => x.type === 'music').length;
  const myFileCount = myItems.filter((x) => x.type === 'file').length;
  const myPrivateCount = myItems.filter((x) => x.visibility === 'private').length;
  const myPublicCount = myItems.length - myPrivateCount;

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

  const jumpToUpload = (accept?: string) => {
    setSection('uploads');
    setAutoPickRequest({
      accept: accept ?? 'image/*,audio/*,*/*',
      nonce: Date.now(),
    });
  };

  const sectionMeta = () => {
    switch (activeSection) {
      case 'photos':
        return `${myPhotoCount} ${myPhotoCount === 1 ? 'photo' : 'photos'} · ${myPublicCount} public · ${myPrivateCount} private`;
      case 'music':
        return `${myMusicCount} uploaded · ${MUSIC_CARDS.length} saved cards`;
      case 'files':
        return `${myFileCount} ${myFileCount === 1 ? 'file' : 'files'} · stored privately or shared on the water`;
      case 'uploads':
        return role === 'visitor'
          ? `${ROLE_META[role].label} · ${myItems.length} / ${visitorLimit} free items`
          : `${ROLE_META[role].label} · ${myItems.length} uploaded`;
      case 'explore':
        return `${publicItems.length} public uploads · ${MUSIC_CARDS.length} music cards · ${MOMENTS.length} pond moments`;
    }
  };

  const sectionTitle = () => {
    const found = SECTIONS.find((s) => s.id === activeSection);
    return found?.label ?? 'Explore';
  };

  const canManage = (item: MediaItem) =>
    Boolean(user) && (item.ownerId === user!.uid || isAdmin);
  const canDelete = (item: MediaItem) =>
    Boolean(user) &&
    (isAdmin || (item.ownerId === user!.uid && role === 'member'));

  const renderItemActions = (item: MediaItem, showPlay = false) => {
    const url = blobUrls[item.id];
    const isBusy = busyId === item.id;
    const isPlaying = playingId === item.id;
    return (
      <div className="room-item-acts">
        <button
          type="button"
          className="room-act"
          onClick={() => onFocusOnPond(item)}
        >
          <Waves size={13} aria-hidden="true" />
          Pond
        </button>

        {showPlay && url && (
          <button
            type="button"
            className="room-act"
            onClick={() => setPlayingId(isPlaying ? null : item.id)}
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
            className="room-act"
            href={url}
            download={item.fileName}
            title={`Download ${item.fileName}`}
          >
            <Download size={13} aria-hidden="true" />
            Download
          </a>
        )}

        {canManage(item) && (
          <>
            <button
              type="button"
              className="room-act"
              disabled={isBusy}
              onClick={() => void handleToggleVisibility(item)}
            >
              {item.visibility === 'public' ? (
                <Lock size={13} aria-hidden="true" />
              ) : (
                <Globe size={13} aria-hidden="true" />
              )}
              {item.visibility === 'public' ? 'Make private' : 'Make public'}
            </button>

            {canDelete(item) &&
              (confirmDeleteId === item.id ? (
                <button
                  type="button"
                  className="room-act is-danger"
                  disabled={isBusy}
                  onClick={() => void handleConfirmDelete(item)}
                >
                  {isBusy ? (
                    <Loader2 size={13} className="auth-spin" aria-hidden="true" />
                  ) : (
                    'Confirm'
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="room-act"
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
    );
  };

  return (
    <div
      className="room-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={user ? `Explore and ${displayName}'s Stillwater room` : 'Explore Stillwater'}
    >
      <header className="room-top">
        <div className="room-brand">
          <button
            type="button"
            className="room-wordmark"
            onClick={onClose}
            title="Return to the pond"
          >
            Stillwater
          </button>
          <span className="room-sep" aria-hidden="true">
            /
          </span>
          <span className="room-owner">
            {user ? `${displayName}’s room` : 'Explore'}
          </span>
        </div>

        <nav className="room-nav" aria-label="Explore and room sections">
          {(user ? SECTIONS : SECTIONS.slice(0, 1)).map((s) => (
            <button
              key={s.id}
              type="button"
              className={activeSection === s.id ? 'is-active' : undefined}
              aria-current={activeSection === s.id ? 'page' : undefined}
              onClick={() => setSection(s.id)}
            >
              {s.label}
            </button>
          ))}
        </nav>

        <div className="room-top-right">
          {user ? (
            <>
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  className="room-quiet-link"
                  onClick={onOpenAdmin}
                >
                  Admin
                </button>
              )}
              <button
                type="button"
                className="room-quiet-link"
                onClick={() =>
                  onOpenAuth ? onOpenAuth('account') : openModal('account')
                }
              >
                {ROLE_META[role].label}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="room-quiet-link"
              onClick={() =>
                onOpenAuth ? onOpenAuth('login') : openModal('login')
              }
            >
              Sign in for room
            </button>
          )}
          <button
            type="button"
            className="room-close"
            onClick={onClose}
            aria-label="Return to pond"
          >
            <span>Pond</span>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="room-scroll">
        <div className="room-inner">
          <div className="room-hero">
            <div>
              <h1 className="room-title">{sectionTitle()}</h1>
              <p className="room-meta">{sectionMeta()}</p>
            </div>

            <div className="room-hero-acts">
              {user &&
                (activeSection === 'photos' ||
                  activeSection === 'music' ||
                  activeSection === 'files') && (
                  <div
                    className="room-vis-filter"
                    role="group"
                    aria-label="Filter by visibility"
                  >
                    {VIS_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={visFilter === f.id ? 'is-active' : undefined}
                        aria-pressed={visFilter === f.id}
                        onClick={() => setVisFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}

              <button
                type="button"
                className="room-refresh"
                aria-label="Refresh explore and room"
                onClick={onRefresh}
                disabled={loading}
              >
                <RefreshCw
                  size={15}
                  className={loading ? 'auth-spin' : undefined}
                  aria-hidden="true"
                />
              </button>

              {user && activeSection !== 'uploads' && (
                <button
                  type="button"
                  className="solid"
                  onClick={() => setSection('uploads')}
                >
                  Add item
                </button>
              )}
            </div>
          </div>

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

          {/* ---------- MY PHOTOS ---------- */}
          {activeSection === 'photos' && (
            <section className="room-section" aria-label="My Photos">
              {myPhotos.length === 0 ? (
                <div className="room-empty">
                  <p>
                    {myPhotoCount === 0
                      ? 'Your gallery on the water is still quiet. Upload a photograph to let it float here.'
                      : 'No photographs match this visibility filter.'}
                  </p>
                  {myPhotoCount === 0 && (
                    <button
                      type="button"
                      className="solid"
                      onClick={() => jumpToUpload('image/*')}
                    >
                      Upload a photo
                    </button>
                  )}
                </div>
              ) : (
                <ul className="room-photo-grid">
                  {myPhotos.map((item) => {
                    const url = blobUrls[item.id];
                    return (
                      <li key={item.id} className="room-print">
                        <button
                          type="button"
                          className="room-print-frame"
                          onClick={() => onFocusOnPond(item)}
                          title={`Float ${item.title} on the pond`}
                        >
                          {url ? (
                            <img src={url} alt={item.title} />
                          ) : (
                            <div className="room-print-missing">
                              <ImageIcon size={22} aria-hidden="true" />
                              <span>Stored on uploading device</span>
                            </div>
                          )}
                        </button>
                        <div className="room-print-caption">
                          <h3>{item.title}</h3>
                          <p className="room-line-meta">
                            <span>{item.visibility}</span>
                            <span aria-hidden="true">·</span>
                            <span className="room-mono">
                              {formatBytes(item.sizeBytes)}
                            </span>
                          </p>
                          {item.note && (
                            <p className="room-note">{item.note}</p>
                          )}
                          {renderItemActions(item)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* ---------- MY MUSIC ---------- */}
          {activeSection === 'music' && (
            <section className="room-section" aria-label="My Music">
              {myMusic.length > 0 && (
                <div className="room-block">
                  <h2 className="room-subhead">Your tracks</h2>
                  <ul className="room-ledger">
                    {myMusic.map((item) => {
                      const url = blobUrls[item.id];
                      const isPlaying = playingId === item.id;
                      return (
                        <li key={item.id} className="room-ledger-row">
                          <div className="room-ledger-main">
                            <div className="room-ledger-kind">
                              <Music size={16} aria-hidden="true" />
                            </div>
                            <div className="room-ledger-copy">
                              <h3>{item.title}</h3>
                              <p className="room-line-meta">
                                <span>{item.visibility}</span>
                                <span aria-hidden="true">·</span>
                                <span className="room-mono">
                                  {formatBytes(item.sizeBytes)}
                                </span>
                                {item.note && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{item.note}</span>
                                  </>
                                )}
                                {!url && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="room-lily">
                                      Stored on uploading device
                                    </span>
                                  </>
                                )}
                              </p>
                              {url && isPlaying && (
                                <audio
                                  className="room-audio"
                                  controls
                                  autoPlay
                                  preload="metadata"
                                  src={url}
                                />
                              )}
                            </div>
                          </div>
                          {renderItemActions(item, true)}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {myMusic.length === 0 && (
                <div className="room-empty-compact">
                  <p>
                    No audio tracks uploaded yet. Add an MP3, WAV, or M4A to
                    listen directly from your room.
                  </p>
                  <button
                    type="button"
                    className="link"
                    onClick={() => jumpToUpload('audio/*')}
                  >
                    Upload audio
                  </button>
                </div>
              )}

              <div className="room-block">
                <h2 className="room-subhead">Saved music cards</h2>
                <ul className="room-music-grid">
                  {MUSIC_CARDS.map((card) => (
                    <li key={card.id} className="room-music-item">
                      <button
                        type="button"
                        className="room-music-frame"
                        onClick={() => onFocusMusicCard(card)}
                        title={`Lift ${card.title} on the pond`}
                      >
                        <img
                          src={card.imageUrl}
                          alt={`${card.title} by ${card.artist}`}
                          className={
                            card.aspect === 'portrait'
                              ? 'is-portrait'
                              : undefined
                          }
                        />
                      </button>
                      <div className="room-print-caption">
                        <h3>{card.title}</h3>
                        <p className="room-line-meta">
                          <span>{card.artist}</span>
                          <span aria-hidden="true">·</span>
                          <span className="room-mono">{card.timestamp}</span>
                        </p>
                        <div className="room-item-acts">
                          <button
                            type="button"
                            className="room-act"
                            onClick={() => onFocusMusicCard(card)}
                          >
                            <Waves size={13} aria-hidden="true" />
                            Pond
                          </button>
                          <a
                            className="room-act"
                            href={card.imageUrl}
                            download={card.fileName}
                          >
                            <Download size={13} aria-hidden="true" />
                            Download
                          </a>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {/* ---------- MY FILES ---------- */}
          {activeSection === 'files' && (
            <section className="room-section" aria-label="My Files">
              {myFiles.length === 0 ? (
                <div className="room-empty">
                  <p>
                    {myFileCount === 0
                      ? 'Keep documents, notes, and quiet keepsakes here. Choose public or private for each file.'
                      : 'No files match this visibility filter.'}
                  </p>
                  {myFileCount === 0 && (
                    <button
                      type="button"
                      className="solid"
                      onClick={() => jumpToUpload('*/*')}
                    >
                      Upload a file
                    </button>
                  )}
                </div>
              ) : (
                <ul className="room-ledger">
                  {myFiles.map((item) => {
                    const url = blobUrls[item.id];
                    return (
                      <li key={item.id} className="room-ledger-row">
                        <div className="room-ledger-main">
                          <div className="room-ledger-ext">
                            {fileExt(item.fileName)}
                          </div>
                          <div className="room-ledger-copy">
                            <h3>{item.title}</h3>
                            <p className="room-line-meta">
                              <span>{item.fileName}</span>
                              <span aria-hidden="true">·</span>
                              <span className="room-mono">
                                {formatBytes(item.sizeBytes)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{item.visibility}</span>
                              {!url && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="room-lily">
                                    Stored on uploading device
                                  </span>
                                </>
                              )}
                            </p>
                            {item.note && (
                              <p className="room-note">{item.note}</p>
                            )}
                          </div>
                        </div>
                        {renderItemActions(item)}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* ---------- UPLOADS ---------- */}
          {activeSection === 'uploads' && (
            <section className="room-section" aria-label="Uploads">
              <UploadComposer
                variant="room"
                myCount={myItems.length}
                settings={settings}
                isAdmin={isAdmin}
                autoPickRequest={autoPickRequest}
                onUploaded={onUploaded}
                onFocusOnPond={onFocusOnPond}
                onOpenUpgrade={() => openModal('account')}
              />

              <div className="room-block">
                <h2 className="room-subhead">All your uploads</h2>
                {myItems.length === 0 ? (
                  <p className="room-empty-line">
                    Items you add will appear here for quick visibility changes
                    or removal.
                  </p>
                ) : (
                  <ul className="room-ledger">
                    {myItems.map((item) => (
                      <li key={item.id} className="room-ledger-row">
                        <div className="room-ledger-main">
                          <div className="room-ledger-kind">
                            {item.type === 'photo' ? (
                              <ImageIcon size={16} aria-hidden="true" />
                            ) : item.type === 'music' ? (
                              <Music size={16} aria-hidden="true" />
                            ) : (
                              <FileText size={16} aria-hidden="true" />
                            )}
                          </div>
                          <div className="room-ledger-copy">
                            <h3>{item.title}</h3>
                            <p className="room-line-meta">
                              <span>{item.type}</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.visibility}</span>
                              <span aria-hidden="true">·</span>
                              <span className="room-mono">
                                {formatBytes(item.sizeBytes)}
                              </span>
                            </p>
                          </div>
                        </div>
                        {renderItemActions(item, item.type === 'music')}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* ---------- EXPLORE ---------- */}
          {activeSection === 'explore' && (
            <section className="room-section" aria-label="Explore">
              {!settings.publicExploreEnabled && !isAdmin ? (
                <div className="room-empty">
                  <p>
                    Shared Explore is currently paused by an administrator.
                    {user
                      ? ' Your own uploads remain available in your room.'
                      : ' Return to the pond to browse your moments.'}
                  </p>
                </div>
              ) : (
                <ExploreView
                  items={items}
                  blobUrls={blobUrls}
                  loading={loading}
                  currentUserId={user?.uid ?? null}
                  onRefresh={onRefresh}
                  onFocusOnPond={onFocusOnPond}
                  onFocusMusicCard={onFocusMusicCard}
                  onFocusMoment={onFocusMoment}
                />
              )}
            </section>
          )}
        </div>
      </div>

      <footer className="room-atmosphere" aria-label="Pond atmosphere">
        <div className="room-atmo-group">
          <button
            type="button"
            aria-pressed={raining}
            onClick={onToggleRain}
          >
            Rain
          </button>
          <button
            type="button"
            aria-pressed={soundOn}
            onClick={onToggleSound}
          >
            Sound
          </button>
        </div>
        <label className="time room-atmo-time">
          <output>{timeName}</output>
          <span className="sr">Time of day</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.005"
            value={timeVal}
            onChange={(e) => onTimeChange(Number(e.target.value))}
          />
        </label>
      </footer>
    </div>
  );
}
