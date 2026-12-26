import {
  Check,
  Crown,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  Shield,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  approveMembershipRequestAdmin,
  declineMembershipRequestAdmin,
  listMembershipRequestsAdmin,
  listUsersAdmin,
  loginWithEmail,
  loginWithGoogle,
  registerWithEmail,
  requestPasswordReset,
  resendVerificationEmail,
  submitMembershipRequest,
  updateDisplayName,
  updateUserRoleAdmin,
} from '../firebase/authService';
import {
  DISPLAY_NAME_MAX,
  EMAIL_MAX,
  NOTE_MAX,
  ROLE_META,
  mapAuthError,
  validateDisplayName,
  validateEmail,
  validatePassword,
  type MembershipPlan,
  type MembershipRequest,
  type UserProfile,
  type UserRole,
} from '../firebase/authTypes';

const ROLE_ICON: Record<UserRole, typeof UserIcon> = {
  visitor: UserIcon,
  member: Crown,
  admin: Shield,
};

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.48 0-.72-.06-1.41-.19-2.08H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.66 0-4.91-1.8-5.71-4.21H2.88v2.64A10 10 0 0 0 12 22z"
      />
      <path
        fill="#4A90E2"
        d="M6.29 13.74A6 6 0 0 1 5.97 12c0-.61.11-1.2.32-1.74V7.62H2.88A10 10 0 0 0 2 12c0 1.61.39 3.14 1.08 4.38l3.21-2.64z"
      />
      <path
        fill="#FBBC05"
        d="M12 6.05c1.5 0 2.84.51 3.9 1.52l2.92-2.92C17.05 2.99 14.74 2 12 2a10 10 0 0 0-9.12 5.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05z"
      />
    </svg>
  );
}

export function AuthModal({
  onEnterRoom,
  onRequestClose,
}: {
  onEnterRoom?: () => void;
  onRequestClose?: () => void;
} = {}) {
  const {
    user,
    profile,
    membershipRequest,
    modalOpen,
    modalView,
    setModalView,
    closeModal,
    refreshProfile,
    signOut,
  } = useAuth();

  // Shared form state
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Feedback state
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Account & Membership state
  const [accountTab, setAccountTab] = useState<'overview' | 'tiers' | 'admin'>(
    'overview',
  );
  const [editName, setEditName] = useState('');
  const [plan, setPlan] = useState<MembershipPlan>('monthly');
  const [requestNote, setRequestNote] = useState('');
  const [verifySent, setVerifySent] = useState(false);

  // Admin state
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [allRequests, setAllRequests] = useState<MembershipRequest[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Toggle html class so cursor and scene shortcuts behave gracefully
  useEffect(() => {
    document.documentElement.classList.toggle('auth-open', modalOpen);
    return () => {
      document.documentElement.classList.remove('auth-open');
    };
  }, [modalOpen]);

  // Clear stale feedback when switching views
  useEffect(() => {
    setError(null);
    setNotice(null);
    setFieldErrors({});
  }, [modalView, modalOpen]);

  // Sync account name input when profile loads
  useEffect(() => {
    if (profile?.displayName) setEditName(profile.displayName);
  }, [profile?.displayName]);

  // Move to account screen automatically after successful auth while modal is open
  useEffect(() => {
    if (modalOpen && user && modalView !== 'account') {
      setModalView('account');
    }
  }, [modalOpen, user, modalView, setModalView]);

  const requestClose = onRequestClose ?? closeModal;

  // Escape closes auth modal first
  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [modalOpen, requestClose]);

  const isAdmin = Boolean(profile?.role === 'admin' && user?.emailVerified);

  const loadAdminData = async () => {
    if (!isAdmin) return;
    setAdminLoading(true);
    setAdminError(null);
    try {
      const [reqs, users] = await Promise.all([
        listMembershipRequestsAdmin(),
        listUsersAdmin(),
      ]);
      setAllRequests(reqs);
      setAllUsers(users);
    } catch {
      setAdminError(
        'Unable to load admin records. Ensure your account email is verified and rules are deployed.',
      );
    } finally {
      setAdminLoading(false);
    }
  };

  useEffect(() => {
    if (modalOpen && modalView === 'account' && accountTab === 'admin' && isAdmin) {
      void loadAdminData();
    }
  }, [modalOpen, modalView, accountTab, isAdmin]);

  if (!modalOpen) return null;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const emailErr = validateEmail(email);
    const passErr = validatePassword(password, false);
    if (emailErr) errs.email = emailErr;
    if (passErr) errs.password = passErr;
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await loginWithEmail(email, password);
      await refreshProfile();
      setPassword('');
      if (onEnterRoom) {
        closeModal();
        onEnterRoom();
      } else {
        setModalView('account');
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const nameErr = validateDisplayName(displayName);
    const emailErr = validateEmail(email);
    const passErr = validatePassword(password, true);
    if (nameErr) errs.displayName = nameErr;
    if (emailErr) errs.email = emailErr;
    if (passErr) errs.password = passErr;
    if (confirmPassword !== password) {
      errs.confirmPassword = 'Passwords do not match.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await registerWithEmail(displayName, email, password);
      await refreshProfile();
      setPassword('');
      setConfirmPassword('');
      if (onEnterRoom) {
        closeModal();
        onEnterRoom();
      } else {
        setNotice('Welcome to Stillwater. A verification link has been sent to your email.');
        setModalView('account');
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    const emailErr = validateEmail(email);
    if (emailErr) {
      setFieldErrors({ email: emailErr });
      return;
    }
    setFieldErrors({});
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await requestPasswordReset(email);
      setNotice(
        `If an account exists for ${email.trim()}, a password reset link is on its way.`,
      );
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setGoogleLoading(true);
    setError(null);
    setNotice(null);
    try {
      await loginWithGoogle();
      await refreshProfile();
      if (onEnterRoom) {
        closeModal();
        onEnterRoom();
      } else {
        setModalView('account');
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const err = validateDisplayName(editName);
    if (err) {
      setFieldErrors({ editName: err });
      return;
    }
    setFieldErrors({});
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await updateDisplayName(profile.uid, editName);
      await refreshProfile();
      setNotice('Display name updated.');
    } catch {
      setError('Could not update your display name. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setLoading(true);
    setError(null);
    try {
      await resendVerificationEmail();
      setVerifySent(true);
      setNotice('Verification email sent. Refresh once you confirm it.');
    } catch {
      setError('Could not send verification email right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleUpgradeRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (requestNote.trim().length > NOTE_MAX) {
      setFieldErrors({ note: `Keep your note under ${NOTE_MAX} characters.` });
      return;
    }
    setFieldErrors({});
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await submitMembershipRequest(profile, plan, requestNote);
      await refreshProfile();
      setRequestNote('');
      setNotice(
        'Membership request submitted. An admin will review and complete activation.',
      );
    } catch {
      setError('Could not submit your membership request. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (uid: string) => {
    setBusyUid(uid);
    setAdminError(null);
    try {
      await approveMembershipRequestAdmin(uid);
      await loadAdminData();
    } catch {
      setAdminError('Approval failed. Verify your admin permissions and try again.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleDecline = async (uid: string) => {
    setBusyUid(uid);
    setAdminError(null);
    try {
      await declineMembershipRequestAdmin(uid);
      await loadAdminData();
    } catch {
      setAdminError('Could not decline request. Please try again.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleRoleChange = async (uid: string, nextRole: 'visitor' | 'member') => {
    setBusyUid(uid);
    setAdminError(null);
    try {
      await updateUserRoleAdmin(uid, nextRole);
      await loadAdminData();
    } catch {
      setAdminError('Could not change user role. Please try again.');
    } finally {
      setBusyUid(null);
    }
  };

  const currentRole: UserRole = profile?.role ?? 'visitor';
  const CurrentRoleIcon = ROLE_ICON[currentRole];
  const pendingCount = allRequests.filter((r) => r.status === 'pending').length;

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Account and authentication"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="auth-panel">
        <button
          type="button"
          className="auth-close"
          aria-label="Close account window"
          onClick={requestClose}
        >
          <X size={18} />
        </button>

        {modalView !== 'account' && (
          <>
            <p className="auth-eyebrow">Stillwater</p>
            <h2 className="auth-title">
              {modalView === 'login'
                ? 'Welcome back'
                : modalView === 'register'
                  ? 'Create an account'
                  : 'Reset password'}
            </h2>
            <p className="auth-subtitle">
              {modalView === 'login'
                ? 'Sign in to access your role, saved profile, and membership status.'
                : modalView === 'register'
                  ? 'New accounts begin as a free Visitor. Paid Member access can be requested anytime.'
                  : 'Enter your email and we will send you a secure reset link.'}
            </p>

            <div className="auth-switch" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                aria-selected={modalView === 'login'}
                className={modalView === 'login' ? 'is-active' : undefined}
                onClick={() => setModalView('login')}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modalView === 'register'}
                className={modalView === 'register' ? 'is-active' : undefined}
                onClick={() => setModalView('register')}
              >
                Register
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modalView === 'forgot'}
                className={modalView === 'forgot' ? 'is-active' : undefined}
                onClick={() => setModalView('forgot')}
              >
                Forgot
              </button>
            </div>

            {error && (
              <div className="auth-alert is-error" role="alert">
                {error}
              </div>
            )}
            {notice && (
              <div className="auth-alert is-ok" role="status">
                {notice}
              </div>
            )}

            {modalView === 'login' && (
              <form className="auth-form" onSubmit={handleLogin} noValidate>
                <div className="auth-field">
                  <label htmlFor="auth-email">Email</label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    maxLength={EMAIL_MAX}
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading || googleLoading}
                  />
                  {fieldErrors.email && (
                    <span className="auth-field-err">{fieldErrors.email}</span>
                  )}
                </div>

                <div className="auth-field">
                  <div className="auth-label-row">
                    <label htmlFor="auth-password">Password</label>
                    <button
                      type="button"
                      className="auth-inline-link"
                      onClick={() => setModalView('forgot')}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading || googleLoading}
                    />
                    <button
                      type="button"
                      className="auth-eye"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <span className="auth-field-err">{fieldErrors.password}</span>
                  )}
                </div>

                <button
                  type="submit"
                  className="solid auth-submit"
                  disabled={loading || googleLoading}
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="auth-spin" />
                      Signing in…
                    </>
                  ) : (
                    'Sign in'
                  )}
                </button>

                <div className="auth-divider">
                  <span>or</span>
                </div>

                <button
                  type="button"
                  className="auth-google"
                  disabled={loading || googleLoading}
                  onClick={handleGoogle}
                >
                  {googleLoading ? (
                    <Loader2 size={16} className="auth-spin" />
                  ) : (
                    <GoogleMark />
                  )}
                  Continue with Google
                </button>
              </form>
            )}

            {modalView === 'register' && (
              <form className="auth-form" onSubmit={handleRegister} noValidate>
                <div className="auth-field">
                  <label htmlFor="auth-name">Display name</label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    maxLength={DISPLAY_NAME_MAX}
                    placeholder="How you appear in Stillwater"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    disabled={loading || googleLoading}
                  />
                  {fieldErrors.displayName && (
                    <span className="auth-field-err">{fieldErrors.displayName}</span>
                  )}
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-email">Email</label>
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    maxLength={EMAIL_MAX}
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading || googleLoading}
                  />
                  {fieldErrors.email && (
                    <span className="auth-field-err">{fieldErrors.email}</span>
                  )}
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-password">Password</label>
                  <div className="auth-input-wrap">
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading || googleLoading}
                    />
                    <button
                      type="button"
                      className="auth-eye"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <span className="auth-field-err">{fieldErrors.password}</span>
                  )}
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-confirm">Confirm password</label>
                  <input
                    id="reg-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Repeat your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={loading || googleLoading}
                  />
                  {fieldErrors.confirmPassword && (
                    <span className="auth-field-err">{fieldErrors.confirmPassword}</span>
                  )}
                </div>

                <div className="auth-role-note">
                  <UserIcon size={14} />
                  <span>
                    Starts as <strong>Visitor (Free)</strong>. Admin roles are assigned
                    securely by the application.
                  </span>
                </div>

                <button
                  type="submit"
                  className="solid auth-submit"
                  disabled={loading || googleLoading}
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="auth-spin" />
                      Creating account…
                    </>
                  ) : (
                    'Create Visitor account'
                  )}
                </button>

                <div className="auth-divider">
                  <span>or</span>
                </div>

                <button
                  type="button"
                  className="auth-google"
                  disabled={loading || googleLoading}
                  onClick={handleGoogle}
                >
                  {googleLoading ? (
                    <Loader2 size={16} className="auth-spin" />
                  ) : (
                    <GoogleMark />
                  )}
                  Continue with Google
                </button>
              </form>
            )}

            {modalView === 'forgot' && (
              <form className="auth-form" onSubmit={handleForgot} noValidate>
                <div className="auth-field">
                  <label htmlFor="forgot-email">Account email</label>
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    maxLength={EMAIL_MAX}
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                  />
                  {fieldErrors.email && (
                    <span className="auth-field-err">{fieldErrors.email}</span>
                  )}
                </div>

                <button type="submit" className="solid auth-submit" disabled={loading}>
                  {loading ? (
                    <>
                      <Loader2 size={16} className="auth-spin" />
                      Sending reset link…
                    </>
                  ) : (
                    'Send reset link'
                  )}
                </button>

                <button
                  type="button"
                  className="link auth-back-link"
                  onClick={() => setModalView('login')}
                >
                  Back to sign in
                </button>
              </form>
            )}
          </>
        )}

        {modalView === 'account' && user && (
          <div className="auth-account">
            <div className="auth-account-head">
              <div>
                <p className="auth-eyebrow">Account & Access</p>
                <h2 className="auth-title auth-title-sm">
                  {profile?.displayName || user.displayName || 'Stillwater Account'}
                </h2>
                <p className="auth-email-line">
                  {user.email}
                  {user.emailVerified ? (
                    <span className="auth-verified">
                      <MailCheck size={13} /> Verified
                    </span>
                  ) : (
                    <span className="auth-unverified">Unverified</span>
                  )}
                </p>
              </div>
              <div className={`auth-role-badge role-${currentRole}`}>
                <CurrentRoleIcon size={13} />
                <span>
                  {ROLE_META[currentRole].label} · {ROLE_META[currentRole].tier}
                </span>
              </div>
            </div>

            {!user.emailVerified && (
              <div className="auth-alert is-warn">
                <span>Please verify your email to unlock full account permissions.</span>
                <button
                  type="button"
                  className="link"
                  disabled={loading || verifySent}
                  onClick={handleResendVerification}
                >
                  {verifySent ? 'Sent' : 'Resend link'}
                </button>
              </div>
            )}

            {error && (
              <div className="auth-alert is-error" role="alert">
                {error}
              </div>
            )}
            {notice && (
              <div className="auth-alert is-ok" role="status">
                {notice}
              </div>
            )}

            <div className="auth-switch" role="tablist" aria-label="Account sections">
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === 'overview'}
                className={accountTab === 'overview' ? 'is-active' : undefined}
                onClick={() => setAccountTab('overview')}
              >
                Overview
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === 'tiers'}
                className={accountTab === 'tiers' ? 'is-active' : undefined}
                onClick={() => setAccountTab('tiers')}
              >
                Roles
              </button>
              {isAdmin && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={accountTab === 'admin'}
                  className={accountTab === 'admin' ? 'is-active' : undefined}
                  onClick={() => setAccountTab('admin')}
                >
                  Admin{pendingCount > 0 ? ` (${pendingCount})` : ''}
                </button>
              )}
            </div>

            {accountTab === 'overview' && (
              <div className="auth-section">
                <form className="auth-name-form" onSubmit={handleSaveName}>
                  <div className="auth-field">
                    <label htmlFor="edit-name">Display name</label>
                    <div className="auth-name-row">
                      <input
                        id="edit-name"
                        type="text"
                        maxLength={DISPLAY_NAME_MAX}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        disabled={loading}
                      />
                      <button
                        type="submit"
                        className="auth-small-btn"
                        disabled={
                          loading ||
                          !profile ||
                          editName.trim() === profile.displayName
                        }
                      >
                        Save
                      </button>
                    </div>
                    {fieldErrors.editName && (
                      <span className="auth-field-err">{fieldErrors.editName}</span>
                    )}
                  </div>
                </form>

                {currentRole === 'visitor' && (
                  <div className="auth-upgrade-card">
                    <div className="auth-upgrade-head">
                      <Sparkles size={16} />
                      <strong>Upgrade to Member</strong>
                    </div>
                    <p>
                      Paid membership unlocks private library spaces and expanded
                      media controls. No card is charged here—submitting sends an
                      upgrade request for admin activation.
                    </p>

                    {membershipRequest?.status === 'pending' ? (
                      <div className="auth-req-status">
                        <span>
                          Request pending ({membershipRequest.plan} plan). An admin
                          will review it shortly.
                        </span>
                      </div>
                    ) : (
                      <form onSubmit={handleUpgradeRequest} className="auth-upgrade-form">
                        <div className="auth-plan-row">
                          <button
                            type="button"
                            className={`auth-plan ${plan === 'monthly' ? 'is-selected' : ''}`}
                            onClick={() => setPlan('monthly')}
                          >
                            <span>Monthly</span>
                            <b>$6 / mo</b>
                          </button>
                          <button
                            type="button"
                            className={`auth-plan ${plan === 'annual' ? 'is-selected' : ''}`}
                            onClick={() => setPlan('annual')}
                          >
                            <span>Annual</span>
                            <b>$48 / yr</b>
                          </button>
                        </div>

                        <div className="auth-field">
                          <label htmlFor="upgrade-note">Optional note</label>
                          <input
                            id="upgrade-note"
                            type="text"
                            maxLength={NOTE_MAX}
                            placeholder="Billing email or quick message"
                            value={requestNote}
                            onChange={(e) => setRequestNote(e.target.value)}
                            disabled={loading}
                          />
                          {fieldErrors.note && (
                            <span className="auth-field-err">{fieldErrors.note}</span>
                          )}
                        </div>

                        {membershipRequest?.status === 'declined' && (
                          <p className="auth-field-err">
                            Your previous request was declined. You can update and
                            resubmit below.
                          </p>
                        )}

                        <button
                          type="submit"
                          className="solid auth-submit"
                          disabled={loading || !profile}
                        >
                          {loading ? (
                            <>
                              <Loader2 size={16} className="auth-spin" />
                              Submitting…
                            </>
                          ) : (
                            'Request Member upgrade'
                          )}
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {currentRole === 'member' && (
                  <div className="auth-upgrade-card">
                    <div className="auth-upgrade-head">
                      <Crown size={16} />
                      <strong>Member access active</strong>
                    </div>
                    <p>{ROLE_META.member.summary}</p>
                  </div>
                )}

                {currentRole === 'admin' && (
                  <div className="auth-upgrade-card">
                    <div className="auth-upgrade-head">
                      <Shield size={16} />
                      <strong>Admin access active</strong>
                    </div>
                    <p>
                      {user.emailVerified
                        ? 'You can review membership upgrade requests and update Visitor/Member roles in the Admin tab.'
                        : 'Verify your email address to enable Admin database controls.'}
                    </p>
                  </div>
                )}
              </div>
            )}

            {accountTab === 'tiers' && (
              <div className="auth-tier-list">
                {(['visitor', 'member', 'admin'] as UserRole[]).map((r) => {
                  const meta = ROLE_META[r];
                  const Icon = ROLE_ICON[r];
                  const active = currentRole === r;
                  return (
                    <div
                      key={r}
                      className={`auth-tier ${active ? 'is-current' : ''}`}
                    >
                      <div className="auth-tier-head">
                        <span className="auth-tier-name">
                          <Icon size={14} /> {meta.label}
                        </span>
                        <span className="auth-tier-tag">
                          {active ? 'Current role' : meta.tier}
                        </span>
                      </div>
                      <p>{meta.summary}</p>
                      <ul>
                        {meta.perks.map((perk) => (
                          <li key={perk}>
                            <Check size={12} /> {perk}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}

            {accountTab === 'admin' && isAdmin && (
              <div className="auth-admin">
                <div className="auth-admin-bar">
                  <span>Membership requests & roles</span>
                  <button
                    type="button"
                    className="auth-small-btn"
                    disabled={adminLoading}
                    onClick={() => void loadAdminData()}
                  >
                    <RefreshCw
                      size={13}
                      className={adminLoading ? 'auth-spin' : undefined}
                    />
                    Refresh
                  </button>
                </div>

                {adminError && (
                  <div className="auth-alert is-error" role="alert">
                    {adminError}
                  </div>
                )}

                {adminLoading && allUsers.length === 0 ? (
                  <div className="auth-loading-row">
                    <Loader2 size={16} className="auth-spin" />
                    Loading records…
                  </div>
                ) : (
                  <>
                    <div className="auth-admin-group">
                      <h3>Upgrade requests ({allRequests.length})</h3>
                      {allRequests.length === 0 ? (
                        <p className="auth-empty">No membership requests yet.</p>
                      ) : (
                        allRequests.map((req) => (
                          <div key={req.uid} className="auth-admin-row">
                            <div>
                              <strong>{req.displayName}</strong>
                              <span>
                                {req.plan} · {req.status}
                                {req.note ? ` · “${req.note}”` : ''}
                              </span>
                            </div>
                            {req.status === 'pending' && (
                              <div className="auth-row-acts">
                                <button
                                  type="button"
                                  className="auth-small-btn is-primary"
                                  disabled={busyUid === req.uid}
                                  onClick={() => void handleApprove(req.uid)}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="auth-small-btn"
                                  disabled={busyUid === req.uid}
                                  onClick={() => void handleDecline(req.uid)}
                                >
                                  Decline
                                </button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="auth-admin-group">
                      <h3>Accounts ({allUsers.length})</h3>
                      {allUsers.map((u) => (
                        <div key={u.uid} className="auth-admin-row">
                          <div>
                            <strong>{u.displayName}</strong>
                            <span>Role: {ROLE_META[u.role].label}</span>
                          </div>
                          {u.role !== 'admin' && (
                            <div className="auth-row-acts">
                              <button
                                type="button"
                                className="auth-small-btn"
                                disabled={busyUid === u.uid}
                                onClick={() =>
                                  void handleRoleChange(
                                    u.uid,
                                    u.role === 'member' ? 'visitor' : 'member',
                                  )
                                }
                              >
                                Set {u.role === 'member' ? 'Visitor' : 'Member'}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="auth-account-foot">
              {onEnterRoom && (
                <button
                  type="button"
                  className="auth-small-btn is-primary"
                  onClick={() => {
                    closeModal();
                    onEnterRoom();
                  }}
                >
                  Open room
                </button>
              )}
              <button
                type="button"
                className="link auth-signout"
                onClick={() => void signOut()}
              >
                <LogOut size={14} /> Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
