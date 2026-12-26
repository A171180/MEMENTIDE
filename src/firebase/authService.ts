import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  type MembershipPlan,
  type MembershipRequest,
  type UserProfile,
  type UserRole,
} from './authTypes';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './config';

function isBootstrappedAdmin(user: User): boolean {
  return (
    user.emailVerified &&
    user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

const inFlightProfiles = new Map<string, Promise<UserProfile>>();

export async function ensureUserProfile(
  user: User,
  fallbackDisplayName?: string,
): Promise<UserProfile> {
  const existingFlight = inFlightProfiles.get(user.uid);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<UserProfile> => {
    const userPath = `users/${user.uid}`;
    const privatePath = `users/${user.uid}/private/info`;
    const userRef = doc(db, 'users', user.uid);
    const privateRef = doc(db, 'users', user.uid, 'private', 'info');

    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    let isAdminDoc = false;
    if (user.emailVerified) {
      try {
        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        isAdminDoc = adminSnap.exists();
      } catch {
        isAdminDoc = false;
      }
    }

    const resolvedName = (
      fallbackDisplayName?.trim() ||
      user.displayName?.trim() ||
      user.email?.split('@')[0] ||
      'Quiet Visitor'
    ).slice(0, 80);

    const safeName = resolvedName.length >= 2 ? resolvedName : 'Visitor';
    const role: UserRole =
      isBootstrappedAdmin(user) || isAdminDoc ? 'admin' : 'visitor';
    const trimmedEmail = user.email?.trim() ?? '';

    const profileData: UserProfile = {
      uid: user.uid,
      displayName: safeName,
      role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      return await runTransaction(db, async (tx) => {
        const userSnap = await tx.get(userRef);
        const privateSnap = trimmedEmail ? await tx.get(privateRef) : null;

        if (userSnap.exists()) {
          if (trimmedEmail && privateSnap && !privateSnap.exists()) {
            tx.set(privateRef, {
              uid: user.uid,
              email: trimmedEmail,
              updatedAt: serverTimestamp(),
            });
          }
          return userSnap.data() as UserProfile;
        }

        tx.set(userRef, profileData);
        if (trimmedEmail && privateSnap && !privateSnap.exists()) {
          tx.set(privateRef, {
            uid: user.uid,
            email: trimmedEmail,
            updatedAt: serverTimestamp(),
          });
        }
        return profileData;
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${userPath} & ${privatePath}`,
      );
    }
  })();

  inFlightProfiles.set(user.uid, task);
  try {
    return await task;
  } finally {
    inFlightProfiles.delete(user.uid);
  }
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function registerWithEmail(
  displayName: string,
  email: string,
  password: string,
): Promise<User> {
  const trimmedName = displayName.trim();
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: trimmedName });
  await ensureUserProfile(cred.user, trimmedName);
  void sendEmailVerification(cred.user).catch(() => {
    // Non-blocking: user can resend verification inside the account panel
  });
  return cred.user;
}

export async function loginWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(): Promise<void> {
  if (auth.currentUser && !auth.currentUser.emailVerified) {
    await sendEmailVerification(auth.currentUser);
  }
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function updateDisplayName(uid: string, displayName: string): Promise<void> {
  const trimmed = displayName.trim();
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: trimmed,
      updatedAt: serverTimestamp(),
    });
    if (auth.currentUser && auth.currentUser.uid === uid) {
      await updateProfile(auth.currentUser, { displayName: trimmed });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getMyMembershipRequest(
  uid: string,
): Promise<MembershipRequest | null> {
  const path = `membershipRequests/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'membershipRequests', uid));
    return snap.exists() ? (snap.data() as MembershipRequest) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitMembershipRequest(
  profile: UserProfile,
  plan: MembershipPlan,
  note: string,
): Promise<void> {
  const uid = profile.uid;
  const path = `membershipRequests/${uid}`;
  const ref = doc(db, 'membershipRequests', uid);
  const trimmedNote = note.trim().slice(0, 300);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      const payload: Record<string, unknown> = {
        displayName: profile.displayName,
        plan,
        status: 'pending',
        updatedAt: serverTimestamp(),
      };
      if (trimmedNote) payload.note = trimmedNote;
      await updateDoc(ref, payload);
    } else {
      const payload: Record<string, unknown> = {
        uid,
        displayName: profile.displayName,
        plan,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (trimmedNote) payload.note = trimmedNote;
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

/* ---------- Admin Operations ---------- */

export async function listMembershipRequestsAdmin(): Promise<MembershipRequest[]> {
  const path = 'membershipRequests';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MembershipRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUsersAdmin(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function approveMembershipRequestAdmin(targetUid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUid), {
    role: 'member',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'membershipRequests', targetUid), {
    status: 'approved',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${targetUid} & membershipRequests/${targetUid}`,
    );
  }
}

export async function declineMembershipRequestAdmin(targetUid: string): Promise<void> {
  const path = `membershipRequests/${targetUid}`;
  try {
    await updateDoc(doc(db, 'membershipRequests', targetUid), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserRoleAdmin(
  targetUid: string,
  role: 'visitor' | 'member',
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
