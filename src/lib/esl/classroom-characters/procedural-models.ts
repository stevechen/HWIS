import type * as ThreeTypes from 'three';
import { buildVoxelCharacterGroup, type VoxelCharacterDef } from './voxel-kit';
import { FLAGSHIP_VOXEL_SPECS } from './specs/flagship';
import { DEEPSEEK_ANIMAL_SPECS } from './specs/animals-deepseek';
import { HELIUM_ANIMAL_SPECS } from './specs/animals-helium';
import { DEEPSEEK_MONSTER_SPECS } from './specs/monsters-deepseek';
import { HELIUM_MONSTER_SPECS } from './specs/monsters-helium';

export type ThreeModule = typeof ThreeTypes;

export interface LoadedGltfLike {
	scene: ThreeTypes.Group;
	animations: ThreeTypes.AnimationClip[];
}

export interface PreparedGlbTemplate {
	root: ThreeTypes.Group;
	animations: ThreeTypes.AnimationClip[];
	hasSkinnedMesh: boolean;
}

interface ModelMaterialOverride {
	color: number;
	metalness?: number;
	roughness?: number;
	emissive?: number;
	emissiveIntensity?: number;
	transparent?: boolean;
	opacity?: number;
	depthWrite?: boolean;
}

interface ThumbnailPoseConfig {
	clip: 'idle' | 'attack' | 'run';
	time: number;
}

interface ModelPrepConfig {
	hideMeshPattern?: RegExp;
	targetHeight?: number;
	targetFootprint?: number;
	scaleMultiplier?: readonly [number, number, number];
	pitchOffset?: number;
	yawOffset?: number;
	rollOffset?: number;
	doubleSidedAll?: boolean;
	idleClipPattern?: RegExp;
	selectedClipPattern?: RegExp;
	selectedClipTimeScale?: number;
	selectedClipEndHoldSec?: number;
	thumbnailPose?: ThumbnailPoseConfig;
	materialOverrides?: Readonly<Record<string, ModelMaterialOverride>>;
}

const MODEL_PREP_CONFIG: Readonly<Record<string, ModelPrepConfig>> = {
	llama: {
		doubleSidedAll: true
	},
	flamingo: {
		targetHeight: 1.18,
		targetFootprint: 1.0,
		scaleMultiplier: [1.42, 1, 1.15]
	},
	mini_knight: {
		targetHeight: 1.08,
		targetFootprint: 0.92,
		selectedClipPattern: /^attack$/i,
		selectedClipTimeScale: 1.25
	},
	scout_bot: {
		hideMeshPattern: /bomd/i,
		targetHeight: 1.08,
		targetFootprint: 0.92,
		rollOffset: Math.PI / 2,
		materialOverrides: {
			Stylized_Sci_Fi_Robot_M: {
				color: 0xdbeafe,
				metalness: 0.25,
				roughness: 0.45
			},
			Stylized_Sci_Fi_Robot_E: {
				color: 0x38bdf8,
				emissive: 0x0ea5e9,
				emissiveIntensity: 0.9,
				roughness: 0.25
			}
		}
	},
	spooky_cat: {
		targetHeight: 1.04,
		targetFootprint: 0.92,
		yawOffset: Math.PI / 2
	},
	mocha_cat: {
		targetHeight: 1.02,
		targetFootprint: 0.9,
		materialOverrides: {
			Glass: {
				color: 0xffffff,
				transparent: true,
				opacity: 0.28,
				roughness: 0.12,
				metalness: 0.05,
				depthWrite: false
			}
		}
	},
	// Quirky Series animated animals (Omabuarts Studio) — 0.42s clips are choreographed
	// by QUIRKY_CLIP_SEQUENCES in clip-sequence-controller.ts; only fit/scale stays here.
	colobus: {
		targetHeight: 0.94,
		targetFootprint: 0.92
	},
	quirky_gecko: {
		targetHeight: 0.72,
		targetFootprint: 0.96,
		yawOffset: 0.35
	},
	herring: {
		targetHeight: 0.72,
		targetFootprint: 0.96,
		yawOffset: 0.55
	},
	inkfish: {
		targetHeight: 1.02,
		targetFootprint: 0.92
	},
	muskrat: {
		targetHeight: 0.88,
		targetFootprint: 0.92
	},
	pudu: {
		targetHeight: 0.96,
		targetFootprint: 0.92
	},
	sparrow: {
		targetHeight: 0.96,
		targetFootprint: 0.92
	},
	taipan: {
		targetHeight: 0.92,
		targetFootprint: 0.92
	},
	// Additional unlockable special heroes
	cyber_bot: {
		targetHeight: 1.04,
		targetFootprint: 0.92
	},
	samurai: {
		targetHeight: 1.08,
		targetFootprint: 0.92,
		selectedClipPattern: /drawsword/i,
		selectedClipTimeScale: 1.0,
		selectedClipEndHoldSec: 2.0,
		thumbnailPose: { clip: 'attack', time: 0.75 }
	},
	retro_bot: {
		hideMeshPattern: /^(Object_25|Object_28)$/,
		targetHeight: 1.05,
		targetFootprint: 0.92,
		pitchOffset: Math.PI / 2,
		yawOffset: Math.PI
	},
	mecha_boss: {
		targetHeight: 1.06,
		targetFootprint: 0.92,
		idleClipPattern: /boss5ilde/i,
		selectedClipPattern: /boss5attack/i,
		selectedClipTimeScale: 1.05
	},
	blue_monster: {
		targetHeight: 0.98,
		targetFootprint: 0.92
	},
	skeleton: {
		targetHeight: 1.06,
		targetFootprint: 0.92,
		pitchOffset: Math.PI / 2
	},
	royal_slime: {
		targetHeight: 0.86,
		targetFootprint: 0.94
	},
	rig_bot: {
		targetHeight: 1.04,
		targetFootprint: 0.92,
		pitchOffset: -Math.PI / 2
	},
	mini_robo: {
		targetHeight: 1.02,
		targetFootprint: 0.92,
		yawOffset: -Math.PI / 2
	},
	space_alien: {
		targetHeight: 1.02,
		targetFootprint: 0.92
	},
	max_bot: {
		targetHeight: 1.08,
		targetFootprint: 0.92,
		yawOffset: Math.PI / 2
	},
	spider_bot: {
		targetHeight: 0.78,
		targetFootprint: 0.98
	},
	boo_ghost: {
		targetHeight: 1.04,
		targetFootprint: 0.92
	},
	goofy_green: {
		targetHeight: 0.92,
		targetFootprint: 0.96,
		yawOffset: -Math.PI / 2,
		selectedClipPattern: /^animation$/i,
		selectedClipTimeScale: 1.0
	},
	guard_bot: {
		targetHeight: 1.08,
		targetFootprint: 0.92,
		yawOffset: Math.PI
	},
	utility_robot: {
		targetHeight: 1.0,
		targetFootprint: 0.94
	}
};

export function getSelectedClipTimeScale(characterId: string): number {
	return MODEL_PREP_CONFIG[characterId]?.selectedClipTimeScale ?? 1.15;
}

export function getSelectedClipEndHoldSec(characterId: string): number {
	return MODEL_PREP_CONFIG[characterId]?.selectedClipEndHoldSec ?? 0;
}

export function getThumbnailPoseConfig(characterId: string): ThumbnailPoseConfig | null {
	return MODEL_PREP_CONFIG[characterId]?.thumbnailPose ?? null;
}

function matchesNameInAncestry(obj: ThreeTypes.Object3D, pattern: RegExp): boolean {
	let cur: ThreeTypes.Object3D | null = obj;
	while (cur) {
		if (pattern.test(cur.name)) return true;
		cur = cur.parent;
	}
	return false;
}

export function findPreferredClip(
	animations: readonly ThreeTypes.AnimationClip[],
	kind: 'idle' | 'attack' | 'run',
	characterId?: string
): ThreeTypes.AnimationClip | null {
	const config = characterId ? MODEL_PREP_CONFIG[characterId] : undefined;
	if (kind === 'idle') {
		if (config?.idleClipPattern) {
			const configured = animations.find((clip) => config.idleClipPattern!.test(clip.name));
			if (configured) return configured;
		}
		const exactIdle = animations.find((clip) => {
			const lower = clip.name.toLowerCase();
			return lower === 'idle' || lower === 'idle_a';
		});
		if (exactIdle) return exactIdle;
		const idleMatches = animations
			.filter((clip) => /idle|ilde/i.test(clip.name))
			.sort((a, b) => a.name.length - b.name.length);
		return idleMatches[0] ?? null;
	}

	if (kind === 'attack' && config?.selectedClipPattern) {
		const configured = animations.find((clip) => config.selectedClipPattern!.test(clip.name));
		if (configured) return configured;
	}

	const needle = kind.toLowerCase();
	const exact = animations.find((clip) => clip.name.toLowerCase() === needle);
	if (exact) return exact;
	const matches = animations
		.filter((clip) => clip.name.toLowerCase().includes(needle))
		.sort((a, b) => a.name.length - b.name.length);
	return matches[0] ?? null;
}

function computeVisibleBounds(THREE: ThreeModule, root: ThreeTypes.Object3D): ThreeTypes.Box3 {
	root.updateMatrixWorld(true);
	const box = new THREE.Box3();
	const tempBox = new THREE.Box3();

	const visit = (obj: ThreeTypes.Object3D) => {
		if (!obj.visible) return;
		if (obj instanceof THREE.Mesh && obj.geometry) {
			if (obj instanceof THREE.SkinnedMesh) {
				obj.computeBoundingBox();
				if (obj.boundingBox && !obj.boundingBox.isEmpty()) {
					tempBox.copy(obj.boundingBox).applyMatrix4(obj.matrixWorld);
					box.union(tempBox);
				}
			} else {
				if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
				if (obj.geometry.boundingBox && !obj.geometry.boundingBox.isEmpty()) {
					tempBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
					box.union(tempBox);
				}
			}
		}
		for (const child of obj.children) {
			visit(child);
		}
	};

	visit(root);
	return box;
}

/**
 * Normalizes a loaded GLB (static POLYGROVE or skinned Fab hero) into a centered,
 * grounded Group facing +Z with consistent classroom scale. Shared between the live
 * scene engine and the offline thumbnail renderer.
 */
export function prepareLoadedGlbTemplate(
	THREE: ThreeModule,
	characterId: string,
	gltf: LoadedGltfLike,
	extraYawOffset = 0
): PreparedGlbTemplate {
	const config = MODEL_PREP_CONFIG[characterId] ?? {};
	const scene = gltf.scene;
	const animations = gltf.animations ?? [];
	let hasSkinnedMesh = false;

	scene.traverse((obj) => {
		if (config.hideMeshPattern && matchesNameInAncestry(obj, config.hideMeshPattern)) {
			obj.visible = false;
		}
		if (obj instanceof THREE.SkinnedMesh) {
			hasSkinnedMesh = true;
			obj.frustumCulled = false;
		}
		if (obj instanceof THREE.Mesh) {
			obj.castShadow = true;
			obj.receiveShadow = true;
			if (config.doubleSidedAll) {
				const mats = Array.isArray(obj.material)
					? obj.material
					: obj.material
						? [obj.material]
						: [];
				for (const m of mats) {
					m.side = THREE.DoubleSide;
				}
			}
			if (config.materialOverrides) {
				const applyOverride = (mat: ThreeTypes.Material): ThreeTypes.Material => {
					const override = config.materialOverrides?.[mat.name];
					if (!override) return mat;
					return new THREE.MeshStandardMaterial({
						name: mat.name,
						color: override.color,
						metalness: override.metalness ?? 0,
						roughness: override.roughness ?? 0.65,
						emissive: override.emissive ?? 0x000000,
						emissiveIntensity: override.emissiveIntensity ?? 0,
						transparent: override.transparent ?? false,
						opacity: override.opacity ?? 1,
						depthWrite: override.depthWrite ?? true,
						side: THREE.DoubleSide
					});
				};
				if (Array.isArray(obj.material)) {
					obj.material = obj.material.map(applyOverride);
				} else if (obj.material) {
					obj.material = applyOverride(obj.material);
				}
			}
		}
	});

	// Apply a posed Idle frame before measuring bounds so skinned meshes fit accurately.
	let tempMixer: ThreeTypes.AnimationMixer | null = null;
	if (animations.length > 0) {
		const idleClip = findPreferredClip(animations, 'idle', characterId);
		if (idleClip) {
			tempMixer = new THREE.AnimationMixer(scene);
			tempMixer.clipAction(idleClip).play();
			tempMixer.update(0.25);
		} else if (hasSkinnedMesh) {
			const fallbackClip = findPreferredClip(animations, 'attack', characterId);
			if (fallbackClip) {
				tempMixer = new THREE.AnimationMixer(scene);
				tempMixer.clipAction(fallbackClip).play();
				tempMixer.update(0);
			}
		}
	}

	// Orient upright FIRST (pitch/roll), then turn around world Y (yaw) so models like retro_bot
	// with both pitchOffset=PI/2 and yawOffset=PI stand upright facing +Z instead of flipping upside down.
	const tiltGroup = new THREE.Group();
	if (config.pitchOffset) {
		tiltGroup.rotation.x = config.pitchOffset;
	}
	if (config.rollOffset) {
		tiltGroup.rotation.z = config.rollOffset;
	}
	tiltGroup.add(scene);

	const oriented = new THREE.Group();
	const yaw = (config.yawOffset ?? 0) + extraYawOffset;
	if (yaw !== 0) {
		oriented.rotation.y = yaw;
	}
	oriented.add(tiltGroup);

	const rawBox = computeVisibleBounds(THREE, oriented);
	const size = new THREE.Vector3();
	const center = new THREE.Vector3();
	rawBox.getSize(size);
	rawBox.getCenter(center);

	const wrapper = new THREE.Group();
	wrapper.name = `char_${characterId}`;

	const safeSizeX = Math.max(size.x, 0.001);
	const safeSizeY = Math.max(size.y, 0.001);
	const safeSizeZ = Math.max(size.z, 0.001);
	const targetHeight = config.targetHeight ?? 1.0;
	const targetFootprint = config.targetFootprint ?? 0.92;
	const scale = Math.min(
		targetHeight / safeSizeY,
		targetFootprint / Math.max(safeSizeX, safeSizeZ)
	);

	const inner = new THREE.Group();
	oriented.position.set(-center.x, -rawBox.min.y, -center.z);
	inner.add(oriented);
	const [sx, sy, sz] = config.scaleMultiplier ?? [1, 1, 1];
	inner.scale.set(scale * sx, scale * sy, scale * sz);
	wrapper.add(inner);

	if (tempMixer) {
		tempMixer.stopAllAction();
		tempMixer.uncacheRoot(scene);
	}

	return {
		root: wrapper,
		animations,
		hasSkinnedMesh
	};
}

export const VOXEL_CHARACTER_DEFS: Readonly<Record<string, VoxelCharacterDef>> = {
	...FLAGSHIP_VOXEL_SPECS,
	...DEEPSEEK_ANIMAL_SPECS,
	...HELIUM_ANIMAL_SPECS,
	...DEEPSEEK_MONSTER_SPECS,
	...HELIUM_MONSTER_SPECS
};

/**
 * Builds one of the 27 original Crossy-Road-style blocky animals & monsters.
 * Every model faces +Z, is centered on X/Z, and sits grounded at minY = 0.
 */
export function buildProceduralCharacter(
	THREE: ThreeModule,
	characterId: string,
	sharedMaterials: Map<number, ThreeTypes.MeshStandardMaterial> = new Map()
): ThreeTypes.Group {
	const def = VOXEL_CHARACTER_DEFS[characterId] ?? FLAGSHIP_VOXEL_SPECS.panda;
	return buildVoxelCharacterGroup(THREE, characterId, def, sharedMaterials);
}
