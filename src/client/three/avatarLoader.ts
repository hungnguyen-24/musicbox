// @trace: REQ-003, REQ-005, REQ-015
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Gender, Participant } from '../../shared/types';

export const TARGET_AVATAR_HEIGHT_M = 1.72;
export const SOFA_SEAT_HEIGHT_M = 0.44;
export const SEATED_HIP_HEIGHT_M = SOFA_SEAT_HEIGHT_M + 0.1; // ~0.54m pelvis center -> glutes rest on 0.44m cushion, soles near y = 0
export const SEATED_HIP_FORWARD_OFFSET_M = -0.18; // keep torso nestled cleanly against sofa backrest

export interface AvatarSlot {
  x: number;
  z: number;
  rotY: number;
  standX: number;
  standZ: number;
}

export interface AvatarModelConfig {
  url: string;
  targetHeight: number;
  /** Yaw correction in radians so model faces local +Z regardless of GLB export axis. */
  facingYawOffset: number;
  /** Preferred clip name substrings for standing/singing state (checked in order). */
  singingClipHints: readonly string[];
  /** Preferred clip name substrings for idle/standing-quiet/seated state (checked in order). */
  idleClipHints: readonly string[];
}

export const DEFAULT_AVATAR_MODELS: Record<Gender, AvatarModelConfig> = {
  female: {
    url: '/models/avatar-female.glb',
    targetHeight: TARGET_AVATAR_HEIGHT_M,
    facingYawOffset: 0,
    singingClipHints: ['samba', 'dance', 'sing', 'happy', 'wave', 'idle'],
    idleClipHints: ['idle', 'breath', 'stand', 'samba', 'dance'],
  },
  male: {
    url: '/models/avatar-male.glb',
    targetHeight: TARGET_AVATAR_HEIGHT_M,
    facingYawOffset: 0,
    singingClipHints: ['walk', 'dance', 'sing', 'run', 'idle'],
    idleClipHints: ['idle', 'breath', 'stand', 'tpose'],
  },
  neutral: {
    url: '/models/avatar-neutral.glb',
    targetHeight: TARGET_AVATAR_HEIGHT_M,
    facingYawOffset: 0,
    singingClipHints: ['agree', 'wave', 'dance', 'sing', 'walk', 'run', 'idle'],
    idleClipHints: ['idle', 'breath', 'stand'],
  },
};

export interface BoneRoleMap {
  hips?: THREE.Object3D;
  spine?: THREE.Object3D;
  chest?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  leftShoulder?: THREE.Object3D;
  rightShoulder?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
}

export type BoneRole = keyof BoneRoleMap;

/**
 * Chuẩn hóa tên xương để khớp đa chuẩn rig (Mixamo, Blender, VRM, ReadyPlayerMe, Three.js examples).
 */
// @trace: REQ-003, REQ-015
export function normalizeBoneName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^mixamorig\d*:?/i, '')
    .replace(/^armature[._:/-]?/i, '')
    .replace(/^bip\d+[._:/-]?/i, '')
    .replace(/[^a-z0-9]/g, '');
}

const BONE_ALIASES: Readonly<Record<BoneRole, readonly string[]>> = {
  hips: ['hips', 'pelvis', 'root', 'hip', 'center'],
  spine: ['spine', 'spine01', 'spine1', 'lowerback', 'waist'],
  chest: ['spine02', 'spine2', 'chest', 'upperchest', 'torso'],
  neck: ['neck', 'neck01'],
  head: ['head', 'headtop'],
  leftShoulder: ['leftshoulder', 'claviclel', 'shoulderl', 'lclavicle', 'lshoulder'],
  rightShoulder: ['rightshoulder', 'clavicler', 'shoulderr', 'rclavicle', 'rshoulder'],
  leftArm: ['leftarm', 'leftupperarm', 'upperarml', 'lupperarm', 'armleft', 'arml', 'shoulderleft'],
  leftForeArm: ['leftforearm', 'leftlowerarm', 'lowerarml', 'llowerarm', 'forearml', 'elbowleft'],
  leftHand: ['lefthand', 'handl', 'lhand', 'wristl', 'wristleft'],
  rightArm: ['rightarm', 'rightupperarm', 'upperarmr', 'rupperarm', 'armright', 'armr', 'shoulderright'],
  rightForeArm: ['rightforearm', 'rightlowerarm', 'lowerarmr', 'rlowerarm', 'forearmr', 'elbowright'],
  rightHand: ['righthand', 'handr', 'rhand', 'wristr', 'wristright'],
  leftUpLeg: ['leftupleg', 'leftthigh', 'thighl', 'lthigh', 'uplegl', 'hipleft', 'leftupperleg'],
  leftLeg: ['leftleg', 'leftshin', 'leftcalf', 'calfl', 'shinl', 'kneel', 'lcalf', 'leftlowerleg'],
  leftFoot: ['leftfoot', 'footl', 'lfoot', 'anklel', 'ankleleft'],
  rightUpLeg: ['rightupleg', 'rightthigh', 'thighr', 'rthigh', 'uplegr', 'hipright', 'rightupperleg'],
  rightLeg: ['rightleg', 'rightshin', 'rightcalf', 'calfr', 'shinr', 'kneer', 'rcalf', 'rightlowerleg'],
  rightFoot: ['rightfoot', 'footr', 'rfoot', 'ankler', 'ankleright'],
};

/**
 * Xác định vai trò xương từ tên xương (thuần JS, chạy được trong Node test không cần WebGL).
 */
// @trace: REQ-003, REQ-015
export function matchBoneRole(rawName: string): BoneRole | null {
  const norm = normalizeBoneName(rawName);
  if (!norm) return null;
  // Ignore finger/toe/end bones so e.g. RightHandIndex1 doesn't hijack RightHand
  if (
    norm.includes('thumb') ||
    norm.includes('index') ||
    norm.includes('middle') ||
    norm.includes('ring') ||
    norm.includes('pinky') ||
    norm.includes('toe') ||
    norm.includes('end') ||
    norm.includes('nub') ||
    norm.includes('eye') ||
    norm.includes('jaw') ||
    norm.includes('hair')
  ) {
    return null;
  }

  for (const [role, aliases] of Object.entries(BONE_ALIASES) as [BoneRole, readonly string[]][]) {
    if (aliases.includes(norm)) return role;
  }

  // Secondary exact-suffix match (handles custom prefixes like "Hero_RightHand")
  for (const [role, aliases] of Object.entries(BONE_ALIASES) as [BoneRole, readonly string[]][]) {
    for (const alias of aliases) {
      if (alias.length >= 6 && norm.endsWith(alias)) {
        return role;
      }
    }
  }
  return null;
}

/**
 * Chọn cấu hình model `.glb` phù hợp theo giới tính nhân vật.
 */
// @trace: REQ-001, REQ-003, REQ-015
export function selectAvatarModelConfig(
  gender: Gender,
  registry: Record<Gender, AvatarModelConfig> = DEFAULT_AVATAR_MODELS
): AvatarModelConfig {
  if (gender === 'female') return registry.female;
  if (gender === 'male') return registry.male;
  return registry.neutral;
}

/**
 * Trả về đường dẫn URL model `.glb` theo giới tính.
 */
// @trace: REQ-003, REQ-015
export function getAvatarModelUrl(gender: Gender): string {
  return selectAvatarModelConfig(gender).url;
}

/**
 * Tính toán hệ số scale và dịch trục Y để chuẩn hóa chiều cao avatar (~1.72m)
 * và đặt bàn chân tiếp đất chính xác tại y = 0.
 */
// @trace: REQ-003, REQ-015
export function computeAvatarNormalization(
  minY: number,
  maxY: number,
  targetHeight: number = TARGET_AVATAR_HEIGHT_M
): { scale: number; offsetY: number; rawHeight: number } {
  const rawHeight = maxY - minY;
  if (!Number.isFinite(rawHeight) || rawHeight <= 0.001) {
    return { scale: 1, offsetY: 0, rawHeight: 0 };
  }
  const safeTarget = Number.isFinite(targetHeight) && targetHeight > 0.2 ? targetHeight : TARGET_AVATAR_HEIGHT_M;
  // Clamp extreme scale values for safety against corrupt GLB bounds
  const scale = Math.min(200, Math.max(0.001, safeTarget / rawHeight));
  const offsetY = -minY * scale;
  return { scale, offsetY, rawHeight };
}

/**
 * Chọn clip animation tốt nhất theo danh sách tên gợi ý (tránh dùng T-pose khi đang đứng hát).
 */
// @trace: REQ-003, REQ-015
export function selectPreferredClipName(
  clipNames: readonly string[],
  hints: readonly string[],
  avoidTPose: boolean = true
): string | null {
  if (clipNames.length === 0) return null;
  const lower = clipNames.map((name) => ({ name, low: name.toLowerCase() }));
  const filtered = avoidTPose
    ? lower.filter((c) => !c.low.includes('tpose') && !c.low.includes('t_pose') && !c.low.includes('t-pose'))
    : lower;
  const pool = filtered.length > 0 ? filtered : lower;

  for (const hint of hints) {
    const h = hint.toLowerCase();
    const match = pool.find((c) => c.low.includes(h));
    if (match) return match.name;
  }
  return pool[0]?.name ?? null;
}

/**
 * Tính toán độ nâng/hạ trục Y khi nhân vật ngồi trên ghế sofa VIP.
 */
// @trace: REQ-003, REQ-005, REQ-015
export function computeSeatedRootOffsetY(
  standingHipY: number,
  targetHipY: number = SEATED_HIP_HEIGHT_M
): number {
  if (!Number.isFinite(standingHipY) || standingHipY <= 0.1) {
    return -0.38;
  }
  const delta = targetHipY - standingHipY;
  // Guard against extreme displacement on malformed rigs
  return Math.max(-1.0, Math.min(0.2, delta));
}

/**
 * Tìm bản đồ vai trò xương cho một khung cảnh GLTF đã clone.
 */
// @trace: REQ-003, REQ-015
export function mapRigBones(root: THREE.Object3D): BoneRoleMap {
  const map: BoneRoleMap = {};
  root.traverse((obj) => {
    const isBoneLike = (obj as THREE.Bone).isBone || obj.type === 'Bone';
    if (!isBoneLike && !obj.name) return;
    const role = matchBoneRole(obj.name);
    if (!role) return;
    // Prefer real Bone instances over Group/Mesh nodes that happen to share a name
    const existing = map[role];
    if (!existing) {
      map[role] = obj;
    } else if (!(existing as THREE.Bone).isBone && isBoneLike) {
      map[role] = obj;
    }
  });
  return map;
}

/**
 * Tránh lỗi T-pose trên các clip hoặc bind pose trống: suy hướng chuẩn của xương theo con trực tiếp.
 */
function captureRestBoneInfo(
  modelRoot: THREE.Object3D,
  bones: BoneRoleMap
): {
  restQuats: Map<THREE.Object3D, THREE.Quaternion>;
  restDirs: Map<BoneRole, THREE.Vector3>;
  standingHipY: number;
} {
  modelRoot.updateMatrixWorld(true);
  const invModelQuat = new THREE.Quaternion();
  modelRoot.getWorldQuaternion(invModelQuat).invert();

  const restQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const restDirs = new Map<BoneRole, THREE.Vector3>();

  const childPreference: Partial<Record<BoneRole, BoneRole>> = {
    leftUpLeg: 'leftLeg',
    rightUpLeg: 'rightLeg',
    leftLeg: 'leftFoot',
    rightLeg: 'rightFoot',
    leftArm: 'leftForeArm',
    rightArm: 'rightForeArm',
    leftForeArm: 'leftHand',
    rightForeArm: 'rightHand',
    spine: 'chest',
    chest: 'neck',
    neck: 'head',
  };

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();

  for (const [role, bone] of Object.entries(bones) as [BoneRole, THREE.Object3D | undefined][]) {
    if (!bone) continue;
    restQuats.set(bone, bone.quaternion.clone());

    const preferredChildRole = childPreference[role];
    const childObj =
      (preferredChildRole ? bones[preferredChildRole] : undefined) ??
      bone.children.find((c) => (c as THREE.Bone).isBone || c.type === 'Bone') ??
      bone.children[0];

    if (childObj) {
      bone.getWorldPosition(pA);
      childObj.getWorldPosition(pB);
      const dir = pB.sub(pA);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize().applyQuaternion(invModelQuat);
        restDirs.set(role, dir);
      }
    }
  }

  let standingHipY = 0.92;
  if (bones.hips) {
    bones.hips.getWorldPosition(pA);
    const modelPos = new THREE.Vector3();
    modelRoot.getWorldPosition(modelPos);
    standingHipY = pA.y - modelPos.y;
  } else if (bones.leftUpLeg) {
    bones.leftUpLeg.getWorldPosition(pA);
    const modelPos = new THREE.Vector3();
    modelRoot.getWorldPosition(modelPos);
    standingHipY = pA.y - modelPos.y;
  }

  return { restQuats, restDirs, standingHipY };
}

interface CachedTemplate {
  config: AvatarModelConfig;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  scale: number;
  offsetY: number;
}

// Singleton loader & template cache: mỗi file .glb chỉ tải ĐÚNG 1 lần!
// Lazy-init so importing pure helpers in Node Vitest never triggers WASM decoder setup.
let sharedLoaderInstance: GLTFLoader | null = null;
function getSharedLoader(): GLTFLoader {
  if (!sharedLoaderInstance) {
    sharedLoaderInstance = new GLTFLoader();
    sharedLoaderInstance.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoaderInstance;
}
const templateCache = new Map<string, CachedTemplate>();
const inFlightCache = new Map<string, Promise<CachedTemplate | null>>();

/**
 * Tải (hoặc lấy từ bộ nhớ đệm singleton) template `.glb` và tự tính toán chuẩn hóa scale/grounding.
 * Hỗ trợ `EXT_meshopt_compression` qua MeshoptDecoder cục bộ (không phụ thuộc CDN).
 * @trace: REQ-003, REQ-015
 */
export function loadAvatarTemplate(config: AvatarModelConfig): Promise<CachedTemplate | null> {
  const cached = templateCache.get(config.url);
  if (cached) return Promise.resolve(cached);

  const pending = inFlightCache.get(config.url);
  if (pending) return pending;

  const promise = new Promise<CachedTemplate | null>((resolve) => {
    const loader = getSharedLoader();
    const startLoad = () => {
      loader.load(
        config.url,
        (gltf) => {
          const root = gltf.scene;
          root.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(root);
          const { scale, offsetY } = computeAvatarNormalization(
            box.min.y,
            box.max.y,
            config.targetHeight
          );

          // Optimize shadows & disable culling artifacts on skinned meshes
          root.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.frustumCulled = false;
            }
          });

          const template: CachedTemplate = {
            config,
            scene: root,
            animations: gltf.animations ?? [],
            scale,
            offsetY,
          };
          templateCache.set(config.url, template);
          inFlightCache.delete(config.url);
          resolve(template);
        },
        undefined,
        (err) => {
          console.warn(`[avatarLoader] Không thể tải model ${config.url}, dùng fallback:`, err);
          inFlightCache.delete(config.url);
          resolve(null);
        }
      );
    };

    const maybeReady = (MeshoptDecoder as { ready?: Promise<void> }).ready;
    if (maybeReady && typeof maybeReady.then === 'function') {
      maybeReady.then(startLoad).catch((err) => {
        console.warn('[avatarLoader] MeshoptDecoder init failed, trying load anyway:', err);
        startLoad();
      });
    } else {
      startLoad();
    }
  });

  inFlightCache.set(config.url, promise);
  return promise;
}

/**
 * Kiểm tra cache đã tải model hay chưa (tiện lợi cho kiểm thử/chẩn đoán).
 */
// @trace: REQ-015
export function getCachedTemplateCount(): number {
  return templateCache.size;
}

/**
 * Tạo bảng tên sắc nét nổi trên đầu avatar (`🎤 👑 Name`).
 */
// @trace: REQ-003, REQ-005
export function createNameplateSprite(
  name: string,
  isHost: boolean,
  isMicOpen: boolean,
  color: string
): { sprite: THREE.Sprite; texture: THREE.CanvasTexture; material: THREE.SpriteMaterial } {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(9, 5, 22, 0.86)';
    ctx.strokeStyle = isMicOpen ? '#22d3ee' : color || '#ec4899';
    ctx.lineWidth = isMicOpen ? 5 : 4;
    const x = 16;
    const y = 12;
    const w = 328;
    const h = 56;
    const r = 28;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 27px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const prefix = `${isMicOpen ? '🎤 ' : ''}${isHost ? '👑 ' : ''}`;
    const label = `${prefix}${name}`.slice(0, 20);
    ctx.fillText(label, 180, 41);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.0, 0.44, 1);
  sprite.renderOrder = 20;
  return { sprite, texture, material };
}

/**
 * Tạo micro 3D phát sáng cầm tay.
 */
// @trace: REQ-003, REQ-005
function createHandheldMic(
  ownedGeometries: Set<THREE.BufferGeometry>,
  ownedMaterials: Set<THREE.Material>
): THREE.Group {
  const mic = new THREE.Group();
  mic.name = 'handheldMic';

  const handleGeo = new THREE.CylinderGeometry(0.022, 0.017, 0.22, 12);
  const handleMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    emissive: '#22d3ee',
    emissiveIntensity: 0.75,
    metalness: 0.85,
    roughness: 0.2,
  });
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.position.y = 0.06;

  const ringGeo = new THREE.TorusGeometry(0.025, 0.006, 8, 16);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.145;

  const headGeo = new THREE.SphereGeometry(0.044, 14, 14);
  const headMat = new THREE.MeshStandardMaterial({
    color: '#f472b6',
    emissive: '#ec4899',
    emissiveIntensity: 1.0,
    metalness: 0.6,
    roughness: 0.25,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 0.185;

  ownedGeometries.add(handleGeo);
  ownedGeometries.add(ringGeo);
  ownedGeometries.add(headGeo);
  ownedMaterials.add(handleMat);
  ownedMaterials.add(ringMat);
  ownedMaterials.add(headMat);

  mic.add(handle, ring, head);
  return mic;
}

/**
 * Tạo vương miện chủ phòng 3D.
 */
function createHostCrown(
  ownedGeometries: Set<THREE.BufferGeometry>,
  ownedMaterials: Set<THREE.Material>
): THREE.Mesh {
  const geo = new THREE.ConeGeometry(0.12, 0.18, 5);
  const mat = new THREE.MeshStandardMaterial({
    color: '#facc15',
    emissive: '#f59e0b',
    emissiveIntensity: 0.75,
    metalness: 0.9,
    roughness: 0.15,
  });
  ownedGeometries.add(geo);
  ownedMaterials.add(mat);
  const crown = new THREE.Mesh(geo, mat);
  crown.name = 'hostCrown';
  return crown;
}

/**
 * Avatar giữ chỗ tức thì (có khớp) trong khi chờ file `.glb` tải lần đầu hoặc khi lỗi tải.
 */
// @trace: REQ-003, REQ-005, REQ-015
function createPlaceholderRig(
  gender: Gender,
  colorHex: string,
  ownedGeometries: Set<THREE.BufferGeometry>,
  ownedMaterials: Set<THREE.Material>
): {
  root: THREE.Group;
  upperBody: THREE.Group;
  leftThigh: THREE.Group;
  rightThigh: THREE.Group;
  leftShin: THREE.Group;
  rightShin: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  limbMat: THREE.MeshStandardMaterial;
  neonMat: THREE.MeshBasicMaterial;
} {
  const root = new THREE.Group();
  root.name = 'placeholderAvatar';
  const neonColor = new THREE.Color(colorHex || '#ec4899');

  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#1e1338',
    emissive: neonColor,
    emissiveIntensity: 0.48,
    metalness: 0.5,
    roughness: 0.3,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    color: '#17102c',
    emissive: neonColor,
    emissiveIntensity: 0.24,
    metalness: 0.45,
    roughness: 0.38,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    emissive: neonColor,
    emissiveIntensity: 0.14,
    roughness: 0.35,
  });
  const neonMat = new THREE.MeshBasicMaterial({ color: neonColor });
  ownedMaterials.add(bodyMat);
  ownedMaterials.add(limbMat);
  ownedMaterials.add(headMat);
  ownedMaterials.add(neonMat);

  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.88, 0);
  root.add(upperBody);

  const torsoGeo =
    gender === 'female'
      ? new THREE.ConeGeometry(0.28, 0.62, 16)
      : new THREE.CapsuleGeometry(0.2, 0.34, 8, 16);
  const torso = new THREE.Mesh(torsoGeo, bodyMat);
  torso.position.y = 0.28;
  upperBody.add(torso);
  ownedGeometries.add(torsoGeo);

  const stripeGeo = new THREE.TorusGeometry(0.23, 0.024, 8, 24);
  stripeGeo.rotateX(Math.PI / 2);
  const stripe = new THREE.Mesh(stripeGeo, neonMat);
  stripe.position.y = 0.52;
  upperBody.add(stripe);
  ownedGeometries.add(stripeGeo);

  const headGeo = new THREE.SphereGeometry(0.2, 20, 20);
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 0.82;
  const visorGeo = new THREE.BoxGeometry(0.3, 0.065, 0.1);
  const visor = new THREE.Mesh(visorGeo, neonMat);
  visor.position.set(0, 0.84, 0.16);
  upperBody.add(head, visor);
  ownedGeometries.add(headGeo);
  ownedGeometries.add(visorGeo);

  // Arms pivoted at shoulders
  const armGeo = new THREE.CapsuleGeometry(0.055, 0.34, 6, 10);
  ownedGeometries.add(armGeo);

  const leftArm = new THREE.Group();
  leftArm.position.set(0.29, 0.48, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, limbMat);
  leftArmMesh.position.y = -0.2;
  leftArm.add(leftArmMesh);
  upperBody.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.29, 0.48, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, limbMat);
  rightArmMesh.position.y = -0.2;
  rightArm.add(rightArmMesh);
  upperBody.add(rightArm);

  // Legs pivoted at hips & knees
  const thighGeo = new THREE.CapsuleGeometry(0.08, 0.3, 6, 12);
  const shinGeo = new THREE.CapsuleGeometry(0.068, 0.32, 6, 12);
  ownedGeometries.add(thighGeo);
  ownedGeometries.add(shinGeo);

  const leftThigh = new THREE.Group();
  leftThigh.position.set(0.11, 0.82, 0);
  const leftThighMesh = new THREE.Mesh(thighGeo, limbMat);
  leftThighMesh.position.y = -0.19;
  const leftShin = new THREE.Group();
  leftShin.position.set(0, -0.38, 0);
  const leftShinMesh = new THREE.Mesh(shinGeo, limbMat);
  leftShinMesh.position.y = -0.2;
  leftShin.add(leftShinMesh);
  leftThigh.add(leftThighMesh, leftShin);
  root.add(leftThigh);

  const rightThigh = new THREE.Group();
  rightThigh.position.set(-0.11, 0.82, 0);
  const rightThighMesh = new THREE.Mesh(thighGeo, limbMat);
  rightThighMesh.position.y = -0.19;
  const rightShin = new THREE.Group();
  rightShin.position.set(0, -0.38, 0);
  const rightShinMesh = new THREE.Mesh(shinGeo, limbMat);
  rightShinMesh.position.y = -0.2;
  rightShin.add(rightShinMesh);
  rightThigh.add(rightThighMesh, rightShin);
  root.add(rightThigh);

  return {
    root,
    upperBody,
    leftThigh,
    rightThigh,
    leftShin,
    rightShin,
    rightArm,
    leftArm,
    bodyMat,
    limbMat,
    neonMat,
  };
}

export interface AvatarInstance {
  id: string;
  gender: Gender;
  group: THREE.Group;
  participant: Participant;
  slot: AvatarSlot;
  // Smooth state values updated IN PLACE (zero rebuild on mic toggle!)
  currentX: number;
  currentZ: number;
  currentRotY: number;
  seatBlend: number; // 0 = standing, 1 = seated
  phase: number;
  disposed: boolean;

  updateParticipant: (participant: Participant, slot: AvatarSlot) => void;
  tick: (dt: number, timeSec: number, audioLevel: number, isPlaying: boolean) => void;
  dispose: () => void;
}

// Strictly disjoint scratch objects so caller refs are NEVER aliased/overwritten (zero GC in 60fps loop)
const _bdQuatDelta = new THREE.Quaternion();
const _bdQuatSlerp = new THREE.Quaternion();
const _bdQuatWorld = new THREE.Quaternion();
const _bdQuatBoneWorld = new THREE.Quaternion();
const _bdQuatParentInv = new THREE.Quaternion();
const _bdVecPosA = new THREE.Vector3();
const _bdVecPosB = new THREE.Vector3();
const _bdVecCurr = new THREE.Vector3();
const _bdVecTarget = new THREE.Vector3();

// Caller-exclusive scratch objects for AvatarInstance.tick() (disjoint from blendBoneToDirection)
const _modelWorldQuat = new THREE.Quaternion();
const _invModelWorldQuat = new THREE.Quaternion();
const _poseTargetVec = new THREE.Vector3();
const _headAxisVec = new THREE.Vector3(1, 0, 0);
const _headDeltaQuat = new THREE.Quaternion();
const _headWorldDeltaQuat = new THREE.Quaternion();
const _headBoneWorldQuat = new THREE.Quaternion();
const _headParentInvQuat = new THREE.Quaternion();
const _micWorldPos = new THREE.Vector3();

/**
 * Xoay xương theo hướng đích trong hệ tọa độ nhân vật (an toàn với mọi chuẩn rig/roll).
 * KHÔNG BAO GIỜ thay đổi các tham số `modelWorldQuat`, `invModelWorldQuat`, hoặc `targetDirChar`.
 */
// @trace: REQ-003, REQ-005, REQ-015
export function blendBoneToDirection(
  bone: THREE.Object3D | undefined,
  restDirChar: THREE.Vector3 | undefined,
  targetDirChar: THREE.Vector3,
  modelWorldQuat: THREE.Quaternion,
  invModelWorldQuat: THREE.Quaternion,
  weight: number
): void {
  if (!bone || !restDirChar || weight <= 0.001) return;
  const parent = bone.parent;
  if (!parent) return;

  // Compute current bone direction in character space by finding child direction or fallback
  const child = bone.children.find((c) => (c as THREE.Bone).isBone || c.type === 'Bone') ?? bone.children[0];
  let currDirChar: THREE.Vector3;
  if (child) {
    bone.getWorldPosition(_bdVecPosA);
    child.getWorldPosition(_bdVecPosB);
    _bdVecCurr.copy(_bdVecPosB).sub(_bdVecPosA);
    if (_bdVecCurr.lengthSq() < 1e-6) return;
    currDirChar = _bdVecCurr.normalize().applyQuaternion(invModelWorldQuat);
  } else {
    currDirChar = _bdVecCurr.copy(restDirChar);
  }

  _bdVecTarget.copy(targetDirChar).normalize();
  _bdQuatDelta.setFromUnitVectors(currDirChar, _bdVecTarget); // delta in character space
  _bdQuatSlerp.identity().slerp(_bdQuatDelta, Math.min(1, Math.max(0, weight)));

  // Convert delta to world space: deltaW = modelWorldQ * deltaChar * invModelWorldQ
  _bdQuatWorld.copy(modelWorldQuat).multiply(_bdQuatSlerp).multiply(invModelWorldQuat);

  bone.getWorldQuaternion(_bdQuatBoneWorld);
  _bdQuatBoneWorld.premultiply(_bdQuatWorld); // desired world quaternion

  parent.getWorldQuaternion(_bdQuatParentInv).invert();
  bone.quaternion.copy(_bdQuatParentInv).multiply(_bdQuatBoneWorld);
  bone.updateMatrixWorld(true);
}

// Precomputed pose direction vectors in character space (+Z forward, +Y up, +X left, -X right)
const DIR_LEFT_SHOULDER_RELAXED = new THREE.Vector3(0.96, -0.26, 0.02).normalize();
const DIR_RIGHT_SHOULDER_RELAXED = new THREE.Vector3(-0.96, -0.26, 0.02).normalize();

const DIR_LEFT_THIGH_STAND = new THREE.Vector3(0.05, -0.99, 0.03).normalize();
const DIR_RIGHT_THIGH_STAND = new THREE.Vector3(-0.05, -0.99, 0.03).normalize();
const DIR_SHIN_STAND = new THREE.Vector3(0, -0.99, -0.02).normalize();

const DIR_LEFT_THIGH_SEATED = new THREE.Vector3(0.09, -0.04, 0.99).normalize();
const DIR_RIGHT_THIGH_SEATED = new THREE.Vector3(-0.09, -0.04, 0.99).normalize();
const DIR_LEFT_SHIN_SEATED = new THREE.Vector3(0.03, -0.99, 0.1).normalize();
const DIR_RIGHT_SHIN_SEATED = new THREE.Vector3(-0.03, -0.99, 0.1).normalize();

const DIR_LEFT_ARM_SEATED = new THREE.Vector3(0.18, -0.92, 0.34).normalize();
const DIR_RIGHT_ARM_SEATED = new THREE.Vector3(-0.18, -0.92, 0.34).normalize();
const DIR_LEFT_FOREARM_SEATED = new THREE.Vector3(-0.26, -0.18, 0.95).normalize();
const DIR_RIGHT_FOREARM_SEATED = new THREE.Vector3(0.26, -0.18, 0.95).normalize();

const DIR_LEFT_ARM_STAND = new THREE.Vector3(0.18, -0.95, 0.14).normalize();
const DIR_LEFT_FOREARM_STAND = new THREE.Vector3(0.08, -0.78, 0.62).normalize();
const DIR_RIGHT_ARM_SING = new THREE.Vector3(-0.22, -0.68, 0.7).normalize();
const DIR_RIGHT_FOREARM_SING = new THREE.Vector3(0.38, 0.56, 0.74).normalize();

/**
 * Tạo instance avatar 3D thông minh:
 * - Hiển thị placeholder khớp tức thì -> nâng cấp lên `.glb` rigged humanoid khi tải xong
 * - Chuyển đổi Đứng hát <-> Ngồi sofa MƯỢT MÀ TẠI CHỖ (không destroy/rebuild!)
 * - Tuyệt đối không dispose geometry/texture dùng chung của cache template!
 */
// @trace: REQ-003, REQ-005, REQ-015
export function createAvatarInstance(
  participant: Participant,
  slot: AvatarSlot,
  index: number,
  modelRegistry: Record<Gender, AvatarModelConfig> = DEFAULT_AVATAR_MODELS
): AvatarInstance {
  const group = new THREE.Group();
  group.name = `avatar:${participant.id}`;

  const ownedGeometries = new Set<THREE.BufferGeometry>();
  const ownedMaterials = new Set<THREE.Material>();
  const ownedTextures = new Set<THREE.Texture>();

  const startSeated = participant.isMuted;
  let currentX = startSeated ? slot.x : slot.standX;
  let currentZ = startSeated ? slot.z : slot.standZ;
  let currentRotY = slot.rotY;
  let seatBlend = startSeated ? 1 : 0;
  group.position.set(currentX, 0, currentZ);
  group.rotation.y = currentRotY;

  // Subtle neon floor ring
  const ringGeo = new THREE.RingGeometry(0.4, 0.56, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(participant.color || '#ec4899'),
    transparent: true,
    opacity: startSeated ? 0.3 : 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const floorRing = new THREE.Mesh(ringGeo, ringMat);
  floorRing.position.set(0, 0.028, startSeated ? 0.24 : 0);
  floorRing.name = 'singRing';
  ownedGeometries.add(ringGeo);
  ownedMaterials.add(ringMat);
  group.add(floorRing);

  // Nameplate state
  let labelKey = `${participant.name}|${participant.isHost}|${!participant.isMuted}|${participant.color}`;
  let nameplate = createNameplateSprite(
    participant.name,
    participant.isHost,
    !participant.isMuted,
    participant.color || '#ec4899'
  );
  nameplate.sprite.position.set(0, participant.isHost ? 2.15 : 1.98, 0);
  group.add(nameplate.sprite);

  // Host crown (toggled smoothly without rebuild)
  const crown = createHostCrown(ownedGeometries, ownedMaterials);
  crown.visible = participant.isHost;
  crown.position.set(0, 1.88, 0);
  group.add(crown);

  // Glowing handheld microphone
  const mic = createHandheldMic(ownedGeometries, ownedMaterials);
  mic.visible = !participant.isMuted;

  // Immediate articulated placeholder while GLB loads
  let placeholder: ReturnType<typeof createPlaceholderRig> | null = createPlaceholderRig(
    participant.gender,
    participant.color || '#ec4899',
    ownedGeometries,
    ownedMaterials
  );
  group.add(placeholder.root);
  mic.position.set(0, -0.34, 0.06);
  mic.rotation.x = Math.PI * 0.38;
  placeholder.rightArm.add(mic);

  // Real GLB rigged state (populated asynchronously once per cached template)
  let modelRoot: THREE.Group | null = null;
  let mixerRoot: THREE.Group | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  let hasHeadTrack = false;
  let idleAction: THREE.AnimationAction | null = null;
  let singingAction: THREE.AnimationAction | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  let bones: BoneRoleMap = {};
  let restQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  let restDirs = new Map<BoneRole, THREE.Vector3>();
  let standingHipY = 0.92;
  let baseModelOffsetY = 0;
  let modelFacingOffset = 0;
  let disposed = false;

  const modelConfig = selectAvatarModelConfig(participant.gender, modelRegistry);

  const attachClipAction = (
    targetMixer: THREE.AnimationMixer,
    clips: THREE.AnimationClip[],
    name: string | null
  ): THREE.AnimationAction | null => {
    if (!name) return null;
    const clip = clips.find((c) => c.name === name);
    if (!clip) return null;
    const action = targetMixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    return action;
  };

  const crossfadeToAction = (next: THREE.AnimationAction | null) => {
    if (!next || next === activeAction) return;
    const headName = bones.head?.name ?? '';
    hasHeadTrack = headName
      ? next.getClip().tracks.some((tr) => tr.name.includes(headName))
      : false;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (activeAction) {
      activeAction.crossFadeTo(next, 0.35, true);
    }
    activeAction = next;
  };

  const mountTemplate = (template: CachedTemplate) => {
    if (disposed) return;

    // Remove & dispose placeholder ONLY (never touch shared templates)
    if (placeholder) {
      mic.parent?.remove(mic);
      group.remove(placeholder.root);
      placeholder.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && ownedGeometries.has(mesh.geometry)) {
          mesh.geometry.dispose();
          ownedGeometries.delete(mesh.geometry);
        }
        const rawMat = mesh.material;
        if (!rawMat) return;
        const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
        for (const m of mats) {
          if (ownedMaterials.has(m)) {
            m.dispose();
            ownedMaterials.delete(m);
          }
        }
      });
      placeholder = null;
    }

    // Clone rigged skeleton safely without sharing bone hierarchies
    const cloned = SkeletonUtils.clone(template.scene) as THREE.Group;
    const wrapper = new THREE.Group();
    wrapper.name = 'glbAvatarWrapper';

    cloned.scale.setScalar(template.scale);
    cloned.position.set(0, template.offsetY, 0);
    if (template.config.facingYawOffset !== 0) {
      cloned.rotation.y = template.config.facingYawOffset;
    }
    wrapper.add(cloned);
    modelFacingOffset = template.config.facingYawOffset;
    baseModelOffsetY = 0;

    // Compute subtle aura highlight on cloned materials? Keep textures strictly shared!
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      // Do NOT dispose cloned material's textures on unmount — they belong to template cache!
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => {
          const mc = m.clone();
          ownedMaterials.add(mc);
          return mc;
        });
      } else if (mesh.material) {
        const mc = mesh.material.clone();
        ownedMaterials.add(mc);
        mesh.material = mc;
      }
    });

    group.add(wrapper);
    modelRoot = wrapper;
    bones = mapRigBones(cloned);
    const captured = captureRestBoneInfo(wrapper, bones);
    restQuats = captured.restQuats;
    restDirs = captured.restDirs;
    standingHipY = captured.standingHipY;

    // Keep handheld mic in avatar `group` space (pure 1.0m scale — immune to 0.01 cm-rig bone scale!)
    // Its position tracks bones.rightHand world position smoothly every frame inside tick().
    group.add(mic);
    mic.scale.setScalar(1);
    mic.position.set(-0.22, 1.32, 0.34);
    mic.rotation.set(Math.PI * 0.24, 0, -0.18);
    mic.visible = !instance.participant.isMuted;

    // Setup skeletal AnimationMixer using singleton cached clips
    if (template.animations.length > 0) {
      mixerRoot = cloned;
      mixer = new THREE.AnimationMixer(cloned);
      const idleName = selectPreferredClipName(template.animations.map((c) => c.name), template.config.idleClipHints, true);
      const singName = selectPreferredClipName(template.animations.map((c) => c.name), template.config.singingClipHints, true);
      idleAction = attachClipAction(mixer, template.animations, idleName);
      singingAction = attachClipAction(mixer, template.animations, singName);
      const initial = !instance.participant.isMuted ? singingAction ?? idleAction : idleAction ?? singingAction;
      if (initial) {
        const headName = bones.head?.name ?? '';
        if (headName) {
          hasHeadTrack = initial
            .getClip()
            .tracks.some((tr) => tr.name.includes(headName));
        }
        initial.play();
        activeAction = initial;
      }
    }
  };

  const refreshNameplateIfNeeded = (p: Participant) => {
    const nextKey = `${p.name}|${p.isHost}|${!p.isMuted}|${p.color}`;
    if (nextKey === labelKey) return;
    labelKey = nextKey;

    group.remove(nameplate.sprite);
    nameplate.texture.dispose();
    nameplate.material.dispose();

    nameplate = createNameplateSprite(p.name, p.isHost, !p.isMuted, p.color || '#ec4899');
    group.add(nameplate.sprite);
  };

  const instance: AvatarInstance = {
    id: participant.id,
    gender: participant.gender,
    group,
    participant,
    slot,
    currentX,
    currentZ,
    currentRotY,
    seatBlend,
    phase: index * 1.17,
    disposed: false,

    updateParticipant(nextP: Participant, nextSlot: AvatarSlot) {
      if (disposed) return;
      const prevMuted = instance.participant.isMuted;
      instance.participant = nextP;
      instance.slot = nextSlot;

      ringMat.color.set(nextP.color || '#ec4899');
      crown.visible = nextP.isHost;
      mic.visible = !nextP.isMuted;

      if (placeholder) {
        placeholder.bodyMat.emissive.set(nextP.color || '#ec4899');
        placeholder.limbMat.emissive.set(nextP.color || '#ec4899');
        placeholder.neonMat.color.set(nextP.color || '#ec4899');
      }

      if (prevMuted !== nextP.isMuted && mixer) {
        crossfadeToAction(!nextP.isMuted ? singingAction ?? idleAction : idleAction ?? singingAction);
      }

      refreshNameplateIfNeeded(nextP);
    },

    tick(dt: number, timeSec: number, audioLevel: number, isPlaying: boolean) {
      if (disposed) return;
      const p = instance.participant;
      const targetSeated = p.isMuted ? 1 : 0;
      const lerpAlpha = Math.min(1, dt * 6.5);

      seatBlend += (targetSeated - seatBlend) * lerpAlpha;
      const targetX = p.isMuted ? instance.slot.x : instance.slot.standX;
      const targetZ = p.isMuted ? instance.slot.z : instance.slot.standZ;
      currentX += (targetX - currentX) * lerpAlpha;
      currentZ += (targetZ - currentZ) * lerpAlpha;
      currentRotY += (instance.slot.rotY - currentRotY) * lerpAlpha;

      group.position.set(currentX, 0, currentZ);
      group.rotation.y = currentRotY;

      instance.currentX = currentX;
      instance.currentZ = currentZ;
      instance.currentRotY = currentRotY;
      instance.seatBlend = seatBlend;

      const isStanding = seatBlend < 0.5;
      const isSinging = !p.isMuted && p.isSinging;

      // Floor neon ring pulse & placement
      floorRing.position.set(0, 0.028, seatBlend * 0.24);
      const ringOpacity = (1 - seatBlend) * (isSinging ? 0.92 : 0.78) + seatBlend * 0.3;
      ringMat.opacity = ringOpacity;
      const ringPulse =
        isStanding && isSinging
          ? 1 + Math.sin(timeSec * 6.4 + instance.phase) * 0.14 + audioLevel * 0.12
          : isStanding
            ? 1 + Math.sin(timeSec * 3.2 + instance.phase) * 0.06
            : 0.85;
      floorRing.scale.set(ringPulse, ringPulse, 1);

      // Nameplate & Host Crown vertical placement follows stand/sit smoothly
      const standingCrownY = 1.88;
      const seatedCrownY = 1.5;
      const crownY = standingCrownY + (seatedCrownY - standingCrownY) * seatBlend;
      const bounceY =
        !p.isMuted && isSinging
          ? Math.abs(Math.sin(timeSec * 5.8 + instance.phase)) * (0.04 + audioLevel * 0.05)
          : !p.isMuted
            ? Math.sin(timeSec * 2.4 + instance.phase) * 0.015
            : 0;
      crown.position.y = crownY + bounceY;
      crown.rotation.y = timeSec * 1.1;
      nameplate.sprite.position.set(0, crownY + (p.isHost ? 0.36 : 0.18) + bounceY, 0);

      if (modelRoot) {
        // 1. Update skeletal AnimationMixer first
        if (mixer) {
          const speed = !p.isMuted ? (isSinging ? 1.05 + audioLevel * 0.25 : 0.85) : 0.5;
          mixer.update(dt * speed);
        } else {
          // No clip? Reset bones to clean bind pose before procedural posing so avatar never freezes in T-pose
          for (const [bone, quat] of restQuats.entries()) {
            bone.quaternion.copy(quat);
          }
        }

        // 2. Smoothly lower/shift model root onto sofa cushion when seated
        const hipDrop = computeSeatedRootOffsetY(standingHipY, SEATED_HIP_HEIGHT_M);
        modelRoot.position.set(
          0,
          baseModelOffsetY + hipDrop * seatBlend + bounceY,
          SEATED_HIP_FORWARD_OFFSET_M * seatBlend
        );
        // Subtle groove rock
        const groove = isPlaying
          ? Math.sin(timeSec * (isSinging ? 4.2 : 2.3) + instance.phase) * (isSinging ? 0.045 : 0.025)
          : 0;
        modelRoot.rotation.set(0, groove * (1 - seatBlend * 0.6), groove * 0.45);
        modelRoot.updateMatrixWorld(true);

        // 3. Apply character-space procedural posing on top of mixer output / bind pose
        //    - Works identically for static T-pose MIT rigs (non-identity bind quats & 0.01 cm-scale bones)
        //    - Uses caller-exclusive scratch objects strictly disjoint from blendBoneToDirection internals
        modelRoot.getWorldQuaternion(_modelWorldQuat);
        _invModelWorldQuat.copy(_modelWorldQuat).invert();

        // Avoid double-negating local bone yaw inside procedural targets
        void modelFacingOffset;

        // Relax shoulders off rigid horizontal T-pose in ALL states when procedural posing drives the rig
        if (!mixer) {
          blendBoneToDirection(bones.leftShoulder, restDirs.get('leftShoulder'), DIR_LEFT_SHOULDER_RELAXED, _modelWorldQuat, _invModelWorldQuat, 1);
          blendBoneToDirection(bones.rightShoulder, restDirs.get('rightShoulder'), DIR_RIGHT_SHOULDER_RELAXED, _modelWorldQuat, _invModelWorldQuat, 1);
        }

        if (seatBlend > 0.02) {
          blendBoneToDirection(bones.leftUpLeg, restDirs.get('leftUpLeg'), DIR_LEFT_THIGH_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.rightUpLeg, restDirs.get('rightUpLeg'), DIR_RIGHT_THIGH_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.leftLeg, restDirs.get('leftLeg'), DIR_LEFT_SHIN_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.rightLeg, restDirs.get('rightLeg'), DIR_RIGHT_SHIN_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.leftArm, restDirs.get('leftArm'), DIR_LEFT_ARM_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.rightArm, restDirs.get('rightArm'), DIR_RIGHT_ARM_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.leftForeArm, restDirs.get('leftForeArm'), DIR_LEFT_FOREARM_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
          blendBoneToDirection(bones.rightForeArm, restDirs.get('rightForeArm'), DIR_RIGHT_FOREARM_SEATED, _modelWorldQuat, _invModelWorldQuat, seatBlend);
        }

        const standWeight = 1 - seatBlend;
        if (standWeight > 0.02) {
          // Always raise right arm cleanly to hold mic near chest/mouth while mic is open
          const singLift = isSinging ? Math.sin(timeSec * 4.5 + instance.phase) * 0.09 : Math.sin(timeSec * 2.0 + instance.phase) * 0.02;
          _poseTargetVec.set(DIR_RIGHT_ARM_SING.x, DIR_RIGHT_ARM_SING.y + singLift, DIR_RIGHT_ARM_SING.z).normalize();
          blendBoneToDirection(bones.rightArm, restDirs.get('rightArm'), _poseTargetVec, _modelWorldQuat, _invModelWorldQuat, standWeight * 0.92);
          blendBoneToDirection(bones.rightForeArm, restDirs.get('rightForeArm'), DIR_RIGHT_FOREARM_SING, _modelWorldQuat, _invModelWorldQuat, standWeight * 0.92);

          // If model has NO animation clips, bring left arm & legs into a relaxed lively standing pose
          if (!mixer) {
            const leftBeat = isPlaying && isSinging ? Math.sin(timeSec * 3.8 + instance.phase) * 0.14 : 0;
            _poseTargetVec.set(DIR_LEFT_FOREARM_STAND.x, DIR_LEFT_FOREARM_STAND.y + leftBeat, DIR_LEFT_FOREARM_STAND.z).normalize();
            blendBoneToDirection(bones.leftArm, restDirs.get('leftArm'), DIR_LEFT_ARM_STAND, _modelWorldQuat, _invModelWorldQuat, standWeight);
            blendBoneToDirection(bones.leftForeArm, restDirs.get('leftForeArm'), _poseTargetVec, _modelWorldQuat, _invModelWorldQuat, standWeight);
            blendBoneToDirection(bones.leftUpLeg, restDirs.get('leftUpLeg'), DIR_LEFT_THIGH_STAND, _modelWorldQuat, _invModelWorldQuat, standWeight);
            blendBoneToDirection(bones.rightUpLeg, restDirs.get('rightUpLeg'), DIR_RIGHT_THIGH_STAND, _modelWorldQuat, _invModelWorldQuat, standWeight);
            blendBoneToDirection(bones.leftLeg, restDirs.get('leftLeg'), DIR_SHIN_STAND, _modelWorldQuat, _invModelWorldQuat, standWeight);
            blendBoneToDirection(bones.rightLeg, restDirs.get('rightLeg'), DIR_SHIN_STAND, _modelWorldQuat, _invModelWorldQuat, standWeight);
          }
        }

        // Chill beat head nod in character X axis (works identically on non-identity bind quaternions!)
        if (bones.head && bones.head.parent) {
          const headRest = restQuats.get(bones.head);
          if ((!mixer || !hasHeadTrack) && headRest) {
            bones.head.quaternion.copy(headRest);
            bones.head.updateMatrixWorld(true);
          }
          const nodSpeed = isSinging ? 5.2 : 2.6;
          const nodAmp = isPlaying ? (isSinging ? 0.09 + audioLevel * 0.08 : 0.055) : 0.02;
          const nodAngle = Math.sin(timeSec * nodSpeed + instance.phase) * nodAmp;
          _headDeltaQuat.setFromAxisAngle(_headAxisVec, nodAngle);
          _headWorldDeltaQuat.copy(_modelWorldQuat).multiply(_headDeltaQuat).multiply(_invModelWorldQuat);
          bones.head.getWorldQuaternion(_headBoneWorldQuat);
          _headBoneWorldQuat.premultiply(_headWorldDeltaQuat);
          bones.head.parent.getWorldQuaternion(_headParentInvQuat).invert();
          bones.head.quaternion.copy(_headParentInvQuat).multiply(_headBoneWorldQuat);
          bones.head.updateMatrixWorld(true);
        }

        // Track glowing 3D mic right at the character's right hand in pure meter space (zero 0.01 scale bugs!)
        if (mic.visible) {
          const anchorBone = bones.rightHand ?? bones.rightForeArm;
          if (anchorBone) {
            anchorBone.getWorldPosition(_micWorldPos);
            group.worldToLocal(_micWorldPos);
            mic.position.set(_micWorldPos.x, _micWorldPos.y - 0.02, _micWorldPos.z + 0.02);
            const micNod = isSinging ? Math.sin(timeSec * 4.5 + instance.phase) * 0.08 : 0;
            mic.rotation.set(Math.PI * 0.24 + micNod, 0.12, -0.18);
          }
        }
      } else if (placeholder) {
        // Articulated placeholder animates identically in-place!
        const hipOffset = -0.32 * seatBlend;
        placeholder.root.position.set(0, hipOffset + bounceY, -0.06 * seatBlend);

        placeholder.leftThigh.rotation.x = -Math.PI / 2 * seatBlend;
        placeholder.rightThigh.rotation.x = -Math.PI / 2 * seatBlend;
        placeholder.leftShin.rotation.x = Math.PI / 2 * seatBlend;
        placeholder.rightShin.rotation.x = Math.PI / 2 * seatBlend;

        const armRelaxX = -0.5 * seatBlend;
        const armSingX = -1.05 * (1 - seatBlend);
        placeholder.rightArm.rotation.set(armSingX + armRelaxX, 0, -0.18);
        placeholder.leftArm.rotation.set(armRelaxX + 0.08, 0, 0.2);

        const sway = isPlaying
          ? Math.sin(timeSec * (isSinging ? 4.4 : 2.2) + instance.phase) * (isSinging ? 0.06 : 0.03)
          : 0;
        placeholder.upperBody.rotation.z = sway;
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;

      if (mixer) {
        mixer.stopAllAction();
        if (mixerRoot) {
          mixer.uncacheRoot(mixerRoot);
          mixerRoot = null;
        }
        mixer = null;
      }

      // Dispose nameplate canvas texture & material
      nameplate.texture.dispose();
      nameplate.material.dispose();

      // Dispose ONLY owned per-instance geometries/materials/textures
      // NEVER dispose shared cached template geometries or textures!
      for (const geo of ownedGeometries) {
        geo.dispose();
      }
      ownedGeometries.clear();

      for (const mat of ownedMaterials) {
        mat.dispose();
      }
      ownedMaterials.clear();

      for (const tex of ownedTextures) {
        tex.dispose();
      }
      ownedTextures.clear();

      group.removeFromParent();
    },
  };

  // Start async cached download immediately (zero duplicate downloads across room members)
  void loadAvatarTemplate(modelConfig).then((template) => {
    if (template && !disposed) {
      mountTemplate(template);
    }
  });

  return instance;
}
