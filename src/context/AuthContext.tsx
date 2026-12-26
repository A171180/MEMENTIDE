import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  ensureUserProfile,
  getMyMembershipRequest,
  logoutUser,
} from '../firebase/authService';
import type { MembershipRequest, UserProfile } from '../firebase/authTypes';
import { auth } from '../firebase/config';

export type AuthModalView = 'login' | 'register' | 'forgot' | 'account';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  membershipRequest: MembershipRequest | null;
  authReady: boolean;
  modalOpen: boolean;
  modalView: AuthModalView;
  openModal: (view?: AuthModalView) => void;
  closeModal: () => void;
  setModalView: (view: AuthModalView) => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [membershipRequest, setMembershipRequest] =
    useState<MembershipRequest | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalView, setModalView] = useState<AuthModalView>('login');

  const syncUserData = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setProfile(null);
      setMembershipRequest(null);
      return;
    }
    try {
      const p = await ensureUserProfile(firebaseUser);
      setProfile(p);
      const req = await getMyMembershipRequest(firebaseUser.uid);
      setMembershipRequest(req);
    } catch {
      // Errors are surfaced via handleFirestoreError logs; keep UI usable
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      void syncUserData(firebaseUser).finally(() => {
        setAuthReady(true);
      });
    });
    return unsubscribe;
  }, [syncUserData]);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload().catch(() => {});
      setUser(auth.currentUser);
      await syncUserData(auth.currentUser);
    }
  }, [syncUserData]);

  const openModal = useCallback(
    (view?: AuthModalView) => {
      const target = view ?? (auth.currentUser ? 'account' : 'login');
      setModalView(target);
      setModalOpen(true);
    },
    [],
  );

  const closeModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  const handleSignOut = useCallback(async () => {
    await logoutUser();
    setProfile(null);
    setMembershipRequest(null);
    setModalOpen(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        membershipRequest,
        authReady,
        modalOpen,
        modalView,
        openModal,
        closeModal,
        setModalView,
        refreshProfile,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
