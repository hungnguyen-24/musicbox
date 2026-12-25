import { useEffect, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import type {
  CameraPreset,
  Participant,
  ReactionEvent,
  TableOrder,
} from '../../shared/types';

export interface Stage3DProps {
  participants: Participant[];
  tableOrders: TableOrder[];
  cameraPreset: CameraPreset;
  audioLevel: number; // 0..1
  isPlaying: boolean;
  previewMode?: boolean;
  reactions?: ReactionEvent[];
  lastOrderBurst?: TableOrder | null;
  // Dynamic LED stage marquee title (REQ-012) — optional for backward compatibility
  currentTrackTitle?: string | null;
  // Real 16:9 YouTube overlay projected directly onto the 3D LED stage screen (REQ-003, REQ-004)
  stageScreenElementRef?: RefObject<HTMLDivElement | null>;
  stageScreenActive?: boolean;
  // Fireworks burst trigger when a singer achieves high vocal score (REQ-014)
  celebrationNonce?: number;
}

const STAGE_SCREEN_WIDTH_PX = 960;
const STAGE_SCREEN_HEIGHT_PX = 540;
const STAGE_SCREEN_CENTER_Y = 4.05;
const STAGE_SCREEN_Z = -6.36;
const STAGE_SCREEN_HALF_W = 4.64; // 9.28m wide
const STAGE_SCREEN_HALF_H = 2.61; // 5.22m tall (exact 16:9)

const VIP_TABLE_Z = 0.75;

const SEATED_SLOTS: ReadonlyArray<{
  x: number;
  z: number;
  rotY: number;
  standX: number;
  standZ: number;
}> = [
  // Left sofa middle (right next to VIP drink table)
  { x: -3.15, z: 0.85, rotY: Math.PI / 2 - 0.25, standX: -2.65, standZ: 0.85 },
  // Right sofa middle (right next to VIP drink table)
  { x: 3.15, z: 0.85, rotY: -Math.PI / 2 + 0.25, standX: 2.65, standZ: 0.85 },
  // Left sofa wing near stage
  { x: -3.15, z: -0.35, rotY: Math.PI / 2 - 0.18, standX: -2.65, standZ: -0.35 },
  // Right sofa wing near stage
  { x: 3.15, z: -0.35, rotY: -Math.PI / 2 + 0.18, standX: 2.65, standZ: -0.35 },
  // Back sofa inner seats (facing drink table & 3D screen)
  { x: -0.7, z: 3.0, rotY: Math.PI + 0.08, standX: -0.7, standZ: 2.52 },
  { x: 0.7, z: 3.0, rotY: Math.PI - 0.08, standX: 0.7, standZ: 2.52 },
  // Left & Right front-edge wing seats
  { x: -3.15, z: 2.05, rotY: Math.PI / 2 - 0.38, standX: -2.65, standZ: 2.05 },
  { x: 3.15, z: 2.05, rotY: -Math.PI / 2 + 0.38, standX: 2.65, standZ: 2.05 },
  // Back sofa outer seats
  { x: -1.95, z: 3.0, rotY: Math.PI + 0.22, standX: -1.95, standZ: 2.52 },
  { x: 1.95, z: 3.0, rotY: Math.PI - 0.22, standX: 1.95, standZ: 2.52 },
  // Additional lounge spots
  { x: -4.2, z: 1.45, rotY: Math.PI / 2 - 0.25, standX: -3.7, standZ: 1.45 },
  { x: 4.2, z: 1.45, rotY: -Math.PI / 2 + 0.25, standX: 3.7, standZ: 1.45 },
];

/**
 * Tính ma trận CSS `matrix3d(...)` chiếu phối cảnh 4 góc màn hình 3D sang khung 960×540.
 */
// @trace: REQ-003, REQ-004
function computeHomographyMatrix3d(
  w: number,
  h: number,
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number]
): string | null {
  const [x0, y0] = p0;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const [x3, y3] = p3;

  const dx1 = x1 - x3;
  const dx2 = x2 - x3;
  const dx3 = x0 - x1 + x3 - x2;
  const dy1 = y1 - y3;
  const dy2 = y2 - y3;
  const dy3 = y0 - y1 + y3 - y2;

  const det = dx1 * dy2 - dx2 * dy1;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-4) return null;

  const gu = (dx3 * dy2 - dx2 * dy3) / det;
  const ku = (dx1 * dy3 - dx3 * dy1) / det;

  const a = (x1 - x0 + gu * x1) / w;
  const b = (x2 - x0 + ku * x2) / h;
  const c = x0;
  const d = (y1 - y0 + gu * y1) / w;
  const e = (y2 - y0 + ku * y2) / h;
  const f = y0;
  const g = gu / w;
  const k = ku / h;

  const vals = [a, d, 0, g, b, e, 0, k, 0, 0, 1, 0, c, f, 0, 1];
  if (vals.some((v) => !Number.isFinite(v))) return null;
  return `matrix3d(${vals.map((v) => v.toFixed(6)).join(',')})`;
}

const PREVIEW_PARTICIPANTS: Participant[] = [
  {
    id: 'preview-1',
    name: 'Minh Anh',
    gender: 'female',
    color: '#ec4899',
    isHost: true,
    isSinging: true,
    isMuted: false,
    forceMuted: false,
    micLevel: 0.72,
    joinedAt: 1,
  },
  {
    id: 'preview-2',
    name: 'Hoàng Nam',
    gender: 'male',
    color: '#22d3ee',
    isHost: false,
    isSinging: false,
    isMuted: true,
    forceMuted: false,
    micLevel: 0,
    joinedAt: 2,
  },
  {
    id: 'preview-3',
    name: 'Khánh Vy',
    gender: 'female',
    color: '#a855f7',
    isHost: false,
    isSinging: false,
    isMuted: true,
    forceMuted: false,
    micLevel: 0,
    joinedAt: 3,
  },
  {
    id: 'preview-4',
    name: 'Tuấn Kiệt',
    gender: 'male',
    color: '#34d399',
    isHost: false,
    isSinging: false,
    isMuted: true,
    forceMuted: false,
    micLevel: 0,
    joinedAt: 4,
  },
];

const CAMERA_TARGETS: Record<
  Exclude<CameraPreset, 'orbit'>,
  { pos: [number, number, number]; look: [number, number, number] }
> = {
  stage: { pos: [0, 4.4, 9.1], look: [0, 2.65, -2.4] },
  lounge: { pos: [7.8, 5.1, 8.2], look: [0, 2.3, -1.8] },
  vip: { pos: [-4.8, 2.9, 5.4], look: [0, 1.8, -0.4] },
};

/**
 * Giải phóng triệt để geometry, material và texture của một nhánh Object3D
 * nhằm ngăn chặn rò rỉ bộ nhớ WebGL trong các phiên hát karaoke kéo dài.
 */
// @trace: REQ-003, REQ-012
function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.Sprite | THREE.Points | THREE.Line;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    const rawMat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (!rawMat) return;
    const materials = Array.isArray(rawMat) ? rawMat : [rawMat];
    for (const mat of materials) {
      const m = mat as THREE.Material & Record<string, unknown>;
      for (const key of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
        const tex = m[key];
        if (tex instanceof THREE.Texture) {
          tex.dispose();
        }
      }
      mat.dispose();
    }
  });
}

/**
 * Vẽ khung màn hình LED 3D trên sân khấu chính hiển thị tên bài hát & khung neon động.
 */
// @trace: REQ-003, REQ-012
function drawLedMarquee(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  title: string | null | undefined,
  isPlaying: boolean,
  audioLevel: number,
  timeSec: number
): void {
  ctx.clearRect(0, 0, width, height);

  // Dark cyber screen gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#090318');
  bg.addColorStop(0.5, '#170838');
  bg.addColorStop(1, '#090318');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal scanlines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let y = 0; y < height; y += 8) {
    ctx.fillRect(0, y, width, 2);
  }

  // Animated glowing neon border
  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 3.2) + audioLevel * 0.25;
  const borderGrad = ctx.createLinearGradient(0, 0, width, height);
  const shift = (timeSec * 0.15) % 1;
  borderGrad.addColorStop(0, shift < 0.5 ? '#ec4899' : '#22d3ee');
  borderGrad.addColorStop(0.5, '#a855f7');
  borderGrad.addColorStop(1, shift < 0.5 ? '#22d3ee' : '#ec4899');

  ctx.save();
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 10;
  ctx.shadowColor = isPlaying ? '#22d3ee' : '#a855f7';
  ctx.shadowBlur = Math.min(28, 12 * pulse);
  ctx.strokeRect(18, 18, width - 36, height - 36);
  ctx.restore();

  // Inner corner brackets
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.4)';
  ctx.lineWidth = 4;
  const bLen = 28;
  // Top-left
  ctx.beginPath();
  ctx.moveTo(34, 34 + bLen);
  ctx.lineTo(34, 34);
  ctx.lineTo(34 + bLen, 34);
  // Top-right
  ctx.moveTo(width - 34 - bLen, 34);
  ctx.lineTo(width - 34, 34);
  ctx.lineTo(width - 34, 34 + bLen);
  ctx.stroke();

  // Status badge pill
  const badgeText = title
    ? isPlaying
      ? '● NOW PLAYING'
      : '❚❚ PAUSED'
    : '● KTVGO VIP LOUNGE';
  ctx.fillStyle = title && isPlaying ? 'rgba(34, 211, 238, 0.2)' : 'rgba(168, 85, 247, 0.24)';
  ctx.strokeStyle = title && isPlaying ? '#22d3ee' : '#c084fc';
  ctx.lineWidth = 2.5;
  const pillW = 290;
  const pillH = 42;
  const pillX = (width - pillW) / 2;
  const pillY = 44;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 21);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = title && isPlaying ? '#67e8f9' : '#e9d5ff';
  ctx.font = 'bold 20px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, width / 2, pillY + pillH / 2 + 1);

  // Main marquee song title (auto-scroll smoothly if wider than viewport)
  const displayTitle = title?.trim() || 'Chọn bài hát để thắp sáng sân khấu 3D';
  ctx.save();
  ctx.beginPath();
  ctx.rect(52, 98, width - 104, 120);
  ctx.clip();

  ctx.font = '800 54px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ec4899';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#f8fafc';

  const maxVisibleW = width - 128;
  const measuredW = ctx.measureText(displayTitle).width;
  if (measuredW <= maxVisibleW) {
    ctx.textAlign = 'center';
    ctx.fillText(displayTitle, width / 2, 156);
  } else {
    ctx.textAlign = 'left';
    const gap = 120;
    const totalScroll = measuredW + gap;
    const offset = (timeSec * 68) % totalScroll;
    const startX = 64 - offset;
    ctx.fillText(displayTitle, startX, 156);
    ctx.fillText(displayTitle, startX + totalScroll, 156);
  }
  ctx.restore();

  // Audio-reactive glowing divider wave under title
  ctx.save();
  ctx.beginPath();
  const waveY = 236;
  const amp = 6 + audioLevel * 18;
  for (let x = 60; x <= width - 60; x += 12) {
    const norm = (x - 60) / (width - 120);
    const env = Math.sin(norm * Math.PI);
    const y = waveY + Math.sin(norm * 18 + timeSec * 5.2) * amp * env;
    if (x === 60) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 4;
  ctx.shadowColor = '#ec4899';
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.restore();
}

function createNameplateSprite(
  name: string,
  isHost: boolean,
  isMicOpen: boolean,
  color: string
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Pill background
    ctx.fillStyle = 'rgba(9, 5, 20, 0.84)';
    ctx.strokeStyle = isMicOpen ? '#22d3ee' : color;
    ctx.lineWidth = isMicOpen ? 5 : 4;
    const x = 16;
    const y = 12;
    const w = 288;
    const h = 48;
    const r = 24;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 25px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const prefix = `${isMicOpen ? '🎤 ' : ''}${isHost ? '👑 ' : ''}`;
    const label = `${prefix}${name}`.slice(0, 18);
    ctx.fillText(label, 160, 37);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.05, 0.46, 1);
  return sprite;
}

/**
 * Tạo model nhân vật 3D có khớp tay/chân rõ ràng:
 * - Mở mic (`!p.isMuted`): Đứng tại chỗ trước ghế sofa của mình, tay phải giơ cầm mic phát sáng
 * - Tắt mic (`p.isMuted`): Ngồi thư giãn tại đúng ghế sofa quanh bàn uống nước VIP
 */
// @trace: REQ-003, REQ-005
function createAvatarGroup(p: Participant): THREE.Group {
  const group = new THREE.Group();
  const neonColor = new THREE.Color(p.color || '#ec4899');
  const isMicOpen = !p.isMuted;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1a1033'),
    emissive: neonColor,
    emissiveIntensity: isMicOpen ? 0.68 : 0.34,
    metalness: 0.55,
    roughness: 0.28,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#160d2c'),
    emissive: neonColor,
    emissiveIntensity: isMicOpen ? 0.3 : 0.18,
    metalness: 0.45,
    roughness: 0.38,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f1f5f9'),
    emissive: neonColor,
    emissiveIntensity: 0.18,
    roughness: 0.35,
  });
  const neonBasic = new THREE.MeshBasicMaterial({ color: neonColor });

  if (isMicOpen) {
    // --- STANDING IN PLACE AT VIP SOFA (MIC ON) ---
    const ringGeo = new THREE.RingGeometry(0.46, 0.65, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: neonColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    ring.name = 'singRing';
    group.add(ring);

    // Upright legs
    const legGeo = new THREE.CapsuleGeometry(0.1, 0.52, 6, 12);
    const leftLeg = new THREE.Mesh(legGeo, limbMat);
    leftLeg.position.set(-0.14, 0.38, 0);
    const rightLeg = new THREE.Mesh(legGeo, limbMat);
    rightLeg.position.set(0.14, 0.38, 0);
    group.add(leftLeg, rightLeg);

    // Upright torso
    const torsoGeo =
      p.gender === 'female'
        ? new THREE.ConeGeometry(0.36, 0.78, 16)
        : new THREE.CapsuleGeometry(0.24, 0.44, 8, 16);
    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.position.y = 1.05;
    group.add(torso);

    // Glowing shoulder stripe
    const stripeGeo = new THREE.TorusGeometry(0.28, 0.03, 8, 24);
    stripeGeo.rotateX(Math.PI / 2);
    const stripe = new THREE.Mesh(stripeGeo, neonBasic);
    stripe.position.y = 1.32;
    group.add(stripe);

    // Left arm relaxed
    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 6, 10), limbMat);
    leftArm.position.set(-0.34, 1.08, 0.04);
    leftArm.rotation.z = 0.22;
    group.add(leftArm);

    // Right arm raised holding glowing microphone
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 6, 10), limbMat);
    rightArm.position.set(0.3, 1.24, 0.2);
    rightArm.rotation.set(-0.95, 0, -0.25);
    group.add(rightArm);

    const micStick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.025, 0.3, 10),
      new THREE.MeshBasicMaterial({ color: '#22d3ee' })
    );
    micStick.position.set(0.24, 1.44, 0.38);
    micStick.rotation.x = Math.PI / 4;
    const micHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ec4899' })
    );
    micHead.position.set(0.24, 1.54, 0.48);
    group.add(micStick, micHead);

    // Head & cyber visor
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 20, 20), headMat);
    head.position.y = 1.68;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.12), neonBasic);
    visor.position.set(0, 1.7, 0.2);
    group.add(head, visor);

    if (p.isHost) {
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.22, 5),
        new THREE.MeshStandardMaterial({
          color: '#facc15',
          emissive: '#f59e0b',
          emissiveIntensity: 0.7,
          metalness: 0.9,
          roughness: 0.15,
        })
      );
      crown.position.y = 2.04;
      group.add(crown);
    }

    const label = createNameplateSprite(p.name, p.isHost, true, p.color || '#ec4899');
    label.position.y = p.isHost ? 2.5 : 2.3;
    group.add(label);

    group.userData = {
      isMicOpen: true,
      isSinging: p.isSinging,
      micLevel: p.micLevel,
      baseY: 0,
    };
  } else {
    // --- SEATED ON VIP SOFA (MIC OFF) ---
    const ringGeo = new THREE.RingGeometry(0.32, 0.46, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: neonColor,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      })
    );
    ring.position.set(0, 0.03, 0.24);
    group.add(ring);

    // Seated torso resting on sofa cushion (y ≈ 0.48)
    const torsoGeo =
      p.gender === 'female'
        ? new THREE.ConeGeometry(0.34, 0.66, 16)
        : new THREE.CapsuleGeometry(0.23, 0.34, 8, 16);
    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.position.set(0, 0.78, -0.02);
    group.add(torso);

    // Glowing shoulder stripe
    const stripeGeo = new THREE.TorusGeometry(0.26, 0.028, 8, 24);
    stripeGeo.rotateX(Math.PI / 2);
    const stripe = new THREE.Mesh(stripeGeo, neonBasic);
    stripe.position.set(0, 1.04, -0.02);
    group.add(stripe);

    // Horizontal thighs extending forward over sofa edge
    const thighGeo = new THREE.CapsuleGeometry(0.095, 0.34, 6, 12);
    const leftThigh = new THREE.Mesh(thighGeo, limbMat);
    leftThigh.rotation.x = Math.PI / 2;
    leftThigh.position.set(-0.14, 0.48, 0.22);
    const rightThigh = new THREE.Mesh(thighGeo, limbMat);
    rightThigh.rotation.x = Math.PI / 2;
    rightThigh.position.set(0.14, 0.48, 0.22);
    group.add(leftThigh, rightThigh);

    // Vertical lower legs dropping down to the floor
    const shinGeo = new THREE.CapsuleGeometry(0.085, 0.36, 6, 12);
    const leftShin = new THREE.Mesh(shinGeo, limbMat);
    leftShin.position.set(-0.14, 0.24, 0.44);
    const rightShin = new THREE.Mesh(shinGeo, limbMat);
    rightShin.position.set(0.14, 0.24, 0.44);
    group.add(leftShin, rightShin);

    // Relaxed arms resting near lap
    const armGeo = new THREE.CapsuleGeometry(0.065, 0.3, 6, 10);
    const leftArm = new THREE.Mesh(armGeo, limbMat);
    leftArm.position.set(-0.3, 0.82, 0.14);
    leftArm.rotation.x = -0.55;
    const rightArm = new THREE.Mesh(armGeo, limbMat);
    rightArm.position.set(0.3, 0.82, 0.14);
    rightArm.rotation.x = -0.55;
    group.add(leftArm, rightArm);

    // Head & cyber visor
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 20, 20), headMat);
    head.position.set(0, 1.36, 0);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.12), neonBasic);
    visor.position.set(0, 1.38, 0.2);
    group.add(head, visor);

    if (p.isHost) {
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(0.15, 0.2, 5),
        new THREE.MeshStandardMaterial({
          color: '#facc15',
          emissive: '#f59e0b',
          emissiveIntensity: 0.7,
          metalness: 0.9,
          roughness: 0.15,
        })
      );
      crown.position.set(0, 1.72, 0);
      group.add(crown);
    }

    const label = createNameplateSprite(p.name, p.isHost, false, p.color || '#ec4899');
    label.position.set(0, p.isHost ? 2.12 : 1.94, 0);
    group.add(label);

    group.userData = {
      isMicOpen: false,
      isSinging: false,
      micLevel: 0,
      baseY: 0,
    };
  }

  return group;
}

function createOrderProp(order: TableOrder): THREE.Group {
  const group = new THREE.Group();
  const color = new THREE.Color(order.color || '#22d3ee');
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.75,
    roughness: 0.2,
    metalness: 0.4,
  });

  switch (order.meshKind) {
    case 'tower': {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.72, 14), mat);
      cyl.position.y = 0.36;
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.2, 0.08, 14),
        new THREE.MeshStandardMaterial({ color: '#1e1b4b', metalness: 0.8, roughness: 0.2 })
      );
      base.position.y = 0.04;
      group.add(base, cyl);
      break;
    }
    case 'cocktail': {
      const glass = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 12), mat);
      glass.rotation.x = Math.PI;
      glass.position.y = 0.28;
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.2, 8),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      );
      stem.position.y = 0.1;
      group.add(stem, glass);
      break;
    }
    case 'roses': {
      for (let i = 0; i < 3; i++) {
        const bud = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09, 0), mat);
        bud.position.set((i - 1) * 0.1, 0.26 + (i === 1 ? 0.06 : 0), i === 1 ? 0.05 : -0.02);
        group.add(bud);
      }
      break;
    }
    case 'fruit': {
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.2, 0.04, 16),
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.7, roughness: 0.2 })
      );
      plate.position.y = 0.02;
      group.add(plate);
      const colors = ['#ec4899', '#34d399', '#facc15'];
      colors.forEach((c, idx) => {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.07, 10, 10),
          new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 })
        );
        orb.position.set(Math.cos(idx * 2.1) * 0.09, 0.1, Math.sin(idx * 2.1) * 0.09);
        group.add(orb);
      });
      break;
    }
    default: {
      const box = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), mat);
      box.position.y = 0.2;
      group.add(box);
      break;
    }
  }
  return group;
}

/**
 * Fallback 2D Canvas khi thiết bị không hỗ trợ WebGL hoặc mất GPU context.
 */
// @trace: REQ-003, REQ-012
function Stage2DFallback({
  participants,
  audioLevel,
  isPlaying,
  currentTrackTitle,
  stageScreenElementRef,
  stageScreenActive = false,
}: {
  participants: Participant[];
  audioLevel: number;
  isPlaying: boolean;
  currentTrackTitle?: string | null;
  stageScreenElementRef?: RefObject<HTMLDivElement | null>;
  stageScreenActive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelRef = useRef(audioLevel);
  const playRef = useRef(isPlaying);

  useEffect(() => {
    if (!stageScreenActive || !stageScreenElementRef?.current) return;
    const position2D = () => {
      const el = stageScreenElementRef.current;
      if (!el) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const maxW = Math.min(vw * 0.72, vh * 0.56 * (16 / 9));
      const scale = Math.max(0.25, maxW / STAGE_SCREEN_WIDTH_PX);
      const tx = (vw - STAGE_SCREEN_WIDTH_PX * scale) / 2;
      const ty = Math.max(96, vh * 0.17);
      el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    };
    position2D();
    window.addEventListener('resize', position2D);
    return () => window.removeEventListener('resize', position2D);
  }, [stageScreenActive, stageScreenElementRef]);

  useEffect(() => {
    levelRef.current = audioLevel;
    playRef.current = isPlaying;
  }, [audioLevel, isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const resize = () => {
      canvas.width = canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2);
      canvas.height = canvas.clientHeight * Math.min(window.devicePixelRatio || 1, 2);
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = (time: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const t = time * 0.002;
      const pulse = playRef.current ? 0.25 + levelRef.current * 0.75 + Math.sin(t * 2.4) * 0.12 : 0.15;

      const grad = ctx.createRadialGradient(w / 2, h * 0.2, 20, w / 2, h * 0.5, Math.max(w, h) * 0.75);
      grad.addColorStop(0, '#3b0764');
      grad.addColorStop(0.5, '#130728');
      grad.addColorStop(1, '#090514');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Floor perspective grid
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.lineWidth = 1.5;
      const horizon = h * 0.58;
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(w / 2 + i * (w * 0.04), horizon);
        ctx.lineTo(w / 2 + i * (w * 0.16), h);
        ctx.stroke();
      }
      for (let r = 0; r < 6; r++) {
        const y = horizon + Math.pow(r / 6, 1.5) * (h - horizon);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Neon equalizer bars
      const barCount = 24;
      const barW = (w * 0.56) / barCount;
      const startX = w * 0.22;
      for (let i = 0; i < barCount; i++) {
        const wave = Math.abs(Math.sin(t * 2 + i * 0.45));
        const bh = (0.06 + wave * 0.26 * pulse) * h;
        const barGrad = ctx.createLinearGradient(0, horizon - bh, 0, horizon);
        barGrad.addColorStop(0, '#22d3ee');
        barGrad.addColorStop(0.5, '#a855f7');
        barGrad.addColorStop(1, '#ec4899');
        ctx.fillStyle = barGrad;
        ctx.fillRect(startX + i * barW + 2, horizon - bh, Math.max(3, barW - 4), bh);
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <canvas ref={canvasRef} className="block h-full w-full" />
      {currentTrackTitle && (
        <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center px-4">
          <div className="glass-panel rounded-full border-cyan-400/50 px-5 py-1.5 text-sm font-bold text-cyan-200">
            🎵 {currentTrackTitle}
          </div>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-24 flex items-center justify-center gap-4 px-4">
        {participants.slice(0, 6).map((p) => (
          <div
            key={p.id}
            className="glass-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-white"
            style={{ borderColor: p.color }}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: p.color, boxShadow: `0 0 10px ${p.color}` }}
            />
            <span>{p.isHost ? `👑 ${p.name}` : p.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Sân khấu Karaoke 3D Cyberpunk Neon VIP Lounge:
 * - Dynamic LED Stage Marquee Canvas texture hiển thị tên bài hát & khung neon động
 * - Rotating Cyberpunk Disco / Laser Beams & Floating 3D Bokeh Rings synced to audio energy
 * - Adaptive Pixel Ratio throttling & recursive WebGL disposal (zero leaks)
 * - Graceful 2D Canvas fallback nếu thiết bị không có WebGL
 */
// @trace: REQ-003, REQ-007, REQ-012
export function Stage3D({
  participants,
  tableOrders,
  cameraPreset,
  audioLevel,
  isPlaying,
  previewMode = false,
  lastOrderBurst,
  currentTrackTitle = null,
  stageScreenElementRef,
  stageScreenActive = false,
  celebrationNonce = 0,
}: Stage3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const liveStateRef = useRef({
    audioLevel,
    isPlaying,
    cameraPreset,
    previewMode,
    currentTrackTitle,
    stageScreenActive,
  });

  useEffect(() => {
    liveStateRef.current = {
      audioLevel,
      isPlaying,
      cameraPreset,
      previewMode,
      currentTrackTitle,
      stageScreenActive,
    };
  }, [audioLevel, isPlaying, cameraPreset, previewMode, currentTrackTitle, stageScreenActive]);

  const stageScreenElRefHolder = useRef(stageScreenElementRef);
  stageScreenElRefHolder.current = stageScreenElementRef;

  const avatarGroupRef = useRef<THREE.Group | null>(null);
  const orderGroupRef = useRef<THREE.Group | null>(null);
  const fireworksTriggerRef = useRef<(() => void) | null>(null);

  const displayParticipants = previewMode ? PREVIEW_PARTICIPANTS : participants;

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    let currentPixelRatio = maxPixelRatio;
    renderer.setPixelRatio(currentPixelRatio);
    renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    container.appendChild(renderer.domElement);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090514');
    scene.fog = new THREE.FogExp2('#0b041c', 0.042);

    const camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || 1280) / (container.clientHeight || 720),
      0.1,
      80
    );
    camera.position.set(0, 3.1, 8.6);

    // Ambient & Neon Lighting
    scene.add(new THREE.AmbientLight('#4c1d95', 0.85));
    const pinkLight = new THREE.PointLight('#ec4899', 26, 26, 1.4);
    pinkLight.position.set(-5.5, 5.2, -1.5);
    scene.add(pinkLight);

    const cyanLight = new THREE.PointLight('#22d3ee', 26, 26, 1.4);
    cyanLight.position.set(5.5, 5.2, -1.5);
    scene.add(cyanLight);

    const purpleSpot = new THREE.PointLight('#a855f7', 18, 22, 1.3);
    purpleSpot.position.set(0, 4.8, 3.8);
    scene.add(purpleSpot);

    // Obsidian reflective floor + cyber grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({
        color: '#0e0720',
        metalness: 0.78,
        roughness: 0.28,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.GridHelper(32, 32, '#22d3ee', '#3b0764');
    grid.position.y = 0.015;
    (grid.material as THREE.Material).opacity = 0.35;
    (grid.material as THREE.Material).transparent = true;
    scene.add(grid);

    // Stage platform
    const stageDeck = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 0.32, 4.6),
      new THREE.MeshStandardMaterial({
        color: '#170a33',
        metalness: 0.7,
        roughness: 0.25,
      })
    );
    stageDeck.position.set(0, 0.16, -4.6);
    scene.add(stageDeck);

    const stageTrim = new THREE.Mesh(
      new THREE.BoxGeometry(10.65, 0.06, 4.75),
      new THREE.MeshBasicMaterial({ color: '#22d3ee' })
    );
    stageTrim.position.set(0, 0.33, -4.6);
    scene.add(stageTrim);

    // Giant 16:9 LED Stage Backdrop frame (coplanar flush neon bezel at exact STAGE_SCREEN_Z)
    const screenFrame = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 5.56, 0.22),
      new THREE.MeshStandardMaterial({
        color: '#090316',
        emissive: '#3b0764',
        emissiveIntensity: 0.65,
        roughness: 0.2,
      })
    );
    screenFrame.position.set(0, STAGE_SCREEN_CENTER_Y, -6.5);
    scene.add(screenFrame);

    // Dynamic 3D LED Stage Marquee Canvas Texture (ambient fallback when no video overlay active)
    const marqueeCanvas = document.createElement('canvas');
    marqueeCanvas.width = 1024;
    marqueeCanvas.height = 576;
    const marqueeCtx = marqueeCanvas.getContext('2d');
    if (marqueeCtx) {
      drawLedMarquee(
        marqueeCtx,
        marqueeCanvas.width,
        marqueeCanvas.height,
        liveStateRef.current.currentTrackTitle,
        liveStateRef.current.isPlaying,
        liveStateRef.current.audioLevel,
        0
      );
    }
    const marqueeTexture = new THREE.CanvasTexture(marqueeCanvas);
    marqueeTexture.colorSpace = THREE.SRGBColorSpace;
    marqueeTexture.minFilter = THREE.LinearFilter;
    marqueeTexture.magFilter = THREE.LinearFilter;
    const marqueeMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(STAGE_SCREEN_HALF_W * 2, STAGE_SCREEN_HALF_H * 2),
      new THREE.MeshBasicMaterial({ map: marqueeTexture })
    );
    marqueeMesh.position.set(0, STAGE_SCREEN_CENTER_Y, STAGE_SCREEN_Z - 0.02);
    scene.add(marqueeMesh);

    const bezelThickness = 0.12;
    const borderTop = new THREE.Mesh(
      new THREE.BoxGeometry(STAGE_SCREEN_HALF_W * 2 + bezelThickness * 2, bezelThickness, 0.22),
      new THREE.MeshBasicMaterial({ color: '#ec4899' })
    );
    borderTop.position.set(
      0,
      STAGE_SCREEN_CENTER_Y + STAGE_SCREEN_HALF_H + bezelThickness / 2,
      STAGE_SCREEN_Z
    );
    scene.add(borderTop);

    const borderBottom = new THREE.Mesh(
      new THREE.BoxGeometry(STAGE_SCREEN_HALF_W * 2 + bezelThickness * 2, bezelThickness, 0.22),
      new THREE.MeshBasicMaterial({ color: '#22d3ee' })
    );
    borderBottom.position.set(
      0,
      STAGE_SCREEN_CENTER_Y - STAGE_SCREEN_HALF_H - bezelThickness / 2,
      STAGE_SCREEN_Z
    );
    scene.add(borderBottom);

    const borderLeft = new THREE.Mesh(
      new THREE.BoxGeometry(bezelThickness, STAGE_SCREEN_HALF_H * 2 + bezelThickness * 2, 0.22),
      new THREE.MeshBasicMaterial({ color: '#a855f7' })
    );
    borderLeft.position.set(
      -(STAGE_SCREEN_HALF_W + bezelThickness / 2),
      STAGE_SCREEN_CENTER_Y,
      STAGE_SCREEN_Z
    );
    scene.add(borderLeft);

    const borderRight = new THREE.Mesh(
      new THREE.BoxGeometry(bezelThickness, STAGE_SCREEN_HALF_H * 2 + bezelThickness * 2, 0.22),
      new THREE.MeshBasicMaterial({ color: '#a855f7' })
    );
    borderRight.position.set(
      STAGE_SCREEN_HALF_W + bezelThickness / 2,
      STAGE_SCREEN_CENTER_Y,
      STAGE_SCREEN_Z
    );
    scene.add(borderRight);

    // 16 Audio-Reactive Equalizer Bars along the lower stage riser (below the 16:9 LED screen)
    const eqBars: THREE.Mesh[] = [];
    const barCount = 16;
    for (let i = 0; i < barCount; i++) {
      const ratio = i / (barCount - 1);
      const barColor = new THREE.Color().setHSL(0.52 + ratio * 0.38, 0.95, 0.6);
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 1, 0.14),
        new THREE.MeshBasicMaterial({ color: barColor })
      );
      bar.position.set((i - (barCount - 1) / 2) * 0.55, 0.5, -5.85);
      scene.add(bar);
      eqBars.push(bar);
    }

    // Sweeping spotlight cones
    const coneMatLeft = new THREE.MeshBasicMaterial({
      color: '#ec4899',
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coneLeft = new THREE.Mesh(new THREE.ConeGeometry(2.6, 8.5, 24, 1, true), coneMatLeft);
    coneLeft.position.set(-4.6, 5.4, -3.2);
    coneLeft.rotation.z = 0.36;
    scene.add(coneLeft);

    const coneMatRight = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coneRight = new THREE.Mesh(new THREE.ConeGeometry(2.6, 8.5, 24, 1, true), coneMatRight);
    coneRight.position.set(4.6, 5.4, -3.2);
    coneRight.rotation.z = -0.36;
    scene.add(coneRight);

    // Cyberpunk rotating disco / laser beams synced to audio energy
    const laserSpecs = [
      { color: '#ec4899', x: -3.2, z: -4.2, phase: 0 },
      { color: '#22d3ee', x: 3.2, z: -4.2, phase: 1.7 },
      { color: '#a855f7', x: -1.4, z: -2.4, phase: 3.1 },
      { color: '#facc15', x: 1.4, z: -2.4, phase: 4.5 },
    ];
    const laserBeams = laserSpecs.map((spec) => {
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.36, 12.5, 10, 1, true), mat);
      const pivot = new THREE.Group();
      pivot.position.set(spec.x, 7.6, spec.z);
      beam.position.y = -6.25;
      pivot.add(beam);
      scene.add(pivot);
      return { pivot, mat, phase: spec.phase };
    });

    // Overhead spinning cyber disco prism
    const discoPrism = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        emissive: '#a855f7',
        emissiveIntensity: 0.55,
        metalness: 0.95,
        roughness: 0.08,
        flatShading: true,
      })
    );
    discoPrism.position.set(0, 6.2, -1.8);
    scene.add(discoPrism);

    // Subtle floating 3D bokeh / neon halo rings
    const haloRings = [
      { r: 4.4, tube: 0.03, color: '#22d3ee', y: 5.5, z: -2.2, speed: 0.25 },
      { r: 5.6, tube: 0.024, color: '#ec4899', y: 4.8, z: -1.6, speed: -0.18 },
      { r: 3.1, tube: 0.02, color: '#a855f7', y: 6.1, z: -1.8, speed: 0.32 },
    ].map((cfg) => {
      const mat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(cfg.r, cfg.tube, 8, 64), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, cfg.y, cfg.z);
      scene.add(ring);
      return { ring, mat, baseY: cfg.y, speed: cfg.speed };
    });

    // Curved Cyberpunk Neon Ceiling Ribs
    for (let i = 0; i < 4; i++) {
      const archGeo = new THREE.TorusGeometry(8.2, 0.065, 8, 48, Math.PI);
      const archColor = i % 2 === 0 ? '#a855f7' : '#22d3ee';
      const arch = new THREE.Mesh(archGeo, new THREE.MeshBasicMaterial({ color: archColor }));
      arch.position.set(0, 0.4, -5.2 + i * 3.8);
      scene.add(arch);
    }

    // VIP Glass Drink Table & Glowing Edge (prominently framed in front of stage)
    const tableBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 0.85, 0.62, 28),
      new THREE.MeshStandardMaterial({
        color: '#1e1038',
        metalness: 0.8,
        roughness: 0.2,
      })
    );
    tableBase.position.set(0, 0.31, VIP_TABLE_Z);
    scene.add(tableBase);

    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(1.65, 1.65, 0.08, 36),
      new THREE.MeshStandardMaterial({
        color: '#0f172a',
        emissive: '#22d3ee',
        emissiveIntensity: 0.22,
        metalness: 0.9,
        roughness: 0.1,
      })
    );
    tableTop.position.set(0, 0.66, VIP_TABLE_Z);
    scene.add(tableTop);

    const tableRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.66, 0.045, 10, 48),
      new THREE.MeshBasicMaterial({ color: '#ec4899' })
    );
    tableRing.rotation.x = Math.PI / 2;
    tableRing.position.set(0, 0.67, VIP_TABLE_Z);
    scene.add(tableRing);

    // Built-in starter drink set on VIP table (glowing ice bucket + 3 neon drink glasses)
    const starterDrinks = new THREE.Group();
    starterDrinks.position.set(0, 0.7, VIP_TABLE_Z);
    const iceBucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.17, 0.32, 16),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        emissive: '#22d3ee',
        emissiveIntensity: 0.45,
        metalness: 0.85,
        roughness: 0.18,
      })
    );
    iceBucket.position.set(0, 0.16, 0);
    starterDrinks.add(iceBucket);

    const drinkColors = ['#ec4899', '#22d3ee', '#facc15'];
    drinkColors.forEach((col, i) => {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.055, 0.2, 12),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.75,
          transparent: true,
          opacity: 0.9,
        })
      );
      glass.position.set(Math.cos(a) * 0.46, 0.1, Math.sin(a) * 0.46);
      starterDrinks.add(glass);
    });
    scene.add(starterDrinks);

    // Plush U-shaped Velvet VIP Booth Sofas around the drink table
    const sofaMat = new THREE.MeshStandardMaterial({
      color: '#310d54',
      emissive: '#581c87',
      emissiveIntensity: 0.28,
      roughness: 0.6,
    });
    const backTrimMat = new THREE.MeshBasicMaterial({ color: '#ec4899' });

    const createSofaSegment = (x: number, z: number, rotY: number) => {
      const seg = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.44, 0.84), sofaMat);
      seat.position.y = 0.22;
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.62, 0.22), sofaMat);
      backrest.position.set(0, 0.62, -0.34);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.045, 0.05), backTrimMat);
      trim.position.set(0, 0.94, -0.34);
      seg.add(seat, backrest, trim);
      seg.position.set(x, 0, z);
      seg.rotation.y = rotY;
      scene.add(seg);
    };

    // Left sofa wing (facing right)
    [-0.35, 0.85, 2.05].forEach((z) => createSofaSegment(-3.35, z, Math.PI / 2));
    // Right sofa wing (facing left)
    [-0.35, 0.85, 2.05].forEach((z) => createSofaSegment(3.35, z, -Math.PI / 2));
    // Back sofa row (facing stage)
    [-1.95, -0.7, 0.7, 1.95].forEach((x) => createSofaSegment(x, 3.25, Math.PI));

    // Floating neon dust / star particles
    const particleCount = 140;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 1] = 0.8 + Math.random() * 6.8;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 16;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: '#22d3ee', size: 0.09, transparent: true, opacity: 0.72 })
    );
    scene.add(dust);

    // Fireworks burst particle system (triggered on Virtual Bar fireworks order)
    const burstCount = 90;
    const burstPos = new Float32Array(burstCount * 3);
    const burstVel = new Float32Array(burstCount * 3);
    const burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
    const burstMat = new THREE.PointsMaterial({
      color: '#facc15',
      size: 0.16,
      transparent: true,
      opacity: 0,
    });
    const burstPoints = new THREE.Points(burstGeo, burstMat);
    scene.add(burstPoints);

    let burstLife = 0;
    fireworksTriggerRef.current = () => {
      burstLife = 1.6;
      burstMat.opacity = 1;
      for (let i = 0; i < burstCount; i++) {
        burstPos[i * 3] = (Math.random() - 0.5) * 1.4;
        burstPos[i * 3 + 1] = 2.6 + Math.random() * 0.8;
        burstPos[i * 3 + 2] = -2.2 + (Math.random() - 0.5) * 1.4;
        const speed = 2.2 + Math.random() * 3.8;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI * 0.85;
        burstVel[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
        burstVel[i * 3 + 1] = Math.abs(Math.cos(phi)) * speed + 1.2;
        burstVel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
      }
      burstGeo.attributes.position.needsUpdate = true;
    };

    // Dynamic Avatar & Order Groups
    const avatarGroup = new THREE.Group();
    const orderGroup = new THREE.Group();
    orderGroup.position.set(0, 0.71, VIP_TABLE_Z);
    scene.add(avatarGroup, orderGroup);
    avatarGroupRef.current = avatarGroup;
    orderGroupRef.current = orderGroup;

    // Orbit drag controls
    let isDragging = false;
    let dragAngle = 0;
    let dragPitch = 0.25;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (liveStateRef.current.cameraPreset !== 'orbit') return;
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging || liveStateRef.current.cameraPreset !== 'orbit') return;
      dragAngle -= (e.clientX - lastX) * 0.008;
      dragPitch = Math.max(0.12, Math.min(0.85, dragPitch + (e.clientY - lastY) * 0.005));
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const targetPos = new THREE.Vector3(0, 3.1, 8.6);
    const targetLook = new THREE.Vector3(0, 1.8, -4.2);
    const currentLook = new THREE.Vector3(0, 1.8, -4.2);

    let lastTime = performance.now();
    let lastMarqueeRedraw = 0;
    let lastMarqueeTitle: string | null | undefined = liveStateRef.current.currentTrackTitle;
    let avgFrameMs = 16.6;
    let lastDprAdjust = performance.now();
    let raf = 0;

    // Pre-allocated 3D screen corners for zero-GC 60fps homography projection
    const screenTL = new THREE.Vector3(
      -STAGE_SCREEN_HALF_W,
      STAGE_SCREEN_CENTER_Y + STAGE_SCREEN_HALF_H,
      STAGE_SCREEN_Z
    );
    const screenTR = new THREE.Vector3(
      STAGE_SCREEN_HALF_W,
      STAGE_SCREEN_CENTER_Y + STAGE_SCREEN_HALF_H,
      STAGE_SCREEN_Z
    );
    const screenBL = new THREE.Vector3(
      -STAGE_SCREEN_HALF_W,
      STAGE_SCREEN_CENTER_Y - STAGE_SCREEN_HALF_H,
      STAGE_SCREEN_Z
    );
    const screenBR = new THREE.Vector3(
      STAGE_SCREEN_HALF_W,
      STAGE_SCREEN_CENTER_Y - STAGE_SCREEN_HALF_H,
      STAGE_SCREEN_Z
    );
    const projTL = new THREE.Vector3();
    const projTR = new THREE.Vector3();
    const projBL = new THREE.Vector3();
    const projBR = new THREE.Vector3();

    const animate = (now: number) => {
      const rawMs = now - lastTime;
      const dt = Math.min(0.05, Math.max(0.001, rawMs * 0.001));
      lastTime = now;
      const t = now * 0.001;
      const state = liveStateRef.current;

      // Adaptive pixel ratio scaling to keep long sessions silky smooth
      avgFrameMs = avgFrameMs * 0.92 + Math.min(100, rawMs) * 0.08;
      if (now - lastDprAdjust > 2200) {
        if (avgFrameMs > 30 && currentPixelRatio > 1.0) {
          currentPixelRatio = Math.max(1.0, currentPixelRatio - 0.25);
          renderer.setPixelRatio(currentPixelRatio);
          lastDprAdjust = now;
        } else if (avgFrameMs < 15 && currentPixelRatio < maxPixelRatio) {
          currentPixelRatio = Math.min(maxPixelRatio, currentPixelRatio + 0.25);
          renderer.setPixelRatio(currentPixelRatio);
          lastDprAdjust = now;
        }
      }

      // Redraw dynamic LED marquee texture (~15fps or immediately when track title changes)
      if (
        marqueeCtx &&
        (now - lastMarqueeRedraw > 65 || lastMarqueeTitle !== state.currentTrackTitle)
      ) {
        lastMarqueeRedraw = now;
        lastMarqueeTitle = state.currentTrackTitle;
        drawLedMarquee(
          marqueeCtx,
          marqueeCanvas.width,
          marqueeCanvas.height,
          state.currentTrackTitle,
          state.isPlaying,
          state.audioLevel,
          t
        );
        marqueeTexture.needsUpdate = true;
      }

      // Equalizer bars reactive animation (compact lower band below marquee title)
      const energy = state.isPlaying
        ? 0.45 + state.audioLevel * 0.95 + Math.sin(t * 3.1) * 0.12
        : 0.18 + state.audioLevel * 0.85;
      eqBars.forEach((bar, idx) => {
        const wave =
          Math.abs(Math.sin(t * 2.8 + idx * 0.48)) * 0.72 +
          Math.abs(Math.cos(t * 1.9 + idx * 0.3)) * 0.65;
        const h = Math.max(0.14, Math.min(0.62, wave * 0.48 * energy));
        bar.scale.y = h;
        bar.position.y = 0.34 + h / 2;
      });

      // Sweeping stage lights
      coneLeft.rotation.z = 0.35 + Math.sin(t * 0.8) * 0.25;
      coneRight.rotation.z = -0.35 - Math.cos(t * 0.72) * 0.25;
      pinkLight.intensity = 22 + state.audioLevel * 18 + Math.sin(t * 2.5) * 4;
      cyanLight.intensity = 22 + state.audioLevel * 18 + Math.cos(t * 2.2) * 4;

      // Rotating cyberpunk disco / laser beams synced to audio energy
      const laserEnergy = state.isPlaying ? 0.14 + state.audioLevel * 0.22 : 0.08 + state.audioLevel * 0.12;
      laserBeams.forEach(({ pivot, mat, phase }) => {
        pivot.rotation.z = Math.sin(t * (0.75 + state.audioLevel * 0.5) + phase) * 0.62;
        pivot.rotation.x = Math.cos(t * 0.55 + phase) * 0.32;
        mat.opacity = laserEnergy + Math.sin(t * 4.2 + phase) * 0.04;
      });

      // Disco prism & floating 3D bokeh rings
      discoPrism.rotation.y = t * (0.65 + state.audioLevel * 0.8);
      discoPrism.rotation.x = Math.sin(t * 0.7) * 0.35;
      haloRings.forEach(({ ring, mat, baseY, speed }, idx) => {
        ring.rotation.z = t * speed;
        ring.rotation.x = Math.PI / 2 + Math.sin(t * 0.45 + idx) * 0.14;
        ring.position.y = baseY + Math.sin(t * 1.1 + idx * 1.4) * 0.18;
        const scale = 1 + state.audioLevel * 0.08 + Math.sin(t * 2.1 + idx) * 0.02;
        ring.scale.set(scale, scale, 1);
        mat.opacity = 0.2 + state.audioLevel * 0.28 + Math.sin(t * 1.8 + idx) * 0.05;
      });

      // Animate floating dust / stars
      dust.rotation.y = t * 0.045;

      // Animate avatars: standing singers bounce energetically; seated guests stay planted with chill sway
      avatarGroup.children.forEach((child, idx) => {
        const isMicOpen = Boolean(child.userData.isMicOpen);
        const isSinging = Boolean(child.userData.isSinging);
        if (isMicOpen) {
          const speed = isSinging ? 6.2 : 2.6;
          const amp = isSinging ? 0.1 + state.audioLevel * 0.1 : 0.03;
          child.position.y = (child.userData.baseY ?? 0) + Math.abs(Math.sin(t * speed + idx)) * amp;
          const ring = child.getObjectByName('singRing');
          if (ring) {
            const s = 1 + Math.sin(t * 6.5 + idx) * (isSinging ? 0.18 : 0.08);
            ring.scale.set(s, s, 1);
          }
        } else {
          // Keep seated avatars firmly on the VIP sofa cushion with subtle head/body chill rock
          child.position.y = 0;
          child.rotation.z = state.isPlaying ? Math.sin(t * 2.4 + idx * 1.1) * 0.035 : 0;
        }
      });

      // Fireworks update
      if (burstLife > 0) {
        burstLife -= dt;
        burstMat.opacity = Math.max(0, burstLife / 1.6);
        for (let i = 0; i < burstCount; i++) {
          burstVel[i * 3 + 1] -= 4.2 * dt;
          burstPos[i * 3] += burstVel[i * 3] * dt;
          burstPos[i * 3 + 1] += burstVel[i * 3 + 1] * dt;
          burstPos[i * 3 + 2] += burstVel[i * 3 + 2] * dt;
        }
        burstGeo.attributes.position.needsUpdate = true;
      }

      // Smooth Camera Control
      if (state.previewMode) {
        const orbitT = t * 0.18;
        targetPos.set(
          Math.sin(orbitT) * 7.8,
          3.2 + Math.sin(orbitT * 0.7) * 0.45,
          7.2 + Math.cos(orbitT) * 1.8
        );
        targetLook.set(0, 1.55, -1.8);
      } else if (state.cameraPreset === 'orbit') {
        const radius = 9.4;
        targetPos.set(
          Math.sin(dragAngle) * radius * Math.cos(dragPitch),
          1.8 + Math.sin(dragPitch) * 6.2,
          Math.cos(dragAngle) * radius * Math.cos(dragPitch)
        );
        targetLook.set(0, 1.4, -0.8);
      } else {
        const preset = CAMERA_TARGETS[state.cameraPreset] ?? CAMERA_TARGETS.stage;
        targetPos.set(...preset.pos);
        targetLook.set(...preset.look);
      }

      camera.position.lerp(targetPos, Math.min(1, dt * 3.8));
      currentLook.lerp(targetLook, Math.min(1, dt * 4.5));
      camera.lookAt(currentLook);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);

      // Project live YouTube DOM overlay directly onto the giant 3D LED stage screen
      const overlayEl = stageScreenElRefHolder.current?.current;
      if (overlayEl && state.stageScreenActive && !state.previewMode) {
        if (camera.position.z <= STAGE_SCREEN_Z + 0.16) {
          overlayEl.style.opacity = '0';
          overlayEl.style.pointerEvents = 'none';
        } else {
          const rect = renderer.domElement.getBoundingClientRect();
          projTL.copy(screenTL).project(camera);
          projTR.copy(screenTR).project(camera);
          projBL.copy(screenBL).project(camera);
          projBR.copy(screenBR).project(camera);

          if (projTL.z > 1 || projTR.z > 1 || projBL.z > 1 || projBR.z > 1) {
            overlayEl.style.opacity = '0';
            overlayEl.style.pointerEvents = 'none';
          } else {
            const toPx = (v: THREE.Vector3): [number, number] => [
              rect.left + (v.x * 0.5 + 0.5) * rect.width,
              rect.top + (-v.y * 0.5 + 0.5) * rect.height,
            ];
            const mat = computeHomographyMatrix3d(
              STAGE_SCREEN_WIDTH_PX,
              STAGE_SCREEN_HEIGHT_PX,
              toPx(projTL),
              toPx(projTR),
              toPx(projBL),
              toPx(projBR)
            );
            if (mat) {
              overlayEl.style.transform = mat;
              overlayEl.style.opacity = '1';
              overlayEl.style.pointerEvents = 'auto';
            } else {
              overlayEl.style.opacity = '0';
              overlayEl.style.pointerEvents = 'none';
            }
          }
        }
      }

      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      // Thoroughly dispose every geometry, material, and texture in the entire scene
      disposeObject3D(scene);
      marqueeTexture.dispose();
      renderer.dispose();

      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      avatarGroupRef.current = null;
      orderGroupRef.current = null;
      fireworksTriggerRef.current = null;
    };
  }, []);

  // Stable structural keys so 3D meshes NEVER rebuild on 4Hz micLevel updates
  const displayParticipantsRef = useRef(displayParticipants);
  displayParticipantsRef.current = displayParticipants;
  const tableOrdersRef = useRef(tableOrders);
  tableOrdersRef.current = tableOrders;

  const participantsKey = displayParticipants
    .map((p) => `${p.id}:${p.name}:${p.gender}:${p.color}:${p.isHost}:${p.isMuted}:${p.isSinging}`)
    .join('|');
  const ordersKey = tableOrders
    .slice(-8)
    .map((o) => o.id)
    .join('|');

  // Sync dynamic 3D avatars: keep each participant at a stable VIP sofa slot
  // (mic ON -> stand right in front of own seat; mic OFF -> sit back down in the same spot)
  // @trace: REQ-003, REQ-005
  useEffect(() => {
    const group = avatarGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const old = group.children[0];
      group.remove(old);
      disposeObject3D(old);
    }

    const list = displayParticipantsRef.current;
    list.forEach((participant, idx) => {
      const avatar = createAvatarGroup(participant);
      const slot = SEATED_SLOTS[idx % SEATED_SLOTS.length];
      if (!participant.isMuted) {
        avatar.position.set(slot.standX, 0, slot.standZ);
      } else {
        avatar.position.set(slot.x, 0, slot.z);
      }
      avatar.rotation.y = slot.rotY;
      avatar.userData.baseY = 0;
      group.add(avatar);
    });
  }, [participantsKey]);

  // Sync Virtual Bar 3D table props when orders arrive (disposing previous GPU resources)
  useEffect(() => {
    const group = orderGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const old = group.children[0];
      group.remove(old);
      disposeObject3D(old);
    }

    tableOrdersRef.current.slice(-8).forEach((order, idx, arr) => {
      const prop = createOrderProp(order);
      const angle = (idx / Math.max(1, arr.length)) * Math.PI * 2;
      const radius = arr.length === 1 ? 0 : 0.78;
      prop.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      group.add(prop);
    });
  }, [ordersKey]);

  // Trigger fireworks particles when fireworks ordered
  useEffect(() => {
    if (lastOrderBurst?.meshKind === 'fireworks') {
      fireworksTriggerRef.current?.();
    }
  }, [lastOrderBurst]);

  // Trigger fireworks particles on high vocal score celebration (REQ-014)
  // @trace: REQ-014
  useEffect(() => {
    if (celebrationNonce > 0) {
      fireworksTriggerRef.current?.();
    }
  }, [celebrationNonce]);

  if (webglFailed) {
    return (
      <Stage2DFallback
        participants={displayParticipants}
        audioLevel={audioLevel}
        isPlaying={isPlaying}
        currentTrackTitle={currentTrackTitle}
        stageScreenElementRef={stageScreenElementRef}
        stageScreenActive={stageScreenActive && !previewMode}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full select-none ${
        cameraPreset === 'orbit' && !previewMode ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
      aria-label="Sân khấu Karaoke 3D Cyberpunk"
    />
  );
}
