import type * as ThreeTypes from 'three';
import { UNLOCKABLE_CLASSROOM_CHARACTERS } from '$convex/shared/esl_classroom_characters';
import { sampleQuirkyHeroMotion, type QuirkyClipMotion } from './clip-sequence-controller';
import type { ThreeModule } from './procedural-models';

export interface RestTransform {
	node: ThreeTypes.Object3D;
	posX: number;
	posY: number;
	posZ: number;
	rotX: number;
	rotY: number;
	rotZ: number;
	scaleX: number;
	scaleY: number;
	scaleZ: number;
	quat: ThreeTypes.Quaternion;
}

export interface EmissivePulseRef {
	mat: ThreeTypes.MeshStandardMaterial;
	baseIntensity: number;
	baseColor: number;
	baseEmissive: number;
}

export interface GlowRingRef {
	mesh: ThreeTypes.Mesh;
	mat: ThreeTypes.MeshBasicMaterial;
	baseY: number;
}

export interface SpiderLegRef {
	hip: RestTransform | null;
	knee: RestTransform | null;
	side: 1 | -1;
	phaseOffset: number;
}

export interface HeroRigRefs {
	clonedMaterials: ThreeTypes.MeshStandardMaterial[];
	emissivePulseMats: EmissivePulseRef[];
	accentRing: GlowRingRef | null;
	// Bespoke legacy heroes
	scoutEmissiveMats: ThreeTypes.MeshStandardMaterial[];
	scoutPulseHalo: ThreeTypes.Mesh | null;
	scoutHaloMat: ThreeTypes.MeshBasicMaterial | null;
	scoutLeftHand: RestTransform | null;
	scoutRightHand: RestTransform | null;
	scoutLeftEar: RestTransform | null;
	scoutRightEar: RestTransform | null;
	spookyBodyMats: ThreeTypes.MeshStandardMaterial[];
	mochaFace: RestTransform | null;
	mochaLiquid: RestTransform | null;
	knightSpine2: ThreeTypes.Object3D | null;
	knightNeck: ThreeTypes.Object3D | null;
	knightHead: ThreeTypes.Object3D | null;
	// Spider Bot
	spiderBodyMove: RestTransform | null;
	spiderBodyRot: RestTransform | null;
	spiderLegs: SpiderLegRef[];
	spiderEyeL: RestTransform | null;
	spiderEyeR: RestTransform | null;
	spiderEyelidL: RestTransform | null;
	spiderEyelidR: RestTransform | null;
	spiderFaceMats: EmissivePulseRef[];
	// Articulated robots (re-pivoted on clones)
	maxHead: RestTransform | null;
	maxArmL: RestTransform | null;
	maxArmR: RestTransform | null;
	maxBodyTop: RestTransform | null;
	maxEyeMats: EmissivePulseRef[];
	maxBodyMats: EmissivePulseRef[];
	cyberPelvis: RestTransform | null;
	cyberTurret: RestTransform | null;
	cyberLegL: RestTransform | null;
	cyberShinL: RestTransform | null;
	cyberFootL: RestTransform | null;
	cyberLegR: RestTransform | null;
	cyberShinR: RestTransform | null;
	cyberFootR: RestTransform | null;
	cyberGreenMats: EmissivePulseRef[];
	cyberRedMats: EmissivePulseRef[];
	retroHead: RestTransform | null;
	retroArms: RestTransform | null;
	retroArmL: RestTransform | null;
	retroForearmL: RestTransform | null;
	retroHandL: RestTransform | null;
	retroArmR: RestTransform | null;
	retroForearmR: RestTransform | null;
	retroHandR: RestTransform | null;
	retroLegL: RestTransform | null;
	retroLegR: RestTransform | null;
	retroEyeL: RestTransform | null;
	retroEyeR: RestTransform | null;
	retroSmile: RestTransform | null;
	retroEyeMats: EmissivePulseRef[];
	retroFaceMats: EmissivePulseRef[];
	// Mini Robo skinned bones & glowing visor face
	miniRoboHead: RestTransform | null;
	miniRoboArmL: RestTransform | null;
	miniRoboArmR: RestTransform | null;
	miniRoboEyeL: RestTransform | null;
	miniRoboEyeR: RestTransform | null;
	miniRoboSmile: RestTransform | null;
	miniRoboFaceMats: EmissivePulseRef[];
	// Space Alien articulated parts
	alienAntennaA: RestTransform | null;
	alienAntennaB: RestTransform | null;
	alienAntenna: RestTransform | null;
	alienArmL: RestTransform | null;
	alienArmR: RestTransform | null;
	alienEyeL: RestTransform | null;
	alienEyeR: RestTransform | null;
	alienMouth: RestTransform | null;
	alienOrbMats: EmissivePulseRef[];
	// Skeleton detachable-head comedy rig
	skelSkull: RestTransform | null;
	skelTorso: RestTransform | null;
	skelArmL: RestTransform | null;
	skelForearmL: RestTransform | null;
	skelArmR: RestTransform | null;
	skelForearmR: RestTransform | null;
	skelLegL: RestTransform | null;
	skelLegR: RestTransform | null;
	// Vintage Bot (rig_bot) articulated hierarchy
	rigHead: RestTransform | null;
	rigEyeL: RestTransform | null;
	rigEyeR: RestTransform | null;
	rigArmL: RestTransform | null;
	rigForearmL: RestTransform | null;
	rigThumbL: RestTransform | null;
	rigFingerFrontL: RestTransform | null;
	rigFingerBackL: RestTransform | null;
	rigArmR: RestTransform | null;
	rigForearmR: RestTransform | null;
	rigThumbR: RestTransform | null;
	rigFingerFrontR: RestTransform | null;
	rigFingerBackR: RestTransform | null;
	rigLegL: RestTransform | null;
	rigLegR: RestTransform | null;
	// Blue Monster waving rig & face
	blueArmR: RestTransform | null;
	blueArmL: RestTransform | null;
	blueEyeL: RestTransform | null;
	blueEyeR: RestTransform | null;
	blueMouth: RestTransform | null;
	// UFO Alien lights
	ufoLightMats: EmissivePulseRef[];
	// Utility Bot (utility_robot) articulated welder/drill drone
	utilityPelvis: RestTransform | null;
	utilityHead: RestTransform | null;
	utilityEye: RestTransform | null;
	utilityArmL: RestTransform | null;
	utilityArmR: RestTransform | null;
	utilityForearmL: RestTransform | null;
	utilityForearmR: RestTransform | null;
	utilityToolL: RestTransform | null;
	utilityToolR: RestTransform | null;
	utilityDrillL: RestTransform | null;
	utilityDrillR: RestTransform | null;
	utilityEyeMats: EmissivePulseRef[];
	utilitySparkL: ThreeTypes.Mesh | null;
	utilitySparkR: ThreeTypes.Mesh | null;
	utilitySparkMatL: ThreeTypes.MeshBasicMaterial | null;
	utilitySparkMatR: ThreeTypes.MeshBasicMaterial | null;
}

export interface SelectedMotionDelta {
	offsetY: number;
	rotX: number;
	rotY: number;
	rotZ: number;
	scaleX: number;
	scaleY: number;
	scaleZ: number;
}

export const SPECIAL_HERO_IDS: ReadonlySet<string> = new Set(
	UNLOCKABLE_CLASSROOM_CHARACTERS.map((c) => c.id)
);

function smoothstep(edge0: number, edge1: number, x: number): number {
	const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
	return t * t * (3 - 2 * t);
}

/**
 * Smooth-stepped robotic servo interpolation with mechanical dwell holds
 * between discrete target angles (snappier and more mechanical than sine bobbing).
 */
export function servoStep(t: number, cycleSec: number, targets: readonly number[]): number {
	if (targets.length === 0) return 0;
	if (targets.length === 1) return targets[0];
	const norm = ((t % cycleSec) + cycleSec) % cycleSec;
	const segDur = cycleSec / targets.length;
	const idx = Math.floor(norm / segDur) % targets.length;
	const nextIdx = (idx + 1) % targets.length;
	const local = (norm - idx * segDur) / segDur;
	// Hold target for first 58% of each beat, then crisp mechanical slew to next angle.
	const blend = smoothstep(0.58, 0.92, local);
	return targets[idx] + (targets[nextIdx] - targets[idx]) * blend;
}

export function captureRest(node: ThreeTypes.Object3D | undefined): RestTransform | null {
	if (!node) return null;
	return {
		node,
		posX: node.position.x,
		posY: node.position.y,
		posZ: node.position.z,
		rotX: node.rotation.x,
		rotY: node.rotation.y,
		rotZ: node.rotation.z,
		scaleX: node.scale.x,
		scaleY: node.scale.y,
		scaleZ: node.scale.z,
		quat: node.quaternion.clone()
	};
}

export function restoreRest(ref: RestTransform | null): void {
	if (!ref) return;
	ref.node.position.set(ref.posX, ref.posY, ref.posZ);
	ref.node.scale.set(ref.scaleX, ref.scaleY, ref.scaleZ);
	ref.node.quaternion.copy(ref.quat);
}

function setRestLocalRotation(ref: RestTransform, x: number, y: number, z: number): void {
	ref.node.quaternion.copy(ref.quat);
	if (x !== 0) ref.node.rotateX(x);
	if (y !== 0) ref.node.rotateY(y);
	if (z !== 0) ref.node.rotateZ(z);
}

function setRestZThenX(ref: RestTransform, rotZ: number, rotX: number, rotY = 0): void {
	ref.node.quaternion.copy(ref.quat);
	if (rotZ !== 0) ref.node.rotateZ(rotZ);
	if (rotY !== 0) ref.node.rotateY(rotY);
	if (rotX !== 0) ref.node.rotateX(rotX);
}

function setRestAxisSpin(
	ref: RestTransform,
	ax: number,
	ay: number,
	az: number,
	angle: number
): void {
	const len = Math.hypot(ax, ay, az) || 1;
	const half = angle * 0.5;
	const s = Math.sin(half) / len;
	ref.node.quaternion.set(ax * s, ay * s, az * s, Math.cos(half));
	ref.node.quaternion.premultiply(ref.quat);
}

function wrapPi(angle: number): number {
	let a = angle;
	while (a > Math.PI) a -= Math.PI * 2;
	while (a < -Math.PI) a += Math.PI * 2;
	return a;
}

/**
 * Analytical 2-link reverse-knee (digitigrade / ED-209) inverse kinematics in the YZ plane.
 * Rotating a link around +X by +theta adds +theta to phi = atan2(z, y).
 * Taking phi1 = phiHA + alpha keeps the knee bent behind (-Z) the hip-ankle line.
 */
function solveReverseKneeIk(
	ty0: number,
	tz0: number,
	sy0: number,
	sz0: number,
	targetDy: number,
	targetDz: number,
	pelvisPitchX: number,
	targetFootPitch: number
): { hipPitch: number; kneePitch: number; anklePitch: number } {
	const l1 = Math.hypot(ty0, tz0);
	const l2 = Math.hypot(sy0, sz0);
	const phi1Rest = Math.atan2(tz0, ty0);
	const phi2Rest = Math.atan2(sz0, sy0);
	const rawD = Math.hypot(targetDy, targetDz);
	const minD = Math.abs(l1 - l2) + 0.08;
	const maxD = l1 + l2 - 0.12;
	const clampedD = Math.max(minD, Math.min(maxD, rawD));
	const scale = clampedD / Math.max(rawD, 1e-6);
	const dy = targetDy * scale;
	const dz = targetDz * scale;
	const phiHA = Math.atan2(dz, dy);
	const cosAlpha = Math.max(
		-1,
		Math.min(1, (l1 * l1 + clampedD * clampedD - l2 * l2) / Math.max(2 * l1 * clampedD, 1e-6))
	);
	const phi1 = phiHA + Math.acos(cosAlpha);
	const sy = dy - l1 * Math.cos(phi1);
	const sz = dz - l1 * Math.sin(phi1);
	const phi2 = Math.atan2(sz, sy);
	return {
		hipPitch: wrapPi(phi1 - phi1Rest - pelvisPitchX),
		kneePitch: wrapPi(phi2 - phi2Rest - (phi1 - phi1Rest)),
		anklePitch: wrapPi(targetFootPitch - (phi2 - phi2Rest))
	};
}

function findNodeFuzzy(
	root: ThreeTypes.Object3D,
	rawName: string
): ThreeTypes.Object3D | undefined {
	const exact = root.getObjectByName(rawName);
	if (exact) return exact;
	const sanitized = rawName.replace(/[.:]/g, '');
	const bySanitized = root.getObjectByName(sanitized);
	if (bySanitized) return bySanitized;
	let found: ThreeTypes.Object3D | undefined;
	root.traverse((obj) => {
		if (!found && obj.name.replace(/[.:]/g, '') === sanitized) {
			found = obj;
		}
	});
	return found;
}

type PivotAnchor = 'bottom-center' | 'center' | 'inner-top-left' | 'inner-top-right' | 'top-center';

/**
 * Inserts a pivot Group at the joint anchor of `nodes` in their common parent's local
 * space, wrapping them via an inverse offset so FBX-baked meshes rotate around real joints
 * with zero limb detachment regardless of node rotations/scales.
 */
function rePivotNodes(
	THREE: ThreeModule,
	nodes: readonly ThreeTypes.Object3D[],
	anchor: PivotAnchor
): RestTransform | null {
	if (nodes.length === 0) return null;
	const parent = nodes[0].parent;
	if (!parent || nodes.some((n) => n.parent !== parent)) return null;

	parent.updateMatrixWorld(true);
	const invParent = new THREE.Matrix4().copy(parent.matrixWorld).invert();
	const combinedBox = new THREE.Box3();
	const tempMat = new THREE.Matrix4();
	const tempBox = new THREE.Box3();

	for (const node of nodes) {
		node.traverse((obj) => {
			if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
			if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
			if (!obj.geometry.boundingBox || obj.geometry.boundingBox.isEmpty()) return;
			tempMat.multiplyMatrices(invParent, obj.matrixWorld);
			tempBox.copy(obj.geometry.boundingBox).applyMatrix4(tempMat);
			combinedBox.union(tempBox);
		});
	}

	if (combinedBox.isEmpty()) return null;
	const center = new THREE.Vector3();
	combinedBox.getCenter(center);

	const anchorPt = center.clone();
	if (anchor === 'bottom-center') {
		anchorPt.y = combinedBox.min.y;
	} else if (anchor === 'top-center') {
		anchorPt.y = combinedBox.max.y;
	} else if (anchor === 'inner-top-left') {
		anchorPt.x = combinedBox.min.x + (combinedBox.max.x - combinedBox.min.x) * 0.2;
		anchorPt.y = combinedBox.max.y - (combinedBox.max.y - combinedBox.min.y) * 0.14;
	} else if (anchor === 'inner-top-right') {
		anchorPt.x = combinedBox.max.x - (combinedBox.max.x - combinedBox.min.x) * 0.2;
		anchorPt.y = combinedBox.max.y - (combinedBox.max.y - combinedBox.min.y) * 0.14;
	}

	const pivot = new THREE.Group();
	pivot.name = `${nodes[0].name}_pivot`;
	pivot.position.copy(anchorPt);

	const offsetGroup = new THREE.Group();
	offsetGroup.position.set(-anchorPt.x, -anchorPt.y, -anchorPt.z);
	pivot.add(offsetGroup);

	parent.add(pivot);
	for (const node of nodes) {
		offsetGroup.add(node);
	}

	return captureRest(pivot);
}

function addGlowRing(
	THREE: ThreeModule,
	holder: ThreeTypes.Group,
	color: number,
	innerR: number,
	outerR: number,
	y: number,
	zOffset: number
): GlowRingRef {
	const mat = new THREE.MeshBasicMaterial({
		color,
		transparent: true,
		opacity: 0,
		side: THREE.DoubleSide,
		depthWrite: false
	});
	const mesh = new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 32), mat);
	mesh.rotation.x = -Math.PI / 2;
	mesh.position.set(0, y, zOffset);
	mesh.visible = false;
	holder.add(mesh);
	return { mesh, mat, baseY: y };
}

function makeEmptyRig(): HeroRigRefs {
	return {
		clonedMaterials: [],
		emissivePulseMats: [],
		accentRing: null,
		scoutEmissiveMats: [],
		scoutPulseHalo: null,
		scoutHaloMat: null,
		scoutLeftHand: null,
		scoutRightHand: null,
		scoutLeftEar: null,
		scoutRightEar: null,
		spookyBodyMats: [],
		mochaFace: null,
		mochaLiquid: null,
		knightSpine2: null,
		knightNeck: null,
		knightHead: null,
		spiderBodyMove: null,
		spiderBodyRot: null,
		spiderLegs: [],
		spiderEyeL: null,
		spiderEyeR: null,
		spiderEyelidL: null,
		spiderEyelidR: null,
		spiderFaceMats: [],
		maxHead: null,
		maxArmL: null,
		maxArmR: null,
		maxBodyTop: null,
		maxEyeMats: [],
		maxBodyMats: [],
		cyberPelvis: null,
		cyberTurret: null,
		cyberLegL: null,
		cyberShinL: null,
		cyberFootL: null,
		cyberLegR: null,
		cyberShinR: null,
		cyberFootR: null,
		cyberGreenMats: [],
		cyberRedMats: [],
		retroHead: null,
		retroArms: null,
		retroArmL: null,
		retroForearmL: null,
		retroHandL: null,
		retroArmR: null,
		retroForearmR: null,
		retroHandR: null,
		retroLegL: null,
		retroLegR: null,
		retroEyeL: null,
		retroEyeR: null,
		retroSmile: null,
		retroEyeMats: [],
		retroFaceMats: [],
		miniRoboHead: null,
		miniRoboArmL: null,
		miniRoboArmR: null,
		miniRoboEyeL: null,
		miniRoboEyeR: null,
		miniRoboSmile: null,
		miniRoboFaceMats: [],
		alienAntennaA: null,
		alienAntennaB: null,
		alienAntenna: null,
		alienArmL: null,
		alienArmR: null,
		alienEyeL: null,
		alienEyeR: null,
		alienMouth: null,
		alienOrbMats: [],
		skelSkull: null,
		skelTorso: null,
		skelArmL: null,
		skelForearmL: null,
		skelArmR: null,
		skelForearmR: null,
		skelLegL: null,
		skelLegR: null,
		rigHead: null,
		rigEyeL: null,
		rigEyeR: null,
		rigArmL: null,
		rigForearmL: null,
		rigThumbL: null,
		rigFingerFrontL: null,
		rigFingerBackL: null,
		rigArmR: null,
		rigForearmR: null,
		rigThumbR: null,
		rigFingerFrontR: null,
		rigFingerBackR: null,
		rigLegL: null,
		rigLegR: null,
		blueArmR: null,
		blueArmL: null,
		blueEyeL: null,
		blueEyeR: null,
		blueMouth: null,
		ufoLightMats: [],
		utilityPelvis: null,
		utilityHead: null,
		utilityEye: null,
		utilityArmL: null,
		utilityArmR: null,
		utilityForearmL: null,
		utilityForearmR: null,
		utilityToolL: null,
		utilityToolR: null,
		utilityDrillL: null,
		utilityDrillR: null,
		utilityEyeMats: [],
		utilitySparkL: null,
		utilitySparkR: null,
		utilitySparkMatL: null,
		utilitySparkMatR: null
	};
}

export function buildHeroRig(
	THREE: ThreeModule,
	holder: ThreeTypes.Group,
	cloned: ThreeTypes.Group,
	characterId: string,
	haloZOffset = 0
): HeroRigRefs | null {
	if (!SPECIAL_HERO_IDS.has(characterId)) return null;
	const rig = makeEmptyRig();
	const seenMats = new Map<ThreeTypes.Material, ThreeTypes.MeshStandardMaterial>();

	const cloneNamedMat = (
		targetName: string,
		bucket: ThreeTypes.MeshStandardMaterial[],
		pulseBucket?: EmissivePulseRef[]
	) => {
		cloned.traverse((obj) => {
			if (!(obj instanceof THREE.Mesh)) return;
			const handleMat = (mat: ThreeTypes.Material): ThreeTypes.Material => {
				if (!(mat instanceof THREE.MeshStandardMaterial) || mat.name !== targetName) return mat;
				let copy = seenMats.get(mat);
				if (!copy) {
					copy = mat.clone();
					seenMats.set(mat, copy);
					rig.clonedMaterials.push(copy);
					bucket.push(copy);
					if (pulseBucket) {
						pulseBucket.push({
							mat: copy,
							baseIntensity: copy.emissiveIntensity,
							baseColor: copy.color.getHex(),
							baseEmissive: copy.emissive.getHex()
						});
					}
				}
				return copy;
			};
			if (Array.isArray(obj.material)) {
				obj.material = obj.material.map(handleMat);
			} else if (obj.material) {
				obj.material = handleMat(obj.material);
			}
		});
	};

	const cloneAllEmissiveMats = () => {
		cloned.traverse((obj) => {
			if (!(obj instanceof THREE.Mesh)) return;
			const handleMat = (mat: ThreeTypes.Material): ThreeTypes.Material => {
				const existing = seenMats.get(mat);
				if (existing) return existing;
				if (
					mat instanceof THREE.MeshStandardMaterial &&
					(mat.emissive.getHex() !== 0 || mat.emissiveMap !== null)
				) {
					const copy = mat.clone();
					seenMats.set(mat, copy);
					rig.clonedMaterials.push(copy);
					rig.emissivePulseMats.push({
						mat: copy,
						baseIntensity: copy.emissiveIntensity,
						baseColor: copy.color.getHex(),
						baseEmissive: copy.emissive.getHex()
					});
					return copy;
				}
				return mat;
			};
			if (Array.isArray(obj.material)) {
				obj.material = obj.material.map(handleMat);
			} else if (obj.material) {
				obj.material = handleMat(obj.material);
			}
		});
	};

	if (characterId === 'scout_bot') {
		cloneNamedMat('Stylized_Sci_Fi_Robot_E', rig.scoutEmissiveMats);
		rig.scoutLeftHand = captureRest(cloned.getObjectByName('Left_Hand_01_05'));
		rig.scoutRightHand = captureRest(cloned.getObjectByName('Right_Hand_01_01'));
		rig.scoutLeftEar = captureRest(cloned.getObjectByName('Left_Ear_08'));
		rig.scoutRightEar = captureRest(cloned.getObjectByName('Right_Ear_04'));
		const haloMat = new THREE.MeshBasicMaterial({
			color: 0x38bdf8,
			transparent: true,
			opacity: 0,
			side: THREE.DoubleSide,
			depthWrite: false
		});
		const halo = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 28), haloMat);
		halo.rotation.x = -Math.PI / 2;
		halo.position.set(0, 0.65, haloZOffset);
		halo.visible = false;
		holder.add(halo);
		rig.scoutPulseHalo = halo;
		rig.scoutHaloMat = haloMat;
	} else if (characterId === 'spooky_cat') {
		cloneNamedMat('Material', rig.spookyBodyMats);
	} else if (characterId === 'mocha_cat') {
		rig.mochaFace = captureRest(cloned.getObjectByName('Face'));
		rig.mochaLiquid = captureRest(cloned.getObjectByName('Liquid'));
	} else if (characterId === 'mini_knight') {
		rig.knightSpine2 = cloned.getObjectByName('mixamorigSpine2_04') ?? null;
		rig.knightNeck = cloned.getObjectByName('mixamorigNeck_05') ?? null;
		rig.knightHead = cloned.getObjectByName('mixamorigHead_06') ?? null;
	} else if (characterId === 'spider_bot') {
		rig.spiderBodyMove = captureRest(findNodeFuzzy(cloned, 'Bone_Body_Movement'));
		rig.spiderBodyRot = captureRest(findNodeFuzzy(cloned, 'Bone_Body_Rotation'));
		rig.spiderEyeL = captureRest(findNodeFuzzy(cloned, 'Bone_Eye_L'));
		rig.spiderEyeR = captureRest(findNodeFuzzy(cloned, 'Bone_Eye_R'));
		rig.spiderEyelidL = captureRest(findNodeFuzzy(cloned, 'Bone_Eyelid_L'));
		rig.spiderEyelidR = captureRest(findNodeFuzzy(cloned, 'Bone_Eyelid_R'));
		cloneNamedMat('Face', [], rig.spiderFaceMats);
		// Alternating tetrapod gait: Group A = (L1, R2, L3, R4), Group B = (R1, L2, R3, L4)
		const legSpecs: ReadonlyArray<{ num: string; side: 'L' | 'R'; sideSign: 1 | -1; alt: number }> =
			[
				{ num: '001', side: 'L', sideSign: 1, alt: 0 },
				{ num: '002', side: 'L', sideSign: 1, alt: 1 },
				{ num: '003', side: 'L', sideSign: 1, alt: 0 },
				{ num: '004', side: 'L', sideSign: 1, alt: 1 },
				{ num: '001', side: 'R', sideSign: -1, alt: 1 },
				{ num: '002', side: 'R', sideSign: -1, alt: 0 },
				{ num: '003', side: 'R', sideSign: -1, alt: 1 },
				{ num: '004', side: 'R', sideSign: -1, alt: 0 }
			];
		for (const spec of legSpecs) {
			const hip = captureRest(findNodeFuzzy(cloned, `Bone_Base_${spec.side}.${spec.num}`));
			const knee = captureRest(findNodeFuzzy(cloned, `Bone_Base_Joint_${spec.side}.${spec.num}`));
			if (hip || knee) {
				rig.spiderLegs.push({
					hip,
					knee,
					side: spec.sideSign,
					phaseOffset: spec.alt * Math.PI + (parseInt(spec.num, 10) - 1) * 0.25
				});
			}
		}
	} else if (characterId === 'max_bot') {
		const headNode = findNodeFuzzy(cloned, 'head');
		const armLNode = findNodeFuzzy(cloned, 'arm_L');
		const armRNode = findNodeFuzzy(cloned, 'arm_R');
		const bodyTopNode = findNodeFuzzy(cloned, 'bodyTop');
		if (headNode) rig.maxHead = rePivotNodes(THREE, [headNode], 'bottom-center');
		if (armLNode) rig.maxArmL = rePivotNodes(THREE, [armLNode], 'inner-top-left');
		if (armRNode) rig.maxArmR = rePivotNodes(THREE, [armRNode], 'inner-top-right');
		if (bodyTopNode) rig.maxBodyTop = rePivotNodes(THREE, [bodyTopNode], 'bottom-center');
		cloneNamedMat('maxRobot_eyes_and_emotions_T', [], rig.maxEyeMats);
		cloneNamedMat('Max_Robot_Fixed_T', [], rig.maxBodyMats);
		rig.accentRing = addGlowRing(THREE, holder, 0x38bdf8, 0.36, 0.45, 0.03, haloZOffset);
	} else if (characterId === 'cyber_bot') {
		rig.cyberPelvis = captureRest(findNodeFuzzy(cloned, 'Cyber_Pelvis'));
		const turretNode = findNodeFuzzy(cloned, 'Cylinder.001_8');
		if (turretNode) rig.cyberTurret = rePivotNodes(THREE, [turretNode], 'center');
		rig.cyberLegL = captureRest(findNodeFuzzy(cloned, 'Cyber_LegL'));
		rig.cyberShinL = captureRest(findNodeFuzzy(cloned, 'Cyber_ShinL'));
		rig.cyberFootL = captureRest(findNodeFuzzy(cloned, 'Cyber_FootL'));
		rig.cyberLegR = captureRest(findNodeFuzzy(cloned, 'Cyber_LegR'));
		rig.cyberShinR = captureRest(findNodeFuzzy(cloned, 'Cyber_ShinR'));
		rig.cyberFootR = captureRest(findNodeFuzzy(cloned, 'Cyber_FootR'));
		cloneNamedMat('Green_Light', [], rig.cyberGreenMats);
		cloneNamedMat('Red_Light', [], rig.cyberRedMats);
		rig.accentRing = addGlowRing(THREE, holder, 0x22d3ee, 0.28, 0.36, 0.03, haloZOffset);
	} else if (characterId === 'retro_bot') {
		rig.retroHead = captureRest(findNodeFuzzy(cloned, 'Retro_Head'));
		rig.retroArmL = captureRest(findNodeFuzzy(cloned, 'Retro_ArmL'));
		rig.retroForearmL = captureRest(findNodeFuzzy(cloned, 'Retro_ForearmL'));
		rig.retroHandL = captureRest(findNodeFuzzy(cloned, 'Retro_HandL'));
		rig.retroArmR = captureRest(findNodeFuzzy(cloned, 'Retro_ArmR'));
		rig.retroForearmR = captureRest(findNodeFuzzy(cloned, 'Retro_ForearmR'));
		rig.retroHandR = captureRest(findNodeFuzzy(cloned, 'Retro_HandR'));
		rig.retroLegL = captureRest(findNodeFuzzy(cloned, 'Retro_LegL'));
		rig.retroLegR = captureRest(findNodeFuzzy(cloned, 'Retro_LegR'));
		rig.retroEyeL = captureRest(findNodeFuzzy(cloned, 'Retro_EyeL'));
		rig.retroEyeR = captureRest(findNodeFuzzy(cloned, 'Retro_EyeR'));
		rig.retroSmile = captureRest(findNodeFuzzy(cloned, 'Retro_Smile'));
		cloneNamedMat('M_RetroEyes', [], rig.retroEyeMats);
		cloneNamedMat('M_Face', [], rig.retroFaceMats);
		rig.accentRing = addGlowRing(THREE, holder, 0x38bdf8, 0.24, 0.34, 0.03, haloZOffset);
	} else if (characterId === 'space_alien') {
		rig.alienAntenna = captureRest(findNodeFuzzy(cloned, 'Alien_Antenna'));
		rig.alienArmL = captureRest(findNodeFuzzy(cloned, 'Alien_ArmL'));
		rig.alienArmR = captureRest(findNodeFuzzy(cloned, 'Alien_ArmR'));
		rig.alienEyeL = captureRest(findNodeFuzzy(cloned, 'Alien_EyeL'));
		rig.alienEyeR = captureRest(findNodeFuzzy(cloned, 'Alien_EyeR'));
		rig.alienMouth = captureRest(findNodeFuzzy(cloned, 'Alien_Mouth'));
		cloneNamedMat('Alien_OrbMat', [], rig.alienOrbMats);
		rig.accentRing = addGlowRing(THREE, holder, 0x4ade80, 0.24, 0.36, 0.03, haloZOffset);
	} else if (characterId === 'mini_robo') {
		rig.miniRoboHead = captureRest(findNodeFuzzy(cloned, 'MR_Head'));
		rig.miniRoboArmL = captureRest(findNodeFuzzy(cloned, 'MR_ArmL'));
		rig.miniRoboArmR = captureRest(findNodeFuzzy(cloned, 'MR_ArmR'));
		rig.miniRoboEyeL = captureRest(findNodeFuzzy(cloned, 'MR_EyeL'));
		rig.miniRoboEyeR = captureRest(findNodeFuzzy(cloned, 'MR_EyeR'));
		rig.miniRoboSmile = captureRest(findNodeFuzzy(cloned, 'MR_Smile'));
		cloneNamedMat('M_MiniRoboFace', [], rig.miniRoboFaceMats);
		rig.accentRing = addGlowRing(THREE, holder, 0x38bdf8, 0.22, 0.32, 0.03, haloZOffset);
	} else if (characterId === 'skeleton') {
		rig.skelSkull = captureRest(findNodeFuzzy(cloned, 'Skel_Skull'));
		rig.skelTorso = captureRest(findNodeFuzzy(cloned, 'Skel_Torso'));
		rig.skelArmL = captureRest(findNodeFuzzy(cloned, 'Skel_ArmL'));
		rig.skelForearmL = captureRest(findNodeFuzzy(cloned, 'Skel_ForearmL'));
		rig.skelArmR = captureRest(findNodeFuzzy(cloned, 'Skel_ArmR'));
		rig.skelForearmR = captureRest(findNodeFuzzy(cloned, 'Skel_ForearmR'));
		rig.skelLegL = captureRest(findNodeFuzzy(cloned, 'Skel_LegL'));
		rig.skelLegR = captureRest(findNodeFuzzy(cloned, 'Skel_LegR'));
	} else if (characterId === 'rig_bot') {
		rig.rigHead = captureRest(findNodeFuzzy(cloned, 'Rig_Head'));
		rig.rigEyeL = captureRest(findNodeFuzzy(cloned, 'Rig_EyeL'));
		rig.rigEyeR = captureRest(findNodeFuzzy(cloned, 'Rig_EyeR'));
		rig.rigArmL = captureRest(findNodeFuzzy(cloned, 'Rig_ArmL'));
		rig.rigForearmL = captureRest(findNodeFuzzy(cloned, 'Rig_ForearmL'));
		rig.rigThumbL = captureRest(findNodeFuzzy(cloned, 'Rig_ThumbL'));
		rig.rigFingerFrontL = captureRest(findNodeFuzzy(cloned, 'Rig_FingerFrontL'));
		rig.rigFingerBackL = captureRest(findNodeFuzzy(cloned, 'Rig_FingerBackL'));
		rig.rigArmR = captureRest(findNodeFuzzy(cloned, 'Rig_ArmR'));
		rig.rigForearmR = captureRest(findNodeFuzzy(cloned, 'Rig_ForearmR'));
		rig.rigThumbR = captureRest(findNodeFuzzy(cloned, 'Rig_ThumbR'));
		rig.rigFingerFrontR = captureRest(findNodeFuzzy(cloned, 'Rig_FingerFrontR'));
		rig.rigFingerBackR = captureRest(findNodeFuzzy(cloned, 'Rig_FingerBackR'));
		rig.rigLegL = captureRest(findNodeFuzzy(cloned, 'Rig_LegL'));
		rig.rigLegR = captureRest(findNodeFuzzy(cloned, 'Rig_LegR'));
	} else if (characterId === 'blue_monster') {
		rig.blueArmR = captureRest(findNodeFuzzy(cloned, 'BM_ArmR'));
		rig.blueArmL = captureRest(findNodeFuzzy(cloned, 'BM_ArmL'));
		rig.blueEyeL = captureRest(findNodeFuzzy(cloned, 'BM_EyeL'));
		rig.blueEyeR = captureRest(findNodeFuzzy(cloned, 'BM_EyeR'));
		rig.blueMouth = captureRest(findNodeFuzzy(cloned, 'BM_Mouth'));
	} else if (characterId === 'goofy_green') {
		cloneNamedMat('Material.010', [], rig.ufoLightMats);
	} else if (characterId === 'utility_robot') {
		rig.utilityPelvis = captureRest(findNodeFuzzy(cloned, 'UR_Pelvis'));
		rig.utilityHead = captureRest(findNodeFuzzy(cloned, 'UR_Head'));
		rig.utilityEye = captureRest(findNodeFuzzy(cloned, 'UR_Eye'));
		rig.utilityArmL = captureRest(findNodeFuzzy(cloned, 'UR_ArmL'));
		rig.utilityArmR = captureRest(findNodeFuzzy(cloned, 'UR_ArmR'));
		rig.utilityForearmL = captureRest(findNodeFuzzy(cloned, 'UR_ForearmL'));
		rig.utilityForearmR = captureRest(findNodeFuzzy(cloned, 'UR_ForearmR'));
		rig.utilityToolL = captureRest(findNodeFuzzy(cloned, 'UR_ToolL'));
		rig.utilityToolR = captureRest(findNodeFuzzy(cloned, 'UR_ToolR'));
		rig.utilityDrillL = captureRest(findNodeFuzzy(cloned, 'UR_DrillL'));
		rig.utilityDrillR = captureRest(findNodeFuzzy(cloned, 'UR_DrillR'));
		if (rig.utilityEye) {
			rig.utilityEye.node.traverse((obj) => {
				if (!(obj instanceof THREE.Mesh)) return;
				const cloneEyeMat = (mat: ThreeTypes.Material): ThreeTypes.Material => {
					if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
					let copy = seenMats.get(mat);
					if (!copy) {
						copy = mat.clone();
						seenMats.set(mat, copy);
						rig.clonedMaterials.push(copy);
						rig.utilityEyeMats.push({
							mat: copy,
							baseIntensity: copy.emissiveIntensity,
							baseColor: copy.color.getHex(),
							baseEmissive: copy.emissive.getHex()
						});
					}
					return copy;
				};
				if (Array.isArray(obj.material)) {
					obj.material = obj.material.map(cloneEyeMat);
				} else if (obj.material) {
					obj.material = cloneEyeMat(obj.material);
				}
			});
		}
		const makeSpark = (
			parent: ThreeTypes.Object3D,
			x: number
		): { mesh: ThreeTypes.Mesh; mat: ThreeTypes.MeshBasicMaterial } => {
			const mat = new THREE.MeshBasicMaterial({
				color: 0xf59e0b,
				transparent: true,
				opacity: 0.92
			});
			const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 0), mat);
			mesh.position.set(x, -6.2, 8.2);
			mesh.visible = false;
			parent.add(mesh);
			return { mesh, mat };
		};
		if (rig.utilityDrillL) {
			const left = makeSpark(rig.utilityDrillL.node, -3.3);
			rig.utilitySparkL = left.mesh;
			rig.utilitySparkMatL = left.mat;
		}
		if (rig.utilityDrillR) {
			const right = makeSpark(rig.utilityDrillR.node, 3.3);
			rig.utilitySparkR = right.mesh;
			rig.utilitySparkMatR = right.mat;
		}
		rig.accentRing = addGlowRing(THREE, holder, 0xf59e0b, 0.3, 0.4, 0.03, haloZOffset);
	} else {
		cloneAllEmissiveMats();
	}

	return rig;
}

export function disposeHeroRig(holder: ThreeTypes.Group, rig: HeroRigRefs | null): void {
	if (!rig) return;
	for (const mat of rig.clonedMaterials) {
		mat.dispose();
	}
	if (rig.scoutPulseHalo) {
		holder.remove(rig.scoutPulseHalo);
		rig.scoutPulseHalo.geometry.dispose();
	}
	if (rig.scoutHaloMat) {
		rig.scoutHaloMat.dispose();
	}
	if (rig.accentRing) {
		holder.remove(rig.accentRing.mesh);
		rig.accentRing.mesh.geometry.dispose();
		rig.accentRing.mat.dispose();
	}
	for (const spark of [rig.utilitySparkL, rig.utilitySparkR]) {
		if (!spark) continue;
		spark.removeFromParent();
		spark.geometry.dispose();
	}
	rig.utilitySparkMatL?.dispose();
	rig.utilitySparkMatR?.dispose();
}

export function applyKnightLookUp(rig: HeroRigRefs | null, characterId: string): void {
	if (!rig || characterId !== 'mini_knight') return;
	rig.knightSpine2?.rotateX(-0.06);
	rig.knightNeck?.rotateX(-0.22);
	rig.knightHead?.rotateX(-0.56);
}

function pulseRef(entry: EmissivePulseRef, intensity: number, emissiveHex?: number): void {
	entry.mat.emissiveIntensity = intensity;
	if (emissiveHex !== undefined) {
		entry.mat.emissive.setHex(emissiveHex);
	}
}

export function applySelectedHeroMotion(
	characterId: string,
	rig: HeroRigRefs | null,
	t: number,
	selectedAnimActive: boolean,
	clipMotion?: QuirkyClipMotion
): SelectedMotionDelta {
	const quirky = sampleQuirkyHeroMotion(characterId, t, selectedAnimActive, clipMotion);
	if (quirky) return quirky;

	let offsetY = 0;
	let rotX = 0;
	let rotY = 0;
	let rotZ = 0;
	let scaleX = 0;
	let scaleY = 0;
	let scaleZ = 0;

	if (characterId === 'mini_knight') {
		offsetY += Math.abs(Math.sin(t * 3.8)) * 0.08;
		rotY += Math.sin(t * 2.6) * 0.16;
	} else if (characterId === 'scout_bot') {
		offsetY += 0.14 + Math.sin(t * 5.0) * 0.09;
		rotY += Math.sin(t * 3.2) * 0.34;
		rotZ += Math.sin(t * 4.4) * 0.14;
		const cycle = (t * 2.2) % 1;
		const flash =
			cycle < 0.16 ? 1 : cycle > 0.24 && cycle < 0.4 ? 0.85 : 0.15 + 0.15 * Math.sin(t * 8);
		if (rig) {
			for (const mat of rig.scoutEmissiveMats) {
				mat.emissiveIntensity = 0.65 + flash * 3.4;
				mat.emissive.setHex(flash > 0.7 ? 0xe0f2fe : 0x0ea5e9);
				mat.color.setHex(flash > 0.7 ? 0xf0f9ff : 0x38bdf8);
			}
			if (rig.scoutPulseHalo && rig.scoutHaloMat) {
				rig.scoutPulseHalo.visible = true;
				rig.scoutHaloMat.opacity = flash * 0.65;
				const haloScale = 0.92 + flash * 0.32;
				rig.scoutPulseHalo.scale.set(haloScale, haloScale, 1);
				rig.scoutPulseHalo.position.y = 0.55 + Math.sin(t * 5.0) * 0.06;
			}
			if (rig.scoutLeftHand) {
				setRestLocalRotation(
					rig.scoutLeftHand,
					Math.sin(t * 7.2) * 0.24,
					0,
					Math.cos(t * 6.0) * 0.16
				);
			}
			if (rig.scoutRightHand) {
				setRestLocalRotation(
					rig.scoutRightHand,
					-Math.sin(t * 7.2) * 0.24,
					0,
					-Math.cos(t * 6.0) * 0.16
				);
			}
			if (rig.scoutLeftEar) {
				setRestLocalRotation(rig.scoutLeftEar, 0, 0, Math.sin(t * 9.0) * 0.18);
			}
			if (rig.scoutRightEar) {
				setRestLocalRotation(rig.scoutRightEar, 0, 0, -Math.sin(t * 9.0) * 0.18);
			}
		}
	} else if (characterId === 'spooky_cat') {
		const wiggle = Math.sin(t * 10.5);
		offsetY += 0.16 + Math.sin(t * 4.4) * 0.09;
		rotZ += wiggle * 0.26;
		rotY += Math.sin(t * 5.2) * 0.38;
		rotX += Math.sin(t * 6.0) * 0.11;
		scaleX += wiggle * 0.09;
		scaleY -= wiggle * 0.07;
		scaleZ -= wiggle * 0.05;
		if (rig) {
			const shimmer = 0.08 + 0.22 * (0.5 + 0.5 * Math.sin(t * 7.5));
			for (const mat of rig.spookyBodyMats) {
				mat.emissive.setHex(0xc4b5fd);
				mat.emissiveIntensity = shimmer;
			}
		}
	} else if (characterId === 'mocha_cat') {
		const hop = Math.abs(Math.sin(t * 5.2));
		offsetY += hop * 0.18;
		rotZ += Math.sin(t * 5.2) * 0.15;
		rotY += Math.sin(t * 3.0) * 0.26;
		scaleY += (hop - 0.5) * 0.12;
		scaleX -= (hop - 0.5) * 0.07;
		scaleZ -= (hop - 0.5) * 0.07;
		if (rig?.mochaFace) {
			rig.mochaFace.node.position.z = rig.mochaFace.posZ + hop * 0.24;
			rig.mochaFace.node.rotation.y = rig.mochaFace.rotY + Math.sin(t * 10.4) * 0.14;
		}
		if (rig?.mochaLiquid) {
			rig.mochaLiquid.node.position.z = rig.mochaLiquid.posZ + hop * 0.08;
		}
	} else if (characterId === 'boo_ghost') {
		const wiggle = Math.sin(t * 9.5);
		offsetY += 0.16 + Math.sin(t * 4.4) * 0.09;
		rotZ += wiggle * 0.22;
		rotY += Math.sin(t * 4.8) * 0.34;
		rotX += Math.sin(t * 5.6) * 0.1;
		scaleX += wiggle * 0.07;
		scaleY -= wiggle * 0.06;
		scaleZ -= wiggle * 0.04;
	} else if (characterId === 'spider_bot') {
		// Low-slung alternating tetrapod spider scuttle with alert pause bursts (ZERO bouncing).
		// Measured axes:
		// - Hip/Knee local X = world -Y (L) / +Y (R) -> rotateX sweeps leg horizontally forward/back.
		// - Hip/Knee local Z = horizontal perp to leg -> rotateZ(+L / -R) lifts leg UP (+Y).
		// - Eye/Eyelid local X = world -X (blink pitch), local Z = world +Y (eye yaw scan).
		const scurryCycle = (t % 3.2) / 3.2;
		const scurryAmp =
			scurryCycle < 0.72
				? 1
				: 0.28 +
					0.72 * (1 - smoothstep(0.72, 0.82, scurryCycle)) +
					0.72 * smoothstep(0.92, 1, scurryCycle);
		const gaitFreq = 9.0;
		if (rig) {
			for (const leg of rig.spiderLegs) {
				const ph = t * gaitFreq + leg.phaseOffset;
				const sweep = Math.sin(ph) * 0.3 * scurryAmp;
				const lift = Math.max(0, Math.cos(ph)) * 0.36 * scurryAmp;
				if (leg.hip) {
					setRestLocalRotation(leg.hip, sweep, 0, lift * 0.5 * leg.side);
				}
				if (leg.knee) {
					setRestLocalRotation(leg.knee, 0, 0, lift * 0.72 * leg.side);
				}
			}
			if (rig.spiderBodyMove) {
				const crouch = scurryAmp < 0.5 ? -0.045 : 0;
				rig.spiderBodyMove.node.position.y =
					rig.spiderBodyMove.posY + crouch + Math.sin(t * gaitFreq * 2) * 0.025 * scurryAmp;
			}
			if (rig.spiderBodyRot) {
				setRestLocalRotation(
					rig.spiderBodyRot,
					Math.cos(t * gaitFreq * 0.5) * 0.035,
					0,
					Math.sin(t * gaitFreq) * 0.042 * scurryAmp
				);
			}
			// Darting eye scan on local Z (world +Y) & quick spider blinks on local X.
			const blinkPhase = t % 2.9;
			const blinkAmt = blinkPhase > 2.68 && blinkPhase < 2.86 ? 0.42 : 0;
			const eyeShift = servoStep(t, 3.4, [-0.16, 0.0, 0.16, 0.06]);
			if (rig.spiderEyelidL) setRestLocalRotation(rig.spiderEyelidL, blinkAmt, 0, 0);
			if (rig.spiderEyelidR) setRestLocalRotation(rig.spiderEyelidR, blinkAmt, 0, 0);
			if (rig.spiderEyeL) setRestLocalRotation(rig.spiderEyeL, 0, 0, eyeShift);
			if (rig.spiderEyeR) setRestLocalRotation(rig.spiderEyeR, 0, 0, eyeShift);
			// Crisp visor/eye glow pulse.
			const eyePulse = 0.5 + 0.5 * Math.sin(t * 5.6);
			for (const entry of rig.spiderFaceMats) {
				pulseRef(entry, 0.9 + eyePulse * 2.1, eyePulse > 0.72 ? 0xe0f2fe : 0x38bdf8);
			}
		}
		rotY += Math.sin(t * 1.9) * 0.14;
		rotZ += Math.sin(t * gaitFreq) * 0.028 * scurryAmp;
	} else if (characterId === 'max_bot') {
		// Articulated robotic servo motions (ZERO bobbing).
		// Measured axes after yawOffset=PI/2: local X=world -Z (tilt/raise), Y=world +Y (yaw), Z=world +X (nod/swing).
		const headYaw = servoStep(t, 4.4, [-0.42, 0.0, 0.42, 0.0]);
		const headNod = servoStep(t + 0.2, 3.3, [0.0, 0.16, -0.09, 0.0]);
		const headTilt = servoStep(t + 0.6, 4.4, [0.08, -0.06, 0.0, 0.06]);
		const bodyYaw = servoStep(t + 0.25, 4.4, [-0.18, 0.0, 0.18, 0.0]);
		const armSwingL = servoStep(t, 2.8, [0.0, -0.48, -0.14, -0.36]);
		const armRaiseL = servoStep(t, 2.8, [0.0, 0.14, 0.04, 0.1]);
		const armSwingR = servoStep(t + 0.55, 2.8, [0.0, 0.34, -0.18, 0.26]);
		const armRaiseR = servoStep(t + 0.55, 2.8, [0.0, -0.12, -0.04, -0.08]);
		if (rig) {
			if (rig.maxHead) setRestLocalRotation(rig.maxHead, headTilt, headYaw, headNod);
			if (rig.maxBodyTop) setRestLocalRotation(rig.maxBodyTop, 0, bodyYaw, 0);
			if (rig.maxArmL) setRestLocalRotation(rig.maxArmL, armRaiseL, 0, armSwingL);
			if (rig.maxArmR) setRestLocalRotation(rig.maxArmR, armRaiseR, 0, armSwingR);
			// Multi-phase status LEDs: cyan scan -> bright white blink -> amber pulse.
			const mode = Math.floor(t / 1.4) % 3;
			const statusHex = mode === 0 ? 0x38bdf8 : mode === 1 ? 0xe0f2fe : 0xfbbf24;
			const blinkPhase = t % 3.1;
			const eyeBlink = blinkPhase > 2.92 ? 0.15 : 1;
			const eyeGlow = (1.35 + 2.1 * (0.5 + 0.5 * Math.sin(t * 7.2))) * eyeBlink;
			for (const entry of rig.maxEyeMats) {
				pulseRef(entry, eyeGlow, statusHex);
			}
			const bodyPulse = 0.5 + 0.5 * Math.sin(t * 4.2 + 1.1);
			for (const entry of rig.maxBodyMats) {
				pulseRef(entry, entry.baseIntensity + 0.5 + bodyPulse * 1.7, statusHex);
			}
			if (rig.accentRing) {
				const scanCycle = (t * 0.95) % 1;
				rig.accentRing.mesh.visible = true;
				const s = 0.78 + scanCycle * 0.58;
				rig.accentRing.mesh.scale.set(s, s, 1);
				rig.accentRing.mat.color.setHex(statusHex);
				rig.accentRing.mat.opacity = (1 - scanCycle) * 0.72;
			}
		}
	} else if (characterId === 'cyber_bot') {
		// ED-209 heavy reverse-joint (digitigrade / Z-joint) bipedal stomp using 2-link analytical IK.
		// Pelvis shifts laterally over the stance leg, compresses sharply on flat-foot touchdown,
		// tucks the reverse-knee sharply up during swing, and keeps planted feet flat on y = 0.
		const cycleDur = 1.8;
		const u = (((t % cycleDur) + cycleDur) % cycleDur) / cycleDur;
		const s = (u * 2) % 1;
		// +1 = right leg planted while left swings; -1 = left leg planted while right swings.
		const stanceSide: 1 | -1 = u < 0.5 ? 1 : -1;

		// Lateral weight transfer: commit onto stance leg, hold, return to center for stomp.
		const shiftEnv = smoothstep(0.0, 0.2, s) * (1 - smoothstep(0.72, 0.88, s));
		const pelvisDx = stanceSide * 0.16 * shiftEnv;
		const pelvisRollZ = -(pelvisDx / 0.16) * 0.055;
		const pelvisYawY =
			stanceSide * smoothstep(0.2, 0.72, s) * (1 - smoothstep(0.75, 0.96, s)) * 0.04;

		// Vertical chassis compression + sharp ED-209 hydraulic stomp jolt at s = 0.89.
		let pelvisDy: number;
		if (s < 0.18) {
			pelvisDy = -0.06 - 0.05 * smoothstep(0.0, 0.18, s);
		} else if (s < 0.5) {
			pelvisDy = -0.11 + 0.14 * smoothstep(0.18, 0.5, s);
		} else if (s < 0.84) {
			pelvisDy = 0.03 - 0.13 * smoothstep(0.5, 0.84, s);
		} else if (s < 0.89) {
			pelvisDy = -0.1 - 0.16 * smoothstep(0.84, 0.89, s);
		} else {
			pelvisDy = -0.26 + 0.2 * smoothstep(0.89, 1.0, s);
		}

		// Slight forward lean during swing + stomp-impact forward recoil nod.
		const swingLean = 0.035 * smoothstep(0.12, 0.35, s) * (1 - smoothstep(0.68, 0.86, s));
		const stompNod = 0.075 * (s < 0.89 ? smoothstep(0.82, 0.89, s) : 1 - smoothstep(0.89, 1.0, s));
		const pelvisPitchX = swingLean + stompNod;

		// Foot trajectories (treadmill in place on desk).
		const strideBack = -0.26;
		const strideFwd = 0.28;
		const liftH = 0.46;
		let swingY: number;
		if (s < 0.2) {
			swingY = 0;
		} else if (s < 0.44) {
			swingY = liftH * smoothstep(0.2, 0.44, s);
		} else if (s < 0.72) {
			swingY = liftH;
		} else if (s < 0.84) {
			swingY = liftH * (1 - smoothstep(0.72, 0.84, s));
		} else {
			swingY = 0;
		}
		const swingZ = strideBack + (strideFwd - strideBack) * smoothstep(0.22, 0.78, s);
		const swingFootPitch = 0.15 * smoothstep(0.22, 0.36, s) * (1 - smoothstep(0.62, 0.78, s));
		const stanceZ = strideFwd + (strideBack - strideFwd) * smoothstep(0.18, 0.84, s);

		// Menacing radar turret pan with counter-stabilized pitch & stomp-recoil lag.
		const pan = servoStep(t, 3.6, [-0.46, -0.06, 0.46, 0.06]);
		const pitch = servoStep(t + 0.3, 2.7, [0.0, -0.14, 0.08, 0.0]) - pelvisPitchX * 0.55;
		const lockBeat = Math.floor(t * 1.8) % 2 === 0;
		const flash = 0.5 + 0.5 * Math.sin(t * 11.0);

		if (rig) {
			if (rig.cyberPelvis) {
				rig.cyberPelvis.node.position.set(
					rig.cyberPelvis.posX + pelvisDx,
					rig.cyberPelvis.posY + pelvisDy,
					rig.cyberPelvis.posZ
				);
				setRestZThenX(rig.cyberPelvis, pelvisRollZ, pelvisPitchX, pelvisYawY);
			}

			const solveLeg = (
				leg: RestTransform | null,
				shin: RestTransform | null,
				foot: RestTransform | null,
				sideSign: -1 | 1,
				footY: number,
				footZ: number,
				footPitchTarget: number
			) => {
				if (!leg || !shin || !foot) return;
				const useMeasured =
					Math.hypot(shin.posY, shin.posZ) > 0.05 && Math.hypot(foot.posY, foot.posZ) > 0.05;
				const ty0 = useMeasured ? shin.posY : -0.4649;
				const tz0 = useMeasured ? shin.posZ : -1.1949;
				const sy0 = useMeasured ? foot.posY : -0.6405;
				const sz0 = useMeasured ? foot.posZ : 0.5565;
				const hipX = Math.abs(leg.posX) > 0.05 ? Math.abs(leg.posX) : 0.7569;
				const hipWorldDy = pelvisDy + sideSign * hipX * Math.sin(pelvisRollZ);
				const targetDy = ty0 + sy0 + footY - hipWorldDy;
				const targetDz = tz0 + sz0 + footZ;
				const { hipPitch, kneePitch, anklePitch } = solveReverseKneeIk(
					ty0,
					tz0,
					sy0,
					sz0,
					targetDy,
					targetDz,
					pelvisPitchX,
					footPitchTarget
				);
				const plantedRoll = -(pelvisDx / Math.max(Math.abs(ty0 + sy0), 0.1)) - pelvisRollZ;
				const liftedRoll = -pelvisRollZ * 0.4;
				const groundFactor = 1 - smoothstep(0.0, 0.12, footY);
				const hipRollZ = liftedRoll + (plantedRoll - liftedRoll) * groundFactor;
				const ankleRollZ = -(pelvisRollZ + hipRollZ);
				setRestZThenX(leg, hipRollZ, hipPitch);
				setRestLocalRotation(shin, kneePitch, 0, 0);
				setRestLocalRotation(foot, anklePitch, 0, ankleRollZ);
			};

			const leftIsStance = stanceSide === -1;
			solveLeg(
				rig.cyberLegL,
				rig.cyberShinL,
				rig.cyberFootL,
				-1,
				leftIsStance ? 0 : swingY,
				leftIsStance ? stanceZ : swingZ,
				leftIsStance ? 0 : swingFootPitch
			);
			solveLeg(
				rig.cyberLegR,
				rig.cyberShinR,
				rig.cyberFootR,
				1,
				leftIsStance ? swingY : 0,
				leftIsStance ? swingZ : stanceZ,
				leftIsStance ? swingFootPitch : 0
			);

			if (rig.cyberTurret) setRestLocalRotation(rig.cyberTurret, pitch, pan, 0);
			for (const entry of rig.cyberGreenMats) {
				pulseRef(entry, lockBeat ? 2.0 + flash * 2.4 : 0.25, 0x22d3ee);
			}
			for (const entry of rig.cyberRedMats) {
				pulseRef(entry, lockBeat ? 0.25 : 2.1 + flash * 2.6, 0xfb7185);
			}
			if (rig.accentRing) {
				const isStompBurst = s >= 0.84;
				const ringProg = isStompBurst ? (s - 0.84) / 0.16 : s / 0.84;
				rig.accentRing.mesh.visible = true;
				const ringScale = isStompBurst ? 0.78 + ringProg * 0.67 : 1.0 + ringProg * 0.28;
				rig.accentRing.mesh.scale.set(ringScale, ringScale, 1);
				rig.accentRing.mat.color.setHex(lockBeat ? 0x22d3ee : 0xfb7185);
				rig.accentRing.mat.opacity = isStompBurst ? (1 - ringProg) * 0.78 : (1 - ringProg) * 0.2;
			}
		}
	} else if (characterId === 'retro_bot') {
		// Upright +Z-facing retro robot: 3-level arms with palms turned inward (never flat at camera),
		// relaxed friendly elbow bend, blinking & glancing CRT eyes, servo head turns (ZERO bouncing).
		const headYaw = servoStep(t, 4.4, [-0.32, 0.0, 0.32, 0.0]);
		const headNod = servoStep(t + 0.3, 3.2, [0.0, -0.14, 0.08, 0.0]);
		const headTilt = servoStep(t + 0.7, 4.4, [0.09, -0.07, 0.0, 0.06]);
		const waveBeat = Math.sin(t * 6.8);
		const armRLift = -0.92 + waveBeat * 0.08;
		const foreRWave = -0.78 + waveBeat * 0.36;
		const handRWave = waveBeat * 0.16;
		const armLSwing = servoStep(t + 0.25, 2.8, [0.0, 0.24, 0.04, 0.16]);
		const foreLSwing = -0.22 + Math.sin(t * 3.0) * 0.18;
		const blinkCycle = t % 3.2;
		const eyeScaleY = blinkCycle > 2.96 && blinkCycle < 3.12 ? 0.14 : 1.0;
		const eyeShiftX = servoStep(t + 0.15, 3.8, [-0.05, 0.0, 0.05, 0.0]);
		const visorPulse = 0.5 + 0.5 * Math.sin(t * 4.4);
		const legTick = servoStep(t, 2.4, [-0.08, 0.08]);
		if (rig) {
			if (rig.retroHead) setRestLocalRotation(rig.retroHead, headNod, headYaw, headTilt);
			if (rig.retroArmR) setRestLocalRotation(rig.retroArmR, -0.18, 0, armRLift);
			if (rig.retroForearmR) setRestLocalRotation(rig.retroForearmR, 0, -0.22, foreRWave);
			if (rig.retroHandR) setRestLocalRotation(rig.retroHandR, 0, 0, handRWave);
			if (rig.retroArmL) setRestLocalRotation(rig.retroArmL, -armLSwing * 0.35, 0, armLSwing);
			if (rig.retroForearmL) setRestLocalRotation(rig.retroForearmL, 0, 0.18, foreLSwing);
			if (rig.retroHandL) setRestLocalRotation(rig.retroHandL, 0, 0, -waveBeat * 0.08);
			if (rig.retroLegL) setRestLocalRotation(rig.retroLegL, legTick, 0, 0);
			if (rig.retroLegR) setRestLocalRotation(rig.retroLegR, -legTick, 0, 0);
			if (rig.retroEyeL) {
				rig.retroEyeL.node.scale.set(1, eyeScaleY, 1);
				rig.retroEyeL.node.position.x = rig.retroEyeL.posX + eyeShiftX;
			}
			if (rig.retroEyeR) {
				rig.retroEyeR.node.scale.set(1, eyeScaleY, 1);
				rig.retroEyeR.node.position.x = rig.retroEyeR.posX + eyeShiftX;
			}
			if (rig.retroSmile) {
				const grin = 1 + 0.14 * (0.5 + 0.5 * Math.sin(t * 3.6));
				rig.retroSmile.node.scale.set(grin, 1, 1);
			}
			if (rig.retroArms) setRestLocalRotation(rig.retroArms, armLSwing, 0, 0);
			for (const entry of rig.retroEyeMats) {
				pulseRef(entry, 1.3 + visorPulse * 1.4, visorPulse > 0.65 ? 0xe0f2fe : 0x38bdf8);
			}
			for (const entry of rig.retroFaceMats) {
				pulseRef(entry, 0.28 + visorPulse * 0.35, 0x0ea5e9);
			}
			if (rig.accentRing) {
				const scan = (t * 0.85) % 1;
				rig.accentRing.mesh.visible = true;
				const s = 0.8 + scan * 0.45;
				rig.accentRing.mesh.scale.set(s, s, 1);
				rig.accentRing.mat.opacity = (1 - scan) * 0.5;
			}
		}
		rotZ = Math.sin(t * 2.1) * 0.04;
	} else if (characterId === 'space_alien') {
		// Smooth zero-G figure-8 levitation, two-arm alternating greeting waves,
		// cute double-blink, chattering mouth & springy unified antenna beacon.
		// Measured axes: identity.
		offsetY = 0.15 + Math.sin(t * 2.1) * 0.055;
		rotZ = Math.sin(t * 1.5) * 0.075;
		rotX = Math.cos(t * 1.8) * 0.04;
		rotY = Math.sin(t * 1.2) * 0.16;
		if (rig) {
			const waveR = 1.22 + Math.sin(t * 7.6) * 0.44;
			const waveL = -1.12 - Math.sin(t * 7.6 + 1.1) * 0.38;
			if (rig.alienArmR) setRestLocalRotation(rig.alienArmR, -0.22, 0, waveR);
			if (rig.alienArmL) setRestLocalRotation(rig.alienArmL, -0.22, 0, waveL);
			// Double blink every ~3.4s
			const bp = t % 3.4;
			const blinking = (bp > 2.85 && bp < 2.97) || (bp > 3.07 && bp < 3.19);
			const eyeScaleY = blinking ? 0.14 : 1.0;
			if (rig.alienEyeL) rig.alienEyeL.node.scale.set(1, eyeScaleY, 1);
			if (rig.alienEyeR) rig.alienEyeR.node.scale.set(1, eyeScaleY, 1);
			// Chattering alien greeting mouth
			if (rig.alienMouth) {
				const chat = Math.max(0, Math.sin(t * 6.5));
				rig.alienMouth.node.scale.set(1 + chat * 0.14, 0.72 + chat * 0.9, 1);
			}
			// Unified stalk + orb antenna boing (never detaches)
			if (rig.alienAntenna) {
				setRestLocalRotation(
					rig.alienAntenna,
					Math.sin(t * 5.2) * 0.14,
					0,
					Math.sin(t * 6.8 + 0.5) * 0.22
				);
			}
			// Legacy fallback refs
			if (rig.alienAntennaA) {
				setRestLocalRotation(rig.alienAntennaA, 0, 0, Math.sin(t * 7.5) * 0.14);
			}
			if (rig.alienAntennaB) {
				setRestLocalRotation(rig.alienAntennaB, Math.sin(t * 6.2) * 0.1, 0, 0);
			}
			const beacon = 0.5 + 0.5 * Math.sin(t * 5.2);
			for (const entry of rig.alienOrbMats) {
				pulseRef(entry, 0.65 + beacon * 1.9, beacon > 0.65 ? 0x86efac : 0x4ade80);
			}
			if (rig.accentRing) {
				const beam = 0.5 + 0.5 * Math.sin(t * 3.0);
				rig.accentRing.mesh.visible = true;
				const s = 0.85 + beam * 0.3;
				rig.accentRing.mesh.scale.set(s, s, 1);
				rig.accentRing.mat.opacity = 0.26 + beam * 0.42;
			}
		}
	} else if (characterId === 'mini_robo') {
		// Smooth Astro-Bot figure-8 hover with expressive visor eyes/smile, head tilts & warm wave!
		// Measured axes: x=[0,0,1] (forward), y=[0,1,0] (up), z=[-1,0,0] (left).
		const bank = Math.sin(t * 1.7);
		const waveBeat = Math.sin(t * 6.8);
		offsetY = 0.14 + Math.sin(t * 2.5) * 0.05;
		rotZ = bank * 0.1;
		rotX = Math.cos(t * 2.1) * 0.055;
		rotY = Math.sin(t * 1.25) * 0.18;
		if (rig) {
			if (rig.miniRoboHead) {
				const headYaw = servoStep(t, 4.2, [-0.28, 0.0, 0.28, 0.0]);
				const headNod = -0.06 + Math.sin(t * 2.4) * 0.1;
				const headTilt = Math.sin(t * 1.9 + 0.6) * 0.14;
				setRestLocalRotation(rig.miniRoboHead, headTilt, headYaw, headNod);
			}
			if (rig.miniRoboArmR) {
				const wave = 0.52 + waveBeat * 0.34;
				setRestLocalRotation(rig.miniRoboArmR, wave, -0.18, 0);
			}
			if (rig.miniRoboArmL) {
				const bal = 0.48 + Math.sin(t * 2.4) * 0.14;
				setRestLocalRotation(rig.miniRoboArmL, bal, 0.12, 0);
			}
			const bp = t % 3.4;
			const isBlink = bp > 3.05 && bp < 3.2;
			const isHappy = !isBlink && waveBeat > 0.6;
			const eyeScaleY = isBlink ? 0.12 : isHappy ? 0.66 : 1.0;
			const eyeShiftZ = servoStep(t + 0.2, 4.0, [-0.012, 0.0, 0.012, 0.0]);
			if (rig.miniRoboEyeL) {
				rig.miniRoboEyeL.node.scale.set(1, eyeScaleY, isHappy ? 1.15 : 1);
				rig.miniRoboEyeL.node.position.z = rig.miniRoboEyeL.posZ + eyeShiftZ;
			}
			if (rig.miniRoboEyeR) {
				rig.miniRoboEyeR.node.scale.set(1, eyeScaleY, isHappy ? 1.15 : 1);
				rig.miniRoboEyeR.node.position.z = rig.miniRoboEyeR.posZ + eyeShiftZ;
			}
			if (rig.miniRoboSmile) {
				const grin = 1 + (isHappy ? 0.2 : 0.06 + 0.08 * Math.sin(t * 3.4));
				rig.miniRoboSmile.node.scale.set(1, isHappy ? 1.25 : 1.0, grin);
			}
			const glow = 0.5 + 0.5 * Math.sin(t * 4.6);
			for (const entry of rig.miniRoboFaceMats) {
				pulseRef(entry, 1.15 + glow * 1.15, isHappy ? 0xe0f2fe : 0x38bdf8);
			}
			if (rig.accentRing) {
				const thrust = 0.5 + 0.5 * Math.sin(t * 11.0);
				rig.accentRing.mesh.visible = true;
				const s = 0.86 + thrust * 0.26;
				rig.accentRing.mesh.scale.set(s, s, 1);
				rig.accentRing.mat.opacity = 0.36 + thrust * 0.42;
			}
		}
	} else if (characterId === 'rig_bot') {
		// Vintage Bot (rig_bot): arm angled outward & forward away from head (NO clipping!),
		// independent eye darting, articulated fingers & thumbs on both hands, servo head & legs.
		const headYaw = servoStep(t, 4.6, [-0.34, 0.12, 0.34, 0.0]);
		const headNod = servoStep(t + 0.25, 3.0, [0.0, 0.16, -0.06, 0.08]);
		const headTilt = servoStep(t + 0.8, 4.6, [0.1, -0.08, 0.05, 0.0]);
		const eyeYaw = servoStep(t + 0.1, 2.6, [-0.32, 0.28, 0.0, 0.18]);
		const eyePitch = servoStep(t + 0.45, 3.4, [0.0, -0.18, 0.14, 0.0]);
		const armRRaise = -0.66 + Math.sin(t * 3.0) * 0.08;
		const armRFwd = -0.52;
		const foreX = -0.45 + Math.sin(t * 7.8) * 0.16;
		const foreZ = -0.32 + Math.sin(t * 7.8) * 0.34;
		const armLSwing = servoStep(t, 2.6, [-0.42, 0.1, -0.26, 0.08]);
		const foreLPump = -0.34 - Math.abs(Math.sin(t * 3.2)) * 0.44;
		const legStep = servoStep(t, 2.0, [-0.14, 0.14]);
		const fWaveR = Math.sin(t * 7.8);
		const fWaveL = Math.sin(t * 5.2 + 1.1);
		if (rig) {
			if (rig.rigHead) setRestLocalRotation(rig.rigHead, headNod, headYaw, headTilt);
			const crossShift = Math.floor(t / 2.6) % 3 === 2 ? 0.14 : 0;
			if (rig.rigEyeL) setRestLocalRotation(rig.rigEyeL, eyePitch, eyeYaw - crossShift, 0);
			if (rig.rigEyeR) setRestLocalRotation(rig.rigEyeR, eyePitch, eyeYaw + crossShift, 0);
			if (rig.rigArmR) setRestLocalRotation(rig.rigArmR, armRFwd, 0, armRRaise);
			if (rig.rigForearmR) setRestLocalRotation(rig.rigForearmR, foreX, 0, foreZ);
			if (rig.rigThumbR)
				setRestLocalRotation(rig.rigThumbR, -0.22 + fWaveR * 0.25, 0, -0.28 + fWaveR * 0.2);
			if (rig.rigFingerFrontR)
				setRestLocalRotation(
					rig.rigFingerFrontR,
					-0.18 + Math.sin(t * 8.2) * 0.32,
					0,
					-0.2 + fWaveR * 0.24
				);
			if (rig.rigFingerBackR)
				setRestLocalRotation(
					rig.rigFingerBackR,
					-0.16 + Math.sin(t * 8.2 + 0.9) * 0.34,
					0,
					-0.16 + fWaveR * 0.2
				);
			if (rig.rigArmL) setRestLocalRotation(rig.rigArmL, armLSwing, 0, 0.18);
			if (rig.rigForearmL) setRestLocalRotation(rig.rigForearmL, foreLPump, 0, 0);
			if (rig.rigThumbL)
				setRestLocalRotation(rig.rigThumbL, -0.18 + fWaveL * 0.22, 0, 0.2 + fWaveL * 0.15);
			if (rig.rigFingerFrontL)
				setRestLocalRotation(rig.rigFingerFrontL, -0.2 + Math.sin(t * 5.6) * 0.3, 0, 0.12);
			if (rig.rigFingerBackL)
				setRestLocalRotation(rig.rigFingerBackL, -0.18 + Math.sin(t * 5.6 + 0.8) * 0.32, 0, 0.14);
			if (rig.rigLegL) setRestLocalRotation(rig.rigLegL, legStep, 0, 0);
			if (rig.rigLegR) setRestLocalRotation(rig.rigLegR, -legStep, 0, 0);
		}
		rotZ = Math.sin(t * Math.PI) * 0.05;
		rotY = servoStep(t + 0.35, 4.6, [-0.12, 0.0, 0.12, 0.0]);
	} else if (characterId === 'skeleton') {
		// 5.6s loop: loose-head rattle -> fast gravity drop to belly -> two-handed catch & cradle ->
		// deliberate two-handed lift & placement onto neck (NO throw!) -> two-handed twist left/right
		// to seat the skull -> clean release & proud nod.
		// Measured axes: pure identity. Raw Skel_Root coords (scale ≈ 0.356).
		const cycle = ((t % 5.6) + 5.6) % 5.6;
		const catchR = { ax: -0.34, ay: 0, az: 0.18, fx: -1.25, fz: -0.28 };
		const seatR = { ax: -1.65, ay: 0, az: 1.04, fx: -1.94, fz: -0.19 };
		const twistBackR = { ax: -2.017, ay: 0, az: 0.907, fx: -1.971, fz: -0.19 };
		const twistFwdR = { ax: -1.439, ay: -0.156, az: 0.876, fx: -1.745, fz: -0.19 };
		const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;

		let skullDx = 0;
		let skullDy = 0;
		let skullDz = 0;
		let skullRx = 0;
		let skullRy = 0;
		let skullRz = 0;
		let armLX = 0;
		let armLY = 0;
		let armLZ = 0;
		let armRX = 0;
		let armRY = 0;
		let armRZ = 0;
		let foreLX = 0;
		let foreLZ = 0;
		let foreRX = 0;
		let foreRZ = 0;
		let torsoRx = 0;
		let torsoDy = 0;

		if (cycle < 0.55) {
			// Phase 1: Quick loose head wobble & startled arm flare
			const p = cycle / 0.55;
			skullRz = Math.sin(cycle * 34.0) * (0.09 + p * 0.14);
			skullRy = Math.sin(cycle * 16.0) * 0.1 * p;
			skullDy = Math.abs(Math.sin(cycle * 24.0)) * 0.04 * p;
			armLZ = -0.14 * p;
			armRZ = 0.14 * p;
			rotZ = Math.sin(cycle * 28.0) * 0.035 * p;
		} else if (cycle < 0.93) {
			// Phase 2: Fast gravity-accelerated drop nearly straight down to belly while elbows catch
			const p = (cycle - 0.55) / 0.38;
			const drop = p * p;
			skullDy = -1.16 * drop;
			skullDz = 0.46 * p;
			skullRx = 0.22 * p;
			skullRz = Math.sin(p * Math.PI) * 0.14;
			const catchP = smoothstep(0.57, 0.91, cycle);
			const impact = Math.sin(smoothstep(0.83, 0.93, cycle) * Math.PI);
			armRX = catchR.ax * catchP;
			armRZ = catchR.az * catchP;
			foreRX = catchR.fx * catchP;
			foreRZ = catchR.fz * catchP;
			armLX = catchR.ax * catchP;
			armLZ = -catchR.az * catchP;
			foreLX = catchR.fx * catchP;
			foreLZ = -catchR.fz * catchP;
			torsoRx = -0.04 * catchP;
			torsoDy = -impact * 0.04;
		} else if (cycle < 1.75) {
			// Phase 3: Cradling skull right at the belly between both bent forearms
			const local = cycle - 0.93;
			const u = local / 0.82;
			const sway = Math.sin(u * Math.PI * 2) * 0.12;
			skullDx = sway * 0.9;
			skullDy = -1.16 + Math.abs(Math.sin(u * Math.PI * 2)) * 0.05;
			skullDz = 0.46;
			skullRx = 0.2 + Math.sin(u * Math.PI) * 0.06;
			skullRy = sway * 1.1;
			skullRz = -sway * 0.85;
			armRX = catchR.ax;
			armRZ = catchR.az;
			foreRX = catchR.fx;
			foreRZ = catchR.fz - sway * 0.4;
			armLX = catchR.ax;
			armLZ = -catchR.az;
			foreLX = catchR.fx;
			foreLZ = -catchR.fz - sway * 0.4;
			torsoRx = -0.04;
			rotY = sway * 0.35;
		} else if (cycle < 2.75) {
			// Phase 4: Deliberate two-handed lift & gentle placement onto neck (hands stay glued to skull)
			const p = smoothstep(1.75, 2.68, cycle);
			const lift = 1 - p;
			const carryArc = Math.sin(p * Math.PI) * 0.24;
			const seatPress = Math.sin(smoothstep(2.62, 2.75, cycle) * Math.PI);
			skullDy = -1.16 * lift + carryArc - seatPress * 0.04;
			skullDz = 0.46 * lift + carryArc;
			skullRx = 0.2 * lift;
			armRX = lerp(catchR.ax, seatR.ax, p);
			armRY = lerp(catchR.ay, seatR.ay, p);
			armRZ = lerp(catchR.az, seatR.az, p);
			foreRX = lerp(catchR.fx, seatR.fx, p);
			foreRZ = lerp(catchR.fz, seatR.fz, p);
			armLX = lerp(catchR.ax, seatR.ax, p);
			armLY = -lerp(catchR.ay, seatR.ay, p);
			armLZ = -lerp(catchR.az, seatR.az, p);
			foreLX = lerp(catchR.fx, seatR.fx, p);
			foreLZ = -lerp(catchR.fz, seatR.fz, p);
			torsoRx = -0.04 * lift;
		} else if (cycle < 4.15) {
			// Phase 5: Two-handed twist left & right to ensure the skull is securely seated
			let tw = 0;
			if (cycle < 3.12) {
				tw = -smoothstep(2.75, 3.12, cycle);
			} else if (cycle < 3.24) {
				tw = -1;
			} else if (cycle < 3.7) {
				tw = -1 + 2 * smoothstep(3.24, 3.7, cycle);
			} else if (cycle < 3.82) {
				tw = 1;
			} else {
				tw = 1 - smoothstep(3.82, 4.15, cycle);
			}
			skullRy = tw * 0.4;
			skullRz = -tw * 0.05;
			skullDy = -0.03 * Math.abs(tw);

			const targetR = tw >= 0 ? twistBackR : twistFwdR;
			const targetL = tw >= 0 ? twistFwdR : twistBackR;
			const amt = Math.abs(tw);
			armRX = lerp(seatR.ax, targetR.ax, amt);
			armRY = lerp(seatR.ay, targetR.ay, amt);
			armRZ = lerp(seatR.az, targetR.az, amt);
			foreRX = lerp(seatR.fx, targetR.fx, amt);
			foreRZ = lerp(seatR.fz, targetR.fz, amt);
			armLX = lerp(seatR.ax, targetL.ax, amt);
			armLY = -lerp(seatR.ay, targetL.ay, amt);
			armLZ = -lerp(seatR.az, targetL.az, amt);
			foreLX = lerp(seatR.fx, targetL.fx, amt);
			foreLZ = -lerp(seatR.fz, targetL.fz, amt);
			rotY = -tw * 0.06;
		} else if (cycle < 4.85) {
			// Phase 6: Smoothly pull hands slightly clear of cheeks and lower arms back to sides
			const rel = smoothstep(4.15, 4.85, cycle);
			const keep = 1 - rel;
			const clearOut = Math.sin(rel * Math.PI) * 0.28;
			armRX = seatR.ax * keep;
			armRY = seatR.ay * keep;
			armRZ = seatR.az * keep + clearOut;
			foreRX = seatR.fx * keep;
			foreRZ = seatR.fz * keep;
			armLX = seatR.ax * keep;
			armLY = -seatR.ay * keep;
			armLZ = -seatR.az * keep - clearOut;
			foreLX = seatR.fx * keep;
			foreLZ = -seatR.fz * keep;
		} else {
			// Phase 7: Satisfied proud head nod & calm rest
			const local = cycle - 4.85;
			skullRx =
				Math.sin(Math.min(1, local / 0.55) * Math.PI * 2) * 0.12 * Math.max(0, 1 - local / 0.75);
			rotZ = Math.sin(local * 2.8) * 0.03 * Math.max(0, 1 - local / 0.75);
		}

		if (rig) {
			if (rig.skelSkull) {
				rig.skelSkull.node.position.set(
					rig.skelSkull.posX + skullDx,
					rig.skelSkull.posY + skullDy,
					rig.skelSkull.posZ + skullDz
				);
				setRestLocalRotation(rig.skelSkull, skullRx, skullRy, skullRz);
			}
			if (rig.skelTorso) {
				rig.skelTorso.node.position.y = rig.skelTorso.posY + torsoDy;
				setRestLocalRotation(rig.skelTorso, torsoRx, 0, 0);
			}
			if (rig.skelArmL) setRestLocalRotation(rig.skelArmL, armLX, armLY, armLZ);
			if (rig.skelForearmL) setRestLocalRotation(rig.skelForearmL, foreLX, 0, foreLZ);
			if (rig.skelArmR) setRestLocalRotation(rig.skelArmR, armRX, armRY, armRZ);
			if (rig.skelForearmR) setRestLocalRotation(rig.skelForearmR, foreRX, 0, foreRZ);
		}
	} else if (characterId === 'blue_monster') {
		// Zero-distortion friendly forward wave toward camera + gentle breath, blink & grin (NO bouncing).
		const waveBeat = Math.sin(t * 6.8);
		const armRWave = 0.45 + waveBeat * 0.24;
		const armLBal = -0.12 + Math.sin(t * 2.8) * 0.06;
		const bp = t % 3.1;
		const eyeScaleY = bp > 2.86 && bp < 3.02 ? 0.14 : 1.0;
		const breath = 0.5 + 0.5 * Math.sin(t * 2.4);
		if (rig) {
			if (rig.blueArmR) setRestLocalRotation(rig.blueArmR, -0.92, 0, armRWave);
			if (rig.blueArmL) setRestLocalRotation(rig.blueArmL, 0.06, 0, armLBal);
			if (rig.blueEyeL) rig.blueEyeL.node.scale.set(1, eyeScaleY, 1);
			if (rig.blueEyeR) rig.blueEyeR.node.scale.set(1, eyeScaleY, 1);
			if (rig.blueMouth) {
				const grin = 0.5 + 0.5 * Math.sin(t * 3.6);
				rig.blueMouth.node.scale.set(1 + grin * 0.12, 1 + grin * 0.24, 1);
			}
		}
		rotZ = -0.04 + waveBeat * 0.025;
		rotY = Math.sin(t * 1.8) * 0.12;
		scaleX = breath * 0.022;
		scaleZ = breath * 0.022;
		scaleY = -breath * 0.02;
	} else if (characterId === 'goofy_green') {
		// Smooth UFO saucer hover facing camera (+Z) with glowing cyan lights.
		offsetY = 0.1 + Math.sin(t * 2.2) * 0.05;
		rotZ = Math.sin(t * 1.7) * 0.08;
		rotX = Math.cos(t * 1.5) * 0.05;
		rotY = Math.sin(t * 1.4) * 0.08;
		if (rig) {
			const pulse = 0.5 + 0.5 * Math.sin(t * 6.0);
			for (const entry of rig.ufoLightMats) {
				pulseRef(entry, entry.baseIntensity + 0.6 + pulse * 2.2, 0x38bdf8);
			}
		}
	} else if (characterId === 'utility_robot') {
		// 4.8s industrial workshop drone cycle (ZERO root bounce — twin roller skids stay grounded):
		// target scan & ready-up -> crouch + dual-arm rotary drill/weld burst with sparks -> proud salute.
		const cycle = ((t % 4.8) + 4.8) % 4.8;
		let pelvisDy = 0;
		let pelvisPitchX = 0;
		let pelvisYawY = 0;
		let headYaw = 0;
		let headPitch = 0;
		let headRoll = 0;
		let eyeScale = 1;
		let eyeDz = 0;
		let eyeIntensity = 0.9;
		let eyeHex = 0xef4444;
		let foreRotX = 0;
		let foreRotY = 0;
		let toolRotX = 0;
		let toolRotY = 0;
		let drillSpin = 0;
		let drillVibL = 0;
		let drillVibR = 0;
		let sparkActive = false;
		let ringColor = 0xf59e0b;
		let ringOpacity = 0;
		let ringScale = 0.85;

		if (cycle < 1.15) {
			// Phase 1: Target scan & ready-up
			const ready = smoothstep(0.3, 1.12, cycle);
			headYaw = servoStep(cycle, 1.15, [-0.34, 0.34, 0.0]);
			headPitch = -0.06 + ready * 0.08;
			eyeScale = 1 + 0.18 * (0.5 + 0.5 * Math.sin(cycle * 9.0));
			eyeDz = 0.55 * Math.sin(ready * Math.PI);
			eyeIntensity = 1.0 + 1.4 * (0.5 + 0.5 * Math.sin(cycle * 11.0));
			foreRotX = -0.08 * ready;
			foreRotY = -0.1 * ready;
			toolRotX = -0.16 * ready;
			toolRotY = -0.08 * ready;
			drillSpin = Math.max(0, cycle - 0.5) * Math.max(0, cycle - 0.5) * 18.0;
			ringOpacity = ready * 0.28;
			ringScale = 0.82 + 0.12 * Math.sin(cycle * 6.0);
		} else if (cycle < 3.45) {
			// Phase 2: Dual-arm industrial drill & weld burst with flickering sparks (framing open eye!)
			const local = cycle - 1.15;
			const env = smoothstep(1.15, 1.38, cycle) * (1 - smoothstep(3.22, 3.45, cycle));
			const alt = Math.sin(local * 7.8);
			pelvisDy = (-1.15 + Math.sin(local * 15.6) * 0.16) * env;
			pelvisPitchX = 0.06 * env;
			pelvisYawY = Math.sin(local * 3.9) * 0.05 * env;
			headYaw = Math.sin(local * 4.5) * 0.24 * env;
			headPitch = 0.12 * env;
			eyeScale = 1.08 + 0.12 * Math.abs(Math.sin(local * 14.0));
			eyeDz = 0.45 * env;
			eyeIntensity = 1.8 + 1.6 * (0.5 + 0.5 * Math.sin(local * 22.0));
			eyeHex = Math.sin(local * 19.0) > 0.35 ? 0xf59e0b : 0xef4444;
			foreRotX = -0.08 - 0.06 * env + alt * 0.06 * env;
			foreRotY = -0.1 - 0.06 * env;
			toolRotX = -0.16 - 0.16 * (0.5 + 0.5 * alt) * env;
			toolRotY = -0.08 - 0.04 * env;
			drillSpin = 7.6 + local * 28.0;
			drillVibL = Math.sin(local * 52.0) * 0.42 * env;
			drillVibR = Math.sin(local * 52.0 + 1.7) * 0.42 * env;
			sparkActive = env > 0.35;
			ringColor = 0xf59e0b;
			ringOpacity = (0.35 + 0.35 * (0.5 + 0.5 * Math.sin(local * 18.0))) * env;
			ringScale = 0.88 + 0.26 * (0.5 + 0.5 * Math.sin(local * 9.0));
		} else {
			// Phase 3: Proud tool salute & spin-down reset
			const salute = smoothstep(3.45, 3.78, cycle) * (1 - smoothstep(4.2, 4.78, cycle));
			const settle = 1 - smoothstep(3.45, 4.25, cycle);
			headYaw = Math.sin((cycle - 3.45) * 3.4) * 0.12 * salute;
			headPitch = -0.14 * salute;
			headRoll = 0.09 * salute;
			eyeScale = 1 + 0.1 * salute;
			eyeIntensity = 0.9 + 1.2 * salute;
			eyeHex = salute > 0.3 ? 0x34d399 : 0xef4444;
			foreRotX = -0.08 * settle - 0.22 * salute;
			foreRotY = -0.1 * settle - 0.28 * salute;
			toolRotX = -0.16 * settle - 0.32 * salute;
			toolRotY = -0.08 * settle - 0.22 * salute;
			drillSpin = 72.0 + (1 - Math.pow(1 - Math.min(1, (cycle - 3.45) / 1.1), 2)) * 8.0;
			ringColor = 0x34d399;
			ringOpacity = 0.48 * salute;
			ringScale = 0.9 + 0.32 * salute;
		}

		// Counter-pivot upper arms so bottom elbow rollers remain planted at y ≈ 0 during crouch.
		const armRotX = -pelvisPitchX + pelvisDy / 9.2;

		if (rig) {
			if (rig.utilityPelvis) {
				rig.utilityPelvis.node.position.set(
					rig.utilityPelvis.posX,
					rig.utilityPelvis.posY + pelvisDy,
					rig.utilityPelvis.posZ
				);
				setRestLocalRotation(rig.utilityPelvis, pelvisPitchX, pelvisYawY, 0);
			}
			if (rig.utilityHead) {
				setRestLocalRotation(rig.utilityHead, headPitch, headYaw, headRoll);
			}
			if (rig.utilityEye) {
				rig.utilityEye.node.scale.set(eyeScale, eyeScale, eyeScale);
				rig.utilityEye.node.position.z = rig.utilityEye.posZ + eyeDz;
			}
			for (const entry of rig.utilityEyeMats) {
				pulseRef(entry, eyeIntensity, eyeHex);
			}
			if (rig.utilityArmR) setRestLocalRotation(rig.utilityArmR, armRotX, 0, 0);
			if (rig.utilityArmL) setRestLocalRotation(rig.utilityArmL, armRotX, 0, 0);
			if (rig.utilityForearmR) setRestLocalRotation(rig.utilityForearmR, foreRotX, -foreRotY, 0);
			if (rig.utilityForearmL) setRestLocalRotation(rig.utilityForearmL, foreRotX, foreRotY, 0);
			if (rig.utilityToolR) setRestLocalRotation(rig.utilityToolR, toolRotX, -toolRotY, 0);
			if (rig.utilityToolL) setRestLocalRotation(rig.utilityToolL, toolRotX, toolRotY, 0);
			if (rig.utilityDrillR) {
				rig.utilityDrillR.node.position.set(
					rig.utilityDrillR.posX + 0.306 * drillVibR,
					rig.utilityDrillR.posY - 0.575 * drillVibR,
					rig.utilityDrillR.posZ + 0.759 * drillVibR
				);
				setRestAxisSpin(rig.utilityDrillR, 0.306, -0.575, 0.759, drillSpin);
			}
			if (rig.utilityDrillL) {
				rig.utilityDrillL.node.position.set(
					rig.utilityDrillL.posX - 0.306 * drillVibL,
					rig.utilityDrillL.posY - 0.575 * drillVibL,
					rig.utilityDrillL.posZ + 0.759 * drillVibL
				);
				setRestAxisSpin(rig.utilityDrillL, -0.306, -0.575, 0.759, -drillSpin);
			}
			const sparkColors = [0x7dd3fc, 0xfef9c3, 0xf59e0b] as const;
			const flickerL = Math.sin(t * 47.0);
			const flickerR = Math.sin(t * 47.0 + 2.4);
			if (rig.utilitySparkL) {
				const showL = sparkActive && flickerL > -0.55;
				rig.utilitySparkL.visible = showL;
				if (showL) {
					const sc = 0.55 + (0.5 + 0.5 * Math.sin(t * 39.0)) * 0.9;
					rig.utilitySparkL.scale.setScalar(sc);
					rig.utilitySparkL.rotation.set(t * 17.0, t * 23.0, t * 13.0);
					rig.utilitySparkMatL?.color.setHex(
						sparkColors[Math.floor(t * 24.0) % sparkColors.length]
					);
				}
			}
			if (rig.utilitySparkR) {
				const showR = sparkActive && flickerR > -0.55;
				rig.utilitySparkR.visible = showR;
				if (showR) {
					const sc = 0.55 + (0.5 + 0.5 * Math.cos(t * 41.0)) * 0.9;
					rig.utilitySparkR.scale.setScalar(sc);
					rig.utilitySparkR.rotation.set(-t * 19.0, t * 21.0, -t * 15.0);
					rig.utilitySparkMatR?.color.setHex(
						sparkColors[(Math.floor(t * 24.0) + 1) % sparkColors.length]
					);
				}
			}
			if (rig.accentRing) {
				rig.accentRing.mesh.visible = ringOpacity > 0.01;
				rig.accentRing.mesh.scale.set(ringScale, ringScale, 1);
				rig.accentRing.mat.color.setHex(ringColor);
				rig.accentRing.mat.opacity = ringOpacity;
			}
		}
	} else if (selectedAnimActive) {
		// Other clip-driven heroes (Samurai, Mecha Bot): subtle grounding & emissive pulse.
		offsetY += Math.abs(Math.sin(t * 3.2)) * 0.05;
		rotY += Math.sin(t * 2.2) * 0.12;
		if (rig && rig.emissivePulseMats.length > 0) {
			const pulse = 0.5 + 0.5 * Math.sin(t * 7.5);
			for (const entry of rig.emissivePulseMats) {
				pulseRef(entry, entry.baseIntensity + pulse * 1.9);
			}
		}
	} else if (rig && rig.emissivePulseMats.length > 0) {
		// Other emissive bots (Guard Bot): hover, servo radar scan & double-pulse strobe.
		const cycle = (t * 2.1) % 1;
		const flash =
			cycle < 0.16 ? 1 : cycle > 0.24 && cycle < 0.4 ? 0.85 : 0.15 + 0.15 * Math.sin(t * 8);
		offsetY += 0.1 + Math.sin(t * 2.6) * 0.05;
		rotY += servoStep(t, 4.2, [-0.26, 0.0, 0.26, 0.0]);
		rotZ += Math.sin(t * 2.2) * 0.06;
		for (const entry of rig.emissivePulseMats) {
			pulseRef(entry, entry.baseIntensity + flash * 2.4);
		}
	} else {
		// Static jelly/critter fallback (Royal Slime): grounded squishy wiggle.
		const breath = Math.sin(t * 4.2);
		scaleX = breath * 0.09;
		scaleZ = breath * 0.09;
		scaleY = -breath * 0.08;
		rotY = Math.sin(t * 2.4) * 0.14;
	}

	return { offsetY, rotX, rotY, rotZ, scaleX, scaleY, scaleZ };
}

export function applyStandardShowcaseMotion(t: number): SelectedMotionDelta {
	const hop = Math.abs(Math.sin(t * 4.1));
	const squash = (hop - 0.45) * 0.11;
	return {
		offsetY: hop * 0.15,
		rotX: Math.sin(t * 2.1) * 0.04,
		rotY: Math.sin(t * 2.2) * 0.16,
		rotZ: Math.sin(t * 4.1) * 0.09,
		scaleX: -squash * 0.55,
		scaleY: squash,
		scaleZ: -squash * 0.55
	};
}

function restoreEmissiveList(entries: readonly EmissivePulseRef[]): void {
	for (const entry of entries) {
		entry.mat.emissiveIntensity = entry.baseIntensity;
		entry.mat.color.setHex(entry.baseColor);
		entry.mat.emissive.setHex(entry.baseEmissive);
	}
}

export function resetHeroRigRest(rig: HeroRigRefs | null): void {
	if (!rig) return;
	restoreEmissiveList(rig.emissivePulseMats);
	restoreEmissiveList(rig.spiderFaceMats);
	restoreEmissiveList(rig.maxEyeMats);
	restoreEmissiveList(rig.maxBodyMats);
	restoreEmissiveList(rig.cyberGreenMats);
	restoreEmissiveList(rig.cyberRedMats);
	restoreEmissiveList(rig.retroEyeMats);
	restoreEmissiveList(rig.retroFaceMats);
	restoreEmissiveList(rig.miniRoboFaceMats);
	restoreEmissiveList(rig.alienOrbMats);
	restoreEmissiveList(rig.ufoLightMats);
	restoreEmissiveList(rig.utilityEyeMats);

	for (const mat of rig.scoutEmissiveMats) {
		mat.color.setHex(0x38bdf8);
		mat.emissive.setHex(0x0ea5e9);
		mat.emissiveIntensity = 0.9;
	}
	if (rig.scoutPulseHalo) {
		rig.scoutPulseHalo.visible = false;
	}
	if (rig.accentRing) {
		rig.accentRing.mesh.visible = false;
	}
	restoreRest(rig.scoutLeftHand);
	restoreRest(rig.scoutRightHand);
	restoreRest(rig.scoutLeftEar);
	restoreRest(rig.scoutRightEar);
	for (const mat of rig.spookyBodyMats) {
		mat.emissiveIntensity = 0;
	}
	restoreRest(rig.mochaFace);
	restoreRest(rig.mochaLiquid);
	restoreRest(rig.spiderBodyMove);
	restoreRest(rig.spiderBodyRot);
	restoreRest(rig.spiderEyeL);
	restoreRest(rig.spiderEyeR);
	restoreRest(rig.spiderEyelidL);
	restoreRest(rig.spiderEyelidR);
	for (const leg of rig.spiderLegs) {
		restoreRest(leg.hip);
		restoreRest(leg.knee);
	}
	restoreRest(rig.maxHead);
	restoreRest(rig.maxArmL);
	restoreRest(rig.maxArmR);
	restoreRest(rig.maxBodyTop);
	restoreRest(rig.cyberPelvis);
	restoreRest(rig.cyberTurret);
	restoreRest(rig.cyberLegL);
	restoreRest(rig.cyberShinL);
	restoreRest(rig.cyberFootL);
	restoreRest(rig.cyberLegR);
	restoreRest(rig.cyberShinR);
	restoreRest(rig.cyberFootR);
	restoreRest(rig.retroHead);
	restoreRest(rig.retroArms);
	restoreRest(rig.retroArmL);
	restoreRest(rig.retroForearmL);
	restoreRest(rig.retroHandL);
	restoreRest(rig.retroArmR);
	restoreRest(rig.retroForearmR);
	restoreRest(rig.retroHandR);
	restoreRest(rig.retroLegL);
	restoreRest(rig.retroLegR);
	restoreRest(rig.retroEyeL);
	restoreRest(rig.retroEyeR);
	restoreRest(rig.retroSmile);
	restoreRest(rig.miniRoboHead);
	restoreRest(rig.miniRoboArmL);
	restoreRest(rig.miniRoboArmR);
	restoreRest(rig.miniRoboEyeL);
	restoreRest(rig.miniRoboEyeR);
	restoreRest(rig.miniRoboSmile);
	restoreRest(rig.alienAntennaA);
	restoreRest(rig.alienAntennaB);
	restoreRest(rig.alienAntenna);
	restoreRest(rig.alienArmL);
	restoreRest(rig.alienArmR);
	restoreRest(rig.alienEyeL);
	restoreRest(rig.alienEyeR);
	restoreRest(rig.alienMouth);
	restoreRest(rig.skelSkull);
	restoreRest(rig.skelTorso);
	restoreRest(rig.skelArmL);
	restoreRest(rig.skelForearmL);
	restoreRest(rig.skelArmR);
	restoreRest(rig.skelForearmR);
	restoreRest(rig.skelLegL);
	restoreRest(rig.skelLegR);
	restoreRest(rig.rigHead);
	restoreRest(rig.rigEyeL);
	restoreRest(rig.rigEyeR);
	restoreRest(rig.rigArmL);
	restoreRest(rig.rigForearmL);
	restoreRest(rig.rigThumbL);
	restoreRest(rig.rigFingerFrontL);
	restoreRest(rig.rigFingerBackL);
	restoreRest(rig.rigArmR);
	restoreRest(rig.rigForearmR);
	restoreRest(rig.rigThumbR);
	restoreRest(rig.rigFingerFrontR);
	restoreRest(rig.rigFingerBackR);
	restoreRest(rig.rigLegL);
	restoreRest(rig.rigLegR);
	restoreRest(rig.blueArmR);
	restoreRest(rig.blueArmL);
	restoreRest(rig.blueEyeL);
	restoreRest(rig.blueEyeR);
	restoreRest(rig.blueMouth);
	restoreRest(rig.utilityPelvis);
	restoreRest(rig.utilityHead);
	restoreRest(rig.utilityEye);
	restoreRest(rig.utilityArmL);
	restoreRest(rig.utilityArmR);
	restoreRest(rig.utilityForearmL);
	restoreRest(rig.utilityForearmR);
	restoreRest(rig.utilityToolL);
	restoreRest(rig.utilityToolR);
	restoreRest(rig.utilityDrillL);
	restoreRest(rig.utilityDrillR);
	if (rig.utilitySparkL) rig.utilitySparkL.visible = false;
	if (rig.utilitySparkR) rig.utilitySparkR.visible = false;
}
