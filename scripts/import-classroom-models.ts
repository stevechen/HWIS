import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface GltfAccessor {
	bufferView?: number;
	byteOffset?: number;
	componentType: number;
	count: number;
	type: string;
	min?: number[];
	max?: number[];
}

interface GltfBufferView {
	buffer: number;
	byteOffset?: number;
	byteLength: number;
	byteStride?: number;
	target?: number;
}

interface GltfNode {
	name?: string;
	children?: number[];
	mesh?: number;
	matrix?: number[];
	translation?: number[];
	rotation?: number[];
	scale?: number[];
}

interface GltfPrimitive {
	attributes: Record<string, number>;
	indices?: number;
	material?: number;
	mode?: number;
	extensions?: Record<string, unknown>;
}

interface GltfMesh {
	name?: string;
	primitives: GltfPrimitive[];
}

interface GltfMaterial {
	name?: string;
	pbrMetallicRoughness?: {
		baseColorTexture?: { index: number };
		baseColorFactor?: number[];
		metallicFactor?: number;
		roughnessFactor?: number;
	};
	extensions?: Record<string, unknown>;
	[key: string]: unknown;
}

interface GltfJson {
	asset: { version: string; generator?: string };
	extensionsUsed?: string[];
	accessors: GltfAccessor[];
	bufferViews: GltfBufferView[];
	buffers: { byteLength: number }[];
	nodes?: GltfNode[];
	meshes?: GltfMesh[];
	materials?: GltfMaterial[];
	scenes?: { nodes?: number[] }[];
	scene?: number;
	[key: string]: unknown;
}

/** Optional per-model Y-axis rotation (radians) so every character faces +Z toward the camera. */
const Y_ROTATION_OVERRIDES: Readonly<Record<string, number>> = {
	// Populated only if visual thumbnail inspection reveals a model facing away from +Z.
};

const TARGET_MAX_HEIGHT = 1.02;
const TARGET_MAX_FOOTPRINT = 0.92;
const GLB_MAGIC = 0x46546c67;
const GLB_CHUNK_JSON = 0x4e4f534a;
const GLB_CHUNK_BIN = 0x004e4942;

function toModelId(filename: string): string {
	return path
		.basename(filename, path.extname(filename))
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
}

function parseGlb(buffer: Buffer): { json: GltfJson; bin: Buffer } {
	if (buffer.byteLength < 20 || buffer.readUInt32LE(0) !== GLB_MAGIC) {
		throw new Error('Invalid GLB header');
	}
	const version = buffer.readUInt32LE(4);
	if (version !== 2) {
		throw new Error(`Unsupported GLB version: ${version}`);
	}

	let offset = 12;
	let json: GltfJson | null = null;
	let bin: Buffer = Buffer.alloc(0);

	while (offset + 8 <= buffer.byteLength) {
		const chunkLength = buffer.readUInt32LE(offset);
		const chunkType = buffer.readUInt32LE(offset + 4);
		const chunkData = buffer.subarray(offset + 8, offset + 8 + chunkLength);
		if (chunkType === GLB_CHUNK_JSON) {
			json = JSON.parse(chunkData.toString('utf8')) as GltfJson;
		} else if (chunkType === GLB_CHUNK_BIN) {
			bin = Buffer.from(chunkData);
		}
		offset += 8 + chunkLength;
	}

	if (!json) {
		throw new Error('GLB missing JSON chunk');
	}
	return { json, bin };
}

function padBuffer(buf: Buffer, padByte: number): Buffer {
	const remainder = buf.byteLength % 4;
	if (remainder === 0) return buf;
	const padLen = 4 - remainder;
	return Buffer.concat([buf, Buffer.alloc(padLen, padByte)]);
}

function serializeGlb(json: GltfJson, bin: Buffer): Buffer {
	const paddedBin = padBuffer(bin, 0x00);
	json.buffers = [{ byteLength: paddedBin.byteLength }];
	const jsonChunk = padBuffer(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
	const totalLength = 12 + 8 + jsonChunk.byteLength + 8 + paddedBin.byteLength;

	const header = Buffer.alloc(12);
	header.writeUInt32LE(GLB_MAGIC, 0);
	header.writeUInt32LE(2, 4);
	header.writeUInt32LE(totalLength, 8);

	const jsonHeader = Buffer.alloc(8);
	jsonHeader.writeUInt32LE(jsonChunk.byteLength, 0);
	jsonHeader.writeUInt32LE(GLB_CHUNK_JSON, 4);

	const binHeader = Buffer.alloc(8);
	binHeader.writeUInt32LE(paddedBin.byteLength, 0);
	binHeader.writeUInt32LE(GLB_CHUNK_BIN, 4);

	return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, paddedBin]);
}

function mat4Multiply(a: number[], b: number[]): number[] {
	const out = Array.from<number>({ length: 16 }).fill(0);
	for (let col = 0; col < 4; col++) {
		for (let row = 0; row < 4; row++) {
			let sum = 0;
			for (let k = 0; k < 4; k++) {
				sum += a[k * 4 + row] * b[col * 4 + k];
			}
			out[col * 4 + row] = sum;
		}
	}
	return out;
}

function mat4Identity(): number[] {
	return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function nodeLocalMatrix(node: GltfNode): number[] {
	if (node.matrix && node.matrix.length === 16) return [...node.matrix];
	const t = node.translation ?? [0, 0, 0];
	const s = node.scale ?? [1, 1, 1];
	const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
	const xx = qx * qx;
	const yy = qy * qy;
	const zz = qz * qz;
	const xy = qx * qy;
	const xz = qx * qz;
	const yz = qy * qz;
	const wx = qw * qx;
	const wy = qw * qy;
	const wz = qw * qz;
	return [
		(1 - 2 * (yy + zz)) * s[0],
		2 * (xy + wz) * s[0],
		2 * (xz - wy) * s[0],
		0,
		2 * (xy - wz) * s[1],
		(1 - 2 * (xx + zz)) * s[1],
		2 * (yz + wx) * s[1],
		0,
		2 * (xz + wy) * s[2],
		2 * (yz - wx) * s[2],
		(1 - 2 * (xx + yy)) * s[2],
		0,
		t[0],
		t[1],
		t[2],
		1
	];
}

function transformPoint(m: number[], x: number, y: number, z: number): [number, number, number] {
	return [
		m[0] * x + m[4] * y + m[8] * z + m[12],
		m[1] * x + m[5] * y + m[9] * z + m[13],
		m[2] * x + m[6] * y + m[10] * z + m[14]
	];
}

function transformDirection(
	m: number[],
	x: number,
	y: number,
	z: number
): [number, number, number] {
	const nx = m[0] * x + m[4] * y + m[8] * z;
	const ny = m[1] * x + m[5] * y + m[9] * z;
	const nz = m[2] * x + m[6] * y + m[10] * z;
	const len = Math.hypot(nx, ny, nz) || 1;
	return [nx / len, ny / len, nz / len];
}

function normalizeGlb(
	input: Buffer,
	modelId: string
): { output: Buffer; min: number[]; max: number[]; hasTexture: boolean } {
	const { json, bin } = parseGlb(input);
	const nodes = json.nodes ?? [];
	const meshes = json.meshes ?? [];

	// Compute world transform per mesh accessor so baked offsets & scale are flattened.
	const worldMatrixByNode = new Map<number, number[]>();
	const visit = (nodeIndex: number, parent: number[]) => {
		const node = nodes[nodeIndex];
		if (!node) return;
		const world = mat4Multiply(parent, nodeLocalMatrix(node));
		worldMatrixByNode.set(nodeIndex, world);
		for (const child of node.children ?? []) {
			visit(child, world);
		}
	};
	const sceneIndex = json.scene ?? 0;
	const rootNodes = json.scenes?.[sceneIndex]?.nodes ?? (nodes.length > 0 ? [0] : []);
	for (const root of rootNodes) {
		visit(root, mat4Identity());
	}

	const posAccessorToMatrix = new Map<number, number[]>();
	const normAccessorToMatrix = new Map<number, number[]>();
	for (const [nodeIndex, world] of worldMatrixByNode.entries()) {
		const meshIndex = nodes[nodeIndex]?.mesh;
		if (meshIndex === undefined) continue;
		const mesh = meshes[meshIndex];
		if (!mesh) continue;
		for (const prim of mesh.primitives) {
			if (prim.attributes.POSITION !== undefined) {
				posAccessorToMatrix.set(prim.attributes.POSITION, world);
			}
			if (prim.attributes.NORMAL !== undefined) {
				normAccessorToMatrix.set(prim.attributes.NORMAL, world);
			}
			if (prim.extensions) {
				delete prim.extensions.FB_ngon_encoding;
				if (Object.keys(prim.extensions).length === 0) delete prim.extensions;
			}
		}
	}

	// Reset node transforms to identity since transforms are baked directly into vertex buffers.
	for (const node of nodes) {
		delete node.matrix;
		delete node.translation;
		delete node.rotation;
		delete node.scale;
	}

	const yaw = Y_ROTATION_OVERRIDES[modelId] ?? 0;
	const cosY = Math.cos(yaw);
	const sinY = Math.sin(yaw);

	const outBin = Buffer.from(bin);
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];

	// Pass 1: apply world transform + optional yaw, compute global bounds.
	for (const [accessorIndex, world] of posAccessorToMatrix.entries()) {
		const accessor = json.accessors[accessorIndex];
		if (
			!accessor ||
			accessor.componentType !== 5126 ||
			accessor.type !== 'VEC3' ||
			accessor.bufferView === undefined
		) {
			continue;
		}
		const view = json.bufferViews[accessor.bufferView];
		const baseOffset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
		const stride = view.byteStride ?? 12;
		for (let i = 0; i < accessor.count; i++) {
			const off = baseOffset + i * stride;
			const [tx, y, tz] = transformPoint(
				world,
				outBin.readFloatLE(off),
				outBin.readFloatLE(off + 4),
				outBin.readFloatLE(off + 8)
			);
			let x = tx;
			let z = tz;
			if (yaw !== 0) {
				const rx = x * cosY + z * sinY;
				const rz = -x * sinY + z * cosY;
				x = rx;
				z = rz;
			}
			outBin.writeFloatLE(x, off);
			outBin.writeFloatLE(y, off + 4);
			outBin.writeFloatLE(z, off + 8);
			if (x < min[0]) min[0] = x;
			if (y < min[1]) min[1] = y;
			if (z < min[2]) min[2] = z;
			if (x > max[0]) max[0] = x;
			if (y > max[1]) max[1] = y;
			if (z > max[2]) max[2] = z;
		}
	}

	// Rotate/transform normals too.
	for (const [accessorIndex, world] of normAccessorToMatrix.entries()) {
		const accessor = json.accessors[accessorIndex];
		if (
			!accessor ||
			accessor.componentType !== 5126 ||
			accessor.type !== 'VEC3' ||
			accessor.bufferView === undefined
		) {
			continue;
		}
		const view = json.bufferViews[accessor.bufferView];
		const baseOffset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
		const stride = view.byteStride ?? 12;
		for (let i = 0; i < accessor.count; i++) {
			const off = baseOffset + i * stride;
			const [tnx, ny, tnz] = transformDirection(
				world,
				outBin.readFloatLE(off),
				outBin.readFloatLE(off + 4),
				outBin.readFloatLE(off + 8)
			);
			let nx = tnx;
			let nz = tnz;
			if (yaw !== 0) {
				const rx = nx * cosY + nz * sinY;
				const rz = -nx * sinY + nz * cosY;
				nx = rx;
				nz = rz;
			}
			outBin.writeFloatLE(nx, off);
			outBin.writeFloatLE(ny, off + 4);
			outBin.writeFloatLE(nz, off + 8);
		}
	}

	const centerX = (min[0] + max[0]) / 2;
	const centerZ = (min[2] + max[2]) / 2;
	const minY = min[1];
	const sizeX = Math.max(0.001, max[0] - min[0]);
	const sizeY = Math.max(0.001, max[1] - min[1]);
	const sizeZ = Math.max(0.001, max[2] - min[2]);
	const scale = Math.min(TARGET_MAX_HEIGHT / sizeY, TARGET_MAX_FOOTPRINT / Math.max(sizeX, sizeZ));

	// Pass 2: center X/Z, ground minY = 0, uniformly scale to fit desk cell.
	const finalMin = [Infinity, Infinity, Infinity];
	const finalMax = [-Infinity, -Infinity, -Infinity];
	for (const accessorIndex of posAccessorToMatrix.keys()) {
		const accessor = json.accessors[accessorIndex];
		if (
			!accessor ||
			accessor.componentType !== 5126 ||
			accessor.type !== 'VEC3' ||
			accessor.bufferView === undefined
		) {
			continue;
		}
		const view = json.bufferViews[accessor.bufferView];
		const baseOffset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
		const stride = view.byteStride ?? 12;
		const accMin = [Infinity, Infinity, Infinity];
		const accMax = [-Infinity, -Infinity, -Infinity];
		for (let i = 0; i < accessor.count; i++) {
			const off = baseOffset + i * stride;
			const x = (outBin.readFloatLE(off) - centerX) * scale;
			const y = (outBin.readFloatLE(off + 4) - minY) * scale;
			const z = (outBin.readFloatLE(off + 8) - centerZ) * scale;
			outBin.writeFloatLE(x, off);
			outBin.writeFloatLE(y, off + 4);
			outBin.writeFloatLE(z, off + 8);
			for (let k = 0; k < 3; k++) {
				const v = k === 0 ? x : k === 1 ? y : z;
				if (v < accMin[k]) accMin[k] = v;
				if (v > accMax[k]) accMax[k] = v;
				if (v < finalMin[k]) finalMin[k] = v;
				if (v > finalMax[k]) finalMax[k] = v;
			}
		}
		accessor.min = accMin;
		accessor.max = accMax;
	}

	// Tune materials for crisp matte clay look matching procedural Crossy-Road characters.
	let hasTexture = false;
	for (const mat of json.materials ?? []) {
		if (mat.pbrMetallicRoughness?.baseColorTexture !== undefined) {
			hasTexture = true;
		}
		if (mat.pbrMetallicRoughness) {
			mat.pbrMetallicRoughness.metallicFactor = 0;
			mat.pbrMetallicRoughness.roughnessFactor = 0.88;
		}
		mat.doubleSided = true;
		if (mat.extensions) {
			delete mat.extensions.KHR_materials_specular;
			delete mat.extensions.KHR_materials_volume;
			if (Object.keys(mat.extensions).length === 0) delete mat.extensions;
		}
	}
	if (json.extensionsUsed) {
		json.extensionsUsed = json.extensionsUsed.filter(
			(ext) =>
				ext !== 'FB_ngon_encoding' &&
				ext !== 'KHR_materials_specular' &&
				ext !== 'KHR_materials_volume'
		);
		if (json.extensionsUsed.length === 0) delete json.extensionsUsed;
	}

	return { output: serializeGlb(json, outBin), min: finalMin, max: finalMax, hasTexture };
}

function parseArgs(argv: string[]) {
	let source = '/Volumes/Sidekick/Users/stevechen/Downloads/animals-free-pack';
	let out = 'static/classroom/models';
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === '--source' && argv[i + 1]) {
			source = argv[++i];
		} else if (argv[i] === '--out' && argv[i + 1]) {
			out = argv[++i];
		}
	}
	return { source, out };
}

function main() {
	const { source, out } = parseArgs(process.argv.slice(2));
	const assimpBin = fs.existsSync('/opt/homebrew/bin/assimp')
		? '/opt/homebrew/bin/assimp'
		: 'assimp';
	if (!fs.existsSync(source)) {
		throw new Error(`Source directory not found: ${source}`);
	}
	fs.mkdirSync(out, { recursive: true });
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hwis-models-'));

	try {
		const files = fs
			.readdirSync(source)
			.filter((name) => name.toLowerCase().endsWith('.fbx'))
			.sort();
		if (files.length === 0) {
			throw new Error(`No .fbx files found in ${source}`);
		}

		for (const file of files) {
			const id = toModelId(file);
			const srcPath = path.join(source, file);
			const tmpGlb = path.join(tmpDir, `${id}.glb`);
			const dstGlb = path.join(out, `${id}.glb`);

			execFileSync(assimpBin, ['export', srcPath, tmpGlb, '-f', 'glb2'], { stdio: 'pipe' });
			const raw = fs.readFileSync(tmpGlb);
			const { output, min, max, hasTexture } = normalizeGlb(raw, id);
			fs.writeFileSync(dstGlb, output);

			const dims = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
				.map((n) => n.toFixed(2))
				.join('×');
			console.log(
				`✓ ${file} -> ${dstGlb} (${(output.byteLength / 1024).toFixed(1)} KB, size ${dims}, minY=${min[1].toFixed(3)}, tex=${hasTexture})`
			);
		}
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

main();
