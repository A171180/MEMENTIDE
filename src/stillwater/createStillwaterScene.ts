import * as THREE from 'three';
import {
  ART,
  H0,
  JW,
  JX,
  LAND_POSITIONS,
  LILY_CLUSTERS,
  MOMENTS,
  PER,
  PH,
  PITCH,
  PORT_POSITIONS,
  PW,
  R,
  S,
  TILT,
  TIMES,
  TOP_Y,
  TOTAL_ART,
  W0,
  artPng,
  artUrl,
  clamp,
  damp,
  ease,
  formatClock,
  lerp,
  rand,
  timeLabel,
} from './data';
import { Sound } from './sound';
import { buildMediaCardCanvas } from './mediaBlobStore';
import type { MediaType, MediaVisibility } from '../firebase/mediaService';

export type PondMode = 'photos' | 'music';

export interface CustomFloatingItem {
  id: string;
  type: MediaType;
  title: string;
  artist?: string;
  fileName: string;
  sizeBytes: number;
  visibility: MediaVisibility;
  objectUrl?: string;
  coverUrl?: string;
  coverCrop?: { x: number; y: number; w: number; h: number };
}

const NOISE = /* glsl */ `
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*ns(p); p=p*2.03+7.1; a*=.5; } return s; }`;

const CAUSTIC = /* glsl */ `
  float caustic(vec2 uv,float t){ vec2 p=mod(uv*6.28318,6.28318)-250.; vec2 i=p; float c=1.;
    for(int n=0;n<4;n++){ float k=t*(1.-3.5/float(n+1)); i=p+vec2(cos(k-i.x)+sin(k+i.y),sin(k-i.y)+cos(k+i.x)); c+=1./length(vec2(p.x/(sin(i.x+k)/.005),p.y/(cos(i.y+k)/.005))); }
    c=1.17-pow(c/4.,1.4); return pow(abs(c),8.); }`;

export interface StillwaterCallbacks {
  onLoadProgress: (text: string) => void;
  onTip: (text: string) => void;
  onStill: (text: string) => void;
  onBest: (text: string) => void;
  onMoment: (moment: {
    name: string;
    where: string;
    text: string;
    customId?: string;
  }) => void;
  onMomentClose?: () => void;
  onFocusKeepButton: (focusVisible: boolean) => void;
  onTimeChange: (value: number, label: string) => void;
  onSlotsChange: (kept: Set<number>, urls: string[]) => void;
}

export interface WallCardSnapshot {
  sx: number;
  sy: number;
  w: number;
  h: number;
  rot: number;
  cell: number;
  y: number;
  angle: number;
  ring: number;
  seed: number;
  shade: number;
}

export interface StillwaterController {
  catchIt: (i: number) => void;
  focusCustomItem: (id: string) => void;
  keepIt: () => void;
  putBack: () => void;
  setDay: (v: number) => void;
  setMode: (mode: PondMode) => void;
  setCustomItems: (items: CustomFloatingItem[]) => void;
  setPlayingCustomId: (id: string | null) => void;
  setWallReveal: (open: boolean, durationMs?: number) => void;
  getWallAtlasCanvas: () => HTMLCanvasElement | null;
  getWallCardSnapshots: () => WallCardSnapshot[];
  toggleRain: () => boolean;
  toggleSound: () => boolean;
  dispose: () => void;
}

interface PrintEntry {
  i: number;
  customId?: string;
  customType?: MediaType;
  customKey?: string;
  customTex?: THREE.CanvasTexture;
  isVinyl?: boolean;
  spinAngle?: number;
  m: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  sh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  u: THREE.ShaderMaterial['uniforms'];
  x: number;
  z: number;
  hx: number;
  hz: number;
  vx: number;
  vz: number;
  ox: number;
  oz: number;
  tx: number;
  tz: number;
  rz: number;
  vr: number;
  state: 'float' | 'up' | 'keep' | 'basket' | 'return';
  t: number;
  from: { pos: THREE.Vector3; q: THREE.Quaternion; s: number } | null;
  fromBasket: boolean;
  splash: boolean;
  placed: boolean;
  hov: number;
  touch: number;
}

interface FallingPrint {
  grp: THREE.Group;
  edge: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  ph: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  t: number;
  dur: number;
  from: THREE.Vector3;
  q0: THREE.Quaternion;
  s0: number;
  to: THREE.Vector3;
  id: number;
  seed: number;
  landed: number;
}

interface KoiEntry {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  sh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  len: number;
  x: number;
  z: number;
  a: number;
  v: number;
  ph: number;
  turn: number;
  seed: number;
  side: number;
}

interface LilyEntry {
  m: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  sh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  hx: number;
  hz: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  s: number;
  rz: number;
  kind: number;
}

type RibbonMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> & {
  userData: {
    draw: (f: (t: number) => THREE.Vector3, w: (t: number) => number) => void;
  };
};

declare global {
  interface Window {
    __still?: {
      prints: PrintEntry[];
      koi: KoiEntry[];
      catchIt: (i: number) => void;
      keepIt: () => void;
      putBack: () => void;
      knockOff: (id: number) => void;
      food: THREE.Mesh[];
      setDay: (v: number) => void;
      project: (i: number) => [number, number];
      info: () => {
        pondness: number;
        still: number;
        dpr: number;
        ms: number;
        kept: number[];
        falling: number;
        food: number;
        calls: number;
      };
    };
  }
}

export function createStillwaterScene(
  canvas: HTMLCanvasElement,
  cb: StillwaterCallbacks,
): StillwaterController {
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;
  const sound = new Sound();
  const kept = new Set<number>();
  const told = new Set<string>();
  const slotUrls = ART.photos.map(artUrl);

  let disposed = false;
  let dayT = 0.12;
  let dayShown = 0.12;
  let raining = false;
  let restH = 12;
  let portrait = false;
  let still = 0;
  let best = 0;
  let pondness = 0;
  let focus: PrintEntry | null = null;
  let hover: PrintEntry | null = null;
  let drag: PrintEntry | null = null;
  let wallId = -1;
  let returnFocus: Element | null = null;
  let byKey = false;
  let ambTimer: ReturnType<typeof setTimeout> | null = null;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  let dpr = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor('#071C18', 1);

  const scene = new THREE.Scene();
  const under = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 90);

  const G = {
    uTime: { value: 0 },
    uLight: { value: new THREE.Color() },
    uNight: { value: 0 },
    uDusk: { value: 0 },
    uDim: { value: 1 },
    uClear: { value: 0 },
    uRain: { value: 0 },
  };

  function applyDay(t: number) {
    let i = 0;
    while (i < TIMES.length - 2 && t > TIMES[i + 1][0]) i++;
    const [a, ca] = TIMES[i];
    const [b, cb] = TIMES[i + 1];
    const k = clamp((t - a) / (b - a));
    G.uLight.value.setRGB(
      lerp(ca[0], cb[0], k),
      lerp(ca[1], cb[1], k),
      lerp(ca[2], cb[2], k),
    );
    G.uNight.value = clamp((t - 0.66) / 0.2);
    G.uDusk.value = clamp(1 - Math.abs(t - 0.66) / 0.24);
  }
  applyDay(dayShown);

  const tip = (s: string) => cb.onTip(s);
  const tipOnce = (k: string, s: string) => {
    if (!told.has(k)) {
      told.add(k);
      tip(s);
    }
  };

  const setDay = (v: number) => {
    dayT = v;
    cb.onTimeChange(v, timeLabel(v));
  };

  // Placeholders swapped/disposed cleanly if unmounted early
  const texturesToDispose: THREE.Texture[] = [];
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];
  const targetsToDispose: THREE.WebGLRenderTarget[] = [];

  let activePrints: PrintEntry[] = [];
  let activeMode: PondMode = 'photos';
  let playingCustomId: string | null = null;
  let pendingCustomItems: CustomFloatingItem[] = [];
  let activeCatchIt: (i: number) => void = () => {};
  let activeFocusCustom: (id: string) => void = () => {};
  let activeKeepIt: () => void = () => {};
  let activePutBack: () => void = () => {};
  let activeSetMode: (mode: PondMode) => void = () => {};
  let activeSetCustomItems: (items: CustomFloatingItem[]) => void = () => {};
  let activeSetWallReveal: (open: boolean, durationMs?: number) => void =
    () => {};
  let activeGetWallAtlasCanvas: () => HTMLCanvasElement | null = () => null;
  let activeGetWallCardSnapshots: () => WallCardSnapshot[] = () => [];
  const activeSetPlayingCustomId = (id: string | null) => {
    playingCustomId = id;
  };
  const cleanupFns: (() => void)[] = [];

  const board = (
    w: number,
    h: number,
  ): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    return [c, x];
  };

  const cut = (
    x: CanvasRenderingContext2D,
    im: HTMLImageElement | null,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ) => {
    if (!im) return;
    const k = im.naturalWidth / W0;
    x.drawImage(im, sx * k, sy * k, sw * k, sh * k, dx, dy, dw, dh);
  };

  const toTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    texturesToDispose.push(t);
    return t;
  };

  const piece = (
    im: HTMLImageElement | null,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    w: number,
  ) => {
    const [c, x] = board(w, Math.round((w * sh) / sw));
    cut(x, im, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return toTex(c);
  };

  let done = 0;
  const load = (id: string) =>
    new Promise<HTMLImageElement | null>((res) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      let backup = false;
      const end = (v: HTMLImageElement | null) => {
        done++;
        if (!disposed) {
          cb.onLoadProgress(
            `Filling the pond, ${Math.round((done / TOTAL_ART) * 100)}%`,
          );
        }
        res(v);
      };
      im.onload = () => end(im);
      im.onerror = () => {
        if (!backup) {
          backup = true;
          im.src = artPng(id);
        } else {
          console.error(`Missing artwork: ${artPng(id)}`);
          end(null);
        }
      };
      im.src = artUrl(id);
    });

  void (async () => {
    const [photoI, sheetI, bedI, koiI, lilyI, jettyI] = await Promise.all([
      Promise.all(ART.photos.map(load)),
      Promise.all(ART.sheets.map(load)),
      load(ART.bed),
      load(ART.koi),
      load(ART.lily),
      load(ART.jetty),
    ]);

    if (disposed) return;

    photoI.forEach((im, i) => {
      if (im?.currentSrc) slotUrls[i] = im.currentSrc;
    });
    cb.onSlotsChange(new Set(kept), [...slotUrls]);

    const heroT = photoI.map((im) => piece(im, 0, 0, W0, H0, 1680));
    const bedT = piece(bedI, 584, 0, 1520, 1520, 1400);
    const jettyT = piece(jettyI, 0, 0, W0, H0, 1800);
    const koiT = Array.from({ length: 6 }, (_, i) =>
      piece(koiI, (i % 3) * 896, i < 3 ? 247 : 828, 896, 510, 560),
    );
    const lilyT = Array.from({ length: 6 }, (_, i) =>
      piece(lilyI, (i % 3) * 896, i < 3 ? 0 : 760, 896, 760, 480),
    );
    const [wallC, wallX] = board(4080, 1920);
    for (let i = 0; i < 27; i++) {
      const dx = (i % 6) * 680;
      const dy = Math.floor(i / 6) * 384;
      const j = i % 9;
      if (i < 18) {
        cut(
          wallX,
          sheetI[i < 9 ? 0 : 1],
          (j % 3) * 896 + 12,
          Math.floor(j / 3) * 507 + 8,
          872,
          490,
          dx,
          dy,
          680,
          384,
        );
      } else {
        cut(wallX, photoI[i - 18], 0, 0, W0, H0, dx, dy, 680, 384);
      }
    }
    const wallT = toTex(wallC);

    /* ---------- the well: prints shingled around a widening spiral ---------- */
    const N = Math.floor((TOP_Y + 4) / PITCH) * PER;
    const wallR = (y: number) => R + 0.12 + y * 0.1;

    const wallMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        ...G,
        uMap: { value: wallT },
        uHit: { value: new THREE.Vector3(0, -99, 0) },
        uLift: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aCell; varying vec2 vUv; varying float vCell,vY,vNear; varying vec3 vW;
        uniform vec3 uHit; uniform float uLift,uTime;
        void main(){ vUv=uv; vCell=aCell;
          vec3 o=(instanceMatrix*vec4(0,0,0,1)).xyz; vec3 n=normalize((instanceMatrix*vec4(0,0,1,0)).xyz);
          vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
          vNear=exp(-dot(o-uHit,o-uHit)*.22)*uLift;
          p+=n*(vNear*.75+sin(uTime*.6+o.x*3.+o.y*2.)*.02*uv.y); vW=p; vY=o.y;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vCell,vY,vNear; varying vec3 vW;
        uniform sampler2D uMap; uniform vec3 uLight; uniform float uTime,uNight,uDim; ${NOISE}${CAUSTIC}
        void main(){
          vec2 b=vec2(.028,.05), q=(vUv-b)/(1.-2.*b); bool in_=q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.;
          float c=floor(vCell+.5); vec2 cell=vec2(mod(c,6.),floor(c/6.));
          vec2 uv=vec2((cell.x+clamp(q.x,.004,.996))/6., 1.-(cell.y+1.-clamp(q.y,.004,.996))/5.);
          vec3 ph=texture2D(uMap,uv).rgb;
          vec3 col=in_?ph:vec3(.78,.76,.64)*(.92+.1*ns(vUv*60.));
          float depth=smoothstep(0.,22.,vY);
          float shade=mix(.34,1.,depth)*mix(.5,1.,smoothstep(0.,.55,vUv.y));
          col*=uLight*shade*(1.+vNear*.7);
          float ang=atan(vW.z,vW.x); float ca=caustic(vec2(ang*.9,vY*.22),uTime*.35);
          col+=ca*exp(-vY*.32)*vec3(.35,.7,.5)*uLight*.8;
          col=mix(col,col*vec3(.55,.8,.7),(1.-depth)*.45);
          col+=uNight*vec3(1.,.5,.16)*ph*.55*exp(-vY*.25)*smoothstep(.1,-1.,cos(ang));
          gl_FragColor=vec4(col*uDim,1.);
          #include <colorspace_fragment>
        }`,
    });
    materialsToDispose.push(wallMat);

    const wallGeo = new THREE.PlaneGeometry(1, 9 / 16, 1, 1);
    geometriesToDispose.push(wallGeo);

    const wall = new THREE.InstancedMesh(wallGeo, wallMat, N);
    const cells = new Float32Array(N);
    const m4 = new THREE.Matrix4();
    const UP = new THREE.Vector3(0, 1, 0);

    interface WallTileRest {
      pos: THREE.Vector3;
      quat: THREE.Quaternion;
      scale: THREE.Vector3;
      radX: number;
      radZ: number;
      angle: number;
      y: number;
      ring: number;
      seed: number;
      knocked: boolean;
    }
    const wallTiles: WallTileRest[] = [];
    const tmpPos = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpScale = new THREE.Vector3();
    const tmpTwistQ = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();

    for (let i = 0; i < N; i++) {
      const th = (i * Math.PI * 2) / PER + (i % 3) * 0.012;
      const y = 0.34 + (i * PITCH) / PER;
      const r = wallR(y);
      const e = new THREE.Vector3(Math.cos(th), 0, Math.sin(th));
      const tilt = TILT + rand(-0.07, 0.07);
      const w = ((2 * Math.PI * r) / PER) * rand(1, 1.1);
      const n = e
        .clone()
        .multiplyScalar(-Math.cos(tilt))
        .addScaledVector(UP, Math.sin(tilt));
      const u = UP.clone()
        .multiplyScalar(Math.cos(tilt))
        .addScaledVector(e, Math.sin(tilt))
        .applyAxisAngle(n, rand(-0.05, 0.05));
      const x = new THREE.Vector3().crossVectors(u, n);
      const radX = Math.cos(th);
      const radZ = Math.sin(th);
      m4.makeBasis(x, u, n)
        .scale(new THREE.Vector3(w, w, w))
        .setPosition(
          e
            .multiplyScalar(r)
            .setY(y)
            .addScaledVector(n, (i % 2) * 0.05),
        );
      wall.setMatrixAt(i, m4);
      m4.decompose(tmpPos, tmpQuat, tmpScale);
      wallTiles.push({
        pos: tmpPos.clone(),
        quat: tmpQuat.clone(),
        scale: tmpScale.clone(),
        radX,
        radZ,
        angle: th,
        y,
        ring: Math.floor(i / PER),
        seed: rand(0, 1),
        knocked: false,
      });

      let c = 0;
      let tries = 0;
      do {
        c = Math.floor(Math.random() * 27);
      } while (
        tries++ < 60 &&
        [1, 2, 3, PER - 2, PER - 1, PER, PER + 1, PER + 2, PER * 2].some(
          (d) => i >= d && cells[i - d] === c,
        )
      );
      cells[i] = c;
    }
    wallGeo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    wall.frustumCulled = false;
    wall.computeBoundingSphere();
    scene.add(wall);

    // Wall reveal state drives the peeling/fanning 3D well wall during Login & overlay transitions
    let wallReveal = 0;
    let wallRevealFrom = 0;
    let wallRevealTo = 0;
    let wallRevealElapsed = 0;
    let wallRevealDur = 1.05;
    let wallRevealDirty = false;
    const maxRing = Math.max(1, Math.floor((N - 1) / PER));

    function applyWallReveal(progress: number) {
      const p = clamp(progress);
      for (let i = 0; i < N; i++) {
        const tile = wallTiles[i];
        if (tile.knocked) {
          m4.makeScale(0, 0, 0);
          wall.setMatrixAt(i, m4);
          continue;
        }
        if (p <= 0.0005) {
          m4.compose(tile.pos, tile.quat, tile.scale);
          wall.setMatrixAt(i, m4);
          continue;
        }
        const ringNorm = tile.ring / maxRing;
        // Stagger inner-left tiles earlier so the well peels open in a spiral wave
        const delay = clamp((1 - ringNorm) * 0.22 + tile.seed * 0.16, 0, 0.42);
        const local = ease(clamp((p - delay) / (1 - delay)));

        // Outer rings stay fanned delicately at the viewport edges behind the modal (video 00:04)
        const outPush = local * (3.6 + ringNorm * 5.2 + tile.seed * 2.1);
        const swirlAng = local * (0.28 + tile.seed * 0.34);
        const cosS = Math.cos(swirlAng);
        const sinS = Math.sin(swirlAng);
        const baseX = tile.pos.x + tile.radX * outPush;
        const baseZ = tile.pos.z + tile.radZ * outPush;
        tmpPos.set(
          baseX * cosS - baseZ * sinS + local * (1.2 + tile.seed * 2.4),
          tile.pos.y + local * (0.4 + ringNorm * 1.4),
          baseX * sinS + baseZ * cosS,
        );

        tmpEuler.set(
          local * (0.35 + tile.seed * 0.55) * (tile.seed > 0.5 ? 1 : -1),
          local * (0.45 + tile.seed * 0.65),
          local * (0.28 + tile.seed * 0.42) * (tile.seed > 0.5 ? -1 : 1),
        );
        tmpTwistQ.setFromEuler(tmpEuler);
        tmpQuat.copy(tile.quat).multiply(tmpTwistQ);

        const sFactor = 1 + local * (0.14 + ringNorm * 0.22);
        tmpScale.copy(tile.scale).multiplyScalar(sFactor);
        m4.compose(tmpPos, tmpQuat, tmpScale);
        wall.setMatrixAt(i, m4);
      }
      wall.instanceMatrix.needsUpdate = true;
    }

    activeSetWallReveal = (open: boolean, durationMs = 1100) => {
      const target = open ? 1 : 0;
      if (REDUCED) {
        wallReveal = target;
        wallRevealFrom = target;
        wallRevealTo = target;
        wallRevealDirty = false;
        applyWallReveal(target);
        return;
      }
      wallRevealFrom = wallReveal;
      wallRevealTo = target;
      wallRevealElapsed = 0;
      wallRevealDur = Math.max(0.25, durationMs / 1000);
      wallRevealDirty = Math.abs(wallRevealTo - wallRevealFrom) > 0.001;
    };

    activeGetWallAtlasCanvas = () => wallC;

    const projCenter = new THREE.Vector3();
    const projRight = new THREE.Vector3();
    const projUp = new THREE.Vector3();
    activeGetWallCardSnapshots = (): WallCardSnapshot[] => {
      camera.updateMatrixWorld();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const out: WallCardSnapshot[] = [];
      for (let i = 0; i < N; i++) {
        const tile = wallTiles[i];
        if (tile.knocked) continue;

        projCenter.copy(tile.pos).project(camera);
        if (projCenter.z < -1 || projCenter.z > 1) continue;
        const sx = (projCenter.x * 0.5 + 0.5) * vw;
        const sy = (-projCenter.y * 0.5 + 0.5) * vh;
        if (sx < -220 || sx > vw + 220 || sy < -220 || sy > vh + 220) continue;

        m4.compose(tile.pos, tile.quat, tile.scale);
        projRight.set(0.5, 0, 0).applyMatrix4(m4).project(camera);
        projUp.set(0, (9 / 16) * 0.5, 0).applyMatrix4(m4).project(camera);

        const rx = (projRight.x * 0.5 + 0.5) * vw - sx;
        const ry = (-projRight.y * 0.5 + 0.5) * vh - sy;
        const ux = (projUp.x * 0.5 + 0.5) * vw - sx;
        const uy = (-projUp.y * 0.5 + 0.5) * vh - sy;

        const w = Math.hypot(rx, ry) * 2;
        const h = Math.hypot(ux, uy) * 2;
        if (w < 26 || h < 18) continue;

        const rot = Math.atan2(ry, rx);
        const depth = clamp(tile.y / 22, 0, 1);
        out.push({
          sx,
          sy,
          w,
          h,
          rot,
          cell: Math.floor(cells[i] + 0.5),
          y: tile.y,
          angle: tile.angle,
          ring: tile.ring / maxRing,
          seed: tile.seed,
          shade: lerp(0.46, 1, depth),
        });
      }
      return out;
    };

    {
      const backGeo = new THREE.CylinderGeometry(
        wallR(40) + 1.4,
        R + 0.5,
        41,
        64,
        1,
        true,
      );
      const backMat = new THREE.MeshBasicMaterial({
        color: '#03100d',
        side: THREE.BackSide,
      });
      geometriesToDispose.push(backGeo);
      materialsToDispose.push(backMat);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.y = 20;
      scene.add(back);
    }

    /* ---------- water: a real height field you can disturb ---------- */
    const SIM = 256;
    const rtOpt: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };
    let simA = new THREE.WebGLRenderTarget(SIM, SIM, rtOpt);
    let simB = simA.clone();
    targetsToDispose.push(simA, simB);

    const DROPS = 12;
    const dropQ: [number, number, number, number][] = [];
    const dropU = Array.from({ length: DROPS }, () => new THREE.Vector4());
    const simMat = new THREE.ShaderMaterial({
      uniforms: {
        uPrev: { value: null },
        uD: { value: dropU },
        uPx: { value: 1 / SIM },
      },
      vertexShader:
        'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D uPrev; uniform vec4 uD[${DROPS}]; uniform float uPx;
        void main(){ vec4 s=texture2D(uPrev,vUv);
          float a=(texture2D(uPrev,vUv+vec2(uPx,0)).r+texture2D(uPrev,vUv-vec2(uPx,0)).r+texture2D(uPrev,vUv+vec2(0,uPx)).r+texture2D(uPrev,vUv-vec2(0,uPx)).r)*.25;
          s.g+=(a-s.r)*1.6; s.g*=.986; s.r+=s.g; s.r*=.997;
          for(int i=0;i<${DROPS};i++){ float d=length(vUv-uD[i].xy)/max(uD[i].z,.0001); s.r+=uD[i].w*exp(-d*d*2.5)*step(.0001,uD[i].z); }
          s.r*=smoothstep(.5,.47,length(vUv-.5)); gl_FragColor=vec4(clamp(s.rg,-2.,2.),0.,1.); }`,
    });
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    geometriesToDispose.push(quadGeo);
    materialsToDispose.push(simMat);
    const quadScene = new THREE.Scene();
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    quadScene.add(new THREE.Mesh(quadGeo, simMat));

    const toUv = (x: number, z: number): [number, number] => [
      (x / S) * 0.5 + 0.5,
      (-z / S) * 0.5 + 0.5,
    ];
    function ripple(x: number, z: number, size = 0.35, power = 0.25) {
      if (Math.hypot(x, z) < R && dropQ.length < 60) {
        const [u, v] = toUv(x, z);
        dropQ.push([u, v, size / (2 * S), power]);
      }
    }
    function stepSim() {
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < DROPS; i++) {
          const d = k === 0 ? dropQ.shift() : undefined;
          if (d) dropU[i].set(d[0], d[1], d[2], d[3]);
          else dropU[i].set(0, 0, 0, 0);
        }
        simMat.uniforms.uPrev.value = simA.texture;
        renderer.setRenderTarget(simB);
        renderer.render(quadScene, quadCam);
        [simA, simB] = [simB, simA];
      }
      renderer.setRenderTarget(null);
    }

    /* what lies under the surface is drawn to its own picture, then bent by the water */
    const UW = window.innerWidth < 900 ? 1024 : 2048;
    const underRT = new THREE.WebGLRenderTarget(UW, UW, {
      type: THREE.HalfFloatType,
    });
    targetsToDispose.push(underRT);
    const underCam = new THREE.OrthographicCamera(-S, S, S, -S, 0.1, 30);
    underCam.position.set(0, 10, 0);
    underCam.up.set(0, 0, -1);
    underCam.lookAt(0, 0, 0);

    const flat = <T extends THREE.Object3D>(m: T, y: number, rz = 0): T => {
      m.rotation.set(-Math.PI / 2, 0, rz);
      m.position.y = y;
      return m;
    };

    const bedGeo = new THREE.PlaneGeometry(2 * S, 2 * S);
    const bedMat = new THREE.MeshBasicMaterial({ map: bedT, color: '#c9d8c6' });
    geometriesToDispose.push(bedGeo);
    materialsToDispose.push(bedMat);
    under.add(flat(new THREE.Mesh(bedGeo, bedMat), -3));

    const spriteMat = (map: THREE.Texture, shadow = false) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          ...G,
          uMap: { value: map },
          uSwim: { value: 0 },
          uAmp: { value: 0 },
          uShadow: { value: shadow ? 1 : 0 },
          uWarm: { value: 0 },
          uLit: { value: 0 },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vW; uniform float uSwim,uAmp;
          void main(){ vUv=uv; vec3 p=position; float t=1.-uv.x; p.y+=sin(uv.x*5.2+uSwim)*uAmp*(.12+t*t); vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
        fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vW; uniform sampler2D uMap; uniform vec3 uLight; uniform float uShadow,uNight,uDim,uWarm,uLit;
          void main(){ vec4 c=texture2D(uMap,vUv); if(uShadow>.5){ gl_FragColor=vec4(0.,.02,.015,c.a*.42); return; }
            vec3 l=mix(vec3(1.),uLight*uDim,uLit); float lamp=uWarm*uNight*exp(-pow(length(vW.xz-vec2(-3.6,.95)),2.)*.16);
            gl_FragColor=vec4(c.rgb*(l+lamp*vec3(1.5,.8,.3)),c.a);
            #include <colorspace_fragment>
          }`,
      });
      materialsToDispose.push(mat);
      return mat;
    };

    /* ---------- koi ---------- */
    const koiGeo = new THREE.PlaneGeometry(1, 510 / 896, 26, 1);
    geometriesToDispose.push(koiGeo);
    const koi: KoiEntry[] = Array.from({ length: 11 }, (_, i) => {
      const len = rand(1.25, 1.9);
      const mesh = flat(
        new THREE.Mesh(koiGeo, spriteMat(koiT[i % 6])),
        -1 + i * 0.04,
      );
      const sh = flat(
        new THREE.Mesh(koiGeo, spriteMat(koiT[i % 6], true)),
        -2,
      );
      mesh.scale.setScalar(len);
      sh.scale.setScalar(len);
      mesh.renderOrder = 3;
      sh.renderOrder = 1;
      under.add(sh, mesh);
      const a = rand(0, 6.28);
      const r = rand(1, 5);
      return {
        mesh,
        sh,
        len,
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        a: rand(0, 6.28),
        v: 0.5,
        ph: rand(0, 9),
        turn: 0,
        seed: rand(0, 99),
        side: i % 2 ? 1 : -1,
      };
    });

    const food: THREE.Mesh[] = [];
    const foodGeo = new THREE.CircleGeometry(0.055, 10);
    const foodMat = new THREE.MeshBasicMaterial({ color: '#b98a4a' });
    geometriesToDispose.push(foodGeo);
    materialsToDispose.push(foodMat);

    function feed(x: number, z: number) {
      for (let i = 0; i < 6 && food.length < 48; i++) {
        const a = rand(0, 6.28);
        const r = rand(0, 0.5);
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (Math.hypot(px, pz) > R - 0.3) continue;
        const m = flat(new THREE.Mesh(foodGeo, foodMat), 0.03);
        m.position.x = px;
        m.position.z = pz;
        scene.add(m);
        food.push(m);
      }
      ripple(x, z, 0.3, 0.22);
      sound.plop(1.5);
    }

    function swim(dt: number, t: number) {
      for (const f of koi) {
        let wx = Math.cos(f.a);
        let wz = -Math.sin(f.a);
        let tv = 0.45 + 0.2 * Math.sin(t * 0.3 + f.seed);
        const wob =
          Math.sin(t * 0.37 + f.seed) + Math.sin(t * 0.83 + f.seed * 2.1) * 0.6;
        wx += -wz * wob * 0.35;
        wz += wx * wob * 0.35;
        const r = Math.hypot(f.x, f.z);
        if (r > 4.5) {
          const k = (r - 4.5) * 1.6;
          wx -= (f.x / r) * k;
          wz -= (f.z / r) * k;
        }
        let bestFood: THREE.Mesh | null = null;
        let bd = 99;
        for (const p of food) {
          const d = Math.hypot(p.position.x - f.x, p.position.z - f.z);
          if (d < bd) {
            bd = d;
            bestFood = p;
          }
        }
        if (bestFood) {
          wx += ((bestFood.position.x - f.x) / bd) * 3.2;
          wz += ((bestFood.position.z - f.z) / bd) * 3.2;
          tv = bd > 0.8 ? 1.9 : 1;
          const hx = f.x + Math.cos(f.a) * f.len * 0.45;
          const hz = f.z - Math.sin(f.a) * f.len * 0.45;
          if (
            Math.hypot(bestFood.position.x - hx, bestFood.position.z - hz) < 0.26
          ) {
            scene.remove(bestFood);
            food.splice(food.indexOf(bestFood), 1);
            ripple(hx, hz, 0.22, 0.16);
            sound.plop(2.2);
          }
        } else if (ptr.on && pondness > 0.9 && !focus) {
          const dx = ptr.x - f.x;
          const dz = ptr.z - f.z;
          const d = Math.hypot(dx, dz) || 1;
          if (still < 0.4 && ptr.speed > 5 && d < 1.9) {
            wx -= (dx / d) * 4;
            wz -= (dz / d) * 4;
            tv = 2.6;
          } else if (still > 2.5) {
            const k = clamp((still - 2.5) / 3);
            wx +=
              ((dx / d) * (d > 1.1 ? 2 : -0.8) - (dz / d) * f.side * 1.4) * k;
            wz +=
              ((dz / d) * (d > 1.1 ? 2 : -0.8) + (dx / d) * f.side * 1.4) * k;
            tv = lerp(tv, d > 1.8 ? 1.05 : 0.55, k);
          }
        }
        for (const o of koi) {
          if (o !== f) {
            const dx = f.x - o.x;
            const dz = f.z - o.z;
            const d = dx * dx + dz * dz;
            if (d < 1.2) {
              wx += (dx * 0.55) / (d + 0.1);
              wz += (dz * 0.55) / (d + 0.1);
            }
          }
        }
        let da = Math.atan2(-wz, wx) - f.a;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        f.turn = damp(f.turn, clamp(da * 1.8, -2.3, 2.3), 4, dt);
        f.a += f.turn * dt;
        f.v = damp(f.v, tv, 2.2, dt);
        f.x += Math.cos(f.a) * f.v * dt;
        f.z -= Math.sin(f.a) * f.v * dt;
        f.ph += dt * (2.4 + f.v * 5.5);
        const u = f.mesh.material.uniforms;
        u.uSwim.value = f.ph;
        u.uAmp.value = 0.05 + f.v * 0.03;
        f.sh.material.uniforms.uSwim.value = f.ph;
        f.sh.material.uniforms.uAmp.value = u.uAmp.value;
        f.mesh.position.x = f.x;
        f.mesh.position.z = f.z;
        f.mesh.rotation.z = f.a;
        f.sh.position.x = f.x + 0.22;
        f.sh.position.z = f.z + 0.28;
        f.sh.rotation.z = f.a;
        if (Math.random() < dt * 0.05 * f.v) ripple(f.x, f.z, 0.4, 0.05);
      }
    }

    /* ---------- the surface ---------- */
    const waterGeo = new THREE.CircleGeometry(R + 0.3, 96);
    const waterMat = new THREE.ShaderMaterial({
      uniforms: {
        ...G,
        uH: { value: null },
        uU: { value: underRT.texture },
        uS: { value: S },
      },
      vertexShader:
        'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */ `varying vec3 vW; uniform sampler2D uH,uU; uniform float uS,uTime,uNight,uDusk,uDim,uClear; uniform vec3 uLight; ${NOISE}${CAUSTIC}
        void main(){ vec2 p=vec2(vW.x,-vW.z), uv=p/uS*.5+.5; float e=1./${SIM}.;
          float c=texture2D(uH,uv).r, l=texture2D(uH,uv-vec2(e,0)).r, r=texture2D(uH,uv+vec2(e,0)).r, d=texture2D(uH,uv-vec2(0,e)).r, u=texture2D(uH,uv+vec2(0,e)).r;
          vec2 amb=vec2(ns(p*1.3+uTime*.22)-ns(p*1.3+vec2(.12,0)+uTime*.22),ns(p*1.3+9.-uTime*.18)-ns(p*1.3+vec2(9.,9.12)-uTime*.18));
          vec2 g=vec2(l-r,d-u); vec2 n=g*2.+amb*.10; float rad=length(p)/${R.toFixed(1)};
          vec3 bed=texture2D(uU,uv+n*.085).rgb;
          float ca=caustic(p*.115+n*.12,uTime*.42)+.55*caustic(p*.19+3.1+n*.1,uTime*.33);
          float lens=clamp((c*4.-l-r-d-u)*3.,-.5,1.2);
          vec3 col=bed*vec3(1.05,1.32,1.12)*(.72+ca*2.1*(1.-uNight*.75)+lens);
          col+=ca*vec3(.10,.20,.11)*(1.-uNight*.8); float cloud=fbm(p*.55+uTime*.035+n*.6);
          float murk=mix(.34+.40*cloud,.02+.10*cloud,uClear); murk=clamp(murk+smoothstep(.6,1.05,rad)*.4,0.,.94);
          col=mix(col,vec3(.012,.105,.07)*(1.+.6*cloud),murk); col*=uLight;
          vec3 N=normalize(vec3(n*7.,1.)); vec3 H=normalize(vec3(-.42,.5,1.15));
          float sp=pow(max(dot(N,H),0.),90.); col+=sp*uLight*mix(1.5,.5,uNight); col+=clamp(dot(g,vec2(-.64,.77))*3.2,-.06,.4)*mix(vec3(.55,.75,.62),vec3(.5,.62,.8),uNight)*mix(1.,.6,uNight);
          float sky=smoothstep(1.,.1,length(p/${R.toFixed(1)}-vec2(.35,.45)+N.xy*.55)); col+=sky*sky*mix(vec3(.12,.17,.14),vec3(.5,.2,.12),uDusk)*uLight*.32;
          float moon=length(p-vec2(1.6,1.75)+N.xy*.5); col+=uNight*(smoothstep(.5,.4,moon)*.5+exp(-moon*moon*.9)*.13)*vec3(.8,.86,.88);
          float lamp=exp(-pow(length(p-vec2(-3.2,-.9)+N.xy*1.4),2.)*.2); col+=uNight*lamp*vec3(.9,.42,.12)*(.35+bed*2.);
          col*=mix(1.,.35,smoothstep(.82,1.04,rad));
          gl_FragColor=vec4(col*uDim,1.);
          #include <colorspace_fragment>
        }`,
    });
    geometriesToDispose.push(waterGeo);
    materialsToDispose.push(waterMat);
    const water = flat(new THREE.Mesh(waterGeo, waterMat), 0);
    scene.add(water);

    /* ---------- lilies ---------- */
    const lilyGeo = new THREE.PlaneGeometry(1, 760 / 896);
    geometriesToDispose.push(lilyGeo);
    const lilies: LilyEntry[] = LILY_CLUSTERS.map(([x, z, s, k], i) => {
      const rz = rand(0, 6.28);
      const m = flat(
        new THREE.Mesh(lilyGeo, spriteMat(lilyT[k])),
        0.05 + (k > 2 ? 0.12 : i * 0.002),
        rz,
      );
      const sh = flat(new THREE.Mesh(lilyGeo, spriteMat(lilyT[k], true)), -0.6, rz);
      m.material.uniforms.uLit.value = 1;
      m.material.uniforms.uWarm.value = 1;
      m.scale.setScalar(s);
      sh.scale.setScalar(s);
      m.renderOrder = 2 + (k > 2 ? 1 : 0);
      sh.renderOrder = 5;
      scene.add(m);
      under.add(sh);
      return { m, sh, hx: x, hz: z, x, z, vx: 0, vz: 0, s, rz, kind: k };
    });

    /* ---------- the nine photographs ---------- */
    const photoGeo = new THREE.PlaneGeometry(1, 9 / 16, 24, 14);
    const shPhotoGeo = new THREE.PlaneGeometry(PW * 1.04, PH * 1.04);
    geometriesToDispose.push(photoGeo, shPhotoGeo);

    const prints: PrintEntry[] = MOMENTS.map((mo, i) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        uniforms: {
          ...G,
          uMap: { value: heroT[i] },
          uUp: { value: 0 },
          uFx: { value: mo.fx },
          uPtr: { value: new THREE.Vector2(0.5, 0.5) },
          uHov: { value: 0 },
          uTouch: { value: 0 },
          uBend: { value: 0 },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; uniform float uTime,uUp,uBend; void main(){ vUv=uv; vec3 p=position; float f=1.-uUp;
          p.z+=f*.018*sin(uv.x*5.+uTime*1.1+float(${i}))+f*.012*sin(uv.y*6.-uTime*.9)+uBend*(uv.y-1.)*(uv.y-1.)*-.22+uBend*(uv.x-.5)*(uv.x-.5)*-.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
        fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D uMap; uniform vec3 uLight; uniform vec2 uPtr; uniform float uTime,uNight,uDim,uUp,uHov,uTouch; uniform int uFx; ${NOISE}
          void main(){ vec2 b=vec2(.026,.046); vec2 q=(vUv-b)/(1.-2.*b); bool in_=q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.; vec2 s=q; float t=uTime;
            vec2 dv=(vUv-uPtr)*vec2(1.78,1.); float dl=length(dv); s+=dv/(dl+.05)*sin(dl*34.-t*7.)*exp(-dl*7.)*.011*uTouch;
            if(uFx==1){ float cx=floor(q.x*38.); float sp=.12+.25*h21(vec2(cx,3.)); float dr=fract(q.y*.6+t*sp+h21(vec2(cx,1.))); float tr=smoothstep(.0,.05,dr)*smoothstep(.32,.05,dr); float w=smoothstep(.25,.3,q.x)*step(.2,q.y); s.x+=(fract(q.x*38.)-.5)*.02*tr*w*uUp; s.y+=.02*tr*w*uUp; }
            if(uFx==3){ float w=smoothstep(.62,.3,q.y)*smoothstep(.05,.2,q.x)*smoothstep(.78,.55,q.x); s+=vec2(ns(vec2(q.x*16.,q.y*10.+t*1.6))-.5,ns(vec2(q.x*12.+5.,q.y*9.+t*2.))-.5)*.016*w*uUp; }
            if(uFx==4) s.x+=sin(t*.8+q.y*2.4+ns(vec2(q.x*5.,t*.25))*3.)*.011*q.y*q.y*uUp;
            vec3 ph=texture2D(uMap,clamp(s,.002,.998)).rgb;
            if(uFx==0){ vec2 k=q-vec2(.66,.5); float x=k.x+.05*sin(k.y*9.-t*.9)*k.y*2.; float m=smoothstep(.11+k.y*.12,.0,abs(x))*smoothstep(0.,.07,k.y)*smoothstep(.5,.1,k.y); ph+=m*pow(fbm(vec2(q.x*7.,q.y*4.5-t*.45)),1.6)*.55*uUp; }
            if(uFx==2){ for(int i=0;i<3;i++){ float f=float(i); vec2 g=q*vec2(16.,9.)*(.55+.25*f)+vec2(t*.07*(f+1.),sin(t*.2+f)*.4-t*.05); vec2 id=floor(g); vec2 o=vec2(h21(id+f),h21(id+9.+f))*.7+.15; float r=length(fract(g)-o); ph+=smoothstep(.045,0.,r)*step(.72,h21(id+3.))*(.5+.5*sin(t+h21(id)*6.))*dot(ph,vec3(.5))*1.5*uUp; } }
            if(uFx==5){ float m=fbm(vec2(q.x*3.-t*.07,q.y*6.+t*.015)); float w=smoothstep(.05,.2,q.y)*smoothstep(.55,.32,q.y); ph=mix(ph,vec3(.62,.66,.68),smoothstep(.3,.8,m)*w*.75*uUp); }
            if(uFx==6){ for(int i=0;i<4;i++){ float f=float(i); vec2 g=q*vec2(16.,9.)*(.5+.42*f)+vec2(sin(t*.4+f)*.5+t*.12,t*(.85-.1*f)); vec2 id=floor(g); vec2 o=vec2(h21(id+f),h21(id+5.+f))*.7+.15; ph+=smoothstep(.09,.01,length(fract(g)-o))*step(.45,h21(id+2.))*.5*uUp; } }
            vec3 col=in_?ph:vec3(.82,.80,.69);
            vec3 lit=col*uLight*uDim; lit+=uNight*(1.-uUp)*col*.22; lit*=1.+uHov*.22;
            col=mix(lit,col,uUp); gl_FragColor=vec4(col,1.);
            #include <colorspace_fragment>
          }`,
      });
      materialsToDispose.push(mat);

      const m = flat(new THREE.Mesh(photoGeo, mat), 0.09 + i * 0.003);
      m.scale.setScalar(PW);
      m.renderOrder = 6;
      m.userData.i = i;

      const shMat = new THREE.MeshBasicMaterial({
        color: '#010906',
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      });
      materialsToDispose.push(shMat);
      const sh = flat(new THREE.Mesh(shPhotoGeo, shMat), -0.5);
      sh.renderOrder = 6;
      scene.add(m);
      under.add(sh);

      return {
        i,
        m,
        sh,
        u: mat.uniforms,
        x: 0,
        z: 0,
        hx: 0,
        hz: 0,
        vx: 0,
        vz: 0,
        ox: 0,
        oz: 0,
        tx: 0,
        tz: 0,
        rz: rand(-0.35, 0.35),
        vr: 0,
        state: 'float',
        t: 0,
        from: null,
        fromBasket: false,
        splash: false,
        placed: false,
        hov: 0,
        touch: 0,
      };
    });
    activePrints = prints;

    const customPrints: PrintEntry[] = [];
    const customSlots: [number, number][] = [
      [0.1, -1.9],
      [2.6, 1.55],
      [-1.1, 1.85],
      [4.55, -1.45],
      [-2.8, -1.95],
      [3.9, 1.9],
      [-3.5, 1.65],
      [0.0, 4.9],
      [2.2, -4.6],
      [-2.9, 4.65],
      [4.8, -3.5],
      [-4.6, -0.8],
    ];
    const musicSlots: [number, number][] = [
      [1.2, -0.4],
      [-1.3, -2.5],
      [2.9, -2.3],
      [2.8, 2.2],
      [-0.6, 2.4],
      [0.8, 4.0],
      [-2.4, 3.6],
      [4.1, 0.2],
      [-2.9, -3.7],
      [1.5, -4.3],
      [-1.1, 0.4],
      [3.6, -3.5],
    ];

    const isVisibleInMode = (p: PrintEntry) => {
      if (!p.customId) return activeMode === 'photos';
      if (activeMode === 'music') return p.customType === 'music';
      return p.customType === 'photo' || p.customType === 'file';
    };

    const allPrints = () => [...prints, ...customPrints];

    function makePrintMaterial(map: THREE.Texture, fx: number, seed: number) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        uniforms: {
          ...G,
          uMap: { value: map },
          uUp: { value: 0 },
          uFx: { value: fx },
          uPtr: { value: new THREE.Vector2(0.5, 0.5) },
          uHov: { value: 0 },
          uTouch: { value: 0 },
          uBend: { value: 0 },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; uniform float uTime,uUp,uBend; void main(){ vUv=uv; vec3 p=position; float f=1.-uUp;
          p.z+=f*.018*sin(uv.x*5.+uTime*1.1+float(${seed}))+f*.012*sin(uv.y*6.-uTime*.9)+uBend*(uv.y-1.)*(uv.y-1.)*-.22+uBend*(uv.x-.5)*(uv.x-.5)*-.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
        fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D uMap; uniform vec3 uLight; uniform vec2 uPtr; uniform float uTime,uNight,uDim,uUp,uHov,uTouch; uniform int uFx; ${NOISE}
          void main(){ vec2 b=vec2(.026,.046); vec2 q=(vUv-b)/(1.-2.*b); bool in_=q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.; vec2 s=q; float t=uTime;
            vec2 dv=(vUv-uPtr)*vec2(1.78,1.); float dl=length(dv); s+=dv/(dl+.05)*sin(dl*34.-t*7.)*exp(-dl*7.)*.011*uTouch;
            if(uFx==1){ float cx=floor(q.x*38.); float sp=.12+.25*h21(vec2(cx,3.)); float dr=fract(q.y*.6+t*sp+h21(vec2(cx,1.))); float tr=smoothstep(.0,.05,dr)*smoothstep(.32,.05,dr); float w=smoothstep(.25,.3,q.x)*step(.2,q.y); s.x+=(fract(q.x*38.)-.5)*.02*tr*w*uUp; s.y+=.02*tr*w*uUp; }
            if(uFx==3){ float w=smoothstep(.62,.3,q.y)*smoothstep(.05,.2,q.x)*smoothstep(.78,.55,q.x); s+=vec2(ns(vec2(q.x*16.,q.y*10.+t*1.6))-.5,ns(vec2(q.x*12.+5.,q.y*9.+t*2.))-.5)*.016*w*uUp; }
            if(uFx==4) s.x+=sin(t*.8+q.y*2.4+ns(vec2(q.x*5.,t*.25))*3.)*.011*q.y*q.y*uUp;
            vec3 ph=texture2D(uMap,clamp(s,.002,.998)).rgb;
            if(uFx==0){ vec2 k=q-vec2(.66,.5); float x=k.x+.05*sin(k.y*9.-t*.9)*k.y*2.; float m=smoothstep(.11+k.y*.12,.0,abs(x))*smoothstep(0.,.07,k.y)*smoothstep(.5,.1,k.y); ph+=m*pow(fbm(vec2(q.x*7.,q.y*4.5-t*.45)),1.6)*.55*uUp; }
            if(uFx==2){ for(int i=0;i<3;i++){ float f=float(i); vec2 g=q*vec2(16.,9.)*(.55+.25*f)+vec2(t*.07*(f+1.),sin(t*.2+f)*.4-t*.05); vec2 id=floor(g); vec2 o=vec2(h21(id+f),h21(id+9.+f))*.7+.15; float r=length(fract(g)-o); ph+=smoothstep(.045,0.,r)*step(.72,h21(id+3.))*(.5+.5*sin(t+h21(id)*6.))*dot(ph,vec3(.5))*1.5*uUp; } }
            if(uFx==5){ float m=fbm(vec2(q.x*3.-t*.07,q.y*6.+t*.015)); float w=smoothstep(.05,.2,q.y)*smoothstep(.55,.32,q.y); ph=mix(ph,vec3(.62,.66,.68),smoothstep(.3,.8,m)*w*.75*uUp); }
            if(uFx==6){ for(int i=0;i<4;i++){ float f=float(i); vec2 g=q*vec2(16.,9.)*(.5+.42*f)+vec2(sin(t*.4+f)*.5+t*.12,t*(.85-.1*f)); vec2 id=floor(g); vec2 o=vec2(h21(id+f),h21(id+5.+f))*.7+.15; ph+=smoothstep(.09,.01,length(fract(g)-o))*step(.45,h21(id+2.))*.5*uUp; } }
            vec3 col=in_?ph:vec3(.82,.80,.69);
            vec3 lit=col*uLight*uDim; lit+=uNight*(1.-uUp)*col*.22; lit*=1.+uHov*.22;
            col=mix(lit,col,uUp); gl_FragColor=vec4(col,1.);
            #include <colorspace_fragment>
          }`,
      });
      materialsToDispose.push(mat);
      return mat;
    }

    function buildCustomTexture(item: CustomFloatingItem): THREE.CanvasTexture {
      const card = buildMediaCardCanvas({
        type: item.type,
        title: item.title,
        fileName: item.fileName,
        sizeBytes: item.sizeBytes,
        visibility: item.visibility,
        seed: item.id,
      });
      const tex = new THREE.CanvasTexture(card);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;

      const imageSrc =
        item.coverUrl ?? (item.type === 'photo' ? item.objectUrl : undefined);
      if (imageSrc) {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
          if (disposed) return;
          const ctx = card.getContext('2d');
          if (!ctx || !im.naturalWidth || !im.naturalHeight) return;
          const targetAR = card.width / card.height;
          const srcAR = im.naturalWidth / im.naturalHeight;

          if (item.coverUrl && srcAR < 1.25) {
            // Portrait music card: soft ambient backdrop + crisp uncropped centered card
            let bgW = card.width;
            let bgH = bgW / srcAR;
            if (bgH < card.height) {
              bgH = card.height;
              bgW = bgH * srcAR;
            }
            ctx.save();
            ctx.filter = 'blur(26px) brightness(0.55) saturate(1.15)';
            ctx.drawImage(
              im,
              (card.width - bgW) / 2,
              (card.height - bgH) / 2,
              bgW,
              bgH,
            );
            ctx.restore();

            ctx.fillStyle = 'rgba(7, 20, 18, 0.28)';
            ctx.fillRect(0, 0, card.width, card.height);

            const drawH = card.height * 0.94;
            const drawW = drawH * srcAR;
            const dx = (card.width - drawW) / 2;
            const dy = (card.height - drawH) / 2;
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
            ctx.shadowBlur = 28;
            ctx.shadowOffsetY = 8;
            ctx.drawImage(im, dx, dy, drawW, drawH);
            ctx.restore();
          } else {
            let sx = 0;
            let sy = 0;
            let sw = im.naturalWidth;
            let sh = im.naturalHeight;
            if (srcAR > targetAR) {
              sw = im.naturalHeight * targetAR;
              sx = (im.naturalWidth - sw) / 2;
            } else {
              sh = im.naturalWidth / targetAR;
              sy = (im.naturalHeight - sh) / 2;
            }
            ctx.drawImage(im, sx, sy, sw, sh, 0, 0, card.width, card.height);
          }
          tex.needsUpdate = true;
        };
        im.src = imageSrc;
      }

      return tex;
    }

    const discGeo = new THREE.CircleGeometry(0.5, 64);
    const shDiscGeo = new THREE.CircleGeometry(0.56, 48);
    geometriesToDispose.push(discGeo, shDiscGeo);

    const discShadowTex = (() => {
      const [sc, sx] = board(128, 128);
      const grad = sx.createRadialGradient(64, 64, 18, 64, 64, 62);
      grad.addColorStop(0, 'rgba(1, 9, 6, 0.78)');
      grad.addColorStop(0.7, 'rgba(1, 9, 6, 0.42)');
      grad.addColorStop(1, 'rgba(1, 9, 6, 0)');
      sx.fillStyle = grad;
      sx.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(sc);
      texturesToDispose.push(tex);
      return tex;
    })();

    const VINYL_BASE_SCALE = PW * 0.82;
    const Z_AXIS = new THREE.Vector3(0, 0, 1);
    const spinQ = new THREE.Quaternion();

    function makeVinylMaterial(map: THREE.Texture, seed: number) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        uniforms: {
          ...G,
          uMap: { value: map },
          uUp: { value: 0 },
          uFx: { value: 7 },
          uPtr: { value: new THREE.Vector2(0.5, 0.5) },
          uHov: { value: 0 },
          uTouch: { value: 0 },
          uBend: { value: 0 },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; uniform float uTime,uUp,uBend; void main(){ vUv=uv; vec3 p=position; float f=1.-uUp;
          float rr=length(uv-vec2(.5));
          p.z+=f*.012*sin(uv.x*7.+uTime*1.1+float(${seed}))*rr+f*.008*sin(uv.y*7.-uTime*.9)*rr+uBend*(rr*rr)*-.18;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
        fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D uMap; uniform vec3 uLight; uniform vec2 uPtr; uniform float uTime,uNight,uDim,uUp,uHov,uTouch;
          void main(){
            vec2 s=vUv;
            vec2 dv=vUv-uPtr; float dl=length(dv);
            s+=dv/(dl+.05)*sin(dl*34.-uTime*7.)*exp(-dl*7.)*.009*uTouch;
            vec4 tx=texture2D(uMap,clamp(s,.001,.999));
            if(tx.a<.02) discard;
            vec3 col=tx.rgb;
            vec3 lit=col*uLight*uDim; lit+=uNight*(1.-uUp)*col*.28; lit*=1.+uHov*.26;
            col=mix(lit,col,uUp);
            gl_FragColor=vec4(col,tx.a);
            #include <colorspace_fragment>
          }`,
      });
      materialsToDispose.push(mat);
      return mat;
    }

    function paintVinylDisc(
      card: HTMLCanvasElement,
      item: CustomFloatingItem,
      coverImg?: HTMLImageElement,
    ) {
      const ctx = card.getContext('2d');
      if (!ctx) return;
      const SZE = card.width;
      const cx = SZE / 2;
      const cy = SZE / 2;
      const outerR = SZE * 0.49;
      const labelR = SZE * 0.21;
      const holeR = SZE * 0.024;

      ctx.clearRect(0, 0, SZE, SZE);

      // Vinyl record body
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.closePath();
      const bodyGrad = ctx.createRadialGradient(
        cx,
        cy,
        labelR * 0.9,
        cx,
        cy,
        outerR,
      );
      bodyGrad.addColorStop(0, '#090b0d');
      bodyGrad.addColorStop(0.28, '#14171a');
      bodyGrad.addColorStop(0.55, '#0b0d0f');
      bodyGrad.addColorStop(0.82, '#171b1e');
      bodyGrad.addColorStop(0.96, '#0d1012');
      bodyGrad.addColorStop(1, '#24292c');
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Subtle concentric dark grooves across the playing surface
      ctx.clip();
      for (let r = labelR + 18; r < outerR - 14; r += 3.2) {
        const wave = Math.sin(r * 0.23) * 0.5 + 0.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle =
          wave > 0.58
            ? `rgba(255, 255, 255, ${0.032 + wave * 0.025})`
            : `rgba(0, 0, 0, ${0.38 + (1 - wave) * 0.24})`;
        ctx.lineWidth = wave > 0.58 ? 1.0 : 1.4;
        ctx.stroke();
      }

      // Faint silent lead-in/lead-out track gaps
      [labelR + 36, outerR * 0.66, outerR * 0.84].forEach((bandR) => {
        ctx.beginPath();
        ctx.arc(cx, cy, bandR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 4;
        ctx.stroke();
      });

      // Two opposing diagonal specular sheen cones so rotation reads clearly
      [-0.55, Math.PI - 0.55].forEach((ang) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        const coneGrad = ctx.createLinearGradient(0, -outerR * 0.34, 0, outerR * 0.34);
        coneGrad.addColorStop(0, 'rgba(233, 230, 212, 0)');
        coneGrad.addColorStop(0.42, 'rgba(233, 230, 212, 0.14)');
        coneGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.2)');
        coneGrad.addColorStop(0.58, 'rgba(233, 230, 212, 0.14)');
        coneGrad.addColorStop(1, 'rgba(233, 230, 212, 0)');
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, outerR, -0.42, 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();

      // Thin outer rim bevel
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(233, 230, 212, 0.22)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Circular center art label
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, labelR, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      if (coverImg && coverImg.naturalWidth && coverImg.naturalHeight) {
        let sx = 0;
        let sy = 0;
        let sw = coverImg.naturalWidth;
        let sh = coverImg.naturalHeight;
        if (item.coverCrop) {
          sx = item.coverCrop.x * coverImg.naturalWidth;
          sy = item.coverCrop.y * coverImg.naturalHeight;
          sw = item.coverCrop.w * coverImg.naturalWidth;
          sh = item.coverCrop.h * coverImg.naturalHeight;
        }
        // Center-crop source rect to a square for the round center label
        const side = Math.min(sw, sh);
        sx += (sw - side) / 2;
        sy += (sh - side) / 2;
        ctx.drawImage(
          coverImg,
          sx,
          sy,
          side,
          side,
          cx - labelR,
          cy - labelR,
          labelR * 2,
          labelR * 2,
        );
      } else {
        // Stillwater dark-jade fallback label when no cover image is provided
        const labelGrad = ctx.createRadialGradient(
          cx,
          cy - labelR * 0.2,
          12,
          cx,
          cy,
          labelR,
        );
        labelGrad.addColorStop(0, '#1f4e45');
        labelGrad.addColorStop(1, '#09231f');
        ctx.fillStyle = labelGrad;
        ctx.fillRect(cx - labelR, cy - labelR, labelR * 2, labelR * 2);

        ctx.fillStyle = '#E79DB5';
        ctx.font = '600 28px Geist, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const shortTitle =
          item.title.length > 14 ? `${item.title.slice(0, 13)}…` : item.title;
        ctx.fillText(shortTitle, cx, cy - labelR * 0.42);
        if (item.artist) {
          ctx.fillStyle = 'rgba(233, 230, 212, 0.78)';
          ctx.font = '500 18px Geist, system-ui, sans-serif';
          const shortArtist =
            item.artist.length > 18
              ? `${item.artist.slice(0, 17)}…`
              : item.artist;
          ctx.fillText(shortArtist, cx, cy + labelR * 0.46);
        }
      }

      // Soft inner paper-edge shadow around label
      const edgeGrad = ctx.createRadialGradient(
        cx,
        cy,
        labelR * 0.84,
        cx,
        cy,
        labelR,
      );
      edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
      edgeGrad.addColorStop(1, 'rgba(0,0,0,0.42)');
      ctx.fillStyle = edgeGrad;
      ctx.fillRect(cx - labelR, cy - labelR, labelR * 2, labelR * 2);
      ctx.restore();

      // Label collar ring
      ctx.beginPath();
      ctx.arc(cx, cy, labelR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(233, 230, 212, 0.28)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Small punched-out center spindle hole (transparent so water shows through)
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Crisp spindle hole inner rim
      ctx.beginPath();
      ctx.arc(cx, cy, holeR + 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(12, 16, 18, 0.75)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, holeR + 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(233, 230, 212, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    function buildVinylTexture(item: CustomFloatingItem): THREE.CanvasTexture {
      const [card] = board(1024, 1024);
      paintVinylDisc(card, item);
      const tex = new THREE.CanvasTexture(card);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;

      const coverSrc = item.coverUrl;
      if (coverSrc) {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
          if (disposed) return;
          paintVinylDisc(card, item, im);
          tex.needsUpdate = true;
        };
        im.src = coverSrc;
      }

      return tex;
    }

    function removeCustomPrint(p: PrintEntry) {
      if (focus === p) {
        focus = null;
        root.classList.remove('focus', 'shown');
        root.style.overflow = '';
        cb.onMomentClose?.();
      }
      scene.remove(p.m);
      under.remove(p.sh);
      p.m.material.dispose();
      p.sh.material.dispose();
      p.customTex?.dispose();
    }

    function syncCustomItems(items: CustomFloatingItem[]) {
      pendingCustomItems = items;
      const keepIds = new Set(items.map((it) => it.id));

      for (let i = customPrints.length - 1; i >= 0; i--) {
        const p = customPrints[i];
        if (!p.customId || !keepIds.has(p.customId)) {
          removeCustomPrint(p);
          customPrints.splice(i, 1);
        }
      }

      items.forEach((item, idx) => {
        const isVinyl = item.type === 'music';
        const cropKey = item.coverCrop
          ? `${item.coverCrop.x},${item.coverCrop.y},${item.coverCrop.w},${item.coverCrop.h}`
          : '';
        const key = `${item.id}|${item.type}|${item.title}|${item.artist ?? ''}|${item.visibility}|${item.objectUrl ?? ''}|${item.coverUrl ?? ''}|${cropKey}`;
        const existingPrint = customPrints.find((p) => p.customId === item.id);
        const slots = isVinyl ? musicSlots : customSlots;
        const [hx, hz] = slots[idx % slots.length];

        if (existingPrint && Boolean(existingPrint.isVinyl) === isVinyl) {
          existingPrint.customType = item.type;
          existingPrint.hx = hx;
          existingPrint.hz = hz;
          if (existingPrint.customKey !== key) {
            const nextTex = isVinyl
              ? buildVinylTexture(item)
              : buildCustomTexture(item);
            existingPrint.customTex?.dispose();
            existingPrint.customTex = nextTex;
            existingPrint.u.uMap.value = nextTex;
            existingPrint.customKey = key;
          }
          return;
        }

        if (existingPrint) {
          const oldIdx = customPrints.indexOf(existingPrint);
          removeCustomPrint(existingPrint);
          if (oldIdx >= 0) customPrints.splice(oldIdx, 1);
        }

        const tex = isVinyl ? buildVinylTexture(item) : buildCustomTexture(item);
        const mat = isVinyl
          ? makeVinylMaterial(tex, 20 + idx)
          : makePrintMaterial(tex, item.type === 'photo' ? 2 : 7, 20 + idx);
        const m = flat(
          new THREE.Mesh(isVinyl ? discGeo : photoGeo, mat),
          0.12 + idx * 0.002,
        );
        m.scale.setScalar(isVinyl ? VINYL_BASE_SCALE : PW * 0.94);
        m.renderOrder = 6;
        m.userData.customId = item.id;

        const shMat = isVinyl
          ? new THREE.MeshBasicMaterial({
              map: discShadowTex,
              transparent: true,
              opacity: 0.62,
              depthWrite: false,
            })
          : new THREE.MeshBasicMaterial({
              color: '#010906',
              transparent: true,
              opacity: 0.48,
              depthWrite: false,
            });
        const sh = flat(
          new THREE.Mesh(isVinyl ? shDiscGeo : shPhotoGeo, shMat),
          -0.5,
        );
        sh.scale.setScalar(isVinyl ? VINYL_BASE_SCALE : 0.94);
        sh.renderOrder = 6;
        scene.add(m);
        under.add(sh);

        const initAngle = rand(-0.35, 0.35);
        const entry: PrintEntry = {
          i: 100 + idx,
          customId: item.id,
          customType: item.type,
          customKey: key,
          customTex: tex,
          isVinyl,
          spinAngle: initAngle,
          m,
          sh,
          u: mat.uniforms,
          x: hx,
          z: hz,
          hx,
          hz,
          vx: 0,
          vz: 0,
          ox: 0,
          oz: 0,
          tx: hx,
          tz: hz,
          rz: initAngle,
          vr: 0,
          state: 'float',
          t: 0,
          from: null,
          fromBasket: false,
          splash: false,
          placed: true,
          hov: 0,
          touch: 0,
        };
        entry.m.visible = isVisibleInMode(entry);
        entry.sh.visible = entry.m.visible;
        customPrints.push(entry);
      });
    }

    activeSetCustomItems = syncCustomItems;
    if (pendingCustomItems.length > 0) {
      syncCustomItems(pendingCustomItems);
    }

    activeSetMode = (mode: PondMode) => {
      if (focus) putBack();
      activeMode = mode;
      for (const p of allPrints()) {
        const vis = p.state !== 'basket' && isVisibleInMode(p);
        p.m.visible = vis;
        p.sh.visible = vis && p.state === 'float';
      }
      if (mode === 'music') {
        const hasMusic = customPrints.some((p) => p.customType === 'music');
        tip(
          hasMusic
            ? 'Click a floating vinyl disc to lift it.'
            : 'Music mode — upload a track in Room to float a vinyl disc here.',
        );
      } else {
        tip('Click a floating photo to catch it.');
      }
    };

    /* ---------- the jetty, the rod, the float ---------- */
    const HAND = new THREE.Vector3(JX + 0.768 * JW, 1.1, -0.02);
    const jettyGeo = new THREE.PlaneGeometry(JW, (JW * 1520) / 2688);
    geometriesToDispose.push(jettyGeo);
    const jetty = flat(new THREE.Mesh(jettyGeo, spriteMat(jettyT)), 0.95);
    jetty.position.x = JX + JW / 2;
    jetty.material.uniforms.uLit.value = 1;
    jetty.material.uniforms.uWarm.value = 1;
    jetty.renderOrder = 8;
    scene.add(jetty);

    const jsh = flat(new THREE.Mesh(jettyGeo, spriteMat(jettyT, true)), -0.4);
    jsh.position.x = jetty.position.x + 0.35;
    jsh.position.z = 0.55;
    jsh.renderOrder = 7;
    under.add(jsh);

    function ribbon(n: number, color: string, order: number): RibbonMesh {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array((n + 1) * 6);
      const idx: number[] = [];
      for (let i = 0; i < n; i++) {
        idx.push(
          i * 2,
          i * 2 + 1,
          i * 2 + 2,
          i * 2 + 1,
          i * 2 + 3,
          i * 2 + 2,
        );
      }
      g.setIndex(idx);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
      });
      geometriesToDispose.push(g);
      materialsToDispose.push(m);
      const mesh = new THREE.Mesh(g, m) as RibbonMesh;
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      scene.add(mesh);
      mesh.userData.draw = (f, w) => {
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const p = f(t);
          const q = f(Math.min(1, t + 0.01));
          const o = f(Math.max(0, t - 0.01));
          let dx = q.x - o.x;
          let dz = q.z - o.z;
          const l = Math.hypot(dx, dz) || 1;
          dx /= l;
          dz /= l;
          const k = w(t);
          pos.set(
            [
              p.x - dz * k,
              p.y,
              p.z + dx * k,
              p.x + dz * k,
              p.y,
              p.z - dx * k,
            ],
            i * 6,
          );
        }
        g.attributes.position.needsUpdate = true;
      };
      return mesh;
    }

    const rod = ribbon(24, '#7c5a2c', 12);
    const line = ribbon(24, '#e9e6d4', 11);
    const rodTip = new THREE.Vector3(1, 2, 0);
    const bob = { x: 0.6, z: 0, vx: 0, vz: 0 };

    const bobber = new THREE.Group();
    const discs: [number, string, number][] = [
      [0.15, '#071c18', 0],
      [0.125, '#e9e6d4', 0.01],
      [0.085, '#e8602c', 0.02],
      [0.03, '#ffd9c2', 0.03],
    ];
    for (const [r, c, y] of discs) {
      const dg = new THREE.CircleGeometry(r, 24);
      const dm = new THREE.MeshBasicMaterial({ color: c });
      geometriesToDispose.push(dg);
      materialsToDispose.push(dm);
      const d = flat(new THREE.Mesh(dg, dm), y);
      d.renderOrder = 10;
      bobber.add(d);
    }
    bobber.position.y = 0.14;
    scene.add(bobber);

    const bez =
      (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => (t: number) =>
        new THREE.Vector3(
          (1 - t) * (1 - t) * a.x + 2 * t * (1 - t) * b.x + t * t * c.x,
          (1 - t) * (1 - t) * a.y + 2 * t * (1 - t) * b.y + t * t * c.y,
          (1 - t) * (1 - t) * a.z + 2 * t * (1 - t) * b.z + t * t * c.z,
        );

    /* ---------- fireflies ---------- */
    const FF = 70;
    const ffPos = new Float32Array(FF * 3);
    for (let i = 0; i < FF; i++) {
      const a = rand(0, 6.28);
      const r = rand(1, 6.5);
      ffPos.set([Math.cos(a) * r, rand(0.6, 8), Math.sin(a) * r], i * 3);
    }
    const ffG = new THREE.BufferGeometry();
    ffG.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    const ffMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...G, uPx: { value: 1 } },
      vertexShader:
        'uniform float uTime,uPx; varying float vA; void main(){ vec3 p=position; float s=dot(position,vec3(3.1,7.7,5.3)); p+=vec3(sin(uTime*.5+s),sin(uTime*.37+s*2.)*.6,cos(uTime*.43+s*1.7))*.7; vA=pow(.5+.5*sin(uTime*1.3+s*4.),3.); vec4 m=modelViewMatrix*vec4(p,1.); gl_PointSize=uPx*190./-m.z; gl_Position=projectionMatrix*m; }',
      fragmentShader:
        'uniform float uNight,uDim; varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; float g=pow(max(0.,1.-d),3.); gl_FragColor=vec4(vec3(1.,.82,.35)*g*vA*uNight*uDim*1.6,1.); }',
    });
    geometriesToDispose.push(ffG);
    materialsToDispose.push(ffMat);
    const flies = new THREE.Points(ffG, ffMat);
    flies.renderOrder = 14;
    scene.add(flies);

    /* ---------- prints that fall off the wall when you click them ---------- */
    const falling: FallingPrint[] = [];
    const fallEdgeGeo = new THREE.PlaneGeometry(1.05, 0.6125);
    geometriesToDispose.push(fallEdgeGeo);

    function knockOff(id: number) {
      wall.getMatrixAt(id, m4);
      if (m4.elements[0] === 0 && m4.elements[5] === 0) return;
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      m4.decompose(p, q, s);
      const g = new THREE.PlaneGeometry(1, 9 / 16);
      const c = cells[id];
      const cx = c % 6;
      const cy = Math.floor(c / 6);
      const uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) {
        uv.setXY(
          i,
          (cx + 0.02 + uv.getX(i) * 0.96) / 6,
          1 - (cy + 1 - (0.02 + uv.getY(i) * 0.96)) / 5,
        );
      }
      const grp = new THREE.Group();
      const edgeMat = new THREE.MeshBasicMaterial({
        color: '#cfcbb6',
        side: THREE.DoubleSide,
        transparent: true,
      });
      const phMat = new THREE.MeshBasicMaterial({
        map: wallT,
        transparent: true,
      });
      const edge = new THREE.Mesh(fallEdgeGeo, edgeMat);
      const ph = new THREE.Mesh(g, phMat);
      ph.position.z = 0.006;
      grp.add(edge, ph);
      grp.position.copy(p);
      grp.quaternion.copy(q);
      grp.scale.copy(s);
      scene.add(grp);
      const a = rand(0, 6.28);
      const r = rand(1, 4.2);
      falling.push({
        grp,
        edge,
        ph,
        t: 0,
        dur: 1.1 + p.y * 0.11,
        from: p.clone(),
        q0: q.clone(),
        s0: s.x,
        to: new THREE.Vector3(Math.cos(a) * r, 0.16, Math.sin(a) * r),
        id,
        seed: rand(0, 9),
        landed: 0,
      });
      if (wallTiles[id]) wallTiles[id].knocked = true;
      m4.makeScale(0, 0, 0);
      wall.setMatrixAt(id, m4);
      wall.instanceMatrix.needsUpdate = true;
      sound.flick();
    }

    const qF = new THREE.Quaternion();
    const eF = new THREE.Euler();
    function updateFalling(dt: number, t: number) {
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        f.t += dt;
        f.edge.material.color.set('#cfcbb6').multiply(G.uLight.value);
        f.ph.material.color.copy(G.uLight.value);
        if (!f.landed) {
          const k = clamp(f.t / f.dur);
          const sw = Math.sin(f.t * 4 + f.seed) * (1 - k);
          f.grp.position.lerpVectors(f.from, f.to, k);
          f.grp.position.x += sw * 0.7;
          f.grp.position.z += Math.cos(f.t * 3.1 + f.seed) * 0.5 * (1 - k);
          eF.set(
            -Math.PI / 2 + sw * 0.7,
            Math.cos(f.t * 3.4) * 0.5 * (1 - k),
            f.seed,
          );
          f.grp.quaternion.copy(f.q0).slerp(qF.setFromEuler(eF), clamp(k * 3));
          f.grp.scale.setScalar(lerp(f.s0, 1.5, k));
          if (k >= 1) {
            f.landed = t;
            ripple(f.to.x, f.to.z, 0.7, 0.4);
            sound.plop(0.8);
          }
        } else {
          const a = t - f.landed;
          f.grp.position.y = 0.16 - Math.max(0, a - 5) * 0.05;
          const o = clamp(1 - (a - 5) / 2);
          f.edge.material.opacity = f.ph.material.opacity = o;
          if (o <= 0) {
            scene.remove(f.grp);
            f.ph.geometry.dispose();
            f.edge.material.dispose();
            f.ph.material.dispose();
            falling.splice(i, 1);
          }
        }
      }
    }

    /* ---------- pointer ---------- */
    const ptr = {
      x: 99,
      z: 99,
      nx: 0,
      ny: 0,
      px: 0,
      py: 0,
      speed: 0,
      on: false,
      down: null as { x: number; y: number } | null,
      inPond: false,
    };
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(UP, -0.1);
    const hit = new THREE.Vector3();
    const v2 = new THREE.Vector2();

    const aim = (cx: number, cy: number) => {
      ptr.px = cx;
      ptr.py = cy;
      ptr.nx = (cx / window.innerWidth) * 2 - 1;
      ptr.ny = -(cy / window.innerHeight) * 2 + 1;
      ray.setFromCamera(v2.set(ptr.nx, ptr.ny), camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        ptr.x = hit.x;
        ptr.z = hit.z;
      }
      ptr.inPond = Math.hypot(ptr.x, ptr.z) < R;
    };

    const overPrint = () => {
      const candidates = allPrints().filter(
        (p) => p.state === 'float' && p.m.visible && isVisibleInMode(p),
      );
      const h = ray.intersectObjects(
        candidates.map((p) => p.m),
        false,
      )[0];
      if (!h) return null;
      if (h.object.userData.customId) {
        return (
          customPrints.find((p) => p.customId === h.object.userData.customId) ??
          null
        );
      }
      return prints[h.object.userData.i as number] ?? null;
    };

    function stir() {
      if (still > best && pondness > 0.9 && still > 3) {
        best = still;
        cb.onBest(`Longest ${formatClock(best)}`);
      }
      still = 0;
    }

    let lx = 0;
    let lz = 0;

    const focusHit = () =>
      focus ? ray.intersectObject(focus.m, false).length > 0 : false;
    function pickWall() {
      const h = ray.intersectObject(wall, false)[0];
      wallId = h && h.instanceId !== undefined ? h.instanceId : -1;
      if (h) wallMat.uniforms.uHit.value.copy(h.point);
      return wallId;
    }

    /* ---------- catching ---------- */
    function catchIt(i: number) {
      const p = prints[i];
      if (!p || focus || p.state === 'up') return;
      const fromBasket = p.state === 'basket';
      returnFocus = document.activeElement;
      p.from = {
        pos: p.m.position.clone(),
        q: p.m.quaternion.clone(),
        s: p.m.scale.x,
      };
      p.state = 'up';
      p.t = fromBasket ? 0.25 : -0.35;
      p.fromBasket = fromBasket;
      p.splash = fromBasket;
      p.m.visible = true;
      focus = p;
      const mo = MOMENTS[i];
      cb.onMoment({ name: mo.name, where: mo.where, text: mo.text });
      root.classList.add('focus');
      root.style.overflow = 'hidden';
      sound.cast();
      if (ambTimer !== null) clearTimeout(ambTimer);
      ambTimer = setTimeout(() => {
        if (!disposed && focus === p) sound.amb(mo.amb);
      }, 500);
    }

    function catchCustom(p: PrintEntry) {
      if (!p.customId || focus || p.state === 'up') return;
      returnFocus = document.activeElement;
      p.from = {
        pos: p.m.position.clone(),
        q: p.m.quaternion.clone(),
        s: p.m.scale.x,
      };
      p.state = 'up';
      p.t = -0.35;
      p.fromBasket = false;
      p.splash = false;
      p.m.visible = true;
      focus = p;
      cb.onMoment({
        name: '',
        where: '',
        text: '',
        customId: p.customId,
      });
      root.classList.add('focus');
      root.style.overflow = 'hidden';
      sound.cast();
    }

    function focusCustomItem(id: string) {
      const p = customPrints.find((it) => it.customId === id);
      if (!p) return;
      const targetMode: PondMode = p.customType === 'music' ? 'music' : 'photos';
      if (activeMode !== targetMode) activeSetMode(targetMode);
      const end = root.scrollHeight - window.innerHeight;
      if (end > 0 && window.scrollY < end * 0.94) {
        window.scrollTo(0, end);
        scrollP = 1;
        pondness = 1;
      }
      if (focus) {
        if (focus === p) return;
        putBack();
      }
      catchCustom(p);
    }

    function leave(state: 'keep' | 'return') {
      const p = focus;
      if (!p) return null;
      if (ambTimer !== null) {
        clearTimeout(ambTimer);
        ambTimer = null;
      }
      p.from = {
        pos: p.m.position.clone(),
        q: p.m.quaternion.clone(),
        s: p.m.scale.x,
      };
      p.state = state;
      p.t = 0;
      focus = null;
      root.classList.remove('focus', 'shown');
      root.style.overflow = '';
      sound.amb(null);
      cb.onMomentClose?.();
      stir();
      if (returnFocus instanceof HTMLElement) {
        returnFocus.focus({ preventScroll: true });
      }
      return p;
    }

    function keepIt() {
      if (focus?.customId) {
        putBack();
        return;
      }
      const p = leave('keep');
      if (!p) return;
      kept.add(p.i);
      cb.onSlotsChange(new Set(kept), [...slotUrls]);
      sound.flick();
      tip(
        kept.size === 9
          ? 'That’s all nine. Nothing left to do but sit.'
          : kept.size === 1
            ? 'In your basket. Click it to look again.'
            : `${9 - kept.size} still floating.`,
      );
      if (kept.size === 9) setDay(0.95);
    }

    function putBack() {
      const p = leave('return');
      if (!p) return;
      if (!p.customId) {
        kept.delete(p.i);
        cb.onSlotsChange(new Set(kept), [...slotUrls]);
      }
      tip(
        activeMode === 'music'
          ? 'Back in the water.'
          : 'Back in the water.',
      );
    }

    activeCatchIt = catchIt;
    activeFocusCustom = focusCustomItem;
    activeKeepIt = keepIt;
    activePutBack = putBack;

    /* ---------- input handlers ---------- */
    const onPointerMove = (e: PointerEvent) => {
      if (
        root.classList.contains('auth-open') ||
        root.classList.contains('lib-open') ||
        root.classList.contains('room-open') ||
        root.classList.contains('explore-open') ||
        root.classList.contains('admin-open')
      )
        return;
      if (Math.hypot(e.clientX - ptr.px, e.clientY - ptr.py) < 1.5) return;
      aim(e.clientX, e.clientY);
      ptr.on = true;
      stir();
      if (drag) {
        drag.tx = ptr.x + drag.ox;
        drag.tz = ptr.z + drag.oz;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (
        root.classList.contains('auth-open') ||
        root.classList.contains('lib-open') ||
        root.classList.contains('room-open') ||
        root.classList.contains('explore-open') ||
        root.classList.contains('admin-open')
      )
        return;
      aim(e.clientX, e.clientY);
      ptr.on = true;
      ptr.down = { x: e.clientX, y: e.clientY };
      stir();
      if (focus) return;
      const p = pondness > 0.9 ? overPrint() : null;
      if (p) {
        drag = p;
        p.ox = p.x - ptr.x;
        p.oz = p.z - ptr.z;
        p.tx = p.x;
        p.tz = p.z;
        canvas.setPointerCapture?.(e.pointerId);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      aim(t.clientX, t.clientY);
      if (pondness > 0.9 && !focus && overPrint()) e.preventDefault();
    };

    function release(e?: PointerEvent) {
      const d = ptr.down;
      const p = drag;
      drag = null;
      ptr.down = null;
      if (p) {
        const q = Math.min(1, (R - 1.1) / (Math.hypot(p.tx, p.tz) || 1));
        p.hx = p.tx * q;
        p.hz = p.tz * q;
        const v = Math.min(1, 1.5 / (Math.hypot(p.vx, p.vz) || 1));
        p.vx *= v;
        p.vz *= v;
      }
      if (!d || !e) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
      if (focus) {
        if (focus.t >= 1 && !focusHit()) putBack();
        return;
      }
      if (p) {
        if (p.customId) catchCustom(p);
        else catchIt(p.i);
        return;
      }
      if (pondness > 0.9 && ptr.inPond) {
        feed(ptr.x, ptr.z);
        tipOnce(
          'fed',
          'They’re hungry. Click anywhere on the water to feed them again.',
        );
      } else if (pickWall() >= 0) {
        knockOff(wallId);
        wallId = -1;
      }
    }

    const onPointerCancel = () => release();
    const onPointerLeave = () => {
      ptr.on = false;
    };
    const onKeyCapture = () => {
      byKey = true;
    };
    const onPtrCapture = () => {
      byKey = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        root.classList.contains('auth-open') ||
        root.classList.contains('lib-open') ||
        root.classList.contains('room-open') ||
        root.classList.contains('explore-open') ||
        root.classList.contains('admin-open')
      )
        return;
      if (e.key === 'Escape' && focus) putBack();
      if (!e.metaKey && !e.ctrlKey) stir();
    };

    window.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('keydown', onKeyCapture, true);
    window.addEventListener('pointerdown', onPtrCapture, true);
    window.addEventListener('keydown', onKeyDown);

    cleanupFns.push(() => {
      window.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('keydown', onKeyCapture, true);
      window.removeEventListener('pointerdown', onPtrCapture, true);
      window.removeEventListener('keydown', onKeyDown);
    });

    /* ---------- layout ---------- */
    function resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      flies.material.uniforms.uPx.value = (dpr * h) / 900;
      portrait = w / h < 1;
      const jx = JX + (portrait ? 1.15 : 0);
      HAND.x = jx + 0.768 * JW;
      jetty.position.x = jx + JW / 2;
      jsh.position.x = jetty.position.x + 0.35;
      restH = portrait ? clamp(3.7 / (0.5206 * camera.aspect), 12, 18) : 12;
      (portrait ? PORT_POSITIONS : LAND_POSITIONS).forEach(([x, z], i) => {
        const p = prints[i];
        p.hx = x;
        p.hz = z;
        if (!p.placed) {
          p.x = x;
          p.z = z;
          p.placed = true;
        }
      });
    }
    window.addEventListener('resize', resize);
    cleanupFns.push(() => window.removeEventListener('resize', resize));
    resize();

    /* ---------- loop ---------- */
    let scrollP = 0;
    let prevT = performance.now();
    let T = 0;
    let slow = 0;
    let frames = 0;
    let rainAcc = 0;
    let lift = 0;
    let lastClock = '0:00';

    const cUp = new THREE.Vector3();
    const look = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const tgt = new THREE.Vector3();
    const qT = new THREE.Quaternion();
    const qE = new THREE.Euler();
    const pan = new THREE.Vector2();
    const rodMid = new THREE.Vector3();
    const bobV = new THREE.Vector3();
    const lineMid = new THREE.Vector3();

    function moveCamera(dt: number) {
      const want = clamp(
        window.scrollY / Math.max(1, root.scrollHeight - window.innerHeight),
      );
      scrollP = REDUCED ? want : damp(scrollP, want, 5, dt);
      const p = scrollP;
      const k = p * p * (3 - 2 * p);
      const open = 1 - k;
      pondness = clamp((p - 0.8) / 0.18);
      pan.x = damp(pan.x, ptr.on && !REDUCED ? ptr.nx : 0, 2, dt);
      pan.y = damp(pan.y, ptr.on && !REDUCED ? ptr.ny : 0, 2, dt);
      const a = REDUCED ? 0 : open * 5.2;
      const off = REDUCED ? 0 : open * 3.4;
      camera.position.set(
        Math.cos(a * 0.8 + 2.2) * off + pan.x * 0.45,
        lerp(restH, TOP_Y, open),
        Math.sin(a * 0.8 + 2.2) * off - pan.y * 0.35,
      );
      cUp.set(Math.sin(a), 0, -Math.cos(a));
      camera.up.copy(cUp);
      look.set(
        -camera.position.x * 0.25 * open,
        0,
        -camera.position.z * 0.25 * open,
      );
      camera.lookAt(look);
      camera.updateMatrixWorld();
      root.classList.toggle('down', p > 0.05);
      root.classList.toggle('pond', p > 0.93);
    }

    let lastHoldVh = 5;
    function holdTarget() {
      const d = 5;
      const vh = 2 * d * 0.5206;
      const vw = vh * camera.aspect;
      lastHoldVh = vh;
      camera.matrixWorld.extractBasis(right, up, fwd);
      fwd.negate();
      const w = portrait
        ? vw * 0.9
        : Math.min(vw * 0.6, (vh * 0.8 * 16) / 9);
      const ox = portrait ? 0 : -vw * 0.5 + w * 0.5 + vw * 0.045;
      const oy = portrait ? vh * 0.16 : vh * 0.03;
      tgt
        .copy(camera.position)
        .addScaledVector(fwd, d)
        .addScaledVector(right, ox)
        .addScaledVector(up, oy);
      qT.copy(camera.quaternion).multiply(
        new THREE.Quaternion().setFromEuler(
          qE.set(REDUCED ? 0 : -pan.y * 0.12, REDUCED ? 0 : pan.x * 0.16, 0),
        ),
      );
      return w;
    }

    const flatQ = (rz: number) =>
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, rz));

    function updatePrints(dt: number, t: number) {
      const list = allPrints();
      const moving = ptr.on && ptr.inPond && pondness > 0.9 && !focus;
      hover = moving && !drag ? overPrint() : drag;
      for (const p of list) {
        p.hov = damp(p.hov, p === hover ? 1 : 0, 9, dt);
        p.u.uHov.value = p.hov;
        const visInMode = isVisibleInMode(p);
        if (p.state === 'float') {
          if (!visInMode) {
            p.m.visible = false;
            p.sh.visible = false;
            continue;
          }
          p.m.visible = true;
          if (p === drag) {
            const nx = damp(p.x, p.tx, 9, dt);
            const nz = damp(p.z, p.tz, 9, dt);
            p.vx = (nx - p.x) / dt;
            p.vz = (nz - p.z) / dt;
            const r = Math.hypot(nx, nz);
            const m = Math.min(1, (R - 1) / (r || 1));
            p.x = nx * m;
            p.z = nz * m;
            if (Math.hypot(p.vx, p.vz) > 0.8) ripple(p.x, p.z, 0.55, 0.05);
          } else {
            p.vx +=
              (p.hx + Math.sin(t * 0.13 + p.i * 2) * 0.22 - p.x) *
              0.16 *
              dt *
              4;
            p.vz +=
              (p.hz + Math.cos(t * 0.11 + p.i * 3) * 0.2 - p.z) *
              0.16 *
              dt *
              4;
            for (const o of list) {
              if (o !== p && o.state === 'float' && isVisibleInMode(o)) {
                const dx = p.x - o.x;
                const dz = p.z - o.z;
                const d = Math.hypot(dx, dz * 1.5);
                if (d < 2 && d > 0.01) {
                  p.vx += (dx / d) * (2 - d) * 5 * dt;
                  p.vz += (dz / d) * (2 - d) * 5 * dt;
                }
              }
            }
            if (moving && !drag && ptr.speed > 3) {
              const dx = p.x - ptr.x;
              const dz = p.z - ptr.z;
              const d = Math.hypot(dx, dz);
              if (d < 1.5 && d > 0.9) {
                p.vx += (dx / d) * 1.6 * dt;
                p.vz += (dz / d) * 1.6 * dt;
                p.vr += dx * 0.25 * dt;
              }
            }
            const f = Math.exp(-1.5 * dt);
            p.vx *= f;
            p.vz *= f;
            p.vr *= f;
            p.x += p.vx * dt;
            p.z += p.vz * dt;
            const r = Math.hypot(p.x, p.z);
            if (r > R - 1) {
              p.x *= (R - 1) / r;
              p.z *= (R - 1) / r;
            }
          }
          if (p.isVinyl && playingCustomId === p.customId && !REDUCED) {
            p.spinAngle = (p.spinAngle ?? 0) - dt * 0.48;
          }
          const baseScale = p.isVinyl
            ? VINYL_BASE_SCALE
            : p.customId
              ? PW * 0.94
              : PW;
          p.rz += p.vr * dt;
          p.m.position.set(p.x, 0.09 + (p.i % 15) * 0.003 + p.hov * 0.12, p.z);
          p.m.rotation.set(
            -Math.PI / 2,
            0,
            p.isVinyl
              ? (p.spinAngle ?? 0)
              : p.rz + Math.sin(t * 0.3 + p.i) * 0.05,
          );
          p.m.scale.setScalar(baseScale * (1 + p.hov * 0.06));
          p.sh.visible = true;
          p.sh.position.set(p.x + 0.16, -0.5, p.z + 0.2);
          p.sh.rotation.z = p.m.rotation.z;
          continue;
        }
        if (p.state === 'basket' || !p.from) continue;
        const speed =
          p.state === 'up' ? (REDUCED ? 5 : 0.78) : REDUCED ? 5 : 1.25;
        p.t = Math.min(1, p.t + dt * speed);
        const k = clamp(p.t);
        const e = ease(k);
        p.sh.visible = false;
        if (p.state === 'up') {
          const w = holdTarget();
          const targetScale = p.isVinyl
            ? Math.min(w * 0.64, lastHoldVh * 0.7)
            : w;
          if (p.isVinyl && playingCustomId === p.customId && !REDUCED) {
            p.spinAngle = (p.spinAngle ?? 0) - dt * 0.48;
          }
          if (!p.splash && p.t >= 0) {
            p.splash = true;
            for (let i = 0; i < 5; i++) {
              ripple(
                p.x + rand(-0.7, 0.7),
                p.z + rand(-0.4, 0.4),
                0.5,
                0.3,
              );
            }
            sound.plop(0.6);
          }
          if (k > 0.1 && k < 0.75 && !p.fromBasket && Math.random() < 0.3) {
            ripple(p.x + rand(-0.6, 0.6), p.z + rand(-0.4, 0.4), 0.14, 0.16);
          }
          p.m.position.lerpVectors(p.from.pos, tgt, e);
          if (p.isVinyl) {
            spinQ.setFromAxisAngle(Z_AXIS, p.spinAngle ?? 0);
            const targetQ = qT.clone().multiply(spinQ);
            p.m.quaternion.copy(p.from.q).slerp(targetQ, e);
          } else {
            p.m.quaternion.copy(p.from.q).slerp(qT, e);
          }
          p.m.scale.setScalar(lerp(p.from.s, targetScale, e));
          p.u.uUp.value = e;
          p.u.uBend.value = Math.sin(k * Math.PI) * (p.isVinyl ? 0.55 : 1.1);
          if (k >= 0.72 && !root.classList.contains('shown')) {
            root.classList.add('shown');
            cb.onFocusKeepButton(byKey);
          }
          if (k >= 1 && ptr.on) {
            const h = ray.intersectObject(p.m, false)[0];
            if (h?.uv) p.u.uPtr.value.lerp(h.uv, 0.35);
            p.touch = damp(p.touch, h && still < 0.6 ? 1 : 0, 3, dt);
            p.u.uTouch.value = p.touch;
          }
          p.m.renderOrder = 30;
          p.m.material.depthTest = false;
        } else if (p.state === 'keep') {
          holdTarget();
          const vh = 5.2;
          const vw = vh * camera.aspect;
          tgt
            .copy(camera.position)
            .addScaledVector(fwd, 5)
            .addScaledVector(right, -vw * 0.4)
            .addScaledVector(up, -vh * 0.42);
          p.m.position.lerpVectors(p.from.pos, tgt, e);
          p.m.scale.setScalar(lerp(p.from.s, 0.05, e));
          if (k >= 1) {
            p.state = 'basket';
            p.m.visible = false;
            p.u.uUp.value = 0;
          }
        } else if (p.state === 'return') {
          const restScale = p.isVinyl
            ? VINYL_BASE_SCALE
            : p.customId
              ? PW * 0.94
              : PW;
          tgt.set(p.x, 0.1, p.z);
          p.m.position.lerpVectors(p.from.pos, tgt, e);
          p.m.quaternion
            .copy(p.from.q)
            .slerp(flatQ(p.isVinyl ? (p.spinAngle ?? 0) : p.rz), e);
          p.m.scale.setScalar(lerp(p.from.s, restScale, e));
          p.u.uUp.value = 1 - e;
          p.u.uBend.value = Math.sin(k * Math.PI) * (p.isVinyl ? -0.45 : -0.8);
          if (k >= 1) {
            p.state = 'float';
            p.m.renderOrder = 6;
            p.m.material.depthTest = true;
            p.u.uBend.value = 0;
            p.touch = 0;
            p.u.uTouch.value = 0;
            for (let i = 0; i < 4; i++) {
              ripple(
                p.x + rand(-0.7, 0.7),
                p.z + rand(-0.4, 0.4),
                0.55,
                0.34,
              );
            }
            sound.plop(0.5);
          }
        }
      }
    }

    function updateLilies(dt: number, t: number) {
      for (const l of lilies) {
        l.vx += (l.hx - l.x) * 1.1 * dt;
        l.vz += (l.hz - l.z) * 1.1 * dt;
        const push = (x: number, z: number, r: number, f: number) => {
          const dx = l.x - x;
          const dz = l.z - z;
          const d = Math.hypot(dx, dz);
          if (d < r && d > 0.01) {
            l.vx += (dx / d) * (r - d) * f * dt;
            l.vz += (dz / d) * (r - d) * f * dt;
          }
        };
        if (ptr.on && ptr.inPond && pondness > 0.9 && !focus) {
          push(ptr.x, ptr.z, 0.5 + l.s * 0.5, clamp(ptr.speed, 0, 8) * 1.6);
        }
        for (const p of allPrints()) {
          if (p.state === 'float' && p.m.visible) push(p.x, p.z, 0.75 + l.s * 0.4, 5);
        }
        const f = Math.exp(-1.3 * dt);
        l.vx *= f;
        l.vz *= f;
        l.x += l.vx * dt;
        l.z += l.vz * dt;
        const r = Math.hypot(l.x, l.z);
        if (r > R - l.s * 0.3) {
          l.x *= (R - l.s * 0.3) / r;
          l.z *= (R - l.s * 0.3) / r;
        }
        l.m.position.x = l.x;
        l.m.position.z = l.z;
        l.m.rotation.z = l.sh.rotation.z =
          l.rz + Math.sin(t * 0.25 + l.hx) * 0.08 + l.vx * 0.12;
        l.sh.position.x = l.x + 0.14;
        l.sh.position.z = l.z + 0.18;
      }
    }

    function updateRod(dt: number, t: number) {
      let tx = 1.1 + Math.sin(t * 0.4) * 0.4;
      let tz = -1.5 + Math.cos(t * 0.3) * 0.4;
      const follow = ptr.on && ptr.inPond && pondness > 0.9;
      if (focus && !focus.fromBasket) {
        tx = focus.x;
        tz = focus.z;
      } else if (follow && !focus) {
        tx = ptr.x;
        tz = ptr.z;
      }
      const k = follow || focus ? 16 : 3;
      bob.x = damp(bob.x, tx, k, dt);
      bob.z = damp(bob.z, tz, k, dt);
      bobV.set(bob.x, 0.2, bob.z);
      if (focus && !focus.fromBasket && focus.t > 0) {
        bobV.copy(focus.m.position);
      }
      const dx = bob.x - HAND.x;
      const dz = bob.z - HAND.z;
      const d = Math.hypot(dx, dz) || 1;
      const reach = Math.min(3.1, d * 0.72);
      const pull = focus ? Math.sin(clamp(focus.t + 0.35) * Math.PI) : 0;
      rodTip.x = damp(rodTip.x, HAND.x + (dx / d) * reach - pull * 0.5, 8, dt);
      rodTip.z = damp(rodTip.z, HAND.z + (dz / d) * reach - 0.25, 8, dt);
      rodTip.y = 2.1 + pull;
      rodMid.lerpVectors(HAND, rodTip, 0.6);
      rodMid.z -= 0.28 + pull * 0.4;
      rodMid.y += 0.5;
      const back = new THREE.Vector3()
        .subVectors(HAND, rodMid)
        .normalize()
        .multiplyScalar(0.55)
        .add(HAND);
      rod.userData.draw(bez(back, rodMid, rodTip), (s) => lerp(0.042, 0.012, s));
      lineMid.lerpVectors(rodTip, bobV, 0.5);
      lineMid.x += 0.18;
      lineMid.z -= 0.2;
      line.userData.draw(bez(rodTip, lineMid, bobV), () => 0.0085);
      const show = !(focus && focus.t > 0.55);
      line.visible = show;
      bobber.visible = !focus;
      bobber.position.set(
        bob.x,
        0.16 + (hover ? 0.2 : 0) + Math.sin(t * 2) * 0.012,
        bob.z,
      );
      bobber.scale.setScalar(damp(bobber.scale.x, hover ? 1.5 : 1, 10, dt));
    }

    function frame(now: number) {
      if (disposed) return;
      const raw = (now - prevT) / 1000;
      prevT = now;
      const dt = clamp(raw, 0.001, 0.05);
      T += dt;
      G.uTime.value = T;
      still = pondness > 0.9 ? still + dt : 0;

      if (++frames > 60 && raw < 0.5) {
        slow = damp(slow, raw, 1, dt);
        if (frames % 90 === 0 && slow > 0.026 && dpr > 1) {
          dpr = Math.max(1, dpr - 0.4);
          resize();
        }
      }

      dayShown = damp(dayShown, dayT, 2.2, dt);
      applyDay(dayShown);
      G.uDim.value = damp(G.uDim.value, focus ? 0.3 : 1, 4, dt);
      moveCamera(dt);
      if (ptr.on) aim(ptr.px, ptr.py);

      const sp = Math.hypot(ptr.x - lx, ptr.z - lz) / dt;
      ptr.speed = damp(ptr.speed, still < 0.1 ? Math.min(sp, 30) : 0, 10, dt);
      if (ptr.on && pondness > 0.9 && !focus && ptr.inPond && still < 0.1) {
        const d = Math.hypot(ptr.x - lx, ptr.z - lz);
        const n = Math.min(5, Math.ceil(d / 0.25));
        for (let i = 1; i <= n && d > 0.02; i++) {
          ripple(
            lerp(lx, ptr.x, i / n),
            lerp(lz, ptr.z, i / n),
            0.26,
            0.05,
          );
        }
      }
      lx = ptr.x;
      lz = ptr.z;

      G.uClear.value = damp(
        G.uClear.value,
        clamp((still - 0.8) / 3),
        still < 0.5 ? 1.2 : 1.6,
        dt,
      );
      if (raining) {
        rainAcc += dt * 38;
        while (rainAcc > 1) {
          rainAcc--;
          const a = rand(0, 6.28);
          const r = Math.sqrt(Math.random()) * R;
          ripple(Math.cos(a) * r, Math.sin(a) * r, 0.2, 0.34);
        }
      }

      if (wallRevealDirty) {
        wallRevealElapsed += dt;
        const rawP = clamp(wallRevealElapsed / wallRevealDur);
        const easedP =
          wallRevealTo > wallRevealFrom
            ? 1 - Math.pow(1 - rawP, 2.2)
            : rawP * rawP * (3 - 2 * rawP);
        wallReveal = lerp(wallRevealFrom, wallRevealTo, easedP);
        applyWallReveal(wallReveal);
        if (rawP >= 1) {
          wallReveal = wallRevealTo;
          wallRevealDirty = false;
        }
      }

      const wallOn =
        wallReveal < 0.05 &&
        ptr.on &&
        !focus &&
        !(pondness > 0.9 && ptr.inPond);
      if (wallOn && frames % 2 === 0) pickWall();
      if (!wallOn) wallId = -1;
      lift = damp(lift, wallOn && wallId >= 0 ? 1 : 0, 6, dt);
      wallMat.uniforms.uLift.value = lift;

      swim(dt, T);
      updatePrints(dt, T);
      updateLilies(dt, T);
      updateRod(dt, T);
      updateFalling(dt, T);

      canvas.style.cursor = focus
        ? 'default'
        : drag
          ? 'grabbing'
          : pondness > 0.9 && ptr.inPond
            ? 'none'
            : wallId >= 0
              ? 'pointer'
              : 'default';

      if (frames % 12 === 0 && pondness > 0.9) {
        const c = formatClock(still);
        if (c !== lastClock) {
          lastClock = c;
          cb.onStill(c);
        }
        if (!focus && still > 6) {
          tipOnce(
            'still',
            'Good. The water clears and the koi come closer when you hold still.',
          );
        } else if (hover && !drag) {
          tipOnce('hover', 'Click to catch it, or drag it around.');
        }
      }

      stepSim();
      water.material.uniforms.uH.value = simA.texture;
      renderer.setRenderTarget(underRT);
      renderer.render(under, underCam);
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      sound.time(G.uNight.value);
    }

    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);
    root.classList.add('ready');
    renderer.setAnimationLoop(frame);

    window.__still = {
      prints,
      koi,
      catchIt,
      keepIt,
      putBack,
      knockOff,
      food,
      setDay,
      project: (i: number) => {
        const v = activePrints[i].m.position.clone().project(camera);
        return [
          ((v.x + 1) / 2) * window.innerWidth,
          ((1 - v.y) / 2) * window.innerHeight,
        ];
      },
      info: () => ({
        pondness,
        still,
        dpr,
        ms: slow * 1000,
        kept: [...kept],
        falling: falling.length,
        food: food.length,
        calls: renderer.info.render.calls,
      }),
    };
  })();

  return {
    catchIt: (i: number) => activeCatchIt(i),
    focusCustomItem: (id: string) => activeFocusCustom(id),
    keepIt: () => activeKeepIt(),
    putBack: () => activePutBack(),
    setDay,
    setMode: (mode: PondMode) => {
      activeMode = mode;
      activeSetMode(mode);
    },
    setCustomItems: (items: CustomFloatingItem[]) => {
      pendingCustomItems = items;
      activeSetCustomItems(items);
    },
    setPlayingCustomId: (id: string | null) => {
      activeSetPlayingCustomId(id);
    },
    setWallReveal: (open: boolean, durationMs?: number) => {
      activeSetWallReveal(open, durationMs);
    },
    getWallAtlasCanvas: () => activeGetWallAtlasCanvas(),
    getWallCardSnapshots: () => activeGetWallCardSnapshots(),
    toggleRain: () => {
      raining = !raining;
      sound.rain(raining);
      return raining;
    },
    toggleSound: () => {
      const on = sound.toggle();
      if (focus && !focus.customId) sound.amb(MOMENTS[focus.i].amb);
      return on;
    },
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      if (ambTimer !== null) clearTimeout(ambTimer);
      cleanupFns.forEach((fn) => fn());
      sound.dispose();
      root.classList.remove('ready', 'down', 'pond', 'focus', 'shown');
      root.style.overflow = '';
      targetsToDispose.forEach((t) => t.dispose());
      texturesToDispose.forEach((t) => t.dispose());
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
      renderer.dispose();
    },
  };
}
