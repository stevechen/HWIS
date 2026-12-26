import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import {
	CLASSROOM_CHARACTERS,
	CLASSROOM_CHARACTER_ASSET_PREFIX
} from '../src/convex/shared/esl_classroom_characters';

const OUT_DIR = path.resolve('static/classroom/thumbnails');
const STATIC_MODELS_DIR = path.resolve('static/classroom/models');
const PRIVATE_MODELS_DIR = path.resolve('private/classroom/models');

async function buildRendererBundle(): Promise<string> {
	const entryCode = `
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildProceduralCharacter, findPreferredClip, getThumbnailPoseConfig, prepareLoadedGlbTemplate } from ${JSON.stringify(path.resolve('src/lib/esl/classroom-characters/procedural-models.ts'))};
import { applySelectedHeroMotion, buildHeroRig } from ${JSON.stringify(path.resolve('src/lib/esl/classroom-characters/hero-rig.ts'))};

const SIZE = 256;
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(SIZE, SIZE, false);
renderer.setPixelRatio(1);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight(0xfffbeb, 0x94a3b8, 1.55);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.85);
key.position.set(2.8, 4.5, 4.2);
scene.add(key);
const rim = new THREE.DirectionalLight(0xcffafe, 0.8);
rim.position.set(-3.2, 2.2, -3.0);
scene.add(rim);

const camera = new THREE.OrthographicCamera(-0.8, 0.8, 0.8, -0.8, 0.1, 20);
camera.position.set(1.15, 0.95, 3.3);
camera.lookAt(0, 0.48, 0);

const loader = new GLTFLoader();
const sharedMats = new Map();
let currentObj = null;

function frameObject(obj) {
	const box = new THREE.Box3().setFromObject(obj);
	const size = new THREE.Vector3();
	const center = new THREE.Vector3();
	box.getSize(size);
	box.getCenter(center);
	const maxDim = Math.max(size.x, size.y, size.z, 0.5);
	const half = maxDim * 0.62;
	camera.left = -half;
	camera.right = half;
	camera.top = half;
	camera.bottom = -half;
	camera.position.set(center.x + 1.05, center.y + 0.52, center.z + 3.2);
	camera.lookAt(center);
	camera.updateProjectionMatrix();
}

const TIGHT_THUMBNAIL_CONFIG = {
	flamingo: { yawDelta: -0.22, pad: 1.08 },
	quirky_gecko: { yawDelta: -0.68, pad: 1.08 },
	herring: { yawDelta: -0.88, pad: 1.08 },
	muskrat: { yawDelta: 0, pad: 1.08 },
	taipan: { yawDelta: 0, pad: 1.08 },
	utility_robot: { yawDelta: 0, pad: 1.08 }
};

function frameObjectTight(obj, pad = 1.08) {
	const box = new THREE.Box3().setFromObject(obj);
	const center = new THREE.Vector3();
	box.getCenter(center);
	camera.position.set(center.x + 1.05, center.y + 0.52, center.z + 3.2);
	camera.lookAt(center);
	camera.updateMatrixWorld(true);

	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	const v = new THREE.Vector3();

	obj.traverseVisible((child) => {
		if (!child.isMesh || !child.geometry?.attributes?.position) return;
		const pos = child.geometry.attributes.position;
		for (let i = 0; i < pos.count; i++) {
			child.getVertexPosition(i, v);
			v.applyMatrix4(child.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
			if (v.x < minX) minX = v.x;
			if (v.x > maxX) maxX = v.x;
			if (v.y < minY) minY = v.y;
			if (v.y > maxY) maxY = v.y;
		}
	});

	if (!Number.isFinite(minX)) {
		frameObject(obj);
		return;
	}

	const span = Math.max(maxX - minX, maxY - minY, 0.15);
	const half = span * 0.5 * pad;
	const midX = (minX + maxX) * 0.5;
	const midY = (minY + maxY) * 0.5;
	camera.left = midX - half;
	camera.right = midX + half;
	camera.top = midY + half;
	camera.bottom = midY - half;
	camera.updateProjectionMatrix();
}

window.__renderCharacter = async (spec) => {
	if (currentObj) {
		scene.remove(currentObj);
		currentObj = null;
	}
	let obj;
	if (spec.modelPath) {
		const gltf = await loader.loadAsync(spec.modelPath);
		const prepared = prepareLoadedGlbTemplate(THREE, spec.id, gltf, spec.yawOffset ?? 0);
		obj = prepared.root;
		const pose = getThumbnailPoseConfig(spec.id);
		if (pose && prepared.animations.length > 0) {
			const clip = findPreferredClip(prepared.animations, pose.clip, spec.id);
			if (clip) {
				const mixer = new THREE.AnimationMixer(obj);
				mixer.clipAction(clip).play();
				mixer.setTime(pose.time);
			}
		} else if (spec.id === 'retro_bot') {
			const rig = buildHeroRig(THREE, obj, obj, 'retro_bot', 0);
			if (rig) {
				applySelectedHeroMotion('retro_bot', rig, 0.35, false);
				if (rig.accentRing) rig.accentRing.mesh.visible = false;
				// Slight charming greeting lean
				obj.rotation.set(0.02, -0.14, 0.03);
			}
		} else if (spec.id === 'mini_robo') {
			const rig = buildHeroRig(THREE, obj, obj, 'mini_robo', 0);
			if (rig) {
				applySelectedHeroMotion('mini_robo', rig, 2.15, false);
				if (rig.accentRing) rig.accentRing.mesh.visible = false;
				// Playful buoyant hover lean angled slightly toward the +X camera
				obj.rotation.set(0.04, 0.08, -0.09);
			}
		} else if (spec.id === 'utility_robot') {
			const rig = buildHeroRig(THREE, obj, obj, 'utility_robot', 0);
			if (rig) {
				applySelectedHeroMotion('utility_robot', rig, 1.85, false);
				if (rig.accentRing) rig.accentRing.mesh.visible = false;
				if (rig.utilitySparkL) rig.utilitySparkL.visible = false;
				if (rig.utilitySparkR) rig.utilitySparkR.visible = false;
				obj.rotation.set(0.03, -0.06, 0);
			}
		}
	} else {
		obj = buildProceduralCharacter(THREE, spec.id, sharedMats);
	}
	const tightCfg = TIGHT_THUMBNAIL_CONFIG[spec.id];
	if (tightCfg?.yawDelta) {
		obj.rotation.y += tightCfg.yawDelta;
	}
	currentObj = obj;
	scene.add(obj);
	obj.updateMatrixWorld(true);
	obj.traverse((child) => {
		if (child.isSkinnedMesh && child.skeleton) {
			child.skeleton.update();
		}
	});
	if (tightCfg) {
		frameObjectTight(obj, tightCfg.pad);
	} else {
		frameObject(obj);
	}
	renderer.setClearColor(0x000000, 0);
	renderer.clear(true, true, true);
	renderer.render(scene, camera);
	return renderer.domElement.toDataURL('image/webp', 0.92);
};
window.__rendererReady = true;
`;
	const tmpEntry = path.resolve('.svelte-kit/__thumb-entry.mjs');
	fs.mkdirSync(path.dirname(tmpEntry), { recursive: true });
	fs.writeFileSync(tmpEntry, entryCode, 'utf8');
	try {
		return execFileSync('bun', ['build', tmpEntry, '--target=browser', '--format=esm'], {
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024
		});
	} finally {
		fs.rmSync(tmpEntry, { force: true });
	}
}

function startAssetServer(bundleJs: string): Promise<{ url: string; close: () => Promise<void> }> {
	const privatePrefix = `${CLASSROOM_CHARACTER_ASSET_PREFIX}/models/`;
	const publicPrefix = '/classroom/models/';

	const server = http.createServer((req, res) => {
		const reqPath = (req.url ?? '/').split('?')[0];
		if (reqPath === '/') {
			res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
			res.end(
				`<!doctype html><html><body><script type="module" src="/bundle.js"></script></body></html>`
			);
			return;
		}
		if (reqPath === '/bundle.js') {
			res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
			res.end(bundleJs);
			return;
		}
		if (reqPath.startsWith(publicPrefix)) {
			const file = path.basename(reqPath.slice(publicPrefix.length));
			const full = path.join(STATIC_MODELS_DIR, file);
			if (fs.existsSync(full)) {
				res.writeHead(200, { 'Content-Type': 'model/gltf-binary' });
				fs.createReadStream(full).pipe(res);
				return;
			}
		}
		if (reqPath.startsWith(privatePrefix)) {
			const file = path.basename(reqPath.slice(privatePrefix.length));
			const full = path.join(PRIVATE_MODELS_DIR, file);
			if (fs.existsSync(full)) {
				res.writeHead(200, { 'Content-Type': 'model/gltf-binary' });
				fs.createReadStream(full).pipe(res);
				return;
			}
		}
		res.writeHead(404);
		res.end('Not found');
	});

	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => {
			const addr = server.address();
			const port = typeof addr === 'object' && addr ? addr.port : 0;
			resolve({
				url: `http://127.0.0.1:${port}`,
				close: () => new Promise<void>((resClose) => server.close(() => resClose()))
			});
		});
	});
}

async function main() {
	fs.mkdirSync(OUT_DIR, { recursive: true });
	const bundleJs = await buildRendererBundle();
	const server = await startAssetServer(bundleJs);
	const browser = await chromium.launch({
		headless: true,
		args: [
			'--use-gl=angle',
			'--use-angle=swiftshader',
			'--enable-unsafe-swiftshader',
			'--ignore-gpu-blocklist'
		]
	});

	try {
		const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
		page.on('console', (msg) => {
			if (msg.type() === 'error') console.error('[browser]', msg.text());
		});
		await page.goto(server.url, { waitUntil: 'load' });
		await page.waitForFunction(() =>
			Boolean((window as unknown as { __rendererReady?: boolean }).__rendererReady)
		);

		for (const spec of CLASSROOM_CHARACTERS) {
			const dataUrl = await page.evaluate(
				async (payload) => {
					const fn = (
						window as unknown as {
							__renderCharacter: (s: {
								id: string;
								modelPath?: string;
								yawOffset?: number;
							}) => Promise<string>;
						}
					).__renderCharacter;
					return await fn(payload);
				},
				{ id: spec.id, modelPath: spec.modelPath, yawOffset: spec.yawOffset }
			);
			const prefix = 'data:image/webp;base64,';
			if (!dataUrl.startsWith(prefix)) {
				throw new Error(`Unexpected data URL for ${spec.id}: ${dataUrl.slice(0, 40)}`);
			}
			const outPath = path.join(OUT_DIR, `${spec.id}.webp`);
			const bytes = Buffer.from(dataUrl.slice(prefix.length), 'base64');
			fs.writeFileSync(outPath, bytes);
			console.log(`✓ ${spec.id}.webp (${(bytes.byteLength / 1024).toFixed(1)} KB)`);
		}
		console.log(`Rendered ${CLASSROOM_CHARACTERS.length} thumbnails into ${OUT_DIR}`);
	} finally {
		await browser.close();
		await server.close();
	}
}

await main();
