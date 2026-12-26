import type * as ThreeTypes from 'three';

export interface VoxelBoxSpec {
	readonly minX: number;
	readonly maxX: number;
	readonly minY: number;
	readonly maxY: number;
	readonly minZ: number;
	readonly maxZ: number;
	readonly color: number;
}

export interface VoxelCharacterDef {
	readonly boxes: readonly VoxelBoxSpec[];
	readonly targetHeight?: number;
	readonly maxFootprint?: number;
}

export function vox(
	minX: number,
	maxX: number,
	minY: number,
	maxY: number,
	minZ: number,
	maxZ: number,
	color: number
): VoxelBoxSpec {
	return { minX, maxX, minY, maxY, minZ, maxZ, color };
}

export function mirrorVox(
	minX: number,
	maxX: number,
	minY: number,
	maxY: number,
	minZ: number,
	maxZ: number,
	color: number
): readonly [VoxelBoxSpec, VoxelBoxSpec] {
	return [
		vox(-maxX, -minX, minY, maxY, minZ, maxZ, color),
		vox(minX, maxX, minY, maxY, minZ, maxZ, color)
	];
}

export function buildVoxelCharacterGroup(
	THREE: typeof ThreeTypes,
	id: string,
	def: VoxelCharacterDef,
	sharedMats: Map<number, ThreeTypes.MeshStandardMaterial>
): ThreeTypes.Group {
	const root = new THREE.Group();
	root.name = `voxel-${id}`;
	const inner = new THREE.Group();
	inner.name = `voxel-${id}-inner`;

	for (const spec of def.boxes) {
		const w = Math.max(0.001, spec.maxX - spec.minX);
		const h = Math.max(0.001, spec.maxY - spec.minY);
		const d = Math.max(0.001, spec.maxZ - spec.minZ);
		let mat = sharedMats.get(spec.color);
		if (!mat) {
			mat = new THREE.MeshStandardMaterial({
				color: spec.color,
				roughness: 0.85,
				metalness: 0
			});
			sharedMats.set(spec.color, mat);
		}
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
		mesh.position.set(
			(spec.minX + spec.maxX) * 0.5,
			(spec.minY + spec.maxY) * 0.5,
			(spec.minZ + spec.maxZ) * 0.5
		);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		inner.add(mesh);
	}

	root.add(inner);
	inner.updateMatrixWorld(true);
	const bounds = new THREE.Box3().setFromObject(inner);
	const size = new THREE.Vector3();
	const center = new THREE.Vector3();
	bounds.getSize(size);
	bounds.getCenter(center);

	const targetHeight = def.targetHeight ?? 0.98;
	const maxFootprint = def.maxFootprint ?? 0.9;
	const scale = Math.min(
		targetHeight / Math.max(size.y, 0.001),
		maxFootprint / Math.max(size.x, 0.001),
		maxFootprint / Math.max(size.z, 0.001)
	);
	inner.scale.setScalar(scale);
	inner.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
	return root;
}
