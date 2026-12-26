import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './config';

export interface AppSettings {
  uploadsEnabled: boolean;
  publicExploreEnabled: boolean;
  visitorFreeLimit: number;
  maxUploadMb: number;
  announcement?: string;
  updatedAt?: unknown;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  uploadsEnabled: true,
  publicExploreEnabled: true,
  visitorFreeLimit: 10,
  maxUploadMb: 50,
  announcement: '',
};

export const APP_SETTINGS_PATH = 'appSettings/config';
export const VISITOR_LIMIT_MIN = 1;
export const VISITOR_LIMIT_MAX = 100;
export const MAX_UPLOAD_MB_MIN = 1;
export const MAX_UPLOAD_MB_MAX = 50;
export const ANNOUNCEMENT_MAX = 160;

export async function getAppSettings(): Promise<AppSettings> {
  try {
    const snap = await getDoc(doc(db, 'appSettings', 'config'));
    if (!snap.exists()) {
      return { ...DEFAULT_APP_SETTINGS };
    }
    const raw = snap.data() as Partial<AppSettings>;
    return {
      uploadsEnabled:
        typeof raw.uploadsEnabled === 'boolean'
          ? raw.uploadsEnabled
          : DEFAULT_APP_SETTINGS.uploadsEnabled,
      publicExploreEnabled:
        typeof raw.publicExploreEnabled === 'boolean'
          ? raw.publicExploreEnabled
          : DEFAULT_APP_SETTINGS.publicExploreEnabled,
      visitorFreeLimit:
        typeof raw.visitorFreeLimit === 'number'
          ? Math.min(VISITOR_LIMIT_MAX, Math.max(VISITOR_LIMIT_MIN, Math.round(raw.visitorFreeLimit)))
          : DEFAULT_APP_SETTINGS.visitorFreeLimit,
      maxUploadMb:
        typeof raw.maxUploadMb === 'number'
          ? Math.min(MAX_UPLOAD_MB_MAX, Math.max(MAX_UPLOAD_MB_MIN, Math.round(raw.maxUploadMb)))
          : DEFAULT_APP_SETTINGS.maxUploadMb,
      announcement:
        typeof raw.announcement === 'string'
          ? raw.announcement.slice(0, ANNOUNCEMENT_MAX)
          : '',
      updatedAt: raw.updatedAt,
    };
  } catch {
    // Fall back gracefully to safe defaults if offline or not yet initialized
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function saveAppSettings(
  next: Omit<AppSettings, 'updatedAt'>,
): Promise<AppSettings> {
  const cleanLimit = Math.min(
    VISITOR_LIMIT_MAX,
    Math.max(VISITOR_LIMIT_MIN, Math.round(next.visitorFreeLimit)),
  );
  const cleanMaxMb = Math.min(
    MAX_UPLOAD_MB_MAX,
    Math.max(MAX_UPLOAD_MB_MIN, Math.round(next.maxUploadMb)),
  );
  const cleanAnnouncement = (next.announcement ?? '')
    .trim()
    .slice(0, ANNOUNCEMENT_MAX);

  const payload: Record<string, unknown> = {
    uploadsEnabled: Boolean(next.uploadsEnabled),
    publicExploreEnabled: Boolean(next.publicExploreEnabled),
    visitorFreeLimit: cleanLimit,
    maxUploadMb: cleanMaxMb,
    updatedAt: serverTimestamp(),
  };
  if (cleanAnnouncement) {
    payload.announcement = cleanAnnouncement;
  }

  try {
    await setDoc(doc(db, 'appSettings', 'config'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, APP_SETTINGS_PATH);
  }

  return {
    uploadsEnabled: Boolean(next.uploadsEnabled),
    publicExploreEnabled: Boolean(next.publicExploreEnabled),
    visitorFreeLimit: cleanLimit,
    maxUploadMb: cleanMaxMb,
    announcement: cleanAnnouncement,
  };
}
