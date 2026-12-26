export interface CoverCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MusicCardAsset {
  id: string;
  title: string;
  artist: string;
  timestamp: string;
  imageUrl: string;
  /** Optional path to an audio file (for example '/assets/music/heartless.mp3'). Leave null when no audio file is attached yet. */
  audioUrl: string | null;
  fileName: string;
  aspect: 'portrait' | 'landscape';
  /** Optional normalized source rectangle (0–1) to frame just the album artwork inside the vinyl center label. */
  coverCrop?: CoverCropRect;
}

/**
 * Editable list of the 4 floating vinyl music discs shown in Music mode.
 * Update title, artist, imageUrl (cover art), or audioUrl here to change a disc.
 * Drop audio files into /public/assets/music/ and set audioUrl to '/assets/music/<file>.mp3'.
 */
export const MUSIC_CARDS: MusicCardAsset[] = [
  {
    id: 'card_heartless',
    title: 'Heartless',
    artist: 'The Weeknd',
    timestamp: '1:57 / −1:22',
    imageUrl: '/assets/music/heartless.png',
    audioUrl: null,
    fileName: 'heartless.png',
    aspect: 'portrait',
    coverCrop: { x: 0.145, y: 0.155, w: 0.71, h: 0.405 },
  },
  {
    id: 'card_salvatore',
    title: 'Salvatore',
    artist: 'Lana Del Rey',
    timestamp: '2:21 / −2:20',
    imageUrl: '/assets/music/salvatore.png',
    audioUrl: null,
    fileName: 'salvatore.png',
    aspect: 'landscape',
    coverCrop: { x: 0.10, y: 0.135, w: 0.43, h: 0.72 },
  },
  {
    id: 'card_diet_mountain_dew',
    title: 'Diet Mountain Dew',
    artist: 'Lana Del Rey',
    timestamp: '2:01 / −1:38',
    imageUrl: '/assets/music/diet-mountain-dew.png',
    audioUrl: null,
    fileName: 'diet-mountain-dew.png',
    aspect: 'portrait',
    coverCrop: { x: 0.115, y: 0.10, w: 0.77, h: 0.43 },
  },
  {
    id: 'card_52_bars',
    title: '52 Bars',
    artist: 'Karan Aujla, Ikky',
    timestamp: '1:07 / −2:27',
    imageUrl: '/assets/music/52-bars.png',
    audioUrl: null,
    fileName: '52-bars.png',
    aspect: 'portrait',
    coverCrop: { x: 0.155, y: 0.055, w: 0.69, h: 0.40 },
  },
];
