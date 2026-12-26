import type * as ThreeTypes from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type * as SkeletonUtilsTypes from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ClassroomAttendance } from '$convex/shared/esl_classroom';
import { getClassroomCharacter } from '$convex/shared/esl_classroom_characters';
import {
	ClipSequenceController,
	QUIRKY_CLIP_SEQUENCES,
	findClipByName,
	type QuirkyClipMotion
} from './clip-sequence-controller';
import {
	BADGE_CANVAS_ASPECT,
	BADGE_CANVAS_HEIGHT,
	BADGE_CANVAS_WIDTH,
	CHEERFUL_PARTICLE_PALETTE,
	RAIN_DROP_COLORS,
	buildNegativeStormWaves,
	buildPositiveParticleWaves,
	computeFloatingBadgeLayout,
	type BadgeTone,
	type NegativeStormBeatSpec,
	type ParticleShape,
	type ParticleWaveSpec
} from './effects-choreography';
import {
	SPECIAL_HERO_IDS,
	applyKnightLookUp as applyHeroKnightLookUp,
	applySelectedHeroMotion,
	buildHeroRig as createHeroRig,
	disposeHeroRig as cleanupHeroRig,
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

export type ClassroomEffectKind = 'positive' | 'negative' | 'redeem' | 'reverse';

export interface SceneSeatState {
	studentId: string;
	x: number;
	y: number;
	characterId: string;
	attendance?: ClassroomAttendance;
	balance: number;
	selected: boolean;
	topRank: boolean;
	teamColor?: string;
}

export interface SeatScreenRect {
	x: number;
	y: number;
	leftPct: number;
	topPct: number;
	widthPct: number;
	heightPct: number;
	/** Top (back) edge of the dark gray desk mat within this cell (0..100%). */
	deskTopPct: number;
	/** Bottom (front) edge of the dark gray desk mat within this cell (0..100%). */
	deskBottomPct: number;
}

interface CharacterRuntime {
	studentId: string;
	characterId: string;
	holder: ThreeTypes.Group;
	modelRoot: ThreeTypes.Group | null;
	crown: ThreeTypes.Group;
	mixer: ThreeTypes.AnimationMixer | null;
	sequenceController: ClipSequenceController | null;
	idleAction: ThreeTypes.AnimationAction | null;
	attackAction: ThreeTypes.AnimationAction | null;
	attackTimer: number;
	clipHoldRemaining: number;
	selectedAnimActive: boolean;
	heroRig: HeroRigRefs | null;
	// World grid coords & smooth Regular<->Group hop state
	gridX: number;
	gridY: number;
	posX: number;
	posZ: number;
	hopFromX: number;
	hopFromZ: number;
	hopToX: number;
	hopToZ: number;
	hopProgress: number; // 1 = settled
	// Idle & reaction state
	phase: number;
	baseYaw: number;
	crownBaseY: number;
	attendance?: ClassroomAttendance;
	balance: number;
	badgeTone: BadgeTone;
	badgeGroup: ThreeTypes.Group;
	badgeFaceMesh: ThreeTypes.Mesh;
	badgeFaceMat: ThreeTypes.MeshBasicMaterial;
	badgeEchoMesh: ThreeTypes.Mesh;
	badgeEchoMat: ThreeTypes.MeshBasicMaterial;
	badgeGlowMesh: ThreeTypes.Mesh;
	badgeGlowMat: ThreeTypes.MeshBasicMaterial;
	badgePopAge: number;
	badgePopDuration: number;
	badgePopKind: 'positive' | 'negative' | 'redeem' | null;
	selected: boolean;
	topRank: boolean;
	teamColor?: string;
	effectKind: ClassroomEffectKind | null;
	effectAge: number;
	effectDuration: number;
	loadingToken: number;
}

type EngineParticleShape = ParticleShape | 'rain';

interface Particle {
	mesh: ThreeTypes.Mesh;
	shape: EngineParticleShape;
	vx: number;
	vy: number;
	vz: number;
	rotSpeedX: number;
	rotSpeedY: number;
	rotSpeedZ: number;
	life: number;
	maxLife: number;
	gravity: number;
}

interface ScheduledBurst {
	studentId: string;
	remainingSec: number;
	wave: ParticleWaveSpec;
}

interface ScheduledStormBeat {
	studentId: string;
	remainingSec: number;
	beat: NegativeStormBeatSpec;
}

interface StormCloudRuntime {
	studentId: string;
	group: ThreeTypes.Group;
	lightningGroup: ThreeTypes.Group;
	age: number;
	duration: number;
	targetScale: number;
	currentScale: number;
	lightningRemaining: number;
}

interface RingEffect {
	mesh: ThreeTypes.Mesh;
	mat: ThreeTypes.MeshBasicMaterial;
	life: number;
	maxLife: number;
}

interface DeskUnit {
	x: number;
	y: number;
	ringMat: ThreeTypes.MeshStandardMaterial;
	ringMesh: ThreeTypes.Mesh;
	surfaceMat: ThreeTypes.MeshStandardMaterial;
	baseColor: number;
}

const BASE_CELL_W = 2.58;
const MIN_CELL_W = 2.38;
const MAX_CELL_W = 3.25;
const CELL_D = 2.34;
const DESK_GAP_X = 0.42;
const DESK_D = 1.14;
const DESK_TOP_Y = 0.18;
const DESK_SURFACE_Y = DESK_TOP_Y + 0.006;
const DESK_CENTER_Z = -0.15;
const CHAR_Z_OFFSET = -0.28;
const CHAR_SCALE = 1.34;
const BACK_WALL_H = 1.42;
const SEAT_HOP_DURATION = 0.45;
const BADGE_BASE_H = 0.88;
const BADGE_BASE_W = BADGE_BASE_H * BADGE_CANVAS_ASPECT;
const MAX_ACTIVE_PARTICLES = 280;

export interface ClassroomSceneEngineOptions {
	THREE: ThreeModule;
	GLTFLoaderClass: typeof GLTFLoader;
	SkeletonUtils: typeof SkeletonUtilsTypes;
	canvas: HTMLCanvasElement;
	container: HTMLElement;
	cols: number;
	rows: number;
	onRectsChange: (rects: SeatScreenRect[]) => void;
	onContextLost?: () => void;
	onContextRestored?: () => void;
}

export class ClassroomSceneEngine {
	private readonly THREE: ThreeModule;
	private readonly loader: GLTFLoader;
	private readonly skeletonUtils: typeof SkeletonUtilsTypes;
	private readonly canvas: HTMLCanvasElement;
	private readonly container: HTMLElement;
	private readonly onRectsChange: (rects: SeatScreenRect[]) => void;

	private readonly renderer: ThreeTypes.WebGLRenderer;
	private readonly scene: ThreeTypes.Scene;
	private readonly camera: ThreeTypes.OrthographicCamera;
	private readonly sunLight: ThreeTypes.DirectionalLight;
	private readonly roomGroup: ThreeTypes.Group;
	private readonly characterGroup: ThreeTypes.Group;
	private readonly badgeGroup: ThreeTypes.Group;
	private readonly particleGroup: ThreeTypes.Group;

	private readonly sharedMaterials = new Map<number, ThreeTypes.MeshStandardMaterial>();
	private readonly templateCache = new Map<string, Promise<PreparedGlbTemplate>>();
	private readonly chars = new Map<string, CharacterRuntime>();
	private readonly deskUnits = new Map<string, DeskUnit>();
	private readonly particles: Particle[] = [];
	private readonly scheduledBursts: ScheduledBurst[] = [];
	private readonly scheduledStormBeats: ScheduledStormBeat[] = [];
	private readonly stormClouds = new Map<string, StormCloudRuntime>();
	private readonly ringEffects: RingEffect[] = [];

	private readonly badgeFaceGeo: ThreeTypes.PlaneGeometry;
	private readonly badgeGlowGeo: ThreeTypes.PlaneGeometry;
	private readonly badgeGlowTexture: ThreeTypes.CanvasTexture | null;
	private readonly badgeTextureCache = new Map<string, ThreeTypes.CanvasTexture>();

	private readonly cloudPuffGeo: ThreeTypes.BoxGeometry;
	private readonly cloudDarkMat: ThreeTypes.MeshStandardMaterial;
	private readonly cloudLightMat: ThreeTypes.MeshStandardMaterial;
	private readonly lightningGeo: ThreeTypes.BoxGeometry;
	private readonly lightningMat: ThreeTypes.MeshBasicMaterial;
	private readonly raindropGeo: ThreeTypes.BoxGeometry;

	private readonly particleGeo: ThreeTypes.BoxGeometry;
	private readonly starParticleGeo: ThreeTypes.OctahedronGeometry;
	private readonly ribbonParticleGeo: ThreeTypes.BoxGeometry;
	private readonly orbParticleGeo: ThreeTypes.IcosahedronGeometry;
	private readonly ringEffectGeo: ThreeTypes.RingGeometry;
	private readonly particleMatCache = new Map<number, ThreeTypes.MeshStandardMaterial>();
	private readonly floorTexture: ThreeTypes.CanvasTexture | null;

	private cols: number;
	private rows: number;
	private cellW = BASE_CELL_W;
	private lastWidth = 0;
	private lastHeight = 0;
	private resizeRafId: number | null = null;
	private rafId: number | null = null;
	private disposed = false;
	private contextLost = false;
	private pageHidden = false;
	private paused = false;
	private lowPowerMode = false;
	private slowFrameCount = 0;
	private lastRenderTime = 0;
	private reducedMotion = false;
	private lastFrameTime = 0;
	private elapsed = 0;
	private resizeObserver: ResizeObserver | null = null;
	private motionQuery: MediaQueryList | null = null;
	private readonly handleMotionChange: (ev: MediaQueryListEvent) => void;
	private readonly handleContextLost: (ev: Event) => void;
	private readonly handleContextRestored: () => void;
	private readonly handleVisibilityChange: () => void;

	constructor(options: ClassroomSceneEngineOptions) {
		this.THREE = options.THREE;
		this.loader = new options.GLTFLoaderClass();
		this.skeletonUtils = options.SkeletonUtils;
		this.canvas = options.canvas;
		this.container = options.container;
		this.cols = Math.max(1, options.cols);
		this.rows = Math.max(1, options.rows);
		this.onRectsChange = options.onRectsChange;

		const THREE = this.THREE;
		this.renderer = new THREE.WebGLRenderer({
			canvas: this.canvas,
			antialias: true,
			alpha: false,
			powerPreference: 'default'
		});
		this.canvas.style.width = '100%';
		this.canvas.style.height = '100%';
		this.canvas.style.pointerEvents = 'none';
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
		this.scene.background = new THREE.Color(0x553d2c);

		this.camera = new THREE.OrthographicCamera(-6, 6, 4, -4, 0.1, 80);

		this.roomGroup = new THREE.Group();
		this.characterGroup = new THREE.Group();
		this.badgeGroup = new THREE.Group();
		this.particleGroup = new THREE.Group();
		this.scene.add(this.roomGroup, this.characterGroup, this.badgeGroup, this.particleGroup);

		this.badgeFaceGeo = new THREE.PlaneGeometry(BADGE_BASE_W, BADGE_BASE_H);
		this.badgeGlowGeo = new THREE.PlaneGeometry(0.68, 0.36);
		this.badgeGlowTexture = this.createBadgeGlowTexture();

		this.cloudPuffGeo = new THREE.BoxGeometry(1, 1, 1);
		this.cloudDarkMat = new THREE.MeshStandardMaterial({
			color: 0x475569,
			emissive: 0x1e293b,
			emissiveIntensity: 0.25,
			roughness: 0.85
		});
		this.cloudLightMat = new THREE.MeshStandardMaterial({
			color: 0x64748b,
			emissive: 0x334155,
			emissiveIntensity: 0.2,
			roughness: 0.85
		});
		this.lightningGeo = new THREE.BoxGeometry(0.06, 0.24, 0.04);
		this.lightningMat = new THREE.MeshBasicMaterial({
			color: 0xfef08a,
			transparent: true,
			opacity: 0.95
		});
		this.raindropGeo = new THREE.BoxGeometry(0.036, 0.16, 0.036);

		this.particleGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
		this.starParticleGeo = new THREE.OctahedronGeometry(0.105, 0);
		this.ribbonParticleGeo = new THREE.BoxGeometry(0.15, 0.025, 0.09);
		this.orbParticleGeo = new THREE.IcosahedronGeometry(0.08, 0);
		this.ringEffectGeo = new THREE.RingGeometry(0.32, 0.46, 28);
		this.floorTexture = this.createOakFloorTexture();

		// Sunlit classroom lighting with crisp back-top rim for dark character silhouettes.
		const hemi = new THREE.HemisphereLight(0xfffdf5, 0x64748b, 1.05);
		this.scene.add(hemi);

		const sun = new THREE.DirectionalLight(0xfffbeb, 1.55);
		sun.position.set(6, 14, 9);
		sun.castShadow = true;
		sun.shadow.mapSize.set(1024, 1024);
		sun.shadow.camera.near = 2;
		sun.shadow.camera.far = 36;
		const shadowExtent = Math.max(this.cols * this.cellW, this.rows * CELL_D) * 0.72;
		sun.shadow.camera.left = -shadowExtent;
		sun.shadow.camera.right = shadowExtent;
		sun.shadow.camera.top = shadowExtent;
		sun.shadow.camera.bottom = -shadowExtent;
		sun.shadow.bias = -0.0008;
		this.sunLight = sun;
		this.scene.add(sun);

		if (isSoftwareGl) {
			this.enterLowPowerMode();
		}

		const fill = new THREE.DirectionalLight(0xdbeafe, 0.38);
		fill.position.set(-7, 6, 6);
		this.scene.add(fill);

		const rim = new THREE.DirectionalLight(0xfff8e7, 0.9);
		rim.position.set(0, 9, -11);
		this.scene.add(rim);

		if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
			this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
			this.reducedMotion = this.motionQuery.matches;
		}
		this.handleMotionChange = (ev: MediaQueryListEvent) => {
			this.reducedMotion = ev.matches;
			for (const ch of this.chars.values()) {
				ch.sequenceController?.setReducedMotion(this.reducedMotion);
				if (ch.idleAction) {
					ch.idleAction.paused = this.reducedMotion;
				}
				if (ch.attackAction) {
					ch.attackAction.paused = this.reducedMotion;
				}
				this.syncSelectedClipState(ch);
				if (this.reducedMotion && ch.characterId === 'mini_knight') {
					this.refreshKnightPausedPose(ch);
				}
			}
		};
		this.motionQuery?.addEventListener('change', this.handleMotionChange);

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

		this.buildRoom();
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

	private mat(
		color: number,
		opts?: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number }
	): ThreeTypes.MeshStandardMaterial {
		if (!opts) {
			const cached = this.sharedMaterials.get(color);
			if (cached) return cached;
		}
		const m = new this.THREE.MeshStandardMaterial({
			color,
			roughness: opts?.roughness ?? 0.85,
			metalness: opts?.metalness ?? 0,
			emissive: opts?.emissive ?? 0x000000,
			emissiveIntensity: opts?.emissiveIntensity ?? 0
		});
		if (!opts) this.sharedMaterials.set(color, m);
		return m;
	}

	private createBadgeGlowTexture(): ThreeTypes.CanvasTexture | null {
		if (typeof document === 'undefined') return null;
		const canvas = document.createElement('canvas');
		canvas.width = 128;
		canvas.height = 128;
		const ctx = canvas.getContext('2d');
		if (!ctx) return null;
		const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
		grad.addColorStop(0, 'rgba(255,255,255,0.68)');
		grad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
		grad.addColorStop(1, 'rgba(255,255,255,0)');
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, 128, 128);
		const texture = new this.THREE.CanvasTexture(canvas);
		texture.colorSpace = this.THREE.SRGBColorSpace;
		return texture;
	}

	private getBadgeTexture(balance: number, tone: BadgeTone): ThreeTypes.CanvasTexture | null {
		const key = `${balance}:${tone}`;
		const cached = this.badgeTextureCache.get(key);
		if (cached) return cached;
		if (typeof document === 'undefined') return null;

		const canvas = document.createElement('canvas');
		canvas.width = BADGE_CANVAS_WIDTH;
		canvas.height = BADGE_CANVAS_HEIGHT;
		const ctx = canvas.getContext('2d');
		if (!ctx) return null;

		// Fully transparent background: frameless projected mid-air digits.
		ctx.clearRect(0, 0, BADGE_CANVAS_WIDTH, BADGE_CANVAS_HEIGHT);

		const label = String(balance);
		const fontFor = (size: number) =>
			`900 ${size}px ui-rounded, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
		let fontSize =
			label.length >= 4 ? 104 : label.length === 3 ? 128 : label.length === 2 ? 158 : 184;
		ctx.font = fontFor(fontSize);
		const maxGlyphWidth = BADGE_CANVAS_WIDTH - 74; // 37px margin each side for outline + bloom
		const measured = ctx.measureText(label).width;
		if (measured > maxGlyphWidth && measured > 0) {
			fontSize = Math.max(48, Math.floor(fontSize * (maxGlyphWidth / measured)));
			ctx.font = fontFor(fontSize);
		}
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.lineJoin = 'round';
		ctx.miterLimit = 2;

		const centerX = BADGE_CANVAS_WIDTH / 2;
		const centerY = 114;

		// Pass 1: radiant colored outer bloom so the digits project light into the air.
		ctx.save();
		ctx.shadowColor = tone === 'top' ? '#facc15' : tone === 'pos' ? '#fde047' : '#fb7185';
		ctx.shadowBlur = 22;
		ctx.fillStyle = tone === 'neg' ? 'rgba(244, 63, 94, 0.55)' : 'rgba(250, 204, 21, 0.58)';
		ctx.fillText(label, centerX, centerY);
		ctx.restore();

		// Pass 2: crisp dark-slate rim for legibility over sunlit back walls and dark desks.
		ctx.save();
		ctx.lineWidth = 14;
		ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
		ctx.strokeText(label, centerX, centerY);
		ctx.restore();

		// Pass 3: bright metallic gradient fill + subtle top highlight rim.
		const numGrad = ctx.createLinearGradient(0, 32, 0, 192);
		if (tone === 'top') {
			numGrad.addColorStop(0, '#ffffff');
			numGrad.addColorStop(0.45, '#fef08a');
			numGrad.addColorStop(1, '#f59e0b');
		} else if (tone === 'pos') {
			numGrad.addColorStop(0, '#ffffff');
			numGrad.addColorStop(0.5, '#fef9c3');
			numGrad.addColorStop(1, '#facc15');
		} else {
			numGrad.addColorStop(0, '#fff1f2');
			numGrad.addColorStop(0.5, '#fda4af');
			numGrad.addColorStop(1, '#f43f5e');
		}
		ctx.fillStyle = numGrad;
		ctx.fillText(label, centerX, centerY);

		ctx.lineWidth = 2.5;
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
		ctx.strokeText(label, centerX, centerY);

		// Ultra-faint holographic scan-gleam stripes clipped strictly inside glyph alpha.
		ctx.save();
		ctx.globalCompositeOperation = 'source-atop';
		ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
		for (let sy = 16; sy < 210; sy += 12) {
			ctx.fillRect(0, sy, BADGE_CANVAS_WIDTH, 3);
		}
		ctx.restore();

		const texture = new this.THREE.CanvasTexture(canvas);
		texture.colorSpace = this.THREE.SRGBColorSpace;
		const maxAniso = this.renderer.capabilities.getMaxAnisotropy?.() ?? 1;
		texture.anisotropy = Math.min(4, maxAniso);
		this.badgeTextureCache.set(key, texture);
		return texture;
	}

	private createBadgeRuntime(balance: number, topRank: boolean) {
		const THREE = this.THREE;
		const layout = computeFloatingBadgeLayout(this.cellW, DESK_GAP_X, balance, topRank);
		const badgeGroup = new THREE.Group();
		const texture = balance !== 0 ? this.getBadgeTexture(balance, layout.tone) : null;

		const badgeEchoMat = new THREE.MeshBasicMaterial({
			map: texture,
			transparent: true,
			opacity: 0.24,
			depthWrite: false,
			alphaTest: 0.01,
			toneMapped: false
		});
		const badgeEchoMesh = new THREE.Mesh(this.badgeFaceGeo, badgeEchoMat);
		badgeEchoMesh.position.z = -0.048;
		badgeEchoMesh.renderOrder = 1;
		badgeGroup.add(badgeEchoMesh);

		const badgeFaceMat = new THREE.MeshBasicMaterial({
			map: texture,
			transparent: true,
			depthWrite: false,
			alphaTest: 0.01,
			toneMapped: false
		});
		const badgeFaceMesh = new THREE.Mesh(this.badgeFaceGeo, badgeFaceMat);
		badgeFaceMesh.renderOrder = 2;
		badgeGroup.add(badgeFaceMesh);

		const sx = layout.width / BADGE_BASE_W;
		const sy = layout.height / BADGE_BASE_H;
		badgeFaceMesh.scale.set(sx, sy, 1);
		badgeEchoMesh.scale.set(sx, sy, 1);

		const badgeGlowMat = new THREE.MeshBasicMaterial({
			map: this.badgeGlowTexture,
			color: layout.tone === 'top' ? 0xfacc15 : layout.tone === 'pos' ? 0xfde047 : 0xf43f5e,
			transparent: true,
			opacity: 0.34,
			depthWrite: false
		});
		const badgeGlowMesh = new THREE.Mesh(this.badgeGlowGeo, badgeGlowMat);
		badgeGlowMesh.rotation.x = -Math.PI / 2;

		this.badgeGroup.add(badgeGroup, badgeGlowMesh);
		return {
			badgeTone: layout.tone,
			badgeGroup,
			badgeFaceMesh,
			badgeFaceMat,
			badgeEchoMesh,
			badgeEchoMat,
			badgeGlowMesh,
			badgeGlowMat
		};
	}

	private updateBadgeAppearance(runtime: CharacterRuntime) {
		const layout = computeFloatingBadgeLayout(
			this.cellW,
			DESK_GAP_X,
			runtime.balance,
			runtime.topRank
		);
		runtime.badgeTone = layout.tone;
		const nextTex =
			runtime.balance !== 0 ? this.getBadgeTexture(runtime.balance, layout.tone) : null;
		if (runtime.badgeFaceMat.map !== nextTex) {
			runtime.badgeFaceMat.map = nextTex;
			runtime.badgeFaceMat.needsUpdate = true;
			runtime.badgeEchoMat.map = nextTex;
			runtime.badgeEchoMat.needsUpdate = true;
		}
		const sx = layout.width / BADGE_BASE_W;
		const sy = layout.height / BADGE_BASE_H;
		runtime.badgeFaceMesh.scale.set(sx, sy, 1);
		runtime.badgeEchoMesh.scale.set(sx, sy, 1);
		runtime.badgeGlowMat.color.setHex(
			layout.tone === 'top' ? 0xfacc15 : layout.tone === 'pos' ? 0xfde047 : 0xf43f5e
		);
	}

	private createStormCloudGroup(): {
		group: ThreeTypes.Group;
		lightningGroup: ThreeTypes.Group;
	} {
		const THREE = this.THREE;
		const group = new THREE.Group();
		const puffs: readonly {
			pos: readonly [number, number, number];
			scale: readonly [number, number, number];
			light?: boolean;
		}[] = [
			{ pos: [0, 0, 0], scale: [0.56, 0.26, 0.36] },
			{ pos: [-0.26, -0.03, 0.02], scale: [0.34, 0.22, 0.3] },
			{ pos: [0.26, -0.02, -0.02], scale: [0.34, 0.23, 0.3] },
			{ pos: [-0.1, 0.13, -0.02], scale: [0.34, 0.24, 0.3], light: true },
			{ pos: [0.12, 0.11, 0.03], scale: [0.3, 0.22, 0.28], light: true }
		];
		for (const puff of puffs) {
			const mesh = new THREE.Mesh(
				this.cloudPuffGeo,
				puff.light ? this.cloudLightMat : this.cloudDarkMat
			);
			mesh.position.set(puff.pos[0], puff.pos[1], puff.pos[2]);
			mesh.scale.set(puff.scale[0], puff.scale[1], puff.scale[2]);
			group.add(mesh);
		}

		// Tiny playful 2-segment zigzag lightning bolt tucked beneath the cloud.
		const lightningGroup = new THREE.Group();
		const upper = new THREE.Mesh(this.lightningGeo, this.lightningMat);
		upper.position.set(-0.02, -0.18, 0.06);
		upper.rotation.z = -0.35;
		const lower = new THREE.Mesh(this.lightningGeo, this.lightningMat);
		lower.position.set(0.03, -0.34, 0.06);
		lower.rotation.z = 0.28;
		lower.scale.set(0.8, 0.9, 1);
		lightningGroup.add(upper, lower);
		lightningGroup.visible = false;
		group.add(lightningGroup);

		return { group, lightningGroup };
	}

	private createOakFloorTexture(): ThreeTypes.CanvasTexture | null {
		if (typeof document === 'undefined') return null;
		const canvas = document.createElement('canvas');
		canvas.width = 256;
		canvas.height = 256;
		const ctx = canvas.getContext('2d');
		if (!ctx) return null;

		ctx.fillStyle = '#654a36';
		ctx.fillRect(0, 0, 256, 256);

		const planks = 8;
		const plankH = 256 / planks;
		const shades = ['#694d38', '#5e4431', '#70533d', '#624734'];
		for (let i = 0; i < planks; i++) {
			ctx.fillStyle = shades[i % shades.length];
			ctx.fillRect(0, i * plankH, 256, plankH - 2);
			ctx.fillStyle = '#4c3627';
			ctx.fillRect(0, (i + 1) * plankH - 2, 256, 2);
			// Staggered vertical plank seam
			const seamX = ((i * 89) % 220) + 18;
			ctx.fillRect(seamX, i * plankH, 2, plankH);
		}

		const texture = new this.THREE.CanvasTexture(canvas);
		texture.wrapS = this.THREE.RepeatWrapping;
		texture.wrapT = this.THREE.RepeatWrapping;
		texture.repeat.set(Math.max(5, this.cols + 2), Math.max(3, this.rows + 1));
		texture.colorSpace = this.THREE.SRGBColorSpace;
		return texture;
	}

	private computeBaseYaw(gridX: number): number {
		const mid = (this.cols - 1) / 2;
		const delta = mid - gridX;
		if (Math.abs(delta) < 0.01) return 0.32;
		return Math.sign(delta) * Math.min(0.4, 0.3 + Math.abs(delta) * 0.032);
	}

	/**
	 * Maps grid coordinates (x, y) to 3D world (X, Z):
	 * - x = 0..cols-1 left to right
	 * - y = 0 front row (closest to blackboard & camera, +Z) -> rows-1 back row (closest to back wall, -Z)
	 */
	private gridToWorld(x: number, y: number): { wx: number; wz: number } {
		const wx = (x - (this.cols - 1) / 2) * this.cellW;
		const wz = ((this.rows - 1) / 2 - y) * CELL_D;
		return { wx, wz };
	}

	private clearGroup(group: ThreeTypes.Group) {
		while (group.children.length > 0) {
			const child = group.children[0];
			group.remove(child);
		}
	}

	private buildRoom() {
		const THREE = this.THREE;
		this.clearGroup(this.roomGroup);
		this.deskUnits.clear();

		const deskSpanW = this.cols * this.cellW;
		const deskW = Math.max(1.5, this.cellW - DESK_GAP_X);
		const roomW = Math.max(deskSpanW + 4.0, 42);
		const backRowZ = this.gridToWorld(0, this.rows - 1).wz;
		const frontRowZ = this.gridToWorld(0, 0).wz;
		const backWallZ = backRowZ - 1.26;
		const floorFrontZ = frontRowZ + 2.4;
		const floorBackZ = backWallZ - 0.3;
		const floorDepth = floorFrontZ - floorBackZ;
		const floorCenterZ = (floorFrontZ + floorBackZ) / 2;

		const shadowExtent = Math.max(deskSpanW, this.rows * CELL_D) * 0.72;
		this.sunLight.shadow.camera.left = -shadowExtent;
		this.sunLight.shadow.camera.right = shadowExtent;
		this.sunLight.shadow.camera.top = shadowExtent;
		this.sunLight.shadow.camera.bottom = -shadowExtent;
		this.sunLight.shadow.camera.updateProjectionMatrix();

		// Full-bleed rich medium-dark walnut wood floor
		const floorGeo = new THREE.BoxGeometry(roomW, 0.24, floorDepth);
		const floorMat = this.floorTexture
			? new THREE.MeshStandardMaterial({
					map: this.floorTexture,
					roughness: 0.92,
					metalness: 0
				})
			: this.mat(0x654a36);
		const floor = new THREE.Mesh(floorGeo, floorMat);
		floor.position.set(0, -0.12, floorCenterZ);
		floor.receiveShadow = true;
		this.roomGroup.add(floor);

		// Compact cozy back wall (-Z) — muted warm parchment with sage wainscoting
		const backWall = new THREE.Mesh(
			new THREE.BoxGeometry(roomW, BACK_WALL_H, 0.22),
			this.mat(0xdfd7c8)
		);
		backWall.position.set(0, BACK_WALL_H / 2, backWallZ);
		backWall.receiveShadow = true;
		this.roomGroup.add(backWall);

		const wainscotH = 0.52;
		const wainscot = new THREE.Mesh(
			new THREE.BoxGeometry(roomW, wainscotH, 0.25),
			this.mat(0x8ea695)
		);
		wainscot.position.set(0, wainscotH / 2, backWallZ + 0.02);
		this.roomGroup.add(wainscot);

		// 3 compact sunlit windows on back wall
		const windowPositions = [-deskSpanW * 0.3, 0, deskSpanW * 0.3];
		for (const wx of windowPositions) {
			const frame = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 0.09), this.mat(0xefe6d5));
			frame.position.set(wx, 0.96, backWallZ + 0.12);
			this.roomGroup.add(frame);

			const glass = new THREE.Mesh(
				new THREE.BoxGeometry(1.64, 0.54, 0.07),
				this.mat(0xbae6fd, { emissive: 0x7dd3fc, emissiveIntensity: 0.25, roughness: 0.2 })
			);
			glass.position.set(wx, 0.96, backWallZ + 0.14);
			this.roomGroup.add(glass);

			const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 0.08), this.mat(0xf8fafc));
			vBar.position.set(wx, 0.96, backWallZ + 0.165);
			this.roomGroup.add(vBar);
			const hBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.08), this.mat(0xf8fafc));
			hBar.position.set(wx, 0.96, backWallZ + 0.165);
			this.roomGroup.add(hBar);
		}

		// Compact cork bulletin board (between left & center window)
		const corkX = -deskSpanW * 0.16;
		const corkFrame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.56, 0.08), this.mat(0x7c4a21));
		corkFrame.position.set(corkX, 0.95, backWallZ + 0.12);
		this.roomGroup.add(corkFrame);
		const cork = new THREE.Mesh(new THREE.BoxGeometry(0.93, 0.44, 0.06), this.mat(0xc88b58));
		cork.position.set(corkX, 0.95, backWallZ + 0.145);
		this.roomGroup.add(cork);
		const noteColors = [0xfde68a, 0xbfdbfe, 0xfbcfe8, 0xbbf7d0];
		noteColors.forEach((col, i) => {
			const note = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.03), this.mat(col));
			note.position.set(
				corkX - 0.25 + (i % 2) * 0.3 + (i >= 2 ? 0.12 : 0),
				1.03 - Math.floor(i / 2) * 0.18,
				backWallZ + 0.18
			);
			this.roomGroup.add(note);
		});

		// Compact blocky wall clock (between center & right window)
		const clockX = deskSpanW * 0.16;
		const clockBody = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.09), this.mat(0x0f766e));
		clockBody.position.set(clockX, 1.02, backWallZ + 0.12);
		this.roomGroup.add(clockBody);
		const clockFace = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.07), this.mat(0xf8fafc));
		clockFace.position.set(clockX, 1.02, backWallZ + 0.15);
		this.roomGroup.add(clockFace);
		const handA = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.04), this.mat(0x0f172a));
		handA.position.set(clockX, 1.06, backWallZ + 0.185);
		this.roomGroup.add(handA);
		const handB = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.04), this.mat(0x0f172a));
		handB.position.set(clockX + 0.045, 1.02, backWallZ + 0.185);
		this.roomGroup.add(handB);

		// Low wooden bookshelf along back-right (kept strictly behind back-row desks)
		const shelfX = deskSpanW * 0.37;
		const shelfZ = backWallZ + 0.17;
		const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.52, 0.3), this.mat(0x8c623f));
		shelf.position.set(shelfX, 0.26, shelfZ);
		shelf.castShadow = true;
		shelf.receiveShadow = true;
		this.roomGroup.add(shelf);
		const bookColors = [0xdc756d, 0x6ea0c9, 0x76b084, 0xe8c468, 0x9b82b8, 0xdc9460, 0x5eaab8];
		for (let i = 0; i < 7; i++) {
			const h = 0.2 + (i % 3) * 0.045;
			const book = new THREE.Mesh(new THREE.BoxGeometry(0.16, h, 0.2), this.mat(bookColors[i]));
			book.position.set(shelfX - 0.64 + i * 0.21, 0.52 + h / 2, shelfZ);
			book.castShadow = true;
			this.roomGroup.add(book);
		}

		// Compact potted corner plant (back-left, kept strictly behind back-row desks)
		const plantX = -deskSpanW * 0.41;
		const plantZ = backWallZ + 0.18;
		const pot = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.34, 0.3), this.mat(0xb4532a));
		pot.position.set(plantX, 0.17, plantZ);
		pot.castShadow = true;
		this.roomGroup.add(pot);
		const foliage = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.42, 0.34), this.mat(0x2f855a));
		foliage.position.set(plantX, 0.53, plantZ);
		foliage.castShadow = true;
		this.roomGroup.add(foliage);

		// Foreground 3D chalkboard ledge (+Z) with chalk sticks & wooden eraser
		const boardZ = frontRowZ + 0.98;
		const boardTrim = new THREE.Mesh(
			new THREE.BoxGeometry(deskSpanW * 0.78, 0.18, 0.26),
			this.mat(0x6b4226)
		);
		boardTrim.position.set(0, 0.09, boardZ);
		boardTrim.castShadow = true;
		boardTrim.receiveShadow = true;
		this.roomGroup.add(boardTrim);
		const chalkSlate = new THREE.Mesh(
			new THREE.BoxGeometry(deskSpanW * 0.74, 0.15, 0.2),
			this.mat(0x14532d)
		);
		chalkSlate.position.set(0, 0.145, boardZ - 0.01);
		chalkSlate.receiveShadow = true;
		this.roomGroup.add(chalkSlate);
		const chalkWhite = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.04), this.mat(0xf8fafc));
		chalkWhite.position.set(-deskSpanW * 0.22, 0.235, boardZ - 0.02);
		this.roomGroup.add(chalkWhite);
		const chalkYellow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.04), this.mat(0xfef08a));
		chalkYellow.position.set(-deskSpanW * 0.18, 0.235, boardZ + 0.03);
		this.roomGroup.add(chalkYellow);
		const eraserBody = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.11), this.mat(0xb45309));
		eraserBody.position.set(deskSpanW * 0.2, 0.255, boardZ);
		this.roomGroup.add(eraserBody);
		const eraserFelt = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.11), this.mat(0x334155));
		eraserFelt.position.set(deskSpanW * 0.2, 0.225, boardZ);
		this.roomGroup.add(eraserFelt);

		// Individual high-contrast student desks for every (x, y) slot (no distracting clutter)
		const deskBodyH = DESK_TOP_Y - 0.02;
		const deskBodyGeo = new THREE.BoxGeometry(deskW, deskBodyH, DESK_D);
		const apronGeo = new THREE.BoxGeometry(deskW - 0.08, 0.08, 0.03);
		const matGeo = new THREE.BoxGeometry(deskW - 0.12, 0.026, DESK_D - 0.12);
		const ringGeo = new THREE.RingGeometry(0.44, 0.54, 28);

		for (let y = 0; y < this.rows; y++) {
			for (let x = 0; x < this.cols; x++) {
				const { wx, wz } = this.gridToWorld(x, y);
				const slotGroup = new THREE.Group();
				slotGroup.position.set(wx, 0, wz);

				// Warm walnut-oak wooden table base
				const deskBody = new THREE.Mesh(deskBodyGeo, this.mat(0x8f6642));
				deskBody.position.set(0, deskBodyH / 2, DESK_CENTER_Z);
				deskBody.castShadow = true;
				deskBody.receiveShadow = true;
				slotGroup.add(deskBody);

				// Darker front apron lip for crisp 3D table depth
				const apron = new THREE.Mesh(apronGeo, this.mat(0x63452c));
				apron.position.set(0, 0.045, DESK_CENTER_Z + DESK_D / 2 + 0.005);
				slotGroup.add(apron);

				// Matte deep slate-charcoal desk mat for strong figure-ground contrast
				const surfaceMat = new THREE.MeshStandardMaterial({
					color: 0x333f4a,
					roughness: 0.92,
					metalness: 0
				});
				const deskMat = new THREE.Mesh(matGeo, surfaceMat);
				deskMat.position.set(0, DESK_TOP_Y - 0.007, DESK_CENTER_Z);
				deskMat.receiveShadow = true;
				slotGroup.add(deskMat);

				// Selection / team / late status ring on top of desk mat
				const ringMat = new THREE.MeshStandardMaterial({
					color: 0x10b981,
					emissive: 0x10b981,
					emissiveIntensity: 0.3,
					roughness: 0.4,
					transparent: true,
					opacity: 0,
					side: THREE.DoubleSide
				});
				const ringMesh = new THREE.Mesh(ringGeo, ringMat);
				ringMesh.rotation.x = -Math.PI / 2;
				ringMesh.position.set(0, DESK_TOP_Y + 0.012, CHAR_Z_OFFSET);
				slotGroup.add(ringMesh);

				this.roomGroup.add(slotGroup);
				this.deskUnits.set(`${x},${y}`, {
					x,
					y,
					ringMat,
					ringMesh,
					surfaceMat,
					baseColor: 0x3e4c59
				});
			}
		}
	}

	private createCrown(): ThreeTypes.Group {
		const THREE = this.THREE;
		const crown = new THREE.Group();
		const gold = this.mat(0xfacc15, {
			roughness: 0.32,
			metalness: 0.55,
			emissive: 0xf59e0b,
			emissiveIntensity: 0.28
		});
		const base = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.38), gold);
		crown.add(base);
		for (const [px, pz] of [
			[-0.14, 0.14],
			[0.14, 0.14],
			[-0.14, -0.14],
			[0.14, -0.14],
			[0, 0.14]
		] as const) {
			const spike = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.09), gold);
			spike.position.set(px, 0.11, pz);
			crown.add(spike);
		}
		crown.position.set(0, 1.38, 0.08);
		crown.visible = false;
		return crown;
	}

	public setGridSize(cols: number, rows: number) {
		const nextCols = Math.max(1, cols);
		const nextRows = Math.max(1, rows);
		if (nextCols === this.cols && nextRows === this.rows) return;
		this.cols = nextCols;
		this.rows = nextRows;
		for (const ch of this.chars.values()) {
			ch.baseYaw = this.computeBaseYaw(ch.gridX);
		}
		if (this.floorTexture) {
			this.floorTexture.repeat.set(Math.max(5, this.cols + 2), Math.max(3, this.rows + 1));
		}
		this.buildRoom();
		this.reapplyDeskStates();
		this.resize();
	}

	public resize() {
		if (this.disposed) return;
		const width = Math.max(320, this.container.clientWidth);
		const height = Math.max(240, this.container.clientHeight);
		if (width === this.lastWidth && height === this.lastHeight && this.lastWidth > 0) {
			return;
		}
		this.lastWidth = width;
		this.lastHeight = height;
		this.renderer.setSize(width, height, false);

		const aspect = width / height;

		// ~44° elevated front-facing isometric orthographic camera.
		this.camera.position.set(0, 14.5, 15.0);
		this.camera.lookAt(0, 0, 0);
		this.camera.updateMatrixWorld(true);

		const inv = this.camera.matrixWorldInverse;
		const toCamY = (y: number, z: number) => new this.THREE.Vector3(0, y, z).applyMatrix4(inv).y;
		const backRowZ = this.gridToWorld(0, this.rows - 1).wz;
		const frontRowZ = this.gridToWorld(0, 0).wz;
		const backWallZ = backRowZ - 1.26;
		const boardFrontZ = frontRowZ + 1.12;
		const camYMax =
			Math.max(
				toCamY(BACK_WALL_H, backWallZ),
				toCamY(DESK_TOP_Y + CHAR_SCALE * 1.12, backRowZ + CHAR_Z_OFFSET)
			) + 0.06;
		const camYMin = toCamY(0, boardFrontZ) - 0.06;
		const halfHFromHeight = (camYMax - camYMin) / 2;

		// Adapt cellW so desks fill width while leaving side margin for rightmost floating scores.
		const targetTotalW = halfHFromHeight * 2 * aspect;
		const desiredCellW = (targetTotalW + DESK_GAP_X - 0.72) / this.cols;
		const nextCellW = Math.min(MAX_CELL_W, Math.max(MIN_CELL_W, desiredCellW));
		if (Math.abs(nextCellW - this.cellW) > 0.025) {
			this.cellW = nextCellW;
			this.buildRoom();
			for (const ch of this.chars.values()) {
				const { wx, wz } = this.gridToWorld(ch.gridX, ch.gridY);
				ch.posX = wx;
				ch.hopFromX = wx;
				ch.hopToX = wx;
				if (ch.hopProgress >= 1) {
					ch.posZ = wz;
					ch.holder.position.x = wx;
				}
				this.updateBadgeAppearance(ch);
			}
			this.reapplyDeskStates();
		}

		const deskW = Math.max(1.5, this.cellW - DESK_GAP_X);
		const halfWFromTables = ((this.cols - 1) * this.cellW + deskW) / 2 + 0.36;
		const halfHFromWidth = halfWFromTables / Math.max(aspect, 0.15);
		const halfH = Math.max(halfHFromHeight, halfHFromWidth);
		const halfW = halfH * aspect;
		const vMid = (camYMax + camYMin) / 2;

		this.camera.left = -halfW;
		this.camera.right = halfW;
		this.camera.top = vMid + halfH;
		this.camera.bottom = vMid - halfH;
		this.camera.updateProjectionMatrix();

		this.emitScreenRects();
		this.renderOnce();
	}

	private projectToPercent(x: number, y: number, z: number): { px: number; py: number } {
		const v = new this.THREE.Vector3(x, y, z).project(this.camera);
		return {
			px: (v.x * 0.5 + 0.5) * 100,
			py: (-v.y * 0.5 + 0.5) * 100
		};
	}

	private emitScreenRects() {
		const rects: SeatScreenRect[] = [];
		const deskW = Math.max(1.5, this.cellW - DESK_GAP_X);
		const halfW = deskW * 0.5;
		const headY = DESK_TOP_Y + CHAR_SCALE * 1.02;
		const matHalfD = (DESK_D - 0.12) * 0.5;
		const matBackZ = DESK_CENTER_Z - matHalfD;
		const matFrontZ = DESK_CENTER_Z + matHalfD;
		const deskWoodFrontZ = DESK_CENTER_Z + DESK_D * 0.5 + 0.01;
		for (let y = 0; y < this.rows; y++) {
			for (let x = 0; x < this.cols; x++) {
				const { wx, wz } = this.gridToWorld(x, y);
				const left = this.projectToPercent(wx - halfW, DESK_TOP_Y, wz).px;
				const right = this.projectToPercent(wx + halfW, DESK_TOP_Y, wz).px;
				const topPt = this.projectToPercent(wx, headY, wz + CHAR_Z_OFFSET).py;
				const bottomPt = this.projectToPercent(wx, 0.0, wz + deskWoodFrontZ).py;
				const matTopPy = this.projectToPercent(wx, DESK_TOP_Y, wz + matBackZ).py;
				const matBottomPy = this.projectToPercent(wx, DESK_TOP_Y, wz + matFrontZ).py;
				const cellTop = Math.min(topPt, bottomPt);
				const cellH = Math.max(6, Math.abs(bottomPt - topPt));
				const deskTopPct = Math.min(85, Math.max(10, ((matTopPy - cellTop) / cellH) * 100));
				const deskBottomPct = Math.min(
					98,
					Math.max(deskTopPct + 15, ((matBottomPy - cellTop) / cellH) * 100)
				);
				rects.push({
					x,
					y,
					leftPct: Math.min(left, right),
					topPct: cellTop,
					widthPct: Math.max(4, Math.abs(right - left)),
					heightPct: cellH,
					deskTopPct,
					deskBottomPct
				});
			}
		}
		this.onRectsChange(rects);
	}

	private loadTemplate(characterId: string): Promise<PreparedGlbTemplate> {
		const existing = this.templateCache.get(characterId);
		if (existing) return existing;

		const spec = getClassroomCharacter(characterId);
		const promise = (async () => {
			if (spec.modelPath) {
				const gltf = await this.loader.loadAsync(spec.modelPath);
				return prepareLoadedGlbTemplate(this.THREE, spec.id, gltf, spec.yawOffset ?? 0);
			}
			return {
				root: buildProceduralCharacter(this.THREE, spec.id, this.sharedMaterials),
				animations: [],
				hasSkinnedMesh: false
			};
		})();

		this.templateCache.set(characterId, promise);
		promise.catch(() => {
			// Allow retry if a transient network/auth error occurred.
			if (this.templateCache.get(characterId) === promise) {
				this.templateCache.delete(characterId);
			}
		});
		return promise;
	}

	private disposeHeroRig(runtime: CharacterRuntime) {
		cleanupHeroRig(runtime.holder, runtime.heroRig);
		runtime.heroRig = null;
	}

	private buildHeroRig(runtime: CharacterRuntime, cloned: ThreeTypes.Group, characterId: string) {
		runtime.heroRig = createHeroRig(this.THREE, runtime.holder, cloned, characterId, CHAR_Z_OFFSET);
	}

	private applyKnightLookUp(runtime: CharacterRuntime) {
		applyHeroKnightLookUp(runtime.heroRig, runtime.characterId);
	}

	private refreshKnightPausedPose(runtime: CharacterRuntime) {
		if (!runtime.mixer || runtime.characterId !== 'mini_knight') return;
		const idleWasPaused = runtime.idleAction?.paused ?? false;
		const attackWasPaused = runtime.attackAction?.paused ?? false;
		if (runtime.idleAction) runtime.idleAction.paused = false;
		if (runtime.attackAction) runtime.attackAction.paused = false;
		runtime.mixer.update(0);
		if (runtime.idleAction) runtime.idleAction.paused = idleWasPaused;
		if (runtime.attackAction) runtime.attackAction.paused = attackWasPaused;
		this.applyKnightLookUp(runtime);
	}

	private syncSelectedClipState(runtime: CharacterRuntime) {
		if (runtime.attackTimer > 0) return;
		const controller = runtime.sequenceController;
		if (!controller && !runtime.attackAction) {
			runtime.selectedAnimActive = false;
			return;
		}
		const shouldPlay = runtime.selected && !this.reducedMotion && runtime.holder.visible;
		if (shouldPlay && !runtime.selectedAnimActive) {
			runtime.selectedAnimActive = true;
			runtime.clipHoldRemaining = 0;
			runtime.idleAction?.fadeOut(0.14);
			if (controller) {
				controller.start(0.14);
			} else if (runtime.attackAction) {
				const holdSec = getSelectedClipEndHoldSec(runtime.characterId);
				if (holdSec > 0) {
					runtime.attackAction.setLoop(this.THREE.LoopOnce, 1);
					runtime.attackAction.clampWhenFinished = true;
				} else {
					runtime.attackAction.setLoop(this.THREE.LoopRepeat, Infinity);
					runtime.attackAction.clampWhenFinished = false;
				}
				runtime.attackAction.timeScale = getSelectedClipTimeScale(runtime.characterId);
				runtime.attackAction.reset().fadeIn(0.12).play();
				runtime.attackAction.paused = false;
			}
		} else if (!shouldPlay && runtime.selectedAnimActive) {
			runtime.selectedAnimActive = false;
			runtime.clipHoldRemaining = 0;
			if (controller) {
				controller.stop(0.22);
				if (runtime.idleAction) {
					runtime.idleAction.reset().fadeIn(0.22).play();
					runtime.idleAction.paused = this.reducedMotion;
				}
				return;
			}
			runtime.attackAction?.setLoop(this.THREE.LoopOnce, 1);
			if (runtime.attackAction) {
				runtime.attackAction.clampWhenFinished = false;
				runtime.attackAction.timeScale = 1;
			}
			if (runtime.idleAction && runtime.attackAction) {
				runtime.attackAction.fadeOut(0.18);
				runtime.idleAction.reset().fadeIn(0.18).play();
				runtime.idleAction.paused = this.reducedMotion;
			} else if (runtime.attackAction) {
				// Keep clip-only heroes (e.g. Samurai) posed at frame 0 instead of snapping to T-pose.
				runtime.attackAction.reset().play();
				runtime.attackAction.paused = true;
				runtime.mixer?.update(0);
			}
		}
	}

	private attachCharacterModel(runtime: CharacterRuntime, characterId: string) {
		const token = runtime.loadingToken + 1;
		runtime.loadingToken = token;
		runtime.characterId = characterId;

		void this.loadTemplate(characterId)
			.then((tpl) => {
				if (this.disposed || runtime.loadingToken !== token) return;
				this.disposeHeroRig(runtime);
				runtime.sequenceController?.dispose();
				runtime.sequenceController = null;
				runtime.selectedAnimActive = false;
				runtime.attackTimer = 0;
				runtime.clipHoldRemaining = 0;
				if (runtime.mixer) {
					runtime.mixer.stopAllAction();
					runtime.mixer.uncacheRoot(runtime.mixer.getRoot());
					runtime.mixer = null;
					runtime.idleAction = null;
					runtime.attackAction = null;
				}
				if (runtime.modelRoot) {
					runtime.holder.remove(runtime.modelRoot);
					runtime.modelRoot = null;
				}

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

				// Scale uniformly on top of prepared GLB normalization so characters read clearly.
				cloned.scale.multiplyScalar(CHAR_SCALE);
				cloned.position.set(0, 0, CHAR_Z_OFFSET);
				cloned.updateMatrixWorld(true);
				const bounds = new this.THREE.Box3().setFromObject(cloned);
				runtime.crownBaseY = Math.min(1.72, Math.max(1.12, bounds.max.y + 0.07));
				runtime.crown.position.set(0, runtime.crownBaseY, CHAR_Z_OFFSET);
				runtime.holder.add(cloned);
				runtime.modelRoot = cloned;
				this.buildHeroRig(runtime, cloned, characterId);

				if (tpl.animations.length > 0) {
					const mixer = new this.THREE.AnimationMixer(cloned);
					const quirkySequence = QUIRKY_CLIP_SEQUENCES[characterId];
					const controller = quirkySequence
						? ClipSequenceController.create({
								THREE: this.THREE,
								mixer,
								animations: tpl.animations,
								sequence: quirkySequence
							})
						: null;
					const isQuirky = controller !== null;
					runtime.sequenceController = controller;

					const idleClip = isQuirky
						? (findClipByName(tpl.animations, 'Idle_B') ??
							findPreferredClip(tpl.animations, 'idle', characterId))
						: findPreferredClip(tpl.animations, 'idle', characterId);
					const attackClip = isQuirky
						? (findClipByName(tpl.animations, 'Attack') ??
							findPreferredClip(tpl.animations, 'attack', characterId))
						: findPreferredClip(tpl.animations, 'attack', characterId);
					if (idleClip) {
						const idleAction = mixer.clipAction(idleClip);
						idleAction.play();
						if (isQuirky) idleAction.timeScale = 0.5;
						idleAction.paused = this.reducedMotion;
						runtime.idleAction = idleAction;
					}
					if (attackClip) {
						const attackAction = mixer.clipAction(attackClip);
						attackAction.setLoop(this.THREE.LoopOnce, 1);
						attackAction.clampWhenFinished = false;
						runtime.attackAction = attackAction;
						if (!idleClip) {
							// Pose clip-only heroes (e.g. Samurai) at frame 0 when unselected instead of T-pose.
							attackAction.reset().play();
							attackAction.paused = true;
							mixer.update(0);
						}
					}
					runtime.mixer = mixer;
					this.syncSelectedClipState(runtime);
					if (characterId === 'mini_knight') {
						this.refreshKnightPausedPose(runtime);
					}
				}
			})
			.catch(() => {
				// Leave slot gracefully empty if an unlockable/GLB model fails to fetch.
			});
	}

	private reapplyDeskStates() {
		for (const unit of this.deskUnits.values()) {
			unit.ringMat.opacity = 0;
			unit.surfaceMat.color.setHex(0x333f4a);
		}
		for (const runtime of this.chars.values()) {
			const desk = this.deskUnits.get(`${runtime.gridX},${runtime.gridY}`);
			if (!desk) continue;
			const isAbsent = runtime.attendance === 'absent';
			desk.surfaceMat.color.setHex(isAbsent ? 0x333f4a : 0x41505e);
			if (runtime.selected) {
				desk.ringMat.color.setHex(0x10b981);
				desk.ringMat.emissive.setHex(0x10b981);
				desk.ringMat.emissiveIntensity = 0.55;
				desk.ringMat.opacity = 0.95;
			} else if (runtime.teamColor) {
				const teamHex = new this.THREE.Color(runtime.teamColor);
				desk.ringMat.color.copy(teamHex);
				desk.ringMat.emissive.copy(teamHex);
				desk.ringMat.emissiveIntensity = 0.25;
				desk.ringMat.opacity = 0.82;
			} else if (runtime.attendance === 'late') {
				desk.ringMat.color.setHex(0xf59e0b);
				desk.ringMat.emissive.setHex(0xf59e0b);
				desk.ringMat.emissiveIntensity = 0.45;
				desk.ringMat.opacity = 0.8;
			} else if (runtime.attendance === 'excused_late') {
				desk.ringMat.color.setHex(0x0ea5e9);
				desk.ringMat.emissive.setHex(0x0ea5e9);
				desk.ringMat.emissiveIntensity = 0.45;
				desk.ringMat.opacity = 0.8;
			}
		}
	}

	public syncState(seats: readonly SceneSeatState[]) {
		if (this.disposed) return;
		const seenIds = new Set<string>();

		for (const seat of seats) {
			seenIds.add(seat.studentId);
			const { wx, wz } = this.gridToWorld(seat.x, seat.y);
			let runtime = this.chars.get(seat.studentId);

			if (!runtime) {
				const holder = new this.THREE.Group();
				holder.position.set(wx, DESK_SURFACE_Y, wz);
				const crown = this.createCrown();
				crown.position.set(0, 1.52, CHAR_Z_OFFSET);
				holder.add(crown);
				this.characterGroup.add(holder);
				const badge = this.createBadgeRuntime(seat.balance, seat.topRank);

				let hash = 0;
				for (let i = 0; i < seat.studentId.length; i++) {
					hash = (hash * 31 + seat.studentId.charCodeAt(i)) % 1000;
				}

				runtime = {
					studentId: seat.studentId,
					characterId: '',
					holder,
					modelRoot: null,
					crown,
					mixer: null,
					sequenceController: null,
					idleAction: null,
					attackAction: null,
					attackTimer: 0,
					clipHoldRemaining: 0,
					selectedAnimActive: false,
					heroRig: null,
					gridX: seat.x,
					gridY: seat.y,
					posX: wx,
					posZ: wz,
					hopFromX: wx,
					hopFromZ: wz,
					hopToX: wx,
					hopToZ: wz,
					hopProgress: 1,
					phase: (hash / 1000) * Math.PI * 2,
					baseYaw: this.computeBaseYaw(seat.x),
					crownBaseY: 1.52,
					attendance: seat.attendance,
					balance: seat.balance,
					...badge,
					badgePopAge: 0,
					badgePopDuration: 0,
					badgePopKind: null,
					selected: seat.selected,
					topRank: seat.topRank,
					teamColor: seat.teamColor,
					effectKind: null,
					effectAge: 0,
					effectDuration: 0,
					loadingToken: 0
				};
				this.chars.set(seat.studentId, runtime);
				this.attachCharacterModel(runtime, seat.characterId);
			} else {
				if (runtime.characterId !== seat.characterId) {
					this.attachCharacterModel(runtime, seat.characterId);
				}
				if (runtime.gridX !== seat.x || runtime.gridY !== seat.y) {
					runtime.gridX = seat.x;
					runtime.gridY = seat.y;
					runtime.baseYaw = this.computeBaseYaw(seat.x);
					if (this.reducedMotion) {
						runtime.posX = wx;
						runtime.posZ = wz;
						runtime.hopProgress = 1;
					} else {
						runtime.hopFromX = runtime.posX;
						runtime.hopFromZ = runtime.posZ;
						runtime.hopToX = wx;
						runtime.hopToZ = wz;
						runtime.hopProgress = 0;
					}
				}
				const badgeChanged = runtime.balance !== seat.balance || runtime.topRank !== seat.topRank;
				runtime.attendance = seat.attendance;
				runtime.balance = seat.balance;
				runtime.selected = seat.selected;
				runtime.topRank = seat.topRank;
				runtime.teamColor = seat.teamColor;
				if (badgeChanged) {
					this.updateBadgeAppearance(runtime);
				}
			}

			const isAbsent = seat.attendance === 'absent';
			runtime.holder.visible = !isAbsent;
			runtime.crown.visible = seat.topRank && !isAbsent;
			const showBadge = !isAbsent && seat.balance !== 0;
			runtime.badgeGroup.visible = showBadge;
			runtime.badgeGlowMesh.visible = showBadge;
			this.syncSelectedClipState(runtime);
		}

		// Remove students no longer seated on the grid
		for (const [id, runtime] of this.chars.entries()) {
			if (!seenIds.has(id)) {
				this.disposeHeroRig(runtime);
				runtime.sequenceController?.dispose();
				runtime.sequenceController = null;
				if (runtime.mixer) {
					runtime.mixer.stopAllAction();
					runtime.mixer.uncacheRoot(runtime.mixer.getRoot());
				}
				this.characterGroup.remove(runtime.holder);
				this.badgeGroup.remove(runtime.badgeGroup, runtime.badgeGlowMesh);
				runtime.badgeFaceMat.dispose();
				runtime.badgeEchoMat.dispose();
				runtime.badgeGlowMat.dispose();
				const storm = this.stormClouds.get(id);
				if (storm) {
					this.particleGroup.remove(storm.group);
					this.stormClouds.delete(id);
				}
				for (let i = this.scheduledStormBeats.length - 1; i >= 0; i--) {
					if (this.scheduledStormBeats[i].studentId === id) {
						this.scheduledStormBeats.splice(i, 1);
					}
				}
				this.chars.delete(id);
			}
		}

		this.reapplyDeskStates();
	}

	public triggerEffect(
		studentId: string,
		kind: ClassroomEffectKind,
		options?: { big?: boolean; batchSize?: number }
	) {
		if (this.disposed) return;
		const runtime = this.chars.get(studentId);
		if (!runtime || this.reducedMotion) return;

		runtime.effectKind = kind;
		runtime.effectAge = 0;
		runtime.effectDuration =
			kind === 'redeem'
				? 0.95
				: kind === 'positive'
					? options?.big
						? 0.88
						: 0.78
					: kind === 'negative'
						? 0.82
						: 0.55;

		if ((kind === 'positive' || kind === 'redeem') && runtime.attackAction) {
			runtime.selectedAnimActive = false;
			runtime.sequenceController?.stop(0.08);
			runtime.idleAction?.fadeOut(0.08);
			runtime.attackAction.setLoop(this.THREE.LoopOnce, 1);
			runtime.attackAction.timeScale = 1.35;
			runtime.attackAction.reset().fadeIn(0.08).play();
			runtime.attackAction.paused = false;
			runtime.attackTimer = (runtime.attackAction.getClip().duration || 0.7) / 1.35;
		}

		if (kind === 'positive') {
			runtime.badgePopKind = 'positive';
			runtime.badgePopAge = 0;
			runtime.badgePopDuration = 0.42;
			const waves = buildPositiveParticleWaves({
				big: Boolean(options?.big),
				batchSize: options?.batchSize,
				lowPower: this.lowPowerMode
			});
			for (const wave of waves) {
				if (wave.delaySec <= 0) {
					this.spawnWave(studentId, wave);
				} else {
					this.scheduledBursts.push({
						studentId,
						remainingSec: wave.delaySec,
						wave
					});
				}
			}
		} else if (kind === 'negative') {
			// Cancel any queued beats for this student and reuse existing storm cloud instead of stacking.
			for (let i = this.scheduledStormBeats.length - 1; i >= 0; i--) {
				if (this.scheduledStormBeats[i].studentId === studentId) {
					this.scheduledStormBeats.splice(i, 1);
				}
			}
			let cloud = this.stormClouds.get(studentId);
			if (!cloud) {
				const { group, lightningGroup } = this.createStormCloudGroup();
				const cloudY = Math.min(1.82, Math.max(1.62, runtime.crownBaseY + 0.34));
				group.position.set(runtime.posX, cloudY, runtime.posZ + CHAR_Z_OFFSET);
				group.scale.setScalar(0.15);
				this.particleGroup.add(group);
				cloud = {
					studentId,
					group,
					lightningGroup,
					age: 0,
					duration: 1.18,
					targetScale: 0.84,
					currentScale: 0.15,
					lightningRemaining: 0
				};
				this.stormClouds.set(studentId, cloud);
			} else {
				cloud.age = 0;
				cloud.duration = 1.18;
				cloud.targetScale = 0.84;
				cloud.lightningRemaining = 0;
				cloud.lightningGroup.visible = false;
			}
			const beats = buildNegativeStormWaves({
				big: Boolean(options?.big),
				batchSize: options?.batchSize,
				lowPower: this.lowPowerMode
			});
			for (const beat of beats) {
				if (beat.delaySec <= 0) {
					this.applyStormBeat(studentId, beat);
				} else {
					this.scheduledStormBeats.push({
						studentId,
						remainingSec: beat.delaySec,
						beat
					});
				}
			}
		} else if (kind === 'redeem') {
			runtime.badgePopKind = 'redeem';
			runtime.badgePopAge = 0;
			runtime.badgePopDuration = 0.55;
			this.spawnWave(studentId, {
				delaySec: 0,
				originY: 1.45,
				count: this.lowPowerMode ? 10 : 18,
				colors: CHEERFUL_PARTICLE_PALETTE,
				shapes: ['ribbon', 'star', 'orb'],
				speed: 4.5,
				gravity: 3.9,
				spreadRadius: 0.32,
				ringColors: [0xfacc15],
				badgePulse: false
			});
		}
	}

	private spawnWave(studentId: string, wave: ParticleWaveSpec) {
		const runtime = this.chars.get(studentId);
		if (!runtime || this.disposed) return;
		const ox = runtime.posX;
		const oz = runtime.posZ + CHAR_Z_OFFSET;
		this.spawnShapedParticles(
			ox,
			wave.originY,
			oz,
			wave.count,
			wave.colors,
			wave.shapes,
			wave.speed,
			wave.gravity,
			wave.spreadRadius
		);
		for (const ringColor of wave.ringColors) {
			this.spawnRing(ox, Math.max(DESK_SURFACE_Y + 0.16, wave.originY - 0.15), oz, ringColor);
		}
		if (wave.badgePulse && runtime.balance !== 0) {
			runtime.badgePopKind = 'positive';
			runtime.badgePopAge = 0;
			runtime.badgePopDuration = 0.56;
		}
	}

	private applyStormBeat(studentId: string, beat: NegativeStormBeatSpec) {
		const runtime = this.chars.get(studentId);
		const cloud = this.stormClouds.get(studentId);
		if (!runtime || !cloud || this.disposed) return;

		cloud.targetScale = beat.cloudScale;
		if (beat.lightningFlash) {
			cloud.lightningRemaining = 0.13;
			cloud.lightningGroup.visible = true;
		}
		const ox = runtime.posX;
		const oz = runtime.posZ + CHAR_Z_OFFSET;
		const cloudY = Math.min(1.82, Math.max(1.62, runtime.crownBaseY + 0.34));
		if (beat.mistCount > 0) {
			this.spawnShapedParticles(
				ox,
				cloudY,
				oz,
				beat.mistCount,
				[0x64748b, 0x94a3b8],
				['orb'],
				1.8,
				1.5,
				0.26
			);
		}
		if (beat.rainCount > 0) {
			this.spawnRaindrops(ox, cloudY - 0.16, oz, beat.rainCount);
		}
		if (beat.badgeDip && runtime.balance !== 0) {
			runtime.badgePopKind = 'negative';
			runtime.badgePopAge = 0;
			runtime.badgePopDuration = 0.36;
		}
	}

	private spawnRaindrops(ox: number, oy: number, oz: number, count: number) {
		for (let i = 0; i < count; i++) {
			if (this.particles.length >= MAX_ACTIVE_PARTICLES) {
				const oldest = this.particles.shift();
				if (oldest) this.particleGroup.remove(oldest.mesh);
			}
			const color = RAIN_DROP_COLORS[i % RAIN_DROP_COLORS.length];
			const mesh = new this.THREE.Mesh(this.raindropGeo, this.getParticleMat(color));
			const spreadX = (Math.random() - 0.5) * 0.68;
			const spreadZ = (Math.random() - 0.5) * 0.32;
			mesh.position.set(ox + spreadX, oy + (Math.random() - 0.5) * 0.08, oz + spreadZ);
			this.particleGroup.add(mesh);
			this.particles.push({
				mesh,
				shape: 'rain',
				vx: (Math.random() - 0.5) * 0.18,
				vy: -(1.7 + Math.random() * 0.8),
				vz: (Math.random() - 0.5) * 0.12,
				rotSpeedX: 0,
				rotSpeedY: 0,
				rotSpeedZ: 0,
				life: 0,
				maxLife: 0.62 + Math.random() * 0.2,
				gravity: 4.2
			});
		}
	}

	private spawnRing(ox: number, oy: number, oz: number, color: number) {
		const mat = new this.THREE.MeshBasicMaterial({
			color,
			transparent: true,
			opacity: 0.85,
			side: this.THREE.DoubleSide,
			depthWrite: false
		});
		const mesh = new this.THREE.Mesh(this.ringEffectGeo, mat);
		mesh.position.set(ox, oy, oz);
		mesh.rotation.x = -Math.PI / 2.8;
		mesh.scale.setScalar(0.55);
		this.particleGroup.add(mesh);
		this.ringEffects.push({ mesh, mat, life: 0, maxLife: 0.45 });
	}

	private particleGeoFor(shape: ParticleShape): ThreeTypes.BufferGeometry {
		if (shape === 'star') return this.starParticleGeo;
		if (shape === 'ribbon') return this.ribbonParticleGeo;
		return this.orbParticleGeo;
	}

	private getParticleMat(color: number): ThreeTypes.MeshStandardMaterial {
		let mat = this.particleMatCache.get(color);
		if (!mat) {
			mat = new this.THREE.MeshStandardMaterial({
				color,
				emissive: color,
				emissiveIntensity: 0.5,
				roughness: 0.35
			});
			this.particleMatCache.set(color, mat);
		}
		return mat;
	}

	private spawnShapedParticles(
		ox: number,
		oy: number,
		oz: number,
		count: number,
		colors: readonly number[],
		shapes: readonly ParticleShape[],
		speed: number,
		gravity: number,
		spreadRadius: number
	) {
		for (let i = 0; i < count; i++) {
			if (this.particles.length >= MAX_ACTIVE_PARTICLES) {
				const oldest = this.particles.shift();
				if (oldest) this.particleGroup.remove(oldest.mesh);
			}
			const color = colors[i % colors.length];
			const shape = shapes[i % shapes.length];
			const mesh = new this.THREE.Mesh(this.particleGeoFor(shape), this.getParticleMat(color));
			const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.42;
			mesh.position.set(
				ox + Math.cos(angle) * spreadRadius * (0.4 + Math.random() * 0.6),
				oy + (Math.random() - 0.5) * 0.14,
				oz + Math.sin(angle) * spreadRadius * (0.4 + Math.random() * 0.6)
			);
			const horiz = speed * (0.36 + Math.random() * 0.42);
			const vy =
				speed * (shape === 'ribbon' ? 0.62 + Math.random() * 0.45 : 0.72 + Math.random() * 0.55);
			this.particleGroup.add(mesh);
			this.particles.push({
				mesh,
				shape,
				vx: Math.cos(angle) * horiz,
				vy,
				vz: Math.sin(angle) * horiz,
				rotSpeedX: shape === 'ribbon' ? 7 + Math.random() * 6 : 4 + Math.random() * 3,
				rotSpeedY: shape === 'ribbon' ? 5 + Math.random() * 5 : 4 + Math.random() * 3,
				rotSpeedZ: shape === 'ribbon' ? 8 + Math.random() * 6 : 2 + Math.random() * 3,
				life: 0,
				maxLife: shape === 'ribbon' ? 0.72 + Math.random() * 0.34 : 0.56 + Math.random() * 0.32,
				gravity: shape === 'ribbon' ? gravity * 0.72 : gravity
			});
		}
	}

	private spawnParticles(
		ox: number,
		oy: number,
		oz: number,
		count: number,
		colors: readonly number[],
		speed: number,
		gravity: number
	) {
		for (let i = 0; i < count; i++) {
			if (this.particles.length >= MAX_ACTIVE_PARTICLES) {
				const oldest = this.particles.shift();
				if (oldest) this.particleGroup.remove(oldest.mesh);
			}
			const color = colors[i % colors.length];
			const mesh = new this.THREE.Mesh(this.particleGeo, this.getParticleMat(color));
			mesh.position.set(ox, oy, oz);
			const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
			const horiz = speed * (0.35 + Math.random() * 0.45);
			const vy = speed * (0.7 + Math.random() * 0.55);
			this.particleGroup.add(mesh);
			this.particles.push({
				mesh,
				shape: 'orb',
				vx: Math.cos(angle) * horiz,
				vy,
				vz: Math.sin(angle) * horiz,
				rotSpeedX: 5,
				rotSpeedY: 4,
				rotSpeedZ: 2,
				life: 0,
				maxLife: 0.55 + Math.random() * 0.35,
				gravity
			});
		}
	}

	private enterLowPowerMode() {
		if (this.lowPowerMode) return;
		this.lowPowerMode = true;
		this.renderer.shadowMap.enabled = false;
		this.sunLight.castShadow = false;
		this.renderer.setPixelRatio(1);
		if (this.lastWidth > 0 && this.lastHeight > 0) {
			this.renderer.setSize(this.lastWidth, this.lastHeight, false);
		}
	}

	public setPaused(paused: boolean) {
		if (this.paused === paused) return;
		this.paused = paused;
		if (!paused) {
			this.lastFrameTime = performance.now();
		}
	}

	private startLoop() {
		const tick = (now: number) => {
			if (this.disposed) return;
			this.rafId = requestAnimationFrame(tick);
			if (this.contextLost || this.pageHidden || this.paused) return;

			let hasActiveMotion =
				this.particles.length > 0 ||
				this.scheduledBursts.length > 0 ||
				this.scheduledStormBeats.length > 0 ||
				this.stormClouds.size > 0 ||
				this.ringEffects.length > 0;
			if (!hasActiveMotion) {
				for (const ch of this.chars.values()) {
					if (
						ch.effectKind !== null ||
						ch.badgePopKind !== null ||
						ch.hopProgress < 1 ||
						ch.attackTimer > 0 ||
						ch.sequenceController?.isActive === true ||
						(!this.reducedMotion && ch.selected && SPECIAL_HERO_IDS.has(ch.characterId))
					) {
						hasActiveMotion = true;
						break;
					}
				}
			}

			const minInterval = this.lowPowerMode ? 90 : hasActiveMotion ? 0 : 33;
			if (minInterval > 0 && now - this.lastRenderTime < minInterval) {
				return;
			}

			const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
			this.lastFrameTime = now;
			this.lastRenderTime = now;
			this.elapsed += dt;

			this.updateCharacters(dt);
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

	private updateCharacters(dt: number) {
		for (const ch of this.chars.values()) {
			if (!ch.holder.visible) continue;

			// Advance skeletal mixer if present (e.g., Mini Knight)
			if (ch.mixer) {
				ch.sequenceController?.update(dt);
				if (!this.reducedMotion) {
					ch.mixer.update(dt);
					this.applyKnightLookUp(ch);
					if (
						ch.selectedAnimActive &&
						!ch.sequenceController &&
						ch.attackAction &&
						ch.attackTimer <= 0
					) {
						const holdSec = getSelectedClipEndHoldSec(ch.characterId);
						const clipDur = ch.attackAction.getClip().duration;
						if (holdSec > 0 && clipDur > 0 && ch.attackAction.time >= clipDur - 0.005) {
							ch.clipHoldRemaining += dt;
							if (ch.clipHoldRemaining >= holdSec) {
								ch.clipHoldRemaining = 0;
								ch.attackAction.reset().play();
							}
						}
					}
				}
				if (ch.attackTimer > 0) {
					ch.attackTimer -= dt;
					if (ch.attackTimer <= 0 && ch.attackAction) {
						if (ch.selected && !this.reducedMotion && ch.holder.visible) {
							this.syncSelectedClipState(ch);
						} else if (ch.idleAction) {
							ch.attackAction.fadeOut(0.18);
							ch.attackAction.setLoop(this.THREE.LoopOnce, 1);
							ch.attackAction.timeScale = 1;
							ch.idleAction.reset().fadeIn(0.18).play();
							ch.idleAction.paused = this.reducedMotion;
						} else {
							ch.attackAction.stop();
							ch.attackAction.reset();
							ch.attackAction.paused = true;
							ch.mixer.update(0);
						}
					}
				}
			}

			// Seat hop arc (Regular <-> Group mode transition)
			let seatHopY = 0;
			if (ch.hopProgress < 1) {
				ch.hopProgress = Math.min(1, ch.hopProgress + dt / SEAT_HOP_DURATION);
				const t = 1 - Math.pow(1 - ch.hopProgress, 3);
				ch.posX = ch.hopFromX + (ch.hopToX - ch.hopFromX) * t;
				ch.posZ = ch.hopFromZ + (ch.hopToZ - ch.hopFromZ) * t;
				seatHopY = Math.sin(ch.hopProgress * Math.PI) * 0.95;
			}

			let offsetY = seatHopY;
			let rotX = 0;
			let rotY = ch.baseYaw;
			let rotZ = 0;
			let scaleX = 1;
			let scaleY = 1;
			let scaleZ = 1;
			const sequenceController = ch.sequenceController;
			const sequenceFadingOut = sequenceController !== null && sequenceController.view.gain > 0;
			const isHeroSelected =
				!this.reducedMotion &&
				SPECIAL_HERO_IDS.has(ch.characterId) &&
				(ch.selected || sequenceFadingOut);

			if (!this.reducedMotion) {
				// Gentle staggered Crossy-Road idle breathe & subtle 3/4 glance
				const breathe = Math.sin(this.elapsed * 2.1 + ch.phase);
				scaleY = 1 + breathe * 0.032;
				scaleX = 1 - breathe * 0.018;
				scaleZ = 1 - breathe * 0.018;
				rotY += Math.sin(this.elapsed * 0.55 + ch.phase * 1.7) * 0.06;

				if (isHeroSelected) {
					const t = this.elapsed + ch.phase;
					const clipMotion: QuirkyClipMotion | undefined = sequenceController
						? { view: sequenceController.view, sequence: sequenceController.sequence }
						: undefined;
					const delta = applySelectedHeroMotion(
						ch.characterId,
						ch.heroRig,
						t,
						ch.selectedAnimActive,
						clipMotion
					);
					offsetY += delta.offsetY;
					rotX += delta.rotX;
					rotY += delta.rotY;
					rotZ += delta.rotZ;
					scaleX += delta.scaleX;
					scaleY += delta.scaleY;
					scaleZ += delta.scaleZ;
				} else if (ch.selected) {
					offsetY += Math.abs(Math.sin(this.elapsed * 4.2 + ch.phase)) * 0.14;
				}
			}

			if (!isHeroSelected && ch.heroRig) {
				resetHeroRigRest(ch.heroRig);
			}

			// One-shot reactions
			if (ch.effectKind) {
				ch.effectAge += dt;
				const p = Math.min(1, ch.effectAge / Math.max(0.01, ch.effectDuration));
				if (ch.effectKind === 'positive') {
					const arc = Math.sin(p * Math.PI);
					offsetY += arc * 0.78;
					rotY += p * Math.PI * 2;
					const squash = Math.sin(p * Math.PI * 2) * 0.12;
					scaleY += squash;
					scaleX -= squash * 0.5;
					scaleZ -= squash * 0.5;
				} else if (ch.effectKind === 'negative') {
					const shake = Math.sin(p * Math.PI * 6) * (1 - p);
					rotZ = shake * 0.22;
					const squish = Math.sin(p * Math.PI) * 0.2;
					scaleY -= squish;
					scaleX += squish * 0.65;
					scaleZ += squish * 0.65;
				} else if (ch.effectKind === 'redeem') {
					const bounce = Math.abs(Math.sin(p * Math.PI * 2));
					offsetY += bounce * 0.92;
					rotY += p * Math.PI * 4;
				} else if (ch.effectKind === 'reverse') {
					offsetY += Math.sin(p * Math.PI) * 0.28;
				}

				if (p >= 1) {
					ch.effectKind = null;
				}
			}

			ch.holder.position.set(ch.posX, DESK_SURFACE_Y + offsetY, ch.posZ);
			ch.holder.rotation.set(rotX, rotY, rotZ);
			ch.holder.scale.set(scaleX, scaleY, scaleZ);

			if (ch.crown.visible) {
				ch.crown.position.y =
					ch.crownBaseY + (this.reducedMotion ? 0 : Math.sin(this.elapsed * 3.0 + ch.phase) * 0.05);
				ch.crown.rotation.y = this.reducedMotion ? 0 : this.elapsed * 1.1;
			}

			// Standing floating 3D point badge beside the student
			if (ch.badgeGroup.visible) {
				const layout = computeFloatingBadgeLayout(this.cellW, DESK_GAP_X, ch.balance, ch.topRank);
				const badgeX = ch.posX + layout.offsetX;
				const badgeZ = ch.posZ + layout.offsetZ;
				const bob = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.4 + ch.phase + 1.1) * 0.055;
				let popY = 0;
				let popRotY = 0;
				let popRotZ = 0;
				let popScale = 1;
				if (ch.badgePopKind) {
					ch.badgePopAge += dt;
					const p = Math.min(1, ch.badgePopAge / Math.max(0.01, ch.badgePopDuration));
					const arc = Math.sin(p * Math.PI);
					if (ch.badgePopKind === 'positive') {
						popY = arc * 0.32;
						popRotY = p * Math.PI * 2;
						popScale = 1 + arc * 0.38;
					} else if (ch.badgePopKind === 'redeem') {
						popY = arc * 0.26;
						popScale = 1 + arc * 0.28;
					} else {
						popY = -arc * 0.12;
						popRotZ = Math.sin(p * Math.PI * 3) * (1 - p) * 0.16;
					}
					if (p >= 1) {
						ch.badgePopKind = null;
					}
				}
				ch.badgeGroup.position.set(badgeX, layout.baseY + bob + popY + seatHopY * 0.45, badgeZ);
				ch.badgeGroup.rotation.set(
					-0.3,
					-0.1 + popRotY,
					(this.reducedMotion ? 0 : Math.sin(this.elapsed * 1.7 + ch.phase) * 0.035) + popRotZ
				);
				ch.badgeGroup.scale.setScalar(popScale);

				ch.badgeGlowMesh.position.set(badgeX, DESK_SURFACE_Y + 0.014, badgeZ);
				ch.badgeGlowMesh.scale.setScalar(Math.max(0.7, 1.04 - bob * 1.8));
			}
		}
	}

	private updateParticles(dt: number) {
		for (let i = this.scheduledBursts.length - 1; i >= 0; i--) {
			const burst = this.scheduledBursts[i];
			burst.remainingSec -= dt;
			if (burst.remainingSec <= 0) {
				this.scheduledBursts.splice(i, 1);
				this.spawnWave(burst.studentId, burst.wave);
			}
		}

		for (let i = this.scheduledStormBeats.length - 1; i >= 0; i--) {
			const item = this.scheduledStormBeats[i];
			item.remainingSec -= dt;
			if (item.remainingSec <= 0) {
				this.scheduledStormBeats.splice(i, 1);
				this.applyStormBeat(item.studentId, item.beat);
			}
		}

		for (const [id, cloud] of this.stormClouds.entries()) {
			cloud.age += dt;
			const runtime = this.chars.get(id);
			if (cloud.age >= cloud.duration || !runtime) {
				this.particleGroup.remove(cloud.group);
				this.stormClouds.delete(id);
				continue;
			}
			const baseY = Math.min(1.82, Math.max(1.62, runtime.crownBaseY + 0.34));
			const hoverBob = this.reducedMotion ? 0 : Math.sin(this.elapsed * 5.2 + runtime.phase) * 0.04;
			cloud.group.position.set(runtime.posX, baseY + hoverBob, runtime.posZ + CHAR_Z_OFFSET);

			const fadeStart = cloud.duration - 0.3;
			if (cloud.age < fadeStart) {
				const lerpT = Math.min(1, dt * 11);
				cloud.currentScale += (cloud.targetScale - cloud.currentScale) * lerpT;
				cloud.group.scale.setScalar(Math.max(0.05, cloud.currentScale));
			} else {
				const outProgress = Math.min(1, (cloud.age - fadeStart) / 0.3);
				cloud.group.scale.setScalar(Math.max(0.05, cloud.currentScale * (1 - outProgress)));
			}

			if (cloud.lightningRemaining > 0) {
				cloud.lightningRemaining -= dt;
				cloud.lightningGroup.visible = cloud.lightningRemaining > 0;
			}
		}

		for (let i = this.ringEffects.length - 1; i >= 0; i--) {
			const ring = this.ringEffects[i];
			ring.life += dt;
			if (ring.life >= ring.maxLife) {
				this.particleGroup.remove(ring.mesh);
				ring.mat.dispose();
				this.ringEffects.splice(i, 1);
				continue;
			}
			const p = ring.life / ring.maxLife;
			const ease = 1 - Math.pow(1 - p, 2);
			ring.mesh.scale.setScalar(0.55 + ease * 1.5);
			ring.mat.opacity = 0.85 * (1 - p);
		}

		for (let i = this.particles.length - 1; i >= 0; i--) {
			const p = this.particles[i];
			p.life += dt;
			if (p.life >= p.maxLife) {
				this.particleGroup.remove(p.mesh);
				this.particles.splice(i, 1);
				continue;
			}
			if (p.shape === 'rain') {
				p.vy -= p.gravity * dt;
				p.mesh.position.x += p.vx * dt;
				p.mesh.position.y += p.vy * dt;
				p.mesh.position.z += p.vz * dt;
				if (p.mesh.position.y <= DESK_SURFACE_Y + 0.04) {
					this.particleGroup.remove(p.mesh);
					this.particles.splice(i, 1);
					continue;
				}
				const progress = p.life / p.maxLife;
				p.mesh.scale.set(1, Math.max(0.4, 1 - progress * 0.35), 1);
				continue;
			}
			if (p.shape === 'ribbon') {
				const drag = Math.max(0, 1 - 1.8 * dt);
				p.vx *= drag;
				p.vz *= drag;
			}
			p.vy -= p.gravity * dt;
			p.mesh.position.x += p.vx * dt;
			p.mesh.position.y += p.vy * dt;
			p.mesh.position.z += p.vz * dt;
			p.mesh.rotation.x += dt * p.rotSpeedX;
			p.mesh.rotation.y += dt * p.rotSpeedY;
			p.mesh.rotation.z += dt * p.rotSpeedZ;
			const progress = p.life / p.maxLife;
			const twinkle =
				p.shape === 'star' || p.shape === 'orb' ? 1 + Math.sin(progress * Math.PI * 3) * 0.16 : 1;
			const scale = Math.max(0.05, (1 - progress * 0.92) * twinkle);
			p.mesh.scale.setScalar(scale);
		}
	}

	private renderOnce() {
		if (!this.disposed && !this.contextLost) {
			this.renderer.render(this.scene, this.camera);
		}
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
		this.motionQuery?.removeEventListener('change', this.handleMotionChange);
		this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
		this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', this.handleVisibilityChange);
		}

		for (const runtime of this.chars.values()) {
			this.disposeHeroRig(runtime);
			runtime.sequenceController?.dispose();
			runtime.sequenceController = null;
			if (runtime.mixer) {
				runtime.mixer.stopAllAction();
			}
			runtime.badgeFaceMat.dispose();
			runtime.badgeEchoMat.dispose();
			runtime.badgeGlowMat.dispose();
		}
		this.chars.clear();
		this.scheduledBursts.length = 0;
		this.scheduledStormBeats.length = 0;
		for (const cloud of this.stormClouds.values()) {
			this.particleGroup.remove(cloud.group);
		}
		this.stormClouds.clear();
		for (const ring of this.ringEffects) {
			this.particleGroup.remove(ring.mesh);
			ring.mat.dispose();
		}
		this.ringEffects.length = 0;

		this.scene.traverse((obj) => {
			if (obj instanceof this.THREE.Mesh) {
				obj.geometry?.dispose();
			}
		});
		for (const mat of this.sharedMaterials.values()) mat.dispose();
		for (const mat of this.particleMatCache.values()) mat.dispose();
		for (const tex of this.badgeTextureCache.values()) tex.dispose();
		this.badgeTextureCache.clear();
		this.badgeGlowTexture?.dispose();
		this.badgeFaceGeo.dispose();
		this.badgeGlowGeo.dispose();
		this.cloudPuffGeo.dispose();
		this.cloudDarkMat.dispose();
		this.cloudLightMat.dispose();
		this.lightningGeo.dispose();
		this.lightningMat.dispose();
		this.raindropGeo.dispose();
		this.particleGeo.dispose();
		this.starParticleGeo.dispose();
		this.ribbonParticleGeo.dispose();
		this.orbParticleGeo.dispose();
		this.ringEffectGeo.dispose();
		this.floorTexture?.dispose();
		this.renderer.dispose();
	}
}
