import {
  Check,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Shield,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  approveMembershipRequestAdmin,
  declineMembershipRequestAdmin,
  listMembershipRequestsAdmin,
  listUsersAdmin,
  updateUserRoleAdmin,
} from '../firebase/authService';
import type {
  MembershipRequest,
  UserProfile,
} from '../firebase/authTypes';
import type { MediaItem, MediaVisibility } from '../firebase/mediaService';
import {
  ANNOUNCEMENT_MAX,
  MAX_UPLOAD_MB_MAX,
  MAX_UPLOAD_MB_MIN,
  VISITOR_LIMIT_MAX,
  VISITOR_LIMIT_MIN,
  saveAppSettings,
  type AppSettings,
} from '../firebase/settingsService';
import { formatBytes } from '../stillwater/mediaBlobStore';

type AdminTab = 'users' | 'uploads' | 'settings';

interface AdminPanelProps {
  open: boolean;
  onClose: () => void;
  items: MediaItem[];
  settings: AppSettings;
  onSettingsSaved: (next: AppSettings) => void;
  onRefreshMedia: () => void;
  onUpdateMedia: (
    id: string,
    patch: { title?: string; note?: string; visibility?: MediaVisibility },
  ) => Promise<void>;
  onDeleteMedia: (item: MediaItem) => Promise<void>;
  onFocusOnPond: (item: MediaItem) => void;
}

export function AdminPanel({
  open,
  onClose,
  items,
  settings,
  onSettingsSaved,
  onRefreshMedia,
  onUpdateMedia,
  onDeleteMedia,
  onFocusOnPond,
}: AdminPanelProps) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin' && Boolean(user?.emailVerified);

  const [tab, setTab] = useState<AdminTab>('users');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Users & requests state
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [requests, setRequests] = useState<MembershipRequest[]>([]);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Uploads state
  const [uploadFilter, setUploadFilter] = useState<'all' | MediaVisibility>(
    'all',
  );
  const [busyMediaId, setBusyMediaId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Settings form state
  const [uploadsEnabled, setUploadsEnabled] = useState(settings.uploadsEnabled);
  const [publicExploreEnabled, setPublicExploreEnabled] = useState(
    settings.publicExploreEnabled,
  );
  const [visitorFreeLimit, setVisitorFreeLimit] = useState(
    settings.visitorFreeLimit,
  );
  const [maxUploadMb, setMaxUploadMb] = useState(settings.maxUploadMb);
  const [announcement, setAnnouncement] = useState(settings.announcement ?? '');
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('admin-open', open);
    return () => {
      document.documentElement.classList.remove('admin-open');
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  useEffect(() => {
    setUploadsEnabled(settings.uploadsEnabled);
    setPublicExploreEnabled(settings.publicExploreEnabled);
    setVisitorFreeLimit(settings.visitorFreeLimit);
    setMaxUploadMb(settings.maxUploadMb);
    setAnnouncement(settings.announcement ?? '');
  }, [settings, open]);

  const loadUsersAndRequests = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [u, r] = await Promise.all([
        listUsersAdmin(),
        listMembershipRequestsAdmin(),
      ]);
      setUsers(u);
      setRequests(r);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load users and membership requests.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (open && isAdmin) {
      void loadUsersAndRequests();
    }
  }, [open, isAdmin, loadUsersAndRequests]);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests],
  );

  const filteredUploads = useMemo(
    () =>
      items.filter(
        (it) => uploadFilter === 'all' || it.visibility === uploadFilter,
      ),
    [items, uploadFilter],
  );

  if (!open) return null;

  if (!isAdmin) {
    return (
      <div
        className="room-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Admin access required"
      >
        <header className="room-top exp-top">
          <div className="room-brand">
            <span className="room-wordmark">Stillwater</span>
            <span className="room-sep" aria-hidden="true">
              /
            </span>
            <span className="room-owner">Admin</span>
          </div>
          <button
            type="button"
            className="room-close"
            onClick={onClose}
            aria-label="Close"
          >
            <span>Pond</span>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="room-scroll">
          <div className="room-inner room-empty">
            <Shield size={26} aria-hidden="true" />
            <p>
              Verified administrator permissions are required to manage users,
              roles, uploads, and application settings.
            </p>
            <button type="button" className="solid" onClick={onClose}>
              Return to pond
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleApprove = async (req: MembershipRequest) => {
    setBusyUid(req.uid);
    setError(null);
    setNotice(null);
    try {
      await approveMembershipRequestAdmin(req.uid);
      setNotice(`${req.displayName} upgraded to Member.`);
      await loadUsersAndRequests();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not approve request.',
      );
    } finally {
      setBusyUid(null);
    }
  };

  const handleDecline = async (req: MembershipRequest) => {
    setBusyUid(req.uid);
    setError(null);
    setNotice(null);
    try {
      await declineMembershipRequestAdmin(req.uid);
      setNotice(`Declined membership request from ${req.displayName}.`);
      await loadUsersAndRequests();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not decline request.',
      );
    } finally {
      setBusyUid(null);
    }
  };

  const handleRoleUpdate = async (
    u: UserProfile,
    nextRole: 'visitor' | 'member',
  ) => {
    setBusyUid(u.uid);
    setError(null);
    setNotice(null);
    try {
      await updateUserRoleAdmin(u.uid, nextRole);
      setNotice(`Updated ${u.displayName} to ${nextRole}.`);
      await loadUsersAndRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update role.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleMediaVisibility = async (item: MediaItem) => {
    setBusyMediaId(item.id);
    setError(null);
    setNotice(null);
    try {
      const nextVis: MediaVisibility =
        item.visibility === 'public' ? 'private' : 'public';
      await onUpdateMedia(item.id, { visibility: nextVis });
      setNotice(`Set “${item.title}” to ${nextVis}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update visibility.',
      );
    } finally {
      setBusyMediaId(null);
    }
  };

  const handleDeleteUpload = async (item: MediaItem) => {
    setBusyMediaId(item.id);
    setError(null);
    setNotice(null);
    try {
      await onDeleteMedia(item);
      setConfirmDeleteId(null);
      setNotice(`Deleted “${item.title}”.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete upload.');
    } finally {
      setBusyMediaId(null);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveAppSettings({
        uploadsEnabled,
        publicExploreEnabled,
        visitorFreeLimit,
        maxUploadMb,
        announcement,
      });
      onSettingsSaved(saved);
      setNotice('Application settings saved and enforced by backend rules.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save application settings.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const refreshActive = () => {
    if (tab === 'users') void loadUsersAndRequests();
    else onRefreshMedia();
  };

  return (
    <div
      className="room-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Stillwater Admin Console"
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
          <span className="room-owner">Admin</span>
        </div>

        <nav className="room-nav" aria-label="Admin sections">
          <button
            type="button"
            className={tab === 'users' ? 'is-active' : undefined}
            aria-current={tab === 'users' ? 'page' : undefined}
            onClick={() => setTab('users')}
          >
            Users & Roles
          </button>
          <button
            type="button"
            className={tab === 'uploads' ? 'is-active' : undefined}
            aria-current={tab === 'uploads' ? 'page' : undefined}
            onClick={() => setTab('uploads')}
          >
            Uploads
          </button>
          <button
            type="button"
            className={tab === 'settings' ? 'is-active' : undefined}
            aria-current={tab === 'settings' ? 'page' : undefined}
            onClick={() => setTab('settings')}
          >
            Settings
          </button>
        </nav>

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
              <h1 className="room-title">
                {tab === 'users'
                  ? 'Users & Roles'
                  : tab === 'uploads'
                    ? 'All Uploads'
                    : 'Settings'}
              </h1>
              <p className="room-meta">
                {tab === 'users'
                  ? `${users.length} accounts · ${pendingRequests.length} pending upgrades`
                  : tab === 'uploads'
                    ? `${items.length} total items · ${items.filter((x) => x.visibility === 'public').length} public · ${items.filter((x) => x.visibility === 'private').length} private`
                    : 'Global limits and access controls enforced by Firestore rules'}
              </p>
            </div>

            {tab !== 'settings' && (
              <div className="room-hero-acts">
                {tab === 'uploads' && (
                  <div
                    className="room-vis-filter"
                    role="group"
                    aria-label="Filter uploads by visibility"
                  >
                    {(['all', 'public', 'private'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={uploadFilter === v ? 'is-active' : undefined}
                        aria-pressed={uploadFilter === v}
                        onClick={() => setUploadFilter(v)}
                      >
                        {v === 'all' ? 'All' : v === 'public' ? 'Public' : 'Private'}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="room-refresh"
                  aria-label="Refresh admin data"
                  onClick={refreshActive}
                  disabled={loading}
                >
                  <RefreshCw
                    size={15}
                    className={loading ? 'auth-spin' : undefined}
                    aria-hidden="true"
                  />
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="auth-alert is-error" role="alert">
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="auth-alert is-ok" role="status">
              <span>{notice}</span>
            </div>
          )}

          {/* ---------- USERS & ROLES ---------- */}
          {tab === 'users' && (
            <section className="room-section" aria-label="Users and roles">
              <div className="room-block">
                <h2 className="room-subhead">Pending membership requests</h2>
                {pendingRequests.length === 0 ? (
                  <p className="room-empty-line">
                    No pending Member upgrade requests.
                  </p>
                ) : (
                  <ul className="room-ledger">
                    {pendingRequests.map((req) => (
                      <li key={req.uid} className="room-ledger-row">
                        <div className="room-ledger-copy">
                          <h3>{req.displayName}</h3>
                          <p className="room-line-meta">
                            <span>{req.plan} plan</span>
                            {req.note && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{req.note}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="room-item-acts">
                          <button
                            type="button"
                            className="auth-small-btn is-primary"
                            disabled={busyUid === req.uid}
                            onClick={() => void handleApprove(req)}
                          >
                            <Check size={13} aria-hidden="true" />
                            Approve Member
                          </button>
                          <button
                            type="button"
                            className="room-act"
                            disabled={busyUid === req.uid}
                            onClick={() => void handleDecline(req)}
                          >
                            Decline
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="room-block">
                <h2 className="room-subhead">Accounts</h2>
                {loading && users.length === 0 ? (
                  <div className="auth-loading-row room-empty-line">
                    <Loader2 size={15} className="auth-spin" aria-hidden="true" />
                    <span>Loading accounts…</span>
                  </div>
                ) : users.length === 0 ? (
                  <p className="room-empty-line">No accounts found.</p>
                ) : (
                  <ul className="room-ledger">
                    {users.map((u) => {
                      const isSelf = u.uid === user?.uid;
                      return (
                        <li key={u.uid} className="room-ledger-row">
                          <div className="room-ledger-copy">
                            <h3>
                              {u.displayName}
                              {isSelf ? ' (you)' : ''}
                            </h3>
                            <p className="room-line-meta">
                              <span className="room-lily">{u.role}</span>
                              <span aria-hidden="true">·</span>
                              <span className="room-mono">
                                {u.uid.slice(0, 10)}…
                              </span>
                            </p>
                          </div>

                          <div className="room-item-acts">
                            {u.role === 'admin' ? (
                              <span className="adm-role-lock">
                                Verified admin
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="room-act"
                                  disabled={
                                    busyUid === u.uid || u.role === 'visitor'
                                  }
                                  onClick={() =>
                                    void handleRoleUpdate(u, 'visitor')
                                  }
                                >
                                  Set Visitor
                                </button>
                                <button
                                  type="button"
                                  className="room-act"
                                  disabled={
                                    busyUid === u.uid || u.role === 'member'
                                  }
                                  onClick={() =>
                                    void handleRoleUpdate(u, 'member')
                                  }
                                >
                                  Set Member
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="adm-matrix">
                <h2 className="room-subhead">Enforced permission matrix</h2>
                <ul className="room-ledger">
                  <li className="room-ledger-row">
                    <div className="room-ledger-copy">
                      <h3>Visitor</h3>
                      <p className="room-line-meta">
                        Upload photos, music, and files · Choose Public or Private visibility · Cannot delete files · Cannot change settings
                      </p>
                    </div>
                  </li>
                  <li className="room-ledger-row">
                    <div className="room-ledger-copy">
                      <h3>Member</h3>
                      <p className="room-line-meta">
                        Everything in Visitor · Delete their own uploads · Cannot delete others’ uploads · Cannot change settings
                      </p>
                    </div>
                  </li>
                  <li className="room-ledger-row">
                    <div className="room-ledger-copy">
                      <h3>Admin</h3>
                      <p className="room-line-meta">
                        Manage users and roles · Manage and delete any upload · Manage application settings
                      </p>
                    </div>
                  </li>
                </ul>
              </div>
            </section>
          )}

          {/* ---------- ALL UPLOADS ---------- */}
          {tab === 'uploads' && (
            <section className="room-section" aria-label="Manage all uploads">
              {filteredUploads.length === 0 ? (
                <p className="room-empty-line">
                  No uploads match this filter.
                </p>
              ) : (
                <ul className="room-ledger">
                  {filteredUploads.map((item) => {
                    const isBusy = busyMediaId === item.id;
                    return (
                      <li key={item.id} className="room-ledger-row">
                        <div className="room-ledger-copy">
                          <h3>{item.title}</h3>
                          <p className="room-line-meta">
                            <span>{item.ownerName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.type}</span>
                            <span aria-hidden="true">·</span>
                            <span className={item.visibility === 'public' ? 'room-lily' : undefined}>
                              {item.visibility}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="room-mono">
                              {formatBytes(item.sizeBytes)}
                            </span>
                          </p>
                        </div>

                        <div className="room-item-acts">
                          <button
                            type="button"
                            className="room-act"
                            onClick={() => {
                              onClose();
                              onFocusOnPond(item);
                            }}
                          >
                            <Waves size={13} aria-hidden="true" />
                            Pond
                          </button>
                          <button
                            type="button"
                            className="room-act"
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleMediaVisibility(item)
                            }
                          >
                            {item.visibility === 'public' ? (
                              <Lock size={13} aria-hidden="true" />
                            ) : (
                              <Globe size={13} aria-hidden="true" />
                            )}
                            {item.visibility === 'public'
                              ? 'Make private'
                              : 'Make public'}
                          </button>
                          {confirmDeleteId === item.id ? (
                            <button
                              type="button"
                              className="room-act is-danger"
                              disabled={isBusy}
                              onClick={() => void handleDeleteUpload(item)}
                            >
                              {isBusy ? (
                                <Loader2
                                  size={13}
                                  className="auth-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                'Confirm delete'
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="room-act"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(item.id)}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                              Delete
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* ---------- APPLICATION SETTINGS ---------- */}
          {tab === 'settings' && (
            <section className="room-section" aria-label="Application settings">
              <form className="adm-settings-form" onSubmit={handleSaveSettings}>
                <label className="adm-toggle-row">
                  <div>
                    <strong>Allow new uploads</strong>
                    <span>
                      When disabled, only verified admins can create new media
                      items. Enforced by Firestore rules.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={uploadsEnabled}
                    onChange={(e) => setUploadsEnabled(e.target.checked)}
                  />
                </label>

                <label className="adm-toggle-row">
                  <div>
                    <strong>Open public Explore directory</strong>
                    <span>
                      Controls whether visitors can browse shared public
                      collections in Explore.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={publicExploreEnabled}
                    onChange={(e) => setPublicExploreEnabled(e.target.checked)}
                  />
                </label>

                <div className="adm-num-grid">
                  <div className="auth-field">
                    <label htmlFor="adm-visitor-limit">
                      Visitor free upload limit ({VISITOR_LIMIT_MIN}–{VISITOR_LIMIT_MAX})
                    </label>
                    <input
                      id="adm-visitor-limit"
                      type="number"
                      min={VISITOR_LIMIT_MIN}
                      max={VISITOR_LIMIT_MAX}
                      value={visitorFreeLimit}
                      onChange={(e) =>
                        setVisitorFreeLimit(Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="auth-field">
                    <label htmlFor="adm-max-mb">
                      Max single file size in MB ({MAX_UPLOAD_MB_MIN}–{MAX_UPLOAD_MB_MAX})
                    </label>
                    <input
                      id="adm-max-mb"
                      type="number"
                      min={MAX_UPLOAD_MB_MIN}
                      max={MAX_UPLOAD_MB_MAX}
                      value={maxUploadMb}
                      onChange={(e) => setMaxUploadMb(Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="adm-announcement">
                    Quiet notice (optional)
                  </label>
                  <input
                    id="adm-announcement"
                    type="text"
                    maxLength={ANNOUNCEMENT_MAX}
                    value={announcement}
                    onChange={(e) => setAnnouncement(e.target.value)}
                    placeholder="Shown softly inside Room, Library, and Explore"
                  />
                </div>

                <div className="lib-composer-acts">
                  <button
                    type="submit"
                    className="solid"
                    disabled={savingSettings}
                  >
                    {savingSettings ? (
                      <>
                        <Loader2
                          size={15}
                          className="auth-spin"
                          aria-hidden="true"
                        />
                        Saving…
                      </>
                    ) : (
                      'Save settings'
                    )}
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
