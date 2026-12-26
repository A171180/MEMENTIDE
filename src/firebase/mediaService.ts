import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './config';

export type MediaType = 'photo' | 'music' | 'file';
export type MediaVisibility = 'public' | 'private';

export interface MediaItem {
  id: string;
  ownerId: string;
  ownerName: string;
  type: MediaType;
  title: string;
  note?: string;
  visibility: MediaVisibility;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const MEDIA_TITLE_MAX = 100;
export const MEDIA_NOTE_MAX = 280;
export const MEDIA_FILE_NAME_MAX = 180;
export const MEDIA_MAX_BYTES = 52428800; // 50 MB local IndexedDB cap (matches firestore.rules)
export const VISITOR_FREE_LIMIT = 10;

export function inferMediaType(file: File): MediaType {
  if (file.type.startsWith('image/')) return 'photo';
  if (file.type.startsWith('audio/')) return 'music';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) return 'photo';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) return 'music';
  return 'file';
}

export function generateMediaId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `m_${Date.now().toString(36)}_${rand}`;
}

export async function createMediaItem(input: {
  id: string;
  ownerId: string;
  ownerName: string;
  type: MediaType;
  title: string;
  note?: string;
  visibility: MediaVisibility;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<MediaItem> {
  const path = `mediaItems/${input.id}`;
  const cleanTitle = input.title.trim().slice(0, MEDIA_TITLE_MAX);
  const cleanNote = input.note?.trim().slice(0, MEDIA_NOTE_MAX);
  const cleanFileName = input.fileName.trim().slice(0, MEDIA_FILE_NAME_MAX) || 'untitled';
  const cleanMime = (input.mimeType || 'application/octet-stream').slice(0, 120);
  const safeOwnerName =
    input.ownerName.trim().length >= 2
      ? input.ownerName.trim().slice(0, 80)
      : 'Visitor';

  const payload: Record<string, unknown> = {
    id: input.id,
    ownerId: input.ownerId,
    ownerName: safeOwnerName,
    type: input.type,
    title: cleanTitle,
    visibility: input.visibility,
    fileName: cleanFileName,
    mimeType: cleanMime,
    sizeBytes: Math.min(Math.max(0, Math.round(input.sizeBytes)), MEDIA_MAX_BYTES),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanNote) payload.note = cleanNote;

  try {
    await setDoc(doc(db, 'mediaItems', input.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id: input.id,
    ownerId: input.ownerId,
    ownerName: safeOwnerName,
    type: input.type,
    title: cleanTitle,
    note: cleanNote || undefined,
    visibility: input.visibility,
    fileName: cleanFileName,
    mimeType: cleanMime,
    sizeBytes: Math.min(Math.max(0, Math.round(input.sizeBytes)), MEDIA_MAX_BYTES),
  };
}

export async function listAccessibleMediaItems(
  uid: string | null,
  isAdmin: boolean,
): Promise<MediaItem[]> {
  const colRef = collection(db, 'mediaItems');
  const map = new Map<string, MediaItem>();

  try {
    if (isAdmin) {
      const snap = await getDocs(query(colRef, limit(60)));
      snap.docs.forEach((d) => {
        const data = d.data() as MediaItem;
        map.set(data.id, data);
      });
      return Array.from(map.values());
    }

    const publicSnap = await getDocs(
      query(colRef, where('visibility', '==', 'public'), limit(40)),
    );
    publicSnap.docs.forEach((d) => {
      const data = d.data() as MediaItem;
      map.set(data.id, data);
    });

    if (uid) {
      const mineSnap = await getDocs(
        query(colRef, where('ownerId', '==', uid), limit(50)),
      );
      mineSnap.docs.forEach((d) => {
        const data = d.data() as MediaItem;
        map.set(data.id, data);
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'mediaItems');
  }

  return Array.from(map.values());
}

export async function updateMediaItem(
  id: string,
  patch: {
    title?: string;
    note?: string;
    visibility?: MediaVisibility;
  },
): Promise<void> {
  const path = `mediaItems/${id}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.title !== undefined) {
    payload.title = patch.title.trim().slice(0, MEDIA_TITLE_MAX);
  }
  if (patch.note !== undefined) {
    payload.note = patch.note.trim().slice(0, MEDIA_NOTE_MAX);
  }
  if (patch.visibility !== undefined) {
    payload.visibility = patch.visibility;
  }

  try {
    await updateDoc(doc(db, 'mediaItems', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMediaItemRecord(id: string): Promise<void> {
  const path = `mediaItems/${id}`;
  try {
    await deleteDoc(doc(db, 'mediaItems', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
