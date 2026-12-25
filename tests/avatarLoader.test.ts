// @trace: REQ-003, REQ-005, REQ-015
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AVATAR_MODELS,
  SEATED_HIP_HEIGHT_M,
  TARGET_AVATAR_HEIGHT_M,
  blendBoneToDirection,
  computeAvatarNormalization,
  computeSeatedRootOffsetY,
  getAvatarModelUrl,
  matchBoneRole,
  normalizeBoneName,
  selectAvatarModelConfig,
  selectPreferredClipName,
} from '../src/client/three/avatarLoader';

describe('avatarLoader pure helpers (Node / no WebGL)', () => {
  it('selects local .glb model URLs by gender', () => {
    expect(getAvatarModelUrl('female')).toBe('/models/avatar-female.glb');
    expect(getAvatarModelUrl('male')).toBe('/models/avatar-male.glb');
    expect(getAvatarModelUrl('neutral')).toBe('/models/avatar-neutral.glb');

    expect(selectAvatarModelConfig('female').targetHeight).toBe(TARGET_AVATAR_HEIGHT_M);
    expect(selectAvatarModelConfig('male').url).toBe(DEFAULT_AVATAR_MODELS.male.url);
    expect(selectAvatarModelConfig('neutral').url).toBe(DEFAULT_AVATAR_MODELS.neutral.url);
  });

  it('normalizes model height to ~1.72m and grounds feet at y = 0', () => {
    // Model already ~1.72m grounded at 0
    const exact = computeAvatarNormalization(0, 1.72, 1.72);
    expect(exact.scale).toBeCloseTo(1, 5);
    expect(exact.offsetY).toBeCloseTo(0, 5);

    // Centimeter-scale Mixamo rig (height = 172 units, minY = -2)
    const cm = computeAvatarNormalization(-2, 170, 1.72);
    expect(cm.scale).toBeCloseTo(0.01, 5);
    expect(cm.offsetY).toBeCloseTo(0.02, 5);
    // Grounded min Y after transform: -2 * scale + offsetY === 0
    expect(-2 * cm.scale + cm.offsetY).toBeCloseTo(0, 6);
    // Top Y after transform: 170 * scale + offsetY === 1.72
    expect(170 * cm.scale + cm.offsetY).toBeCloseTo(1.72, 6);

    // Small stylized model (height = 0.86m, floating at minY = 0.1)
    const small = computeAvatarNormalization(0.1, 0.96, 1.72);
    expect(small.scale).toBeCloseTo(2, 5);
    expect(0.1 * small.scale + small.offsetY).toBeCloseTo(0, 6);
    expect(0.96 * small.scale + small.offsetY).toBeCloseTo(1.72, 6);
  });

  it('guards against degenerate or invalid bounds during normalization', () => {
    const flat = computeAvatarNormalization(1.0, 1.0, 1.72);
    expect(flat.scale).toBe(1);
    expect(flat.offsetY).toBe(0);

    const nan = computeAvatarNormalization(Number.NaN, 2.0, 1.72);
    expect(nan.scale).toBe(1);
    expect(nan.offsetY).toBe(0);
  });

  it('normalizes and matches bone roles across Mixamo, Blender, and VRM naming styles', () => {
    expect(normalizeBoneName('mixamorig:RightHand')).toBe('righthand');
    expect(normalizeBoneName('mixamorig1RightUpLeg')).toBe('rightupleg');
    expect(normalizeBoneName('Armature_Left_Leg')).toBe('leftleg');

    expect(matchBoneRole('mixamorig:Hips')).toBe('hips');
    expect(matchBoneRole('mixamorigRightHand')).toBe('rightHand');
    expect(matchBoneRole('mixamorig:LeftUpLeg')).toBe('leftUpLeg');
    expect(matchBoneRole('mixamorig:LeftLeg')).toBe('leftLeg');
    expect(matchBoneRole('mixamorig:RightUpLeg')).toBe('rightUpLeg');
    expect(matchBoneRole('mixamorig:RightLeg')).toBe('rightLeg');
    expect(matchBoneRole('mixamorig:Head')).toBe('head');
    expect(matchBoneRole('mixamorig:Spine2')).toBe('chest');

    // Blender / standard naming
    expect(matchBoneRole('Pelvis')).toBe('hips');
    expect(matchBoneRole('Right_ForeArm')).toBe('rightForeArm');
    expect(matchBoneRole('LeftUpperArm')).toBe('leftArm');
    expect(matchBoneRole('Hand.R')).toBe('rightHand');
    expect(matchBoneRole('Thigh_L')).toBe('leftUpLeg');
    expect(matchBoneRole('Calf_R')).toBe('rightLeg');

    // Must ignore fingers, toes, eyes, hair, and end nubs
    expect(matchBoneRole('mixamorig:RightHandIndex1')).toBeNull();
    expect(matchBoneRole('mixamorig:RightHandThumb2')).toBeNull();
    expect(matchBoneRole('mixamorig:LeftToeBase')).toBeNull();
    expect(matchBoneRole('mixamorig:HeadTop_End')).toBeNull();
    expect(matchBoneRole('Eye_L')).toBeNull();

    // All core bones from bundled MIT VALID GLBs (c-frame/valid-avatars-glb)
    const validRigBones: [string, string][] = [
      ['Hips', 'hips'],
      ['Spine', 'spine'],
      ['Spine2', 'chest'],
      ['Neck', 'neck'],
      ['Head', 'head'],
      ['LeftShoulder', 'leftShoulder'],
      ['RightShoulder', 'rightShoulder'],
      ['LeftArm', 'leftArm'],
      ['LeftForeArm', 'leftForeArm'],
      ['LeftHand', 'leftHand'],
      ['RightArm', 'rightArm'],
      ['RightForeArm', 'rightForeArm'],
      ['RightHand', 'rightHand'],
      ['LeftUpLeg', 'leftUpLeg'],
      ['LeftLeg', 'leftLeg'],
      ['LeftFoot', 'leftFoot'],
      ['RightUpLeg', 'rightUpLeg'],
      ['RightLeg', 'rightLeg'],
      ['RightFoot', 'rightFoot'],
    ];
    for (const [boneName, expectedRole] of validRigBones) {
      expect(matchBoneRole(boneName)).toBe(expectedRole);
    }
  });

  it('selects best animation clip and avoids T-pose when alternatives exist', () => {
    const soldierClips = ['Idle', 'Run', 'TPose', 'Walk'];
    expect(selectPreferredClipName(soldierClips, ['idle', 'stand'])).toBe('Idle');
    expect(selectPreferredClipName(soldierClips, ['dance', 'walk'])).toBe('Walk');

    const onlyTPose = ['TPose'];
    expect(selectPreferredClipName(onlyTPose, ['idle'])).toBe('TPose');

    const michelleClips = ['SambaDance'];
    expect(selectPreferredClipName(michelleClips, ['samba', 'idle'])).toBe('SambaDance');

    expect(selectPreferredClipName([], ['idle'])).toBeNull();
  });

  it('computes safe seated hip vertical drop for VIP sofa cushion height', () => {
    // Standard 1.72m human standing hip around ~0.92m -> seated hip ~0.52m => drop -0.40m
    expect(computeSeatedRootOffsetY(0.92, SEATED_HIP_HEIGHT_M)).toBeCloseTo(SEATED_HIP_HEIGHT_M - 0.92, 5);
    // Degenerate rig hip height fallback
    expect(computeSeatedRootOffsetY(0, SEATED_HIP_HEIGHT_M)).toBe(-0.38);
    // Clamped extremes
    expect(computeSeatedRootOffsetY(2.5, SEATED_HIP_HEIGHT_M)).toBe(-1.0);
    expect(computeSeatedRootOffsetY(0.2, SEATED_HIP_HEIGHT_M)).toBe(0.2);
  });

  it('aligns multiple bones on a rotated rig with non-identity bind quats without mutating caller scratch objects', () => {
    const modelRoot = new THREE.Group();
    modelRoot.rotation.y = Math.PI / 3; // 60° yaw

    const thigh = new THREE.Bone();
    thigh.position.set(0.1, 0.95, 0);
    thigh.quaternion.setFromEuler(new THREE.Euler(0.12, -0.35, 0.25)); // non-identity bind quat
    const shin = new THREE.Bone();
    shin.position.set(0, -0.45, 0);
    const foot = new THREE.Bone();
    foot.position.set(0, -0.42, 0);

    modelRoot.add(thigh);
    thigh.add(shin);
    shin.add(foot);
    modelRoot.updateMatrixWorld(true);

    const modelWorldQuat = new THREE.Quaternion();
    modelRoot.getWorldQuaternion(modelWorldQuat);
    const invModelWorldQuat = modelWorldQuat.clone().invert();
    const origModelQuat = modelWorldQuat.clone();
    const origInvQuat = invModelWorldQuat.clone();

    const targetThigh = new THREE.Vector3(0.09, -0.04, 0.99).normalize();
    const targetShin = new THREE.Vector3(0.03, -0.99, 0.1).normalize();
    const origTargetThigh = targetThigh.clone();
    const origTargetShin = targetShin.clone();
    const restDir = new THREE.Vector3(0, -1, 0);

    blendBoneToDirection(thigh, restDir, targetThigh, modelWorldQuat, invModelWorldQuat, 1);
    blendBoneToDirection(shin, restDir, targetShin, modelWorldQuat, invModelWorldQuat, 1);

    // Caller quaternions & target vectors MUST remain 100% unmutated
    expect(modelWorldQuat.angleTo(origModelQuat)).toBeLessThan(1e-7);
    expect(invModelWorldQuat.angleTo(origInvQuat)).toBeLessThan(1e-7);
    expect(targetThigh.distanceTo(origTargetThigh)).toBeLessThan(1e-7);
    expect(targetShin.distanceTo(origTargetShin)).toBeLessThan(1e-7);

    // Resulting bone world directions transformed back to character space MUST match targets
    modelRoot.updateMatrixWorld(true);
    const pThigh = new THREE.Vector3();
    const pShin = new THREE.Vector3();
    const pFoot = new THREE.Vector3();
    thigh.getWorldPosition(pThigh);
    shin.getWorldPosition(pShin);
    foot.getWorldPosition(pFoot);

    const actualThighChar = pShin.clone().sub(pThigh).normalize().applyQuaternion(invModelWorldQuat);
    const actualShinChar = pFoot.clone().sub(pShin).normalize().applyQuaternion(invModelWorldQuat);

    expect(actualThighChar.dot(origTargetThigh)).toBeGreaterThan(0.999);
    expect(actualShinChar.dot(origTargetShin)).toBeGreaterThan(0.999);
  });
});
