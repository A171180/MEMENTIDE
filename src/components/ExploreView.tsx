import {
  ArrowLeft,
  Download,
  Image as ImageIcon,
  Music,
  Pause,
  Play,
  RefreshCw,
  Search,
  Waves,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '../firebase/mediaService';
import { ART, MOMENTS, artUrl } from '../stillwater/data';
import { formatBytes } from '../stillwater/mediaBlobStore';
import { MUSIC_CARDS, type MusicCardAsset } from '../stillwater/musicCards';

export interface PublicCollection {
  ownerId: string;
  ownerName: string;
  items: MediaItem[];
  photoCount: number;
  musicCount: number;
}

interface ExploreViewProps {
  items: MediaItem[];
  blobUrls: Record<string, string>;
  loading?: boolean;
  currentUserId?: string | null;
  onRefresh?: () => void;
  onFocusOnPond: (item: MediaItem) => void;
  onFocusMusicCard: (card: MusicCardAsset) => void;
  onFocusMoment: (index: number) => void;
}

const EXPLORE_FILTERS: {
  id: 'all' | 'collections' | 'photo' | 'music' | 'moments';
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'collections', label: 'Collections' },
  { id: 'photo', label: 'Photos' },
  { id: 'music', label: 'Music' },
  { id: 'moments', label: 'Moments' },
];

export function ExploreView({
  items,
  blobUrls,
  loading = false,
  currentUserId,
  onRefresh,
  onFocusOnPond,
  onFocusMusicCard,
  onFocusMoment,
}: ExploreViewProps) {
  const [filter, setFilter] = useState<
    'all' | 'collections' | 'photo' | 'music' | 'moments'
  >('all');
  const [query, setQuery] = useState('');
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [ownerTypeFilter, setOwnerTypeFilter] = useState<
    'all' | 'photo' | 'music'
  >('all');
  const [playingId, setPlayingId] = useState<string | null>(null);

  const momentUrls = useMemo(() => ART.photos.map(artUrl), []);

  // Strictly public photos and music only — never expose private items in Explore
  const publicMedia = useMemo(
    () =>
      items.filter(
        (item) =>
          item.visibility === 'public' &&
          (item.type === 'photo' || item.type === 'music'),
      ),
    [items],
  );

  // Group public items by creator so visitors can browse each person's public collection
  const collections = useMemo<PublicCollection[]>(() => {
    const map = new Map<string, PublicCollection>();
    for (const item of publicMedia) {
      let col = map.get(item.ownerId);
      if (!col) {
        col = {
          ownerId: item.ownerId,
          ownerName: item.ownerName,
          items: [],
          photoCount: 0,
          musicCount: 0,
        };
        map.set(item.ownerId, col);
      }
      col.items.push(item);
      if (item.type === 'photo') col.photoCount++;
      if (item.type === 'music') col.musicCount++;
    }
    return Array.from(map.values()).sort((a, b) => {
      // Show other people's collections ahead of your own when signed in
      const aMine = currentUserId && a.ownerId === currentUserId ? 1 : 0;
      const bMine = currentUserId && b.ownerId === currentUserId ? 1 : 0;
      if (aMine !== bMine) return aMine - bMine;
      return b.items.length - a.items.length;
    });
  }, [publicMedia, currentUserId]);

  const selectedCollection = useMemo(
    () =>
      selectedOwnerId
        ? collections.find((c) => c.ownerId === selectedOwnerId) ?? null
        : null,
    [collections, selectedOwnerId],
  );

  const q = query.trim().toLowerCase();

  const filteredCollections = useMemo(() => {
    if (!q) return collections;
    return collections.filter(
      (col) =>
        col.ownerName.toLowerCase().includes(q) ||
        col.items.some((it) =>
          `${it.title} ${it.note ?? ''}`.toLowerCase().includes(q),
        ),
    );
  }, [collections, q]);

  const filteredPublicItems = useMemo(() => {
    if (filter === 'collections' || filter === 'moments') return [];
    return publicMedia.filter((item) => {
      if (filter !== 'all' && item.type !== filter) return false;
      if (q) {
        const hay = `${item.title} ${item.ownerName} ${item.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [publicMedia, filter, q]);

  const filteredMusicCards = useMemo(() => {
    if (filter !== 'all' && filter !== 'music') return [];
    return MUSIC_CARDS.filter((card) => {
      if (!q) return true;
      return `${card.title} ${card.artist}`.toLowerCase().includes(q);
    });
  }, [filter, q]);

  const filteredMoments = useMemo(() => {
    if (filter !== 'all' && filter !== 'moments') return [];
    return MOMENTS.map((mo, index) => ({
      mo,
      index,
      url: momentUrls[index],
    })).filter(({ mo }) => {
      if (!q) return true;
      return `${mo.name} ${mo.where} ${mo.text}`.toLowerCase().includes(q);
    });
  }, [filter, q, momentUrls]);

  // ---------- Selected Creator Public Collection View ----------
  if (selectedCollection) {
    const visibleItems = selectedCollection.items.filter((item) => {
      if (ownerTypeFilter !== 'all' && item.type !== ownerTypeFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const isMine =
      Boolean(currentUserId) && selectedCollection.ownerId === currentUserId;

    return (
      <div className="exp-view">
        <div className="exp-col-head">
          <button
            type="button"
            className="exp-back"
            onClick={() => {
              setSelectedOwnerId(null);
              setOwnerTypeFilter('all');
              setPlayingId(null);
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            All collections
          </button>

          <div className="exp-col-title-row">
            <div>
              <h2 className="exp-col-title">
                {selectedCollection.ownerName}
                {isMine ? ' (you)' : ''}
              </h2>
              <p className="room-line-meta">
                <span>Public collection</span>
                <span aria-hidden="true">·</span>
                <span className="room-mono">
                  {selectedCollection.photoCount}{' '}
                  {selectedCollection.photoCount === 1 ? 'photo' : 'photos'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="room-mono">
                  {selectedCollection.musicCount}{' '}
                  {selectedCollection.musicCount === 1 ? 'track' : 'tracks'}
                </span>
              </p>
            </div>

            <div
              className="room-vis-filter"
              role="group"
              aria-label="Filter collection media"
            >
              {(['all', 'photo', 'music'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={ownerTypeFilter === t ? 'is-active' : undefined}
                  aria-pressed={ownerTypeFilter === t}
                  onClick={() => setOwnerTypeFilter(t)}
                >
                  {t === 'all' ? 'All' : t === 'photo' ? 'Photos' : 'Music'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <p className="room-empty-line">
            No public items match this filter in {selectedCollection.ownerName}
            ’s collection.
          </p>
        ) : (
          <ul className="room-photo-grid">
            {visibleItems.map((item) => {
              const url = blobUrls[item.id];
              const isPlaying = playingId === item.id;
              return (
                <li key={item.id} className="room-print">
                  <button
                    type="button"
                    className="room-print-frame"
                    onClick={() => onFocusOnPond(item)}
                    title={`Float ${item.title} on the pond`}
                  >
                    {item.type === 'photo' && url ? (
                      <img src={url} alt={item.title} />
                    ) : (
                      <div className="room-print-missing">
                        {item.type === 'music' ? (
                          <Music size={22} aria-hidden="true" />
                        ) : (
                          <ImageIcon size={22} aria-hidden="true" />
                        )}
                        <span>{item.type === 'music' ? 'AUDIO' : 'PHOTO'}</span>
                      </div>
                    )}
                  </button>
                  <div className="room-print-caption">
                    <h3>{item.title}</h3>
                    <p className="room-line-meta">
                      <span>{item.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="room-mono">
                        {formatBytes(item.sizeBytes)}
                      </span>
                      {!url && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="room-lily">
                            Stored on uploading device
                          </span>
                        </>
                      )}
                    </p>
                    {item.note && <p className="room-note">{item.note}</p>}
                    {item.type === 'music' && url && isPlaying && (
                      <audio
                        className="room-audio"
                        controls
                        autoPlay
                        preload="metadata"
                        src={url}
                      />
                    )}
                    <div className="room-item-acts">
                      <button
                        type="button"
                        className="room-act"
                        onClick={() => onFocusOnPond(item)}
                      >
                        <Waves size={13} aria-hidden="true" />
                        Pond
                      </button>
                      {item.type === 'music' && url && (
                        <button
                          type="button"
                          className="room-act"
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
                          className="room-act"
                          href={url}
                          download={item.fileName}
                        >
                          <Download size={13} aria-hidden="true" />
                          Download
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  // ---------- Main Explore Directory ----------
  return (
    <div className="exp-view">
      <div className="room-explore-bar">
        <div
          className="room-explore-tabs"
          role="tablist"
          aria-label="Filter explore"
        >
          {EXPLORE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={filter === f.id ? 'is-active' : undefined}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="exp-bar-right">
          <label className="room-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search collections or titles"
            />
          </label>
          {onRefresh && (
            <button
              type="button"
              className="room-refresh"
              aria-label="Refresh public collections"
              onClick={onRefresh}
              disabled={loading}
            >
              <RefreshCw
                size={15}
                className={loading ? 'auth-spin' : undefined}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </div>

      {/* People's Public Collections */}
      {(filter === 'all' || filter === 'collections') && (
        <div className="room-block">
          <h2 className="room-subhead">People’s public collections</h2>
          {filteredCollections.length === 0 ? (
            <p className="room-empty-line">
              {publicMedia.length === 0
                ? 'No public photographs or music have been shared yet. Mark an upload Public to start a collection on the pond.'
                : `No collections match “${query}”.`}
            </p>
          ) : (
            <ul className="exp-collections">
              {filteredCollections.map((col) => {
                const isMine =
                  Boolean(currentUserId) && col.ownerId === currentUserId;
                const previewItems = col.items.slice(0, 3);
                return (
                  <li key={col.ownerId} className="exp-collection-row">
                    <div className="exp-collection-head">
                      <div>
                        <button
                          type="button"
                          className="exp-owner-btn"
                          onClick={() => setSelectedOwnerId(col.ownerId)}
                        >
                          {col.ownerName}
                          {isMine ? ' (you)' : ''}
                        </button>
                        <p className="room-line-meta">
                          <span className="room-mono">
                            {col.photoCount}{' '}
                            {col.photoCount === 1 ? 'photo' : 'photos'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="room-mono">
                            {col.musicCount}{' '}
                            {col.musicCount === 1 ? 'track' : 'tracks'}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        className="link exp-open-link"
                        onClick={() => setSelectedOwnerId(col.ownerId)}
                      >
                        Open collection
                      </button>
                    </div>

                    <ul className="exp-strip">
                      {previewItems.map((item) => {
                        const url = blobUrls[item.id];
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              className="exp-strip-item"
                              onClick={() => onFocusOnPond(item)}
                              title={`Float ${item.title} on the pond`}
                            >
                              {item.type === 'photo' && url ? (
                                <img src={url} alt={item.title} />
                              ) : (
                                <div className="exp-strip-fallback">
                                  {item.type === 'music' ? (
                                    <Music size={16} aria-hidden="true" />
                                  ) : (
                                    <ImageIcon size={16} aria-hidden="true" />
                                  )}
                                  <span>{item.title}</span>
                                </div>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Public Photos & Music Items */}
      {filteredPublicItems.length > 0 && (
        <div className="room-block">
          <h2 className="room-subhead">
            {filter === 'photo'
              ? 'Public photographs'
              : filter === 'music'
                ? 'Public music'
                : 'Recent public floats'}
          </h2>
          <ul className="room-photo-grid">
            {filteredPublicItems.map((item) => {
              const url = blobUrls[item.id];
              const isPlaying = playingId === item.id;
              return (
                <li key={item.id} className="room-print">
                  <button
                    type="button"
                    className="room-print-frame"
                    onClick={() => onFocusOnPond(item)}
                  >
                    {item.type === 'photo' && url ? (
                      <img src={url} alt={item.title} />
                    ) : (
                      <div className="room-print-missing">
                        {item.type === 'music' ? (
                          <Music size={22} aria-hidden="true" />
                        ) : (
                          <ImageIcon size={22} aria-hidden="true" />
                        )}
                        <span>{item.type === 'music' ? 'AUDIO' : 'PHOTO'}</span>
                      </div>
                    )}
                  </button>
                  <div className="room-print-caption">
                    <h3>{item.title}</h3>
                    <p className="room-line-meta">
                      <button
                        type="button"
                        className="exp-inline-owner"
                        onClick={() => setSelectedOwnerId(item.ownerId)}
                      >
                        {item.ownerName}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span>{item.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="room-mono">
                        {formatBytes(item.sizeBytes)}
                      </span>
                    </p>
                    {item.type === 'music' && url && isPlaying && (
                      <audio
                        className="room-audio"
                        controls
                        autoPlay
                        preload="metadata"
                        src={url}
                      />
                    )}
                    <div className="room-item-acts">
                      <button
                        type="button"
                        className="room-act"
                        onClick={() => onFocusOnPond(item)}
                      >
                        <Waves size={13} aria-hidden="true" />
                        Pond
                      </button>
                      {item.type === 'music' && url && (
                        <button
                          type="button"
                          className="room-act"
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
                          className="room-act"
                          href={url}
                          download={item.fileName}
                        >
                          <Download size={13} aria-hidden="true" />
                          Download
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Curated Music Cards */}
      {filteredMusicCards.length > 0 && (
        <div className="room-block">
          <h2 className="room-subhead">Music cards</h2>
          <ul className="room-music-grid">
            {filteredMusicCards.map((card) => (
              <li key={card.id} className="room-music-item">
                <button
                  type="button"
                  className="room-music-frame"
                  onClick={() => onFocusMusicCard(card)}
                >
                  <img
                    src={card.imageUrl}
                    alt={`${card.title} by ${card.artist}`}
                    className={
                      card.aspect === 'portrait' ? 'is-portrait' : undefined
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
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Original 9 Stillwater Moments */}
      {filteredMoments.length > 0 && (
        <div className="room-block">
          <h2 className="room-subhead">Original pond moments</h2>
          <ul className="room-photo-grid is-three">
            {filteredMoments.map(({ mo, index, url }) => (
              <li key={mo.name} className="room-print">
                <button
                  type="button"
                  className="room-print-frame"
                  onClick={() => onFocusMoment(index)}
                >
                  <img src={url} alt={mo.name} />
                </button>
                <div className="room-print-caption">
                  <h3>{mo.name}</h3>
                  <p className="room-line-meta">{mo.where}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {filteredCollections.length === 0 &&
        filteredPublicItems.length === 0 &&
        filteredMusicCards.length === 0 &&
        filteredMoments.length === 0 && (
          <p className="room-empty-line">Nothing matches “{query}”.</p>
        )}
    </div>
  );
}

interface ExploreOverlayProps {
  open: boolean;
  onClose: () => void;
  items: MediaItem[];
  blobUrls: Record<string, string>;
  loading: boolean;
  currentUserId?: string | null;
  exploreEnabled?: boolean;
  isAdmin?: boolean;
  announcement?: string;
  raining: boolean;
  soundOn: boolean;
  timeVal: number;
  timeName: string;
  onToggleRain: () => void;
  onToggleSound: () => void;
  onTimeChange: (value: number) => void;
  onRefresh: () => void;
  onFocusOnPond: (item: MediaItem) => void;
  onFocusMusicCard: (card: MusicCardAsset) => void;
  onFocusMoment: (index: number) => void;
}

export function ExploreOverlay({
  open,
  onClose,
  items,
  blobUrls,
  loading,
  currentUserId,
  exploreEnabled = true,
  isAdmin = false,
  announcement,
  raining,
  soundOn,
  timeVal,
  timeName,
  onToggleRain,
  onToggleSound,
  onTimeChange,
  onRefresh,
  onFocusOnPond,
  onFocusMusicCard,
  onFocusMoment,
}: ExploreOverlayProps) {
  useEffect(() => {
    document.documentElement.classList.toggle('explore-open', open);
    return () => {
      document.documentElement.classList.remove('explore-open');
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !document.documentElement.classList.contains('auth-open') &&
        !document.documentElement.classList.contains('lib-open') &&
        !document.documentElement.classList.contains('room-open') &&
        !document.documentElement.classList.contains('admin-open')
      ) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const publicCount = useMemo(
    () =>
      items.filter(
        (it) =>
          it.visibility === 'public' &&
          (it.type === 'photo' || it.type === 'music'),
      ).length,
    [items],
  );

  if (!open) return null;

  return (
    <div
      className="room-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Explore public collections"
    >
      <header className="room-top exp-top">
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
          <span className="room-owner">Explore</span>
        </div>

        <div className="room-top-right">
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
              <h1 className="room-title">Explore</h1>
              <p className="room-meta">
                {`${publicCount} public uploads · ${MUSIC_CARDS.length} music cards · ${MOMENTS.length} pond moments`}
              </p>
            </div>
          </div>

          {announcement && (
            <p className="adm-notice" role="status">
              {announcement}
            </p>
          )}

          {!exploreEnabled && !isAdmin ? (
            <div className="room-empty">
              <p>
                Shared Explore is currently paused by an administrator. Return
                to the pond to browse your moments.
              </p>
            </div>
          ) : (
            <ExploreView
              items={items}
              blobUrls={blobUrls}
              loading={loading}
              currentUserId={currentUserId}
              onRefresh={onRefresh}
              onFocusOnPond={onFocusOnPond}
              onFocusMusicCard={onFocusMusicCard}
              onFocusMoment={onFocusMoment}
            />
          )}
        </div>
      </div>

      <footer className="room-atmosphere" aria-label="Pond atmosphere">
        <div className="room-atmo-group">
          <button type="button" aria-pressed={raining} onClick={onToggleRain}>
            Rain
          </button>
          <button type="button" aria-pressed={soundOn} onClick={onToggleSound}>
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
