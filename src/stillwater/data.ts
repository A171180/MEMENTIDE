export interface MomentData {
  name: string;
  where: string;
  text: string;
  amb: 'birds' | 'rain' | 'purr' | 'stream' | 'cicadas' | 'leaves' | 'wind';
  fx: number;
}

export const MOMENTS: MomentData[] = [
  {
    name: 'First tea',
    where: 'Uji, 6:10 am',
    text: 'Too hot to drink yet. Nothing to do but hold the cup and wait.',
    amb: 'birds',
    fx: 0,
  },
  {
    name: 'Rain, indoors',
    where: 'Porto, a Tuesday',
    text: 'Every plan for the day, quietly cancelled. The basil is pleased.',
    amb: 'rain',
    fx: 1,
  },
  {
    name: 'The good chair',
    where: 'Ghent, 4:30 pm',
    text: 'It was your chair once. You sit on the floor now and that is fine.',
    amb: 'purr',
    fx: 2,
  },
  {
    name: 'One red leaf',
    where: 'Yakushima, October',
    text: 'It had the whole forest to land in and it picked here.',
    amb: 'stream',
    fx: 3,
  },
  {
    name: 'Nobody’s bicycle',
    where: 'Lucca, after lunch',
    text: 'It has been leaning there since spring. Someone still pumps the tyres.',
    amb: 'cicadas',
    fx: 2,
  },
  {
    name: 'After breakfast',
    where: 'Aarhus, Sunday',
    text: 'The crumbs can stay a bit longer. So can you.',
    amb: 'birds',
    fx: 2,
  },
  {
    name: 'Hardly any wind',
    where: 'Arashiyama, 7:00 am',
    text: 'A thousand stems, all leaning the same small amount.',
    amb: 'leaves',
    fx: 4,
  },
  {
    name: 'Valley, not up yet',
    where: 'Asturias, 5:50 am',
    text: 'One roof showing. Somewhere under there, a kettle.',
    amb: 'wind',
    fx: 5,
  },
  {
    name: 'Lamp left on',
    where: 'Bergen, December',
    text: 'They knew you would be late, and that it would be snowing.',
    amb: 'wind',
    fx: 6,
  },
];

export const R = 6.4;
export const S = R + 0.4;
export const TOP_Y = 33;
export const PER = 17;
export const PITCH = 1.22;
export const TILT = 0.5;
export const PW = 1.95;
export const PH = (PW * 9) / 16;
export const JW = 8;
export const JX = -8.5;
export const W0 = 2688;
export const H0 = 1520;
export const TOTAL_ART = 15;

export const TIMES: [number, [number, number, number]][] = [
  [0, [1.06, 0.97, 0.82]],
  [0.35, [1.08, 1.08, 1.02]],
  [0.66, [1.06, 0.62, 0.42]],
  [0.85, [0.2, 0.28, 0.46]],
  [1, [0.15, 0.22, 0.4]],
];

export const HF =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261219_';

export const ART = {
  photos: [
    '101505_6cb334de-26bc-4a06-877a-845107e9c8ad', // First tea
    '101507_06fb2c4e-294f-4a69-a25e-9b0af120d5b1', // Rain, indoors
    '101511_1b162e71-f52f-471e-8a7f-e3006aa5d84e', // The good chair
    '101514_4ffdc59f-9ea4-4e20-83bd-82dcf4fdd752', // One red leaf
    '101512_f6698a04-2e83-4aa2-a214-d3070742f147', // Nobody's bicycle
    '101509_268e33fe-6fd7-47dc-9d88-0c4b7030d6c2', // After breakfast
    '101510_5acfc648-9afc-4df3-966d-c0837bf2315e', // Hardly any wind
    '101510_07997933-bced-4a2a-beb2-17795d6e18ab', // Valley, not up yet
    '101508_8e792d86-76e9-44bb-830d-73c1f3323f90', // Lamp left on
  ],
  sheets: [
    '101512_257261db-e0bc-4e3b-b51e-f0e842363591',
    '101513_f68935c6-1f22-471d-95d9-7551bc346429',
  ],
  bed: '101506_fe6c0bc3-e1fb-4538-aa73-0ec3c6f2b306',
  koi: '101506_95c73a3a-edb5-4764-ba84-d1e949bf939e',
  lily: '101515_42aecec3-b374-4018-ab00-751a70e10381',
  jetty: '101514_6bdb3293-0153-475e-8e65-2e4eb76734b3',
};

export const LILY_CLUSTERS: [number, number, number, number][] = [
  [2.2, -5.1, 1.5, 0],
  [3.3, -4.7, 1.0, 1],
  [2.75, -5.0, 0.85, 3],
  [4.9, -2.1, 1.25, 2],
  [5.5, -1.0, 0.9, 1],
  [4.9, 2.1, 1.5, 0],
  [5.3, 3.1, 1.05, 2],
  [5.1, 2.5, 0.85, 4],
  [1.9, 5.2, 1.45, 2],
  [2.9, 4.9, 1.0, 0],
  [2.4, 5.05, 0.8, 3],
  [-4.2, 3.6, 1.35, 0],
  [-3.5, 4.5, 0.95, 1],
  [-4.9, 2.7, 0.7, 5],
  [-0.6, -5.5, 1.1, 2],
  [-5.2, -2.2, 0.95, 1],
];

export const LAND_POSITIONS: [number, number][] = [
  [1.7, -0.1],
  [-1.9, -4.3],
  [0.95, -3.5],
  [3.5, -2.75],
  [4.2, 0.35],
  [3.4, 3.25],
  [0.75, 3.0],
  [-1.9, 3.75],
  [-4.1, -3.1],
];

export const PORT_POSITIONS: [number, number][] = [
  [0.9, 0.4],
  [-1.7, -4.7],
  [0.9, -4.2],
  [2.3, -2.3],
  [-0.9, -2.5],
  [2.2, 2.4],
  [-0.9, 2.5],
  [1.2, 4.5],
  [-1.7, 4.5],
];

export const artUrl = (id: string) => `${HF}${id}_min.webp`;
export const artPng = (id: string) => `${HF}${id}.png`;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, k: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-k * dt));
export const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const formatClock = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const timeLabel = (v: number) =>
  v < 0.25 ? 'Morning' : v < 0.52 ? 'Midday' : v < 0.78 ? 'Dusk' : 'Night';
