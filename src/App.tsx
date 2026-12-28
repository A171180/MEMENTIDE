import { Pause, Play, User } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminPanel } from './components/AdminPanel';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LibraryModal } from './components/LibraryModal';
import { PersonalRoom, type RoomSection } from './components/PersonalRoom';
import { WallSweepCurtain } from './components/WallSweepCurtain';
import { AuthProvider, useAuth, type AuthModalView } from './context/AuthContext';
import { ROLE_META } from './firebase/authTypes';
import {
  deleteMediaItemRecord,
  listAccessibleMediaItems,
  updateMediaItem,
  type MediaItem,
  type MediaVisibility,
} from './firebase/mediaService';
import {
  DEFAULT_APP_SETTINGS,
  getAppSettings,
  type AppSettings,
} from './firebase/settingsService';
import {
  createStillwaterScene,
  type PondMode,
  type StillwaterController,
} from './stillwater/createStillwaterScene';
import { ART, MOMENTS, artUrl, timeLabel } from './stillwater/data';
import {
  deleteMediaBlob,
  formatBytes,
  getMediaBlob,
} from './stillwater/mediaBlobStore';
import { MUSIC_CARDS, type MusicCardAsset } from './stillwater/musicCards';

type FlipPhase = 'closed' | 'opening' | 'open' | 'closing';

function getFlipDurationMs(isClosing = false): number {
  if (typeof window === 'undefined') return isClosing ? 900 : 1150;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 280
    : isClosing
      ? 900
      : 1150;
}

function formatAudioClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function StillwaterShell() {
  const { user, profile, authReady, modalOpen, openModal, closeModal } =
    useAuth();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const ctrlRef = useRef<StillwaterController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlsRef = useRef<Record<string, string>>({});
  const flipTimerRef = useRef<number | null>(null);
  const flipLockRef = useRef(false);

  const [loadText, setLoadText] = useState('Filling the pond');
  const [stillText, setStillText] = useState('0:00');
  const [bestText, setBestText] = useState('');
  const [raining, setRaining] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [timeVal, setTimeVal] = useState(0.12);
  const [timeName, setTimeName] = useState(timeLabel(0.12));
  const [moment, setMoment] = useState({ name: '', where: '', text: '' });
  const [kept, setKept] = useState<Set<number>>(() => new Set());
  const [slotUrls, setSlotUrls] = useState<string[]>(() =>
    ART.photos.map(artUrl),
  );

  // Organizer, combined Explore + Personal Room, and 3D page-flip state
  const [mode, setMode] = useState<PondMode>('photos');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [flipPhase, setFlipPhase] = useState<FlipPhase>('closed');
  const [roomSection, setRoomSection] = useState<RoomSection>('explore');
  const [appSettings, setAppSettings] = useState<AppSettings>(
    DEFAULT_APP_SETTINGS,
  );
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [focusedCustomId, setFocusedCustomId] = useState<string | null>(null);
  const [confirmDeleteCustom, setConfirmDeleteCustom] = useState(false);
  const [momentBusy, setMomentBusy] = useState(false);

  // Single-track vinyl audio playback state
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [audioTrackId, setAudioTrackId] = useState<string | null>(null);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);

  const stopAudio = useCallback((resetTime = true) => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      if (resetTime) {
        try {
          el.currentTime = 0;
        } catch {
          // Ignore seek errors when no media source is loaded
        }
      }
    }
    setPlayingTrackId(null);
    if (resetTime) {
      setAudioTrackId(null);
      setAudioTime(0);
      setAudioDuration(0);
    }
    setAudioError(null);
    ctrlRef.current?.setPlayingCustomId(null);
  }, []);

  const role = profile?.role ?? 'visitor';
  const isAdmin = role === 'admin' && Boolean(user?.emailVerified);
  const anyOverlayOpen = modalOpen || libraryOpen || roomOpen || adminOpen;

  // Keep root classes synced so CSS locks clicks during flip and animates exit
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle(
      'is-flipping',
      flipPhase === 'opening' || flipPhase === 'closing',
    );
    root.classList.toggle('is-flip-closing', flipPhase === 'closing');
    return () => {
      root.classList.remove('is-flipping', 'is-flip-closing');
    };
  }, [flipPhase]);

  useEffect(() => {
    return () => {
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
      }
    };
  }, []);

  // Safety sync: if sign-out closes AuthModal directly, return page and photo wall cleanly
  useEffect(() => {
    if (flipPhase === 'open' && !anyOverlayOpen && !flipLockRef.current) {
      ctrlRef.current?.setWallReveal(false, 420);
      setFlipPhase('closed');
    }
  }, [flipPhase, anyOverlayOpen]);

  const scheduleFlipDone = useCallback(
    (isClosing: boolean, cb: () => void) => {
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
      }
      const duration = getFlipDurationMs(isClosing);
      flipLockRef.current = true;
      flipTimerRef.current = window.setTimeout(() => {
        flipTimerRef.current = null;
        flipLockRef.current = false;
        cb();
      }, duration);
      return duration;
    },
    [],
  );

  const openPageWithFlip = useCallback(
    (activate: () => void) => {
      if (flipLockRef.current) return;
      if (flipPhase === 'open') {
        activate();
        return;
      }
      const duration = getFlipDurationMs(false);
      // Capture snapshots & peel the real 3D photo wall immediately before mounting the modal underneath
      ctrlRef.current?.setWallReveal(true, duration);
      setFlipPhase('opening');
      activate();
      scheduleFlipDone(false, () => {
        setFlipPhase('open');
      });
    },
    [flipPhase, scheduleFlipDone],
  );

  const closePageWithFlip = useCallback(
    (afterClose?: () => void) => {
      if (flipLockRef.current) return;
      if (flipPhase !== 'open') {
        ctrlRef.current?.setWallReveal(false, 280);
        closeModal();
        setLibraryOpen(false);
        setRoomOpen(false);
        setAdminOpen(false);
        setFlipPhase('closed');
        afterClose?.();
        return;
      }
      const duration = getFlipDurationMs(true);
      ctrlRef.current?.setWallReveal(false, duration);
      setFlipPhase('closing');
      scheduleFlipDone(true, () => {
        closeModal();
        setLibraryOpen(false);
        setRoomOpen(false);
        setAdminOpen(false);
        setFlipPhase('closed');
        afterClose?.();
      });
    },
    [flipPhase, closeModal, scheduleFlipDone],
  );

  const openAuthPage = useCallback(
    (view?: AuthModalView) => {
      openPageWithFlip(() => {
        setLibraryOpen(false);
        setRoomOpen(false);
        setAdminOpen(false);
        openModal(view);
      });
    },
    [openPageWithFlip, openModal],
  );

  const openLibraryPage = useCallback(() => {
    openPageWithFlip(() => {
      closeModal();
      setRoomOpen(false);
      setAdminOpen(false);
      setLibraryOpen(true);
    });
  }, [openPageWithFlip, closeModal]);

  const openExplorePage = useCallback(
    (section: RoomSection = 'explore') => {
      openPageWithFlip(() => {
        closeModal();
        setLibraryOpen(false);
        setAdminOpen(false);
        setRoomSection(section);
        setRoomOpen(true);
      });
    },
    [openPageWithFlip, closeModal],
  );

  const openAdminPage = useCallback(() => {
    openPageWithFlip(() => {
      closeModal();
      setLibraryOpen(false);
      setRoomOpen(false);
      setAdminOpen(true);
    });
  }, [openPageWithFlip, closeModal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctrl = createStillwaterScene(canvas, {
      onLoadProgress: (text) => setLoadText(text),
      onTip: () => {},
      onStill: (text) => setStillText(text),
      onBest: (text) => setBestText(text),
      onMoment: (m) => {
        setMoment({ name: m.name, where: m.where, text: m.text });
        setFocusedCustomId(m.customId ?? null);
        setConfirmDeleteCustom(false);
        setAudioError(null);
      },
      onMomentClose: () => {
        setFocusedCustomId(null);
        setConfirmDeleteCustom(false);
        stopAudio(true);
      },
      onFocusKeepButton: (focusVisible) => {
        const opts = {
          preventScroll: true,
          focusVisible,
        } as FocusOptions;
        keepRef.current?.focus(opts);
      },
      onTimeChange: (value, label) => {
        setTimeVal(value);
        setTimeName(label);
      },
      onSlotsChange: (nextKept, urls) => {
        setKept(nextKept);
        setSlotUrls(urls);
      },
    });
    ctrlRef.current = ctrl;

    return () => {
      ctrl.dispose();
      ctrlRef.current = null;
    };
  }, [stopAudio]);

  // Keep the spinning vinyl record synchronized with actual audio playback
  useEffect(() => {
    ctrlRef.current?.setPlayingCustomId(playingTrackId);
  }, [playingTrackId]);

  // Pause and clean up audio on unmount
  useEffect(() => {
    return () => {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    };
  }, []);

  // Revoke all object URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(blobUrlsRef.current).forEach((url) =>
        URL.revokeObjectURL(url),
      );
      blobUrlsRef.current = {};
    };
  }, []);

  const loadMedia = useCallback(async () => {
    setMediaLoading(true);
    try {
      const items = await listAccessibleMediaItems(user?.uid ?? null, isAdmin);
      setMediaItems(items);

      const nextUrls: Record<string, string> = { ...blobUrlsRef.current };
      const liveIds = new Set(items.map((item) => item.id));

      // Revoke stale URLs
      for (const id of Object.keys(nextUrls)) {
        if (!liveIds.has(id)) {
          URL.revokeObjectURL(nextUrls[id]);
          delete nextUrls[id];
        }
      }

      // Hydrate missing local IndexedDB blobs
      await Promise.all(
        items.map(async (item) => {
          if (nextUrls[item.id]) return;
          const blob = await getMediaBlob(item.id);
          if (blob) {
            nextUrls[item.id] = URL.createObjectURL(blob);
          }
        }),
      );

      blobUrlsRef.current = nextUrls;
      setBlobUrls(nextUrls);
    } catch {
      // Errors are surfaced via handleFirestoreError logs; keep pond interactive
    } finally {
      setMediaLoading(false);
    }
  }, [user?.uid, isAdmin]);

  useEffect(() => {
    if (!authReady) return;
    void loadMedia();
    void getAppSettings().then(setAppSettings);
  }, [authReady, loadMedia]);

  // Sync uploaded floating items + attached vinyl music discs into the 3D pond
  useEffect(() => {
    const builtInMusic = MUSIC_CARDS.map((card) => ({
      id: card.id,
      type: 'music' as const,
      title: card.title,
      artist: card.artist,
      fileName: card.fileName,
      sizeBytes: 0,
      visibility: 'public' as const,
      coverUrl: card.imageUrl,
      coverCrop: card.coverCrop,
    }));
    const uploaded = mediaItems.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      artist: item.ownerName,
      fileName: item.fileName,
      sizeBytes: item.sizeBytes,
      visibility: item.visibility,
      objectUrl: blobUrls[item.id],
    }));
    ctrlRef.current?.setCustomItems([...builtInMusic, ...uploaded]);
  }, [mediaItems, blobUrls]);

  // Sync active pond mode
  useEffect(() => {
    ctrlRef.current?.setMode(mode);
    if (mode !== 'music') {
      stopAudio(true);
    }
  }, [mode, stopAudio]);

  const handleRain = () => {
    if (!ctrlRef.current) return;
    setRaining(ctrlRef.current.toggleRain());
  };

  const handleSound = () => {
    if (!ctrlRef.current) return;
    setSoundOn(ctrlRef.current.toggleSound());
  };

  const handleTime = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    ctrlRef.current?.setDay(v);
  };

  const handleUploaded = (item: MediaItem, blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const nextUrls = { ...blobUrlsRef.current, [item.id]: url };
    blobUrlsRef.current = nextUrls;
    setBlobUrls(nextUrls);
    setMediaItems((prev) => [item, ...prev.filter((x) => x.id !== item.id)]);
  };

  const handleUpdateMedia = async (
    id: string,
    patch: { title?: string; note?: string; visibility?: MediaVisibility },
  ) => {
    await updateMediaItem(id, patch);
    setMediaItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const handleDeleteMedia = async (item: MediaItem) => {
    await deleteMediaItemRecord(item.id);
    await deleteMediaBlob(item.id);
    const url = blobUrlsRef.current[item.id];
    if (url) {
      URL.revokeObjectURL(url);
      const nextUrls = { ...blobUrlsRef.current };
      delete nextUrls[item.id];
      blobUrlsRef.current = nextUrls;
      setBlobUrls(nextUrls);
    }
    setMediaItems((prev) => prev.filter((x) => x.id !== item.id));
    if (focusedCustomId === item.id) {
      ctrlRef.current?.putBack();
      setFocusedCustomId(null);
      setConfirmDeleteCustom(false);
    }
  };

  const handleFocusOnPond = (item: MediaItem) => {
    const targetMode: PondMode = item.type === 'music' ? 'music' : 'photos';
    setMode(targetMode);
    ctrlRef.current?.setMode(targetMode);
    closePageWithFlip(() => {
      if (
        window.scrollY <
        document.documentElement.scrollHeight - window.innerHeight - 120
      ) {
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'smooth',
        });
      }
      window.setTimeout(() => {
        ctrlRef.current?.focusCustomItem(item.id);
      }, 60);
    });
  };

  const handleFocusMusicCard = (card: MusicCardAsset) => {
    setMode('music');
    ctrlRef.current?.setMode('music');
    closePageWithFlip(() => {
      if (
        window.scrollY <
        document.documentElement.scrollHeight - window.innerHeight - 120
      ) {
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'smooth',
        });
      }
      window.setTimeout(() => {
        ctrlRef.current?.focusCustomItem(card.id);
      }, 60);
    });
  };

  const handleFocusMoment = (index: number) => {
    setMode('photos');
    ctrlRef.current?.setMode('photos');
    closePageWithFlip(() => {
      if (
        window.scrollY <
        document.documentElement.scrollHeight - window.innerHeight - 120
      ) {
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'smooth',
        });
      }
      window.setTimeout(() => {
        ctrlRef.current?.catchIt(index);
      }, 60);
    });
  };

  const handleEnterRoom = (section: RoomSection = 'photos') => {
    openExplorePage(section);
  };

  const focusedMusicCard = useMemo(
    () =>
      focusedCustomId
        ? MUSIC_CARDS.find((card) => card.id === focusedCustomId) ?? null
        : null,
    [focusedCustomId],
  );
  const focusedCustomItem = useMemo(
    () =>
      focusedCustomId && !focusedMusicCard
        ? mediaItems.find((item) => item.id === focusedCustomId) ?? null
        : null,
    [focusedCustomId, focusedMusicCard, mediaItems],
  );
  const focusedBlobUrl = focusedCustomItem
    ? blobUrls[focusedCustomItem.id]
    : undefined;
  const focusedAudioUrl = focusedMusicCard
    ? focusedMusicCard.audioUrl
    : focusedCustomItem?.type === 'music'
      ? focusedBlobUrl ?? null
      : null;
  const focusedIsPlaying =
    Boolean(focusedCustomId) && playingTrackId === focusedCustomId;
  const focusedAudioCurrent =
    Boolean(focusedCustomId) && audioTrackId === focusedCustomId
      ? audioTime
      : 0;
  const focusedAudioDuration =
    Boolean(focusedCustomId) && audioTrackId === focusedCustomId
      ? audioDuration
      : 0;

  const handleToggleTrack = useCallback(
    async (trackId: string, src: string | null) => {
      if (!src) {
        setAudioError(
          'No audio file added for this disc yet. Set audioUrl in src/stillwater/musicCards.ts to play it.',
        );
        return;
      }
      const el = audioRef.current;
      if (!el) return;

      // If this same track is currently playing, pause in place so the disc keeps its angle
      if (playingTrackId === trackId) {
        el.pause();
        setPlayingTrackId(null);
        ctrlRef.current?.setPlayingCustomId(null);
        return;
      }

      setAudioError(null);

      // Switching to a different track stops and resets the previous one
      if (audioTrackId !== trackId || el.getAttribute('src') !== src) {
        el.pause();
        setPlayingTrackId(null);
        setAudioTime(0);
        setAudioDuration(0);
        el.src = src;
        el.currentTime = 0;
        setAudioTrackId(trackId);
      }

      try {
        await el.play();
        setPlayingTrackId(trackId);
        ctrlRef.current?.setPlayingCustomId(trackId);
      } catch {
        setPlayingTrackId(null);
        ctrlRef.current?.setPlayingCustomId(null);
        setAudioError(
          'Could not play this audio file. Check the file path or format and try again.',
        );
      }
    },
    [audioTrackId, playingTrackId],
  );

  const handleSeekAudio = useCallback(
    (trackId: string, nextTime: number) => {
      const el = audioRef.current;
      if (!el || audioTrackId !== trackId) return;
      el.currentTime = nextTime;
      setAudioTime(nextTime);
    },
    [audioTrackId],
  );

  const uploadedMusicItems = useMemo(
    () => mediaItems.filter((item) => item.type === 'music'),
    [mediaItems],
  );

  const canManageFocused =
    Boolean(focusedCustomItem && user) &&
    (focusedCustomItem!.ownerId === user!.uid || isAdmin);
  const canDeleteFocused =
    Boolean(focusedCustomItem && user) &&
    (isAdmin || (focusedCustomItem!.ownerId === user!.uid && role === 'member'));

  return (
    <>
      <canvas ref={canvasRef} id="gl" aria-hidden="true" />
      <div id="track" />
      <div className="load" id="load" role="status">
        {loadText}
      </div>

      <div
        className={`pond-page-stage ${
          flipPhase === 'opening' || flipPhase === 'closing'
            ? 'is-flipping'
            : flipPhase === 'open'
              ? 'is-open'
              : ''
        }`}
      >
        <div
          className={`pond-page-shadow ${
            flipPhase === 'opening'
              ? 'is-flip-opening'
              : flipPhase === 'closing'
                ? 'is-flip-closing'
                : ''
          }`}
          aria-hidden="true"
        />
        <div
          className={`pond-page ${
            flipPhase === 'opening'
              ? 'is-flip-opening'
              : flipPhase === 'open'
                ? 'is-flip-open'
                : flipPhase === 'closing'
                  ? 'is-flip-closing'
                  : ''
          }`}
        >
          <main className="ui">
            <div className="brand" aria-hidden="true">
              MEMENTIDE
            </div>
            <div className="tools">
              <div className="mode-switch" role="group" aria-label="Pond mode">
                <button
                  type="button"
                  aria-pressed={mode === 'photos'}
                  onClick={() => setMode('photos')}
                >
                  Photos
                </button>
                <span className="mode-sep" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  aria-pressed={mode === 'music'}
                  onClick={() => setMode('music')}
                >
                  Music
                </button>
              </div>
              {user && (
                <>
                  <button
                    type="button"
                    className="lib-trigger"
                    aria-haspopup="dialog"
                    aria-expanded={roomOpen}
                    onClick={() => openExplorePage('photos')}
                  >
                    Room
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      className="lib-trigger"
                      aria-haspopup="dialog"
                      aria-expanded={adminOpen}
                      onClick={openAdminPage}
                    >
                      Admin
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className="auth-trigger"
                aria-label={user ? 'Open account and role settings' : 'Login'}
                onClick={() => openAuthPage(user ? 'account' : 'login')}
              >
                {user ? (
                  <>
                    <span
                      className={`auth-trigger-dot role-${role}`}
                      aria-hidden="true"
                    />
                    <span className="auth-trigger-label">
                      {ROLE_META[role].label}
                    </span>
                  </>
                ) : (
                  <>
                    <User size={15} aria-hidden="true" />
                    <span className="auth-trigger-label">
                      {authReady ? 'Login' : '…'}
                    </span>
                  </>
                )}
              </button>
            </div>

        <section className="intro" id="intro">
          <h1>MEMENTIDE</h1>
        </section>

        <section className="hud" aria-label="Your basket">
          <div>
            <ul className="slots" id="slots">
              {MOMENTS.map((mo, i) => {
                const has = kept.has(i);
                return (
                  <li key={mo.name}>
                    <button
                      type="button"
                      className={has ? 'has' : undefined}
                      aria-label={`${has ? 'Look again: ' : 'Catch: '}${mo.name}`}
                      title={has ? mo.name : 'Catch one'}
                      style={
                        has
                          ? { backgroundImage: `url(${slotUrls[i]})` }
                          : undefined
                      }
                      onClick={() => ctrlRef.current?.catchIt(i)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="still">
            <span id="stillLabel">Still for</span>
            <b id="still">{stillText}</b>
            <span id="best">{bestText}</span>
          </div>
        </section>

        <div className="stage-atmo" role="group" aria-label="Pond atmosphere">
          <div className="time stage-time">
            <button
              type="button"
              className="time-toggle"
              aria-pressed={timeVal >= 0.66}
              aria-label={
                timeVal >= 0.66 ? 'Switch to day light' : 'Switch to night light'
              }
              title={
                timeVal >= 0.66 ? 'Switch to day' : 'Switch to night'
              }
              onClick={() => ctrlRef.current?.setDay(timeVal >= 0.66 ? 0.12 : 0.92)}
            >
              {timeVal >= 0.66 ? 'Night' : 'Day'}
            </button>
            <input
              id="time"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={timeVal}
              aria-label="Time of day"
              onChange={handleTime}
            />
            <output htmlFor="time">{timeName}</output>
          </div>
          <button
            id="rain"
            type="button"
            aria-pressed={raining}
            onClick={handleRain}
          >
            Rain
          </button>
          <button
            id="sound"
            type="button"
            aria-pressed={soundOn}
            onClick={handleSound}
          >
            Sound
          </button>
        </div>

        {mode === 'music' && (
          <nav
            className="disc-kbd-nav"
            aria-label="Floating music discs"
          >
            {MUSIC_CARDS.map((card) => (
              <button
                key={card.id}
                type="button"
                className="disc-kbd-btn"
                onClick={() => ctrlRef.current?.focusCustomItem(card.id)}
              >
                {`${card.title} — ${card.artist}`}
              </button>
            ))}
            {uploadedMusicItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="disc-kbd-btn"
                onClick={() => ctrlRef.current?.focusCustomItem(item.id)}
              >
                {item.title}
              </button>
            ))}
          </nav>
        )}

        <section className="moment" id="moment" aria-live="polite">
          {focusedMusicCard ? (
            <>
              <h2 id="mName">{focusedMusicCard.title}</h2>
              <p className="where" id="mWhere">
                {focusedMusicCard.artist}
              </p>
              <div className="moment-player">
                <button
                  ref={keepRef}
                  type="button"
                  className="solid moment-play-btn"
                  aria-pressed={focusedIsPlaying}
                  aria-disabled={!focusedAudioUrl}
                  aria-label={
                    focusedIsPlaying
                      ? `Pause ${focusedMusicCard.title}`
                      : `Play ${focusedMusicCard.title}`
                  }
                  onClick={() =>
                    void handleToggleTrack(
                      focusedMusicCard.id,
                      focusedMusicCard.audioUrl,
                    )
                  }
                >
                  {focusedIsPlaying ? (
                    <Pause size={15} aria-hidden="true" />
                  ) : (
                    <Play size={15} aria-hidden="true" />
                  )}
                  <span>{focusedIsPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <div className="moment-progress-wrap">
                  <input
                    type="range"
                    className="moment-progress"
                    min={0}
                    max={focusedAudioDuration > 0 ? focusedAudioDuration : 1}
                    step={0.1}
                    value={focusedAudioCurrent}
                    disabled={!focusedAudioUrl || focusedAudioDuration <= 0}
                    aria-label={`Seek ${focusedMusicCard.title}`}
                    onChange={(e) =>
                      handleSeekAudio(
                        focusedMusicCard.id,
                        Number(e.target.value),
                      )
                    }
                  />
                  <div className="moment-player-times">
                    <span>{formatAudioClock(focusedAudioCurrent)}</span>
                    <span>
                      {focusedAudioDuration > 0
                        ? formatAudioClock(focusedAudioDuration)
                        : focusedMusicCard.audioUrl
                          ? '--:--'
                          : 'No audio'}
                    </span>
                  </div>
                </div>
              </div>
              {(!focusedMusicCard.audioUrl || audioError) && (
                <p className="moment-no-audio" role="status">
                  {audioError ??
                    'No audio file added for this disc yet. Set audioUrl in src/stillwater/musicCards.ts to play it.'}
                </p>
              )}
              <div className="acts moment-custom-acts">
                <button
                  className="link"
                  id="back"
                  type="button"
                  onClick={() => {
                    stopAudio(true);
                    ctrlRef.current?.putBack();
                  }}
                >
                  Put it back
                </button>
              </div>
            </>
          ) : focusedCustomItem ? (
            <>
              <h2 id="mName">{focusedCustomItem.title}</h2>
              <p className="where" id="mWhere">
                {`${focusedCustomItem.type.toUpperCase()} · ${focusedCustomItem.visibility} · ${formatBytes(focusedCustomItem.sizeBytes)} · ${focusedCustomItem.ownerName}`}
              </p>
              <p id="mText">
                {focusedCustomItem.note || focusedCustomItem.fileName}
              </p>

              {focusedCustomItem.type === 'music' &&
                (focusedBlobUrl ? (
                  <>
                    <div className="moment-player">
                      <button
                        ref={keepRef}
                        type="button"
                        className="solid moment-play-btn"
                        aria-pressed={focusedIsPlaying}
                        aria-label={
                          focusedIsPlaying
                            ? `Pause ${focusedCustomItem.title}`
                            : `Play ${focusedCustomItem.title}`
                        }
                        onClick={() =>
                          void handleToggleTrack(
                            focusedCustomItem.id,
                            focusedBlobUrl,
                          )
                        }
                      >
                        {focusedIsPlaying ? (
                          <Pause size={15} aria-hidden="true" />
                        ) : (
                          <Play size={15} aria-hidden="true" />
                        )}
                        <span>{focusedIsPlaying ? 'Pause' : 'Play'}</span>
                      </button>
                      <div className="moment-progress-wrap">
                        <input
                          type="range"
                          className="moment-progress"
                          min={0}
                          max={
                            focusedAudioDuration > 0 ? focusedAudioDuration : 1
                          }
                          step={0.1}
                          value={focusedAudioCurrent}
                          disabled={focusedAudioDuration <= 0}
                          aria-label={`Seek ${focusedCustomItem.title}`}
                          onChange={(e) =>
                            handleSeekAudio(
                              focusedCustomItem.id,
                              Number(e.target.value),
                            )
                          }
                        />
                        <div className="moment-player-times">
                          <span>{formatAudioClock(focusedAudioCurrent)}</span>
                          <span>
                            {focusedAudioDuration > 0
                              ? formatAudioClock(focusedAudioDuration)
                              : '--:--'}
                          </span>
                        </div>
                      </div>
                    </div>
                    {audioError && (
                      <p className="moment-no-audio" role="status">
                        {audioError}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="moment-no-audio" role="status">
                    No audio file available on this device.
                  </p>
                ))}

              {focusedCustomItem.type !== 'music' && !focusedBlobUrl && (
                <p className="moment-note-muted">
                  File stored on the uploading device.
                </p>
              )}

              <div className="acts moment-custom-acts">
                {focusedBlobUrl && (
                  <a
                    className="solid moment-dl"
                    href={focusedBlobUrl}
                    download={focusedCustomItem.fileName}
                  >
                    Download
                  </a>
                )}

                {canManageFocused && (
                  <button
                    className="link"
                    type="button"
                    disabled={momentBusy}
                    onClick={() => {
                      setMomentBusy(true);
                      void handleUpdateMedia(focusedCustomItem.id, {
                        visibility:
                          focusedCustomItem.visibility === 'public'
                            ? 'private'
                            : 'public',
                      }).finally(() => setMomentBusy(false));
                    }}
                  >
                    {focusedCustomItem.visibility === 'public'
                      ? 'Make private'
                      : 'Make public'}
                  </button>
                )}

                {canDeleteFocused &&
                  (confirmDeleteCustom ? (
                    <button
                      className="link moment-danger"
                      type="button"
                      disabled={momentBusy}
                      onClick={() => {
                        setMomentBusy(true);
                        void handleDeleteMedia(focusedCustomItem).finally(() =>
                          setMomentBusy(false),
                        );
                      }}
                    >
                      Confirm delete
                    </button>
                  ) : (
                    <button
                      className="link"
                      type="button"
                      disabled={momentBusy}
                      onClick={() => setConfirmDeleteCustom(true)}
                    >
                      Delete
                    </button>
                  ))}

                <button
                  className="link"
                  id="back"
                  type="button"
                  onClick={() => {
                    stopAudio(true);
                    ctrlRef.current?.putBack();
                  }}
                >
                  Put it back
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 id="mName">{moment.name}</h2>
              <p className="where" id="mWhere">
                {moment.where}
              </p>
              <p id="mText">{moment.text}</p>
              <div className="acts">
                <button
                  ref={keepRef}
                  className="solid"
                  id="keep"
                  type="button"
                  onClick={() => ctrlRef.current?.keepIt()}
                >
                  Keep it
                </button>
                <button
                  className="link"
                  id="back"
                  type="button"
                  onClick={() => ctrlRef.current?.putBack()}
                >
                  Put it back
                </button>
              </div>
            </>
          )}
        </section>
          </main>
        </div>
      </div>

      <PersonalRoom
        open={roomOpen}
        initialSection={roomSection}
        onClose={() => closePageWithFlip()}
        items={mediaItems}
        blobUrls={blobUrls}
        loading={mediaLoading}
        settings={appSettings}
        raining={raining}
        soundOn={soundOn}
        timeVal={timeVal}
        timeName={timeName}
        onToggleRain={handleRain}
        onToggleSound={handleSound}
        onTimeChange={(v) => ctrlRef.current?.setDay(v)}
        onRefresh={() => void loadMedia()}
        onUploaded={handleUploaded}
        onUpdate={handleUpdateMedia}
        onDelete={handleDeleteMedia}
        onFocusOnPond={handleFocusOnPond}
        onFocusMusicCard={handleFocusMusicCard}
        onFocusMoment={handleFocusMoment}
        onOpenAdmin={openAdminPage}
        onOpenAuth={(view) => openAuthPage(view ?? 'login')}
      />

      <LibraryModal
        open={libraryOpen}
        onClose={() => closePageWithFlip()}
        items={mediaItems}
        blobUrls={blobUrls}
        loading={mediaLoading}
        settings={appSettings}
        onRefresh={() => void loadMedia()}
        onUploaded={handleUploaded}
        onUpdate={handleUpdateMedia}
        onDelete={handleDeleteMedia}
        onFocusOnPond={handleFocusOnPond}
        onFocusMusicCard={handleFocusMusicCard}
        onOpenAuth={(view) => openAuthPage(view)}
      />

      <AdminPanel
        open={adminOpen}
        onClose={() => closePageWithFlip()}
        items={mediaItems}
        settings={appSettings}
        onSettingsSaved={setAppSettings}
        onRefreshMedia={() => void loadMedia()}
        onUpdateMedia={handleUpdateMedia}
        onDeleteMedia={handleDeleteMedia}
        onFocusOnPond={handleFocusOnPond}
      />

      <AuthModal
        onEnterRoom={() => handleEnterRoom('photos')}
        onRequestClose={() => closePageWithFlip()}
      />

      <WallSweepCurtain
        phase={flipPhase}
        durationMs={getFlipDurationMs(flipPhase === 'closing')}
        ctrlRef={ctrlRef}
      />

      <audio
        ref={audioRef}
        preload="none"
        hidden
        onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setAudioDuration(e.currentTarget.duration || 0)}
        onEnded={() => {
          setPlayingTrackId(null);
          setAudioTime(0);
          ctrlRef.current?.setPlayingCustomId(null);
        }}
        onError={() => {
          if (audioRef.current?.getAttribute('src')) {
            setPlayingTrackId(null);
            ctrlRef.current?.setPlayingCustomId(null);
            setAudioError(
              'Could not load this audio file. Check the path or file format.',
            );
          }
        }}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StillwaterShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
