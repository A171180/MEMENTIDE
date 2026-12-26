export type UserRole = 'visitor' | 'member' | 'admin';
export type MembershipPlan = 'monthly' | 'annual';
export type MembershipStatus = 'pending' | 'approved' | 'declined';

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MembershipRequest {
  uid: string;
  displayName: string;
  plan: MembershipPlan;
  status: MembershipStatus;
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// Validation constants synced verbatim with firebase-blueprint.json & firestore.rules
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 80;
export const EMAIL_MIN = 3;
export const EMAIL_MAX = 254;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NOTE_MAX = 300;
export const PASSWORD_MIN = 8;

export const BOOTSTRAPPED_ADMIN_EMAIL = 'adityasharma66153@gmail.com';

export const ROLE_META: Record<
  UserRole,
  {
    label: string;
    tier: string;
    summary: string;
    perks: string[];
  }
> = {
  visitor: {
    label: 'Visitor',
    tier: 'Free',
    summary: 'Upload and share photos, music, and files with public or private visibility.',
    perks: [
      'Full access to the 3D well, pond, and Explore collections',
      'Upload media and choose Public or Private visibility',
      'Cannot delete files or change application settings',
    ],
  },
  member: {
    label: 'Member',
    tier: 'Paid',
    summary: 'Expanded personal space with control to delete your own uploads.',
    perks: [
      'Everything in Visitor access',
      'Delete your own uploaded photos, music, and files',
      'Cannot change application settings',
    ],
  },
  admin: {
    label: 'Admin',
    tier: 'System',
    summary: 'Manage users, roles, all uploads, and application settings.',
    perks: [
      'Everything in Member access',
      'Review upgrade requests and manage account roles',
      'Manage uploads and update global application settings',
    ],
  },
};

export function validateDisplayName(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < DISPLAY_NAME_MIN) {
    return `Enter at least ${DISPLAY_NAME_MIN} characters for your name.`;
  }
  if (trimmed.length > DISPLAY_NAME_MAX) {
    return `Name must be ${DISPLAY_NAME_MAX} characters or fewer.`;
  }
  return null;
}

export function validateEmail(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter your email address.';
  if (trimmed.length < EMAIL_MIN || trimmed.length > EMAIL_MAX || !EMAIL_REGEX.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validatePassword(value: string, isRegistration = false): string | null {
  if (!value) return 'Enter your password.';
  if (isRegistration && value.length < PASSWORD_MIN) {
    return `Password must be at least ${PASSWORD_MIN} characters.`;
  }
  return null;
}

export function mapAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Email or password did not match. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'That email address does not look valid.';
    case 'auth/weak-password':
      return 'Choose a stronger password (at least 8 characters).';
    case 'auth/too-many-requests':
      return 'Too many attempts right now. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console. Use Google sign-in or enable Email/Password under Authentication → Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in in Firebase Console yet.';
    default:
      return 'Something went wrong while signing in. Please try again.';
  }
}
