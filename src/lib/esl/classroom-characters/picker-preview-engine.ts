import type * as ThreeTypes from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type * as SkeletonUtilsTypes from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getClassroomCharacter } from '$convex/shared/esl_classroom_characters';
import {
	ClipSequenceController,
	QUIRKY_CLIP_SEQUENCES,
	type QuirkyClipMotion
} from './clip-sequence-controller';
import {
	SPECIAL_HERO_IDS,
	applyKnightLookUp,
	applySelectedHeroMotion,
	applyStandardShowcaseMotion,
	buildHeroRig,
	disposeHeroRig,
	resetHeroRigRest,
	type HeroRigRefs
} from './hero-rig';
import {
	buildProceduralCharacter,
	findPreferredClip,
	getSelectedClipEndHoldSec,
	getSelectedClipTimeScale,
	prepareLoadedGlbTemplate,
	type PreparedGlbTemplate,
	type ThreeModule
} from './procedural-models';

export interface PickerPreviewEngineOptions {
	THREE: ThreeModule;
	GLTFLoaderClass: typeof GLTFLoader;
	SkeletonUtils: typeof SkeletonUtilsTypes;
	canvas: HTMLCanvasElement;
	container: HTMLElement;
	onLoadStateChange?: (state: 'loading' | 'ready' | 'error', characterId: string) => void;
	onContextLost?: () => void;
	onContextRestored?: () => void;
}

interface ConfettiParticle {
	mesh: ThreeTypes.Mesh;
	vx: number;
	vy: number;
	vz: number;
	life: number;
	maxLife: number;
	gravity: number;
}

const CELEBRATE_DURATION = 0.85;
const WRONG_DURATION = 0.72;
const DRAG_HOLD_SECONDS = 2.5;
const CONFETTI_COLORS = [0xfacc15, 0x34d399, 0x38bdf8, 0xf472b6, 0xfb923c, 0xa78bfa] as const;

export class CharacterPickerPreviewEngine {
	private readonly THREE: ThreeModule;
	private readonly loader: GLTFLoader;
	private readonly skeletonUtils: typeof SkeletonUtilsTypes;
	private readonly canvas: HTMLCanvasElement;
	private readonly container: HTMLElement;
	private readonly onLoadStateChange?: (
		state: 'loading' | 'ready' | 'error',
		characterId: string
	) => void;

	private readonly renderer: ThreeTypes.WebGLRenderer;
	private readonly scene: ThreeTypes.Scene;
	private readonly camera: ThreeTypes.PerspectiveCamera;
	private readonly keyLight: ThreeTypes.DirectionalLight;
	private readonly holder: ThreeTypes.Group;
	private readonly particleGroup: ThreeTypes.Group;
	private readonly pedestalGeo: ThreeTypes.CylinderGeometry;
	private readonly pedestalMat: ThreeTypes.MeshStandardMaterial;
	private readonly rimRingGeo: ThreeTypes.RingGeometry;
	private readonly rimRingMat: ThreeTypes.MeshBasicMaterial;
	private readonly particleGeo: ThreeTypes.BoxGeometry;
	private readonly particleMatCache = new Map<number, ThreeTypes.MeshStandardMaterial>();
	private readonly sharedMaterials = new Map<number, ThreeTypes.MeshStandardMaterial>();
	private readonly templateCache = new Map<string, Promise<PreparedGlbTemplate>>();
	private readonly resolvedTemplates = new Set<string>();
	private readonly loadedRoots: ThreeTypes.Group[] = [];
	private readonly particles: ConfettiParticle[] = [];

	private activeCharacterId = '';
	private activeModelRoot: ThreeTypes.Group | null = null;
	private activeHeroRig: HeroRigRefs | null = null;
	private activeMixer: ThreeTypes.AnimationMixer | null = null;
	private activeSequence: ClipSequenceController | null = null;
	private activeClipAction: ThreeTypes.AnimationAction | null = null;
	private activeClipHoldRemaining = 0;
	private activeUsesClip = false;
	private loadToken = 0;

	private celebrateAge = -1;
	private wrongAge = -1;
	private elapsed = 0;
	private lastFrameTime = 0;
	private lastRenderTime = 0;
	private lastWidth = 0;
	private lastHeight = 0;
	private rafId: number | null = null;
	private resizeRafId: number | null = null;
	private disposed = false;
	private contextLost = false;
	private pageHidden = false;
	private lowPowerMode = false;
	private slowFrameCount = 0;

	// Drag-to-rotate state
	private dragging = false;
	private dragPointerId: number | null = null;
	private dragLastX = 0;
	private userYawOffset = 0;
	private dragReleaseAge = DRAG_HOLD_SECONDS + 1;

	private resizeObserver: ResizeObserver | null = null;
	private readonly handleContextLost: (ev: Event) => void;
	private readonly handleContextRestored: () => void;
	private readonly handleVisibilityChange: () => void;
	private readonly handlePointerDown: (ev: PointerEvent) => void;
	private readonly handlePointerMove: (ev: PointerEvent) => void;
	private readonly handlePointerUp: (ev: PointerEvent) => void;

	constructor(options: PickerPreviewEngineOptions) {
		this.THREE = options.THREE;
		this.loader = new options.GLTFLoaderClass();
		this.skeletonUtils = options.SkeletonUtils;
		this.canvas = options.canvas;
		this.container = options.container;
		this.onLoadStateChange = options.onLoadStateChange;

		const THREE = this.THREE;
		this.renderer = new THREE.WebGLRenderer({
			canvas: this.canvas,
			antialias: true,
			alpha: true,
			powerPreference: 'default'
		});
		this.canvas.style.width = '100%';
		this.canvas.style.height = '100%';
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		this.renderer.setClearColor(0x000000, 0);
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;
		this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1.08;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;

		const gl = this.renderer.getContext();
		const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
		const unmaskedRenderer = debugInfo
			? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
			: '';
		const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(unmaskedRenderer);

		this.scene = new THREE.Scene();
		this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
		this.camera.position.set(0.75, 1.32, 2.75);
		this.camera.lookAt(0, 0.48, 0);

		const hemi = new THREE.HemisphereLight(0xfffdf5, 0x64748b, 1.35);
		this.scene.add(hemi);

		const key = new THREE.DirectionalLight(0xffffff, 1.8);
		key.position.set(2.8, 5.2, 4.0);
		key.castShadow = true;
		key.shadow.mapSize.set(512, 512);
		key.shadow.camera.near = 0.5;
		key.shadow.camera.far = 16;
		key.shadow.camera.left = -1.6;
		key.shadow.camera.right = 1.6;
		key.shadow.camera.top = 1.8;
		key.shadow.camera.bottom = -1.4;
		key.shadow.bias = -0.001;
		this.keyLight = key;
		this.scene.add(key);

		const fill = new THREE.DirectionalLight(0xdbeafe, 0.45);
		fill.position.set(-3.2, 2.5, 2.6);
		this.scene.add(fill);

		const rim = new THREE.DirectionalLight(0xfff8e7, 0.95);
		rim.position.set(0, 3.8, -3.6);
		this.scene.add(rim);

		// Circular dark-slate turntable pedestal with top face grounded at y = 0.
		this.pedestalGeo = new THREE.CylinderGeometry(0.76, 0.82, 0.1, 36);
		this.pedestalMat = new THREE.MeshStandardMaterial({
			color: 0x41505e,
			roughness: 0.88,
			metalness: 0.08
		});
		const pedestal = new THREE.Mesh(this.pedestalGeo, this.pedestalMat);
		pedestal.position.set(0, -0.05, 0);
		pedestal.receiveShadow = true;
		this.scene.add(pedestal);

		this.rimRingGeo = new THREE.RingGeometry(0.72, 0.76, 36);
		this.rimRingMat = new THREE.MeshBasicMaterial({
			color: 0x64748b,
			transparent: true,
			opacity: 0.65,
			side: THREE.DoubleSide
		});
		const rimRing = new THREE.Mesh(this.rimRingGeo, this.rimRingMat);
		rimRing.rotation.x = -Math.PI / 2;
		rimRing.position.set(0, 0.002, 0);
		this.scene.add(rimRing);

		this.holder = new THREE.Group();
		this.particleGroup = new THREE.Group();
		this.scene.add(this.holder, this.particleGroup);
		this.particleGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);

		if (isSoftwareGl) {
			this.enterLowPowerMode();
		}

		this.handleContextLost = (ev: Event) => {
			ev.preventDefault();
			this.contextLost = true;
			options.onContextLost?.();
		};
		this.handleContextRestored = () => {
			this.contextLost = false;
			options.onContextRestored?.();
			this.renderOnce();
		};
		this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
		this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

		this.handlePointerDown = (ev: PointerEvent) => {
			this.dragging = true;
			this.dragPointerId = ev.pointerId;
			this.dragLastX = ev.clientX;
			this.dragReleaseAge = 0;
			this.canvas.setPointerCapture?.(ev.pointerId);
		};
		this.handlePointerMove = (ev: PointerEvent) => {
			if (!this.dragging || ev.pointerId !== this.dragPointerId) return;
			const dx = ev.clientX - this.dragLastX;
			this.dragLastX = ev.clientX;
			this.userYawOffset += dx * 0.014;
			this.dragReleaseAge = 0;
		};
		this.handlePointerUp = (ev: PointerEvent) => {
			if (!this.dragging || ev.pointerId !== this.dragPointerId) return;
			this.dragging = false;
			this.dragPointerId = null;
			this.dragReleaseAge = 0;
			this.canvas.releasePointerCapture?.(ev.pointerId);
		};
		this.canvas.addEventListener('pointerdown', this.handlePointerDown);
		this.canvas.addEventListener('pointermove', this.handlePointerMove);
		this.canvas.addEventListener('pointerup', this.handlePointerUp);
		this.canvas.addEventListener('pointercancel', this.handlePointerUp);

		this.pageHidden = typeof document !== 'undefined' ? document.hidden : false;
		this.handleVisibilityChange = () => {
			this.pageHidden = document.hidden;
			if (!this.pageHidden) {
				this.lastFrameTime = performance.now();
			}
		};
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', this.handleVisibilityChange);
		}

		this.resize();
		if (typeof ResizeObserver !== 'undefined') {
			this.resizeObserver = new ResizeObserver(() => {
				if (this.disposed) return;
				if (this.resizeRafId !== null) cancelAnimationFrame(this.resizeRafId);
				this.resizeRafId = requestAnimationFrame(() => {
					this.resizeRafId = null;
					this.resize();
				});
			});
			this.resizeObserver.observe(this.container);
		}

		this.lastFrameTime = performance.now();
		this.startLoop();
	}

	private enterLowPowerMode() {
		if (this.lowPowerMode) return;
		this.lowPowerMode = true;
		this.renderer.shadowMap.enabled = false;
		this.keyLight.castShadow = false;
		this.renderer.setPixelRatio(1);
		if (this.lastWidth > 0 && this.lastHeight > 0) {
			this.renderer.setSize(this.lastWidth, this.lastHeight, false);
		}
	}

	public resize() {
		if (this.disposed) return;
		const width = Math.max(80, Math.min(640, Math.round(this.container.clientWidth)));
		const rawH = Math.round(this.container.clientHeight);
		const height = Math.max(80, Math.min(640, rawH > 0 ? Math.min(rawH, width) : width));
		if (
			Math.abs(width - this.lastWidth) < 2 &&
			Math.abs(height - this.lastHeight) < 2 &&
			this.lastWidth > 0
		) {
			return;
		}
		this.lastWidth = width;
		this.lastHeight = height;
		this.renderer.setSize(width, height, false);
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
		this.renderOnce();
	}

	private loadTemplate(characterId: string): Promise<PreparedGlbTemplate> {
		const existing = this.templateCache.get(characterId);
		if (existing) return existing;

		const spec = getClassroomCharacter(characterId);
		const promise = (async () => {
			let tpl: PreparedGlbTemplate;
			if (spec.modelPath) {
				const gltf = await this.loader.loadAsync(spec.modelPath);
				tpl = prepareLoadedGlbTemplate(this.THREE, spec.id, gltf, spec.yawOffset ?? 0);
			} else {
				tpl = {
					root: buildProceduralCharacter(this.THREE, spec.id, this.sharedMaterials),
					animations: [],
					hasSkinnedMesh: false
				};
			}
			if (this.disposed) {
				this.disposeObjectTree(tpl.root);
			} else {
				this.loadedRoots.push(tpl.root);
				this.resolvedTemplates.add(characterId);
			}
			return tpl;
		})();

		this.templateCache.set(characterId, promise);
		promise.catch(() => {
			if (this.templateCache.get(characterId) === promise) {
				this.templateCache.delete(characterId);
			}
		});
		return promise;
	}

	private frameCameraToModel(model: ThreeTypes.Group, characterId: string) {
		const THREE = this.THREE;
		model.updateMatrixWorld(true);
		const box = new THREE.Box3().setFromObject(model);
		if (box.isEmpty()) return;
		const size = new THREE.Vector3();
		const center = new THREE.Vector3();
		box.getSize(size);
		box.getCenter(center);

		const isHoveringBird = characterId === 'sparrow';
		const isHoveringSquid = characterId === 'inkfish';
		const maxSpan = Math.max(size.x, size.y, size.z, 0.72);
		const fovRad = (this.camera.fov * Math.PI) / 180;
		const pad = isHoveringBird ? 1.72 : isHoveringSquid ? 1.62 : 1.48;
		const distance = Math.max(2.35, (maxSpan * pad) / (2 * Math.tan(fovRad / 2)));
		const targetY = Math.max(
			0.26,
			center.y * (isHoveringBird ? 1.12 : isHoveringSquid ? 1.05 : 0.92)
		);

		this.camera.position.set(0.38, targetY + distance * 0.3, distance * 0.98);
		this.camera.lookAt(0, targetY, 0);
		this.camera.updateProjectionMatrix();
	}

	private clearActiveCharacter() {
		disposeHeroRig(this.holder, this.activeHeroRig);
		this.activeHeroRig = null;
		this.activeSequence?.dispose();
		this.activeSequence = null;
		this.activeUsesClip = false;
		this.activeClipHoldRemaining = 0;
		if (this.activeMixer) {
			this.activeMixer.stopAllAction();
			this.activeMixer.uncacheRoot(this.activeMixer.getRoot());
			this.activeMixer = null;
			this.activeClipAction = null;
		}
		if (this.activeModelRoot) {
			this.holder.remove(this.activeModelRoot);
			this.activeModelRoot = null;
		}
	}

	public setCharacter(characterId: string) {
		if (this.disposed || characterId === this.activeCharacterId) return;
		this.activeCharacterId = characterId;
		const token = this.loadToken + 1;
		this.loadToken = token;

		if (!this.resolvedTemplates.has(characterId)) {
			this.onLoadStateChange?.('loading', characterId);
		}

		void this.loadTemplate(characterId)
			.then((tpl) => {
				if (this.disposed || this.loadToken !== token) return;
				this.clearActiveCharacter();

				const cloned =
					tpl.hasSkinnedMesh || tpl.animations.length > 0
						? (this.skeletonUtils.clone(tpl.root) as ThreeTypes.Group)
						: tpl.root.clone(true);

				cloned.traverse((obj) => {
					if (obj instanceof this.THREE.Mesh) {
						obj.castShadow = true;
						obj.receiveShadow = true;
					}
				});

				this.holder.position.set(0, 0, 0);
				this.holder.rotation.set(0, 0, 0);
				this.holder.scale.set(1, 1, 1);
				this.holder.add(cloned);
				this.activeModelRoot = cloned;
				this.activeHeroRig = buildHeroRig(this.THREE, this.holder, cloned, characterId, 0);
				this.userYawOffset = 0;
				this.dragReleaseAge = DRAG_HOLD_SECONDS + 1;
				this.celebrateAge = -1;
				this.wrongAge = -1;

				if (tpl.animations.length > 0) {
					const mixer = new this.THREE.AnimationMixer(cloned);
					const sequence = QUIRKY_CLIP_SEQUENCES[characterId];
					const controller = sequence
						? ClipSequenceController.create({
								THREE: this.THREE,
								mixer,
								animations: tpl.animations,
								sequence
							})
						: null;

					if (controller) {
						this.activeSequence = controller;
						controller.start(0.12);
						controller.update(0.05);
						this.activeUsesClip = true;
						mixer.update(0.05);
					} else {
						const preferred =
							findPreferredClip(tpl.animations, 'attack', characterId) ??
							findPreferredClip(tpl.animations, 'idle', characterId) ??
							tpl.animations[0];
						if (preferred) {
							const action = mixer.clipAction(preferred);
							const holdSec = getSelectedClipEndHoldSec(characterId);
							if (holdSec > 0) {
								action.setLoop(this.THREE.LoopOnce, 1);
								action.clampWhenFinished = true;
							} else {
								action.setLoop(this.THREE.LoopRepeat, Infinity);
								action.clampWhenFinished = false;
							}
							action.timeScale = getSelectedClipTimeScale(characterId);
							action.reset().play();
							this.activeClipAction = action;
							this.activeClipHoldRemaining = 0;
							this.activeUsesClip = true;
						}
						mixer.update(0.05);
					}
					this.activeMixer = mixer;
					if (characterId === 'mini_knight') {
						applyKnightLookUp(this.activeHeroRig, characterId);
					}
				}

				this.frameCameraToModel(cloned, characterId);
				this.onLoadStateChange?.('ready', characterId);
				this.renderOnce();
			})
			.catch(() => {
				if (this.disposed || this.loadToken !== token) return;
				this.onLoadStateChange?.('error', characterId);
			});
	}

	public triggerCelebrate() {
		if (this.disposed || !this.activeModelRoot) return;
		this.wrongAge = -1;
		this.celebrateAge = 0;
		if (this.activeSequence) this.activeSequence.setSpeedMultiplier(1.5);
		else if (this.activeClipAction) {
			this.activeClipAction.timeScale = 1.5;
		}
		this.spawnConfetti(18);
	}

	public triggerWrong() {
		if (this.disposed || !this.activeModelRoot) return;
		if (this.celebrateAge >= 0) {
			this.celebrateAge = -1;
			if (this.activeSequence) this.activeSequence.setSpeedMultiplier(1);
			else if (this.activeClipAction) {
				this.activeClipAction.timeScale = getSelectedClipTimeScale(this.activeCharacterId);
			}
		}
		this.wrongAge = 0;
	}

	private spawnConfetti(count: number) {
		for (let i = 0; i < count; i++) {
			const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
			let mat = this.particleMatCache.get(color);
			if (!mat) {
				mat = new this.THREE.MeshStandardMaterial({
					color,
					emissive: color,
					emissiveIntensity: 0.35,
					roughness: 0.45
				});
				this.particleMatCache.set(color, mat);
			}
			const mesh = new this.THREE.Mesh(this.particleGeo, mat);
			mesh.position.set(0, 0.88, 0);
			const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
			const horiz = 1.05 + Math.random() * 0.95;
			const vy = 2.0 + Math.random() * 1.4;
			this.particleGroup.add(mesh);
			this.particles.push({
				mesh,
				vx: Math.cos(angle) * horiz,
				vy,
				vz: Math.sin(angle) * horiz,
				life: 0,
				maxLife: 0.6 + Math.random() * 0.35,
				gravity: 5.4
			});
		}
	}

	private startLoop() {
		const tick = (now: number) => {
			if (this.disposed) return;
			this.rafId = requestAnimationFrame(tick);
			if (this.contextLost || this.pageHidden) return;

			const minInterval = this.lowPowerMode ? 90 : 0;
			if (minInterval > 0 && now - this.lastRenderTime < minInterval) {
				return;
			}

			const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
			this.lastFrameTime = now;
			this.lastRenderTime = now;
			this.elapsed += dt;

			this.updateScene(dt);
			this.updateParticles(dt);

			const renderStart = performance.now();
			this.renderer.render(this.scene, this.camera);
			if (!this.lowPowerMode) {
				const renderMs = performance.now() - renderStart;
				if (renderMs > 28) {
					this.slowFrameCount += 1;
					if (this.slowFrameCount >= 2) {
						this.enterLowPowerMode();
					}
				} else {
					this.slowFrameCount = 0;
				}
			}
		};
		this.rafId = requestAnimationFrame(tick);
	}

	private updateScene(dt: number) {
		if (!this.activeModelRoot) return;
		const t = this.elapsed;

		if (this.activeMixer) {
			this.activeSequence?.update(dt);
			this.activeMixer.update(dt);
			applyKnightLookUp(this.activeHeroRig, this.activeCharacterId);
			if (this.activeClipAction && !this.activeSequence) {
				const baseHold = getSelectedClipEndHoldSec(this.activeCharacterId);
				if (baseHold > 0) {
					const effectiveHold = this.celebrateAge >= 0 ? Math.min(baseHold, 0.6) : baseHold;
					const clipDur = this.activeClipAction.getClip().duration;
					if (clipDur > 0 && this.activeClipAction.time >= clipDur - 0.005) {
						this.activeClipHoldRemaining += dt;
						if (this.activeClipHoldRemaining >= effectiveHold) {
							this.activeClipHoldRemaining = 0;
							this.activeClipAction.reset().play();
						}
					}
				}
			}
		}

		// Reset bespoke rig properties each frame before applying selected motion.
		resetHeroRigRest(this.activeHeroRig);

		const isSpecial = SPECIAL_HERO_IDS.has(this.activeCharacterId);
		const clipMotion: QuirkyClipMotion | undefined = this.activeSequence
			? { view: this.activeSequence.view, sequence: this.activeSequence.sequence }
			: undefined;
		const delta = isSpecial
			? applySelectedHeroMotion(
					this.activeCharacterId,
					this.activeHeroRig,
					t,
					this.activeUsesClip,
					clipMotion
				)
			: applyStandardShowcaseMotion(t);

		let offsetY = delta.offsetY;
		let rotX = delta.rotX;
		let rotY = delta.rotY;
		let rotZ = delta.rotZ;
		let scaleX = 1 + delta.scaleX;
		let scaleY = 1 + delta.scaleY;
		let scaleZ = 1 + delta.scaleZ;

		// Centered gentle showcase yaw sway that keeps UFO Alien facing the camera.
		if (!this.dragging) {
			this.dragReleaseAge += dt;
			if (this.dragReleaseAge > DRAG_HOLD_SECONDS) {
				this.userYawOffset *= Math.max(0, 1 - dt * 2.8);
			}
		}
		const swayAmp = this.activeCharacterId === 'goofy_green' ? 0.08 : 0.22;
		const autoSway =
			this.dragging || this.dragReleaseAge < DRAG_HOLD_SECONDS ? 0 : Math.sin(t * 0.65) * swayAmp;
		rotY += autoSway + this.userYawOffset;

		if (this.celebrateAge >= 0) {
			this.celebrateAge += dt;
			const p = Math.min(1, this.celebrateAge / CELEBRATE_DURATION);
			const bounce = Math.abs(Math.sin(p * Math.PI * 2));
			offsetY += bounce * 0.48;
			rotY += p * Math.PI * 2;
			const squash = Math.sin(p * Math.PI * 2) * 0.1;
			scaleY += squash;
			scaleX -= squash * 0.5;
			scaleZ -= squash * 0.5;
			if (p >= 1) {
				this.celebrateAge = -1;
				if (this.activeSequence) this.activeSequence.setSpeedMultiplier(1);
				else if (this.activeClipAction) {
					this.activeClipAction.timeScale = getSelectedClipTimeScale(this.activeCharacterId);
				}
			}
		}

		if (this.wrongAge >= 0) {
			this.wrongAge += dt;
			const p = Math.min(1, this.wrongAge / WRONG_DURATION);
			const decay = 1 - p;
			const droop = Math.sin(p * Math.PI);
			rotY += Math.sin(p * Math.PI * 5) * 0.34 * decay;
			rotX += droop * 0.16;
			rotZ += Math.sin(p * Math.PI * 5) * 0.08 * decay;
			scaleY -= droop * 0.1;
			scaleX += droop * 0.06;
			scaleZ += droop * 0.06;
			offsetY -= droop * 0.06;
			if (p >= 1) {
				this.wrongAge = -1;
			}
		}

		this.holder.position.set(0, offsetY, 0);
		this.holder.rotation.set(rotX, rotY, rotZ);
		this.holder.scale.set(scaleX, scaleY, scaleZ);
	}

	private updateParticles(dt: number) {
		for (let i = this.particles.length - 1; i >= 0; i--) {
			const p = this.particles[i];
			p.life += dt;
			if (p.life >= p.maxLife) {
				this.particleGroup.remove(p.mesh);
				this.particles.splice(i, 1);
				continue;
			}
			p.vy -= p.gravity * dt;
			p.mesh.position.x += p.vx * dt;
			p.mesh.position.y += p.vy * dt;
			p.mesh.position.z += p.vz * dt;
			p.mesh.rotation.x += dt * 5;
			p.mesh.rotation.y += dt * 4;
			const scale = 1 - p.life / p.maxLife;
			p.mesh.scale.setScalar(Math.max(0.05, scale));
		}
	}

	private renderOnce() {
		if (!this.disposed && !this.contextLost) {
			this.renderer.render(this.scene, this.camera);
		}
	}

	private disposeObjectTree(root: ThreeTypes.Object3D) {
		const THREE = this.THREE;
		const seenGeos = new Set<ThreeTypes.BufferGeometry>();
		const seenMats = new Set<ThreeTypes.Material>();
		const seenTextures = new Set<ThreeTypes.Texture>();

		root.traverse((obj) => {
			if (!(obj instanceof THREE.Mesh)) return;
			if (obj.geometry && !seenGeos.has(obj.geometry)) {
				seenGeos.add(obj.geometry);
				obj.geometry.dispose();
			}
			const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
			for (const mat of mats) {
				if (!mat || seenMats.has(mat)) continue;
				seenMats.add(mat);
				if (mat instanceof THREE.MeshStandardMaterial) {
					const maps = [
						mat.map,
						mat.normalMap,
						mat.roughnessMap,
						mat.metalnessMap,
						mat.emissiveMap,
						mat.aoMap
					];
					for (const tex of maps) {
						if (tex && !seenTextures.has(tex)) {
							seenTextures.add(tex);
							tex.dispose();
						}
					}
				}
				mat.dispose();
			}
		});
	}

	public dispose() {
		if (this.disposed) return;
		this.disposed = true;
		if (this.rafId !== null) {
			cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
		if (this.resizeRafId !== null) {
			cancelAnimationFrame(this.resizeRafId);
			this.resizeRafId = null;
		}
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
		this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
		this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
		this.canvas.removeEventListener('pointermove', this.handlePointerMove);
		this.canvas.removeEventListener('pointerup', this.handlePointerUp);
		this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', this.handleVisibilityChange);
		}

		this.clearActiveCharacter();
		for (const root of this.loadedRoots) {
			this.disposeObjectTree(root);
		}
		this.loadedRoots.length = 0;
		this.templateCache.clear();
		this.resolvedTemplates.clear();

		for (const mat of this.sharedMaterials.values()) {
			mat.dispose();
		}
		this.sharedMaterials.clear();

		for (const p of this.particles) {
			this.particleGroup.remove(p.mesh);
		}
		this.particles.length = 0;
		this.particleGeo.dispose();
		for (const mat of this.particleMatCache.values()) {
			mat.dispose();
		}
		this.particleMatCache.clear();

		this.pedestalGeo.dispose();
		this.pedestalMat.dispose();
		this.rimRingGeo.dispose();
		this.rimRingMat.dispose();
		this.renderer.dispose();
	}
}
