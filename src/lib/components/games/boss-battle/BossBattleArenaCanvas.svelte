<script lang="ts">
	import type {
		BossBattleBossAttackKind,
		BossBattleHeroId,
		BossBattlePhase,
		BossBattleStageId,
		TeamState
	} from '$convex/shared/games/types';
	import {
		BOSS_BATTLE_HERO_META,
		getBossBattleStage,
		resolveBossBattleHeroId
	} from '$convex/shared/games/boss_battle';
	import {
		BOSS_BATTLE_ASSETS,
		BOSS_BATTLE_BOSS_ASSETS,
		BOSS_BATTLE_HERO_ASSETS,
		listBossBattleAssetPaths,
		type BossBattleSpriteSheetSpec
	} from '$lib/games/boss-battle-assets';
	import { playBossBattleSfx } from '$lib/games/audio';

	let {
		phase,
		teams = [],
		activeTeamIndex = 0,
		bossStageIndex = 0,
		bossStageCount = 3,
		bossEnraged = false,
		wardActive = false,
		wardTeamIds = [],
		bossDefeated = false,
		onSequenceComplete
	}: {
		phase: BossBattlePhase;
		teams?: TeamState[];
		activeTeamIndex?: number;
		bossStageIndex?: number;
		bossStageCount?: number;
		bossEnraged?: boolean;
		wardActive?: boolean;
		wardTeamIds?: readonly string[];
		bossDefeated?: boolean;
		onSequenceComplete?: () => void;
	} = $props();

	type AttackStyle =
		| 'idle'
		| 'strike'
		| 'crit-hit'
		| 'crit-glance'
		| 'shield'
		| 'boss-crush-charge'
		| 'boss-meteor-rain'
		| 'boss-energy-beam'
		| 'boss-ward-block';

	const currentStage = $derived(getBossBattleStage(bossStageIndex));
	const spotlightTeamIndex = $derived(
		phase.kind === 'action_resolve'
			? phase.actingTeamIndex
			: phase.kind === 'boss_turn'
				? phase.targetTeamIndex
				: activeTeamIndex
	);
	const spotlightTeam = $derived(teams[spotlightTeamIndex]);
	const spotlightHeroId = $derived<BossBattleHeroId>(
		resolveBossBattleHeroId(spotlightTeam?.mascotId, spotlightTeamIndex)
	);
	const activeBossAttackKind = $derived<BossBattleBossAttackKind>(
		phase.kind === 'boss_turn' ? (phase.bossAttackKind ?? 'crush_charge') : 'crush_charge'
	);

	const attackStyle = $derived.by<AttackStyle>(() => {
		if (phase.kind === 'action_resolve') {
			if (phase.moveId === 'strike') return 'strike';
			if (phase.moveId === 'crit') return phase.isCrit ? 'crit-hit' : 'crit-glance';
			return 'shield';
		}
		if (phase.kind === 'boss_turn') {
			if (phase.blockedByWard) return 'boss-ward-block';
			if (activeBossAttackKind === 'meteor_rain') return 'boss-meteor-rain';
			if (activeBossAttackKind === 'energy_beam') return 'boss-energy-beam';
			return 'boss-crush-charge';
		}
		return 'idle';
	});

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let stageEl = $state<HTMLDivElement | null>(null);
	let reducedMotion = $state(false);
	let popupText = $state('');
	let popupKind = $state<'hero' | 'crit' | 'shield' | 'boss' | 'block' | 'stage'>('hero');
	let popupVisible = $state(false);
	let shakeKind = $state<'none' | 'normal' | 'heavy'>('none');

	const HERO_VANGUARD_X = 435;
	const HERO_VANGUARD_Y = 706;
	const BOSS_WORLD_X = 1050;
	const BOSS_WORLD_Y = 706;
	const HERO_SCALE = 1.5;
	const BENCH_SCALE = 1.1625;
	const BENCH_SLOTS: readonly { x: number; y: number }[] = [
		{ x: 155, y: 650 },
		{ x: 255, y: 682 },
		{ x: 145, y: 732 },
		{ x: 250, y: 760 },
		{ x: 205, y: 616 }
	];
	const MAX_PARTICLES = 96;
	const MAX_AFTERIMAGES = 12;

	function bossScaleFor(stageId: BossBattleStageId): number {
		if (stageId === 'glacius') return 1.575;
		if (stageId === 'malakor') return 1.6875;
		return 1.5;
	}

	function bossElementColors(stageId: BossBattleStageId): {
		primary: string;
		secondary: string;
		bright: string;
		rgb: string;
	} {
		if (stageId === 'glacius') {
			return {
				primary: '#06b6d4',
				secondary: '#38bdf8',
				bright: '#e0f2fe',
				rgb: '56, 189, 248'
			};
		}
		if (stageId === 'malakor') {
			return {
				primary: '#c026d3',
				secondary: '#9333ea',
				bright: '#fae8ff',
				rgb: '217, 70, 239'
			};
		}
		return {
			primary: '#f97316',
			secondary: '#dc2626',
			bright: '#fef08a',
			rgb: '249, 115, 22'
		};
	}

	type AnimState = {
		spec: BossBattleSpriteSheetSpec;
		frameIdx: number;
		elapsedMs: number;
		done: boolean;
		holdLast: boolean;
	};

	type Afterimage = {
		spec: BossBattleSpriteSheetSpec;
		frameIdx: number;
		x: number;
		y: number;
		scale: number;
		flipX: boolean;
		tint: string;
		lifeMs: number;
		maxLifeMs: number;
	};

	type PixelParticle = {
		x: number;
		y: number;
		vx: number;
		vy: number;
		size: number;
		color: string;
		lifeMs: number;
		maxLifeMs: number;
		gravity: number;
	};

	type AmbientMote = {
		x: number;
		y: number;
		vx: number;
		vy: number;
		size: number;
		phase: number;
	};

	type MeteorBolt = {
		fireAtMs: number;
		arriveAtMs: number;
		impacted: boolean;
		startX: number;
		startY: number;
	};

	function makeAnim(spec: BossBattleSpriteSheetSpec, holdLast = false): AnimState {
		return { spec, frameIdx: 0, elapsedMs: 0, done: false, holdLast };
	}

	function stepAnim(anim: AnimState, dtMs: number): number | null {
		if (anim.done) return null;
		anim.elapsedMs += dtMs;
		let changed: number | null = null;
		while (!anim.done) {
			const dur = anim.spec.durationsMs[anim.frameIdx] ?? 100;
			if (anim.elapsedMs < dur) break;
			anim.elapsedMs -= dur;
			if (anim.frameIdx + 1 >= anim.spec.frameCount) {
				if (anim.spec.loop) {
					anim.frameIdx = 0;
				} else {
					anim.frameIdx = anim.spec.frameCount - 1;
					anim.done = true;
				}
				changed = anim.frameIdx;
				if (!anim.spec.loop) break;
			} else {
				anim.frameIdx += 1;
				changed = anim.frameIdx;
			}
		}
		return changed;
	}

	function easeOutCubic(t: number): number {
		const c = Math.max(0, Math.min(1, t));
		return 1 - (1 - c) ** 3;
	}

	function easeInQuad(t: number): number {
		const c = Math.max(0, Math.min(1, t));
		return c * c;
	}

	function snap(n: number): number {
		return Math.round(n / 2) * 2;
	}

	$effect(() => {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
		const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
		reducedMotion = mq.matches;
		const onChange = (ev: MediaQueryListEvent) => {
			reducedMotion = ev.matches;
		};
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	let lastSeqPhase: BossBattlePhase | null = null;
	let lastStageId: BossBattleStageId | null = null;
	let lastHeroId: BossBattleHeroId | null = null;
	let heroAnim = makeAnim(BOSS_BATTLE_HERO_ASSETS.aegis.idle);
	let bossAnim = makeAnim(BOSS_BATTLE_BOSS_ASSETS.cinderjaw.idle);
	const benchAnims: AnimState[] = BENCH_SLOTS.map(() =>
		makeAnim(BOSS_BATTLE_HERO_ASSETS.aegis.idle)
	);
	let activeSeq: 'none' | 'action_resolve' | 'boss_turn' = 'none';
	let seqElapsedMs = 0;
	let seqCastFired = false;
	let seqHitFired = false;
	let seqCompleted = false;
	let hitstopMs = 0;
	let afterimageCooldownMs = 0;
	let afterimages: Afterimage[] = [];
	let particles: PixelParticle[] = [];
	let screenFlashMs = 0;
	let screenFlashMaxMs = 1;
	let screenFlashColor = 'rgba(255, 250, 210, 0.55)';
	let slashFxMs = 0;
	let slashFxMaxMs = 280;
	let slashFxKind: 'none' | 'strike' | 'crit-hit' | 'crit-glance' = 'none';
	let slashAccent = '#22d3ee';
	let bossFlashMs = 0;
	let heroFlashMs = 0;
	let shockwaveMs = 0;
	let shockwaveMaxMs = 420;
	let shockwaveColor: 'amber' | 'cyan' | 'gold' | 'crimson' | 'violet' = 'amber';
	let shockwaveOriginX = BOSS_WORLD_X - 40;
	let arcaneWaveActive = false;
	let arcaneWaveProgress = 0;
	let arcaneBurstMs = 0;
	let arcaneBurstMaxMs = 380;
	let groundDustMs = 0;
	let wardBloom = 0;
	let wardShattered = false;
	let heroLungeOffset = 0;
	let heroJumpY = 0;
	let heroRecoilOffset = 0;
	let heroInHurtPose = false;
	let bossChargeOffset = 0;
	let bossRecoilOffset = 0;
	let enragePulse = 0;
	let benchCheerMs = 0;
	let meteors: MeteorBolt[] = [];
	let beamActive = false;
	let beamChargeProgress = 0;
	let beamEndX = 0;
	let beamParticleTimer = 0;
	let shakeTimer: ReturnType<typeof setTimeout> | undefined;
	let popupTimer: ReturnType<typeof setTimeout> | undefined;

	const ambientMotes: AmbientMote[] = Array.from({ length: 24 }, (_, i) => ({
		x: ((i * 73) % 1440) + 10,
		y: (i * 47) % 720,
		vx: (i % 3) * 8 - 8,
		vy: -24 - (i % 4) * 10,
		size: i % 3 === 0 ? 8 : 4,
		phase: i * 0.7
	}));

	function triggerShake(kind: 'normal' | 'heavy' = 'normal') {
		if (reducedMotion) return;
		shakeKind = 'none';
		if (shakeTimer !== undefined) clearTimeout(shakeTimer);
		const duration = kind === 'heavy' ? 420 : 280;
		queueMicrotask(() => {
			shakeKind = kind;
			shakeTimer = setTimeout(() => {
				shakeKind = 'none';
			}, duration);
		});
	}

	function triggerScreenFlash(color: string, durationMs: number) {
		if (reducedMotion) return;
		screenFlashColor = color;
		screenFlashMs = durationMs;
		screenFlashMaxMs = Math.max(1, durationMs);
	}

	function spawnParticles(
		count: number,
		originX: number,
		originY: number,
		colors: readonly string[],
		opts: {
			vxMin: number;
			vxMax: number;
			vyMin: number;
			vyMax: number;
			sizeMin?: number;
			sizeMax?: number;
			lifeMin?: number;
			lifeMax?: number;
			gravity?: number;
		}
	) {
		if (reducedMotion) return;
		for (let i = 0; i < count; i += 1) {
			if (particles.length >= MAX_PARTICLES) {
				particles.shift();
			}
			const t = Math.random();
			const sizeOpts = [opts.sizeMin ?? 4, 8, opts.sizeMax ?? 12];
			const size = sizeOpts[Math.floor(Math.random() * sizeOpts.length)] ?? 8;
			const maxLifeMs = (opts.lifeMin ?? 260) + t * ((opts.lifeMax ?? 560) - (opts.lifeMin ?? 260));
			particles.push({
				x: originX + (Math.random() - 0.5) * 28,
				y: originY + (Math.random() - 0.5) * 28,
				vx: opts.vxMin + Math.random() * (opts.vxMax - opts.vxMin),
				vy: opts.vyMin + Math.random() * (opts.vyMax - opts.vyMin),
				size,
				color: colors[i % colors.length] ?? '#38bdf8',
				lifeMs: maxLifeMs,
				maxLifeMs,
				gravity: opts.gravity ?? 900
			});
		}
	}

	function spawnAfterimage(
		spec: BossBattleSpriteSheetSpec,
		frameIdx: number,
		x: number,
		y: number,
		scale: number,
		flipX: boolean,
		tint: string
	) {
		if (reducedMotion) return;
		if (afterimages.length >= MAX_AFTERIMAGES) {
			afterimages.shift();
		}
		afterimages.push({
			spec,
			frameIdx,
			x,
			y,
			scale,
			flipX,
			tint,
			lifeMs: 170,
			maxLifeMs: 170
		});
	}

	function showPopup(text: string, kind: 'hero' | 'crit' | 'shield' | 'boss' | 'block' | 'stage') {
		popupText = text;
		popupKind = kind;
		popupVisible = false;
		if (popupTimer !== undefined) clearTimeout(popupTimer);
		queueMicrotask(() => {
			popupVisible = true;
			popupTimer = setTimeout(() => {
				popupVisible = false;
			}, 980);
		});
	}

	function setHeroActionPose(heroId: BossBattleHeroId, frameIdx: number) {
		const pack = BOSS_BATTLE_HERO_ASSETS[heroId];
		if (!pack.actions) return;
		heroAnim = makeAnim(pack.actions, true);
		heroAnim.frameIdx = Math.max(0, Math.min(pack.actions.frameCount - 1, frameIdx));
		heroAnim.done = true;
	}

	$effect(() => {
		const current = phase;
		const stageId = currentStage.id;
		const heroId = spotlightHeroId;
		if (current === lastSeqPhase && stageId === lastStageId && heroId === lastHeroId) return;
		lastSeqPhase = current;
		lastStageId = stageId;
		lastHeroId = heroId;

		const heroPack = BOSS_BATTLE_HERO_ASSETS[heroId];
		const bossPack = BOSS_BATTLE_BOSS_ASSETS[stageId];
		const heroMeta = BOSS_BATTLE_HERO_META[heroId];

		seqElapsedMs = 0;
		seqCastFired = false;
		seqHitFired = false;
		seqCompleted = false;
		hitstopMs = 0;
		afterimageCooldownMs = 0;
		afterimages = [];
		particles = [];
		screenFlashMs = 0;
		slashFxMs = 0;
		slashFxKind = 'none';
		slashAccent = heroMeta.accent;
		bossFlashMs = 0;
		heroFlashMs = 0;
		shockwaveMs = 0;
		arcaneWaveActive = false;
		arcaneWaveProgress = 0;
		arcaneBurstMs = 0;
		groundDustMs = 0;
		wardBloom = 0;
		wardShattered = false;
		heroLungeOffset = 0;
		heroJumpY = 0;
		heroRecoilOffset = 0;
		heroInHurtPose = false;
		bossChargeOffset = 0;
		bossRecoilOffset = 0;
		benchCheerMs = 0;
		meteors = [];
		beamActive = false;
		beamChargeProgress = 0;
		beamParticleTimer = 0;

		if (current.kind === 'action_resolve') {
			activeSeq = 'action_resolve';
			if (heroPack.attacks) {
				heroAnim = makeAnim(heroPack.attacks[current.moveId]);
			} else {
				setHeroActionPose(heroId, 0);
			}
			if (current.moveId === 'strike') {
				playBossBattleSfx('dashWhoosh', { heroId });
			} else if (current.moveId === 'crit') {
				groundDustMs = 240;
				playBossBattleSfx('leapCharge', { heroId });
			} else if (current.moveId === 'shield') {
				playBossBattleSfx('shieldWard', { heroId });
			}
		} else if (current.kind === 'boss_turn') {
			activeSeq = 'boss_turn';
			heroAnim = makeAnim(heroPack.idle);
			bossAnim = makeAnim(bossPack.attack);
			const kind = current.bossAttackKind ?? 'crush_charge';
			if (kind === 'crush_charge') {
				playBossBattleSfx('bossCharge', { stageId });
			} else if (kind === 'meteor_rain') {
				meteors = [
					{
						fireAtMs: 280,
						arriveAtMs: 470,
						impacted: false,
						startX: HERO_VANGUARD_X + 340,
						startY: -40
					},
					{
						fireAtMs: 450,
						arriveAtMs: 640,
						impacted: false,
						startX: HERO_VANGUARD_X + 410,
						startY: -50
					},
					{
						fireAtMs: 620,
						arriveAtMs: 810,
						impacted: false,
						startX: HERO_VANGUARD_X + 300,
						startY: -40
					}
				];
			} else if (kind === 'energy_beam') {
				playBossBattleSfx('bossBeam', { stageId });
			}
		} else {
			activeSeq = 'none';
			heroAnim = makeAnim(heroPack.idle);
			if (bossDefeated) {
				bossAnim = makeAnim(bossPack.defeat, true);
				bossAnim.frameIdx = bossPack.defeat.frameCount - 1;
				bossAnim.done = true;
			} else {
				bossAnim = makeAnim(bossPack.idle);
			}
		}
	});

	$effect(() => {
		const canvas = canvasEl;
		if (!canvas) return;
		let ctx: CanvasRenderingContext2D | null = null;
		try {
			ctx = canvas.getContext('2d');
		} catch {
			return;
		}
		if (!ctx) return;

		const tintCanvas = document.createElement('canvas');
		tintCanvas.width = 640;
		tintCanvas.height = 640;
		const tintCtx = tintCanvas.getContext('2d');

		const images: Record<string, HTMLImageElement> = Object.create(null);
		for (const url of listBossBattleAssetPaths()) {
			if (url === BOSS_BATTLE_ASSETS.backdrop) continue;
			const img = new Image();
			img.src = url;
			images[url] = img;
		}

		let rafId = 0;
		let cancelled = false;
		let lastTs = 0;

		const drawFrame = (
			c: CanvasRenderingContext2D,
			anim: AnimState,
			worldX: number,
			worldY: number,
			scale: number,
			flipX: boolean,
			flashMs: number,
			flashColor = 'rgba(255, 248, 220,'
		) => {
			const img = images[anim.spec.url];
			if (!img || !img.complete || img.naturalWidth === 0) return;
			const [fw, fh] = anim.spec.frameSize;
			const [ax, ay] = anim.spec.anchor;
			const sx = anim.frameIdx * fw;
			c.save();
			c.translate(snap(worldX), snap(worldY));
			if (flipX) c.scale(-1, 1);
			const dx = -ax * scale;
			const dy = -ay * scale;
			c.drawImage(img, sx, 0, fw, fh, dx, dy, fw * scale, fh * scale);
			if (flashMs > 0) {
				c.globalCompositeOperation = 'source-atop';
				c.fillStyle = `${flashColor} ${Math.min(0.85, flashMs / 150)})`;
				c.fillRect(dx, dy, fw * scale, fh * scale);
			}
			c.restore();
		};

		const drawAfterimage = (c: CanvasRenderingContext2D, ghost: Afterimage) => {
			const img = images[ghost.spec.url];
			if (!img || !img.complete || img.naturalWidth === 0 || !tintCtx) return;
			const [fw, fh] = ghost.spec.frameSize;
			const [ax, ay] = ghost.spec.anchor;
			const dw = Math.round(fw * ghost.scale);
			const dh = Math.round(fh * ghost.scale);
			if (dw > tintCanvas.width || dh > tintCanvas.height) return;
			tintCtx.clearRect(0, 0, dw, dh);
			tintCtx.imageSmoothingEnabled = true;
			tintCtx.imageSmoothingQuality = 'high';
			tintCtx.globalCompositeOperation = 'source-over';
			tintCtx.drawImage(img, ghost.frameIdx * fw, 0, fw, fh, 0, 0, dw, dh);
			tintCtx.globalCompositeOperation = 'source-atop';
			tintCtx.fillStyle = ghost.tint;
			tintCtx.fillRect(0, 0, dw, dh);

			const alpha = Math.max(0, (ghost.lifeMs / ghost.maxLifeMs) * 0.55);
			c.save();
			c.globalAlpha = alpha;
			if (ghost.flipX) {
				c.translate(snap(ghost.x), snap(ghost.y));
				c.scale(-1, 1);
				c.drawImage(
					tintCanvas,
					0,
					0,
					dw,
					dh,
					snap(-ax * ghost.scale),
					snap(-ay * ghost.scale),
					dw,
					dh
				);
			} else {
				c.drawImage(
					tintCanvas,
					0,
					0,
					dw,
					dh,
					snap(ghost.x - ax * ghost.scale),
					snap(ghost.y - ay * ghost.scale),
					dw,
					dh
				);
			}
			c.restore();
		};

		const drawMalakorWings = (
			c: CanvasRenderingContext2D,
			bx: number,
			by: number,
			spread: number
		) => {
			const flap = Math.sin(enragePulse * 1.4) * 18 + spread * 46;
			c.save();
			c.translate(snap(bx + 24), snap(by - 235));
			for (const side of [-1, 1]) {
				c.save();
				c.scale(side, 1);
				c.fillStyle = 'rgba(46, 16, 101, 0.85)';
				c.strokeStyle = 'rgba(217, 70, 239, 0.85)';
				c.lineWidth = 4;
				c.beginPath();
				c.moveTo(22, 10);
				c.lineTo(135 + flap * 0.6, -110 - flap * 0.4);
				c.lineTo(165 + flap * 0.7, -20);
				c.lineTo(118 + flap * 0.4, 24);
				c.lineTo(132 + flap * 0.3, 86);
				c.lineTo(68, 56);
				c.lineTo(30, 82);
				c.closePath();
				c.fill();
				c.stroke();
				c.restore();
			}
			c.restore();
		};

		const drawGlaciusCrystals = (c: CanvasRenderingContext2D, bx: number, by: number) => {
			c.save();
			for (let i = 0; i < 4; i += 1) {
				const a = enragePulse * 0.8 + (Math.PI / 2) * i;
				const ox = snap(bx + Math.cos(a) * 165);
				const oy = snap(by - 230 + Math.sin(a) * 44);
				c.fillStyle = '#bae6fd';
				c.fillRect(ox - 6, oy - 16, 12, 32);
				c.fillStyle = '#38bdf8';
				c.fillRect(ox - 4, oy - 10, 8, 20);
			}
			c.restore();
		};

		const drawWardDome = (
			c: CanvasRenderingContext2D,
			centerX: number,
			scale: number,
			radiusScale = 1,
			centerY = HERO_VANGUARD_Y - 142
		) => {
			const alpha = (0.55 + 0.22 * Math.sin(enragePulse * 1.6)) * Math.max(0, Math.min(1, scale));
			const radius = 132 * radiusScale * (0.65 + 0.35 * scale);
			const cy = centerY;
			c.save();
			c.translate(snap(centerX), snap(cy));
			c.fillStyle = `rgba(56, 189, 248, ${alpha * 0.16})`;
			c.beginPath();
			c.arc(0, 0, radius, -Math.PI * 0.44, Math.PI * 0.44);
			c.closePath();
			c.fill();

			c.strokeStyle = `rgba(125, 211, 252, ${alpha * 0.5})`;
			c.lineWidth = Math.max(1.5, 2 * radiusScale);
			const hexR = 18 * radiusScale;
			for (let r = -2; r <= 2; r += 1) {
				const hx = (40 + (r % 2 === 0 ? 18 : 0)) * radiusScale;
				const hy = r * 36 * radiusScale;
				if (Math.hypot(hx, hy) > radius - 14 * radiusScale) continue;
				c.beginPath();
				for (let k = 0; k < 6; k += 1) {
					const a = (Math.PI / 3) * k;
					const px = snap(hx + Math.cos(a) * hexR);
					const py = snap(hy + Math.sin(a) * hexR);
					if (k === 0) c.moveTo(px, py);
					else c.lineTo(px, py);
				}
				c.closePath();
				c.stroke();
			}

			c.strokeStyle = `rgba(56, 189, 248, ${alpha})`;
			c.lineWidth = Math.max(3, 8 * radiusScale);
			c.beginPath();
			c.arc(0, 0, radius, -Math.PI * 0.4, Math.PI * 0.4);
			c.stroke();
			c.strokeStyle = `rgba(224, 242, 254, ${alpha * 0.9})`;
			c.lineWidth = Math.max(2, 4 * radiusScale);
			c.beginPath();
			c.arc(0, 0, radius - 8 * radiusScale, -Math.PI * 0.35, Math.PI * 0.35);
			c.stroke();
			c.restore();
		};

		const drawStarGlint = (
			c: CanvasRenderingContext2D,
			x: number,
			y: number,
			p: number,
			accent: string
		) => {
			const radius = 26 + Math.sin(p * Math.PI) * 34;
			const alpha = Math.max(0, Math.sin(p * Math.PI));
			c.save();
			c.translate(snap(x), snap(y));
			c.strokeStyle = accent;
			c.globalAlpha = alpha * 0.9;
			c.lineWidth = 4;
			c.beginPath();
			c.arc(0, 0, 18 + p * 54, 0, Math.PI * 2);
			c.stroke();
			c.fillStyle = '#fef9c3';
			c.fillRect(snap(-radius), -4, snap(radius * 2), 8);
			c.fillRect(-4, snap(-radius), 8, snap(radius * 2));
			c.rotate(Math.PI / 4);
			c.fillStyle = accent;
			c.fillRect(snap(-radius * 0.72), -4, snap(radius * 1.44), 8);
			c.fillRect(-4, snap(-radius * 0.72), 8, snap(radius * 1.44));
			c.restore();
		};

		const render = () => {
			if (!ctx) return;
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.imageSmoothingEnabled = true;
			ctx.imageSmoothingQuality = 'high';

			const stageId = currentStage.id;
			const elem = bossElementColors(stageId);
			const bScale = bossScaleFor(stageId);

			// Subtle atmospheric glaze per Boss stage
			if (stageId === 'glacius') {
				ctx.save();
				ctx.fillStyle = 'rgba(14, 116, 144, 0.24)';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.restore();
			} else if (stageId === 'malakor') {
				ctx.save();
				ctx.fillStyle = 'rgba(59, 7, 100, 0.32)';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.restore();
			}

			// Ambient stage motes (embers / snowflakes / void runes)
			if (!reducedMotion) {
				ctx.save();
				for (const m of ambientMotes) {
					ctx.globalAlpha = 0.35 + 0.25 * Math.sin(enragePulse + m.phase);
					ctx.fillStyle =
						stageId === 'glacius' ? '#e0f2fe' : stageId === 'malakor' ? '#e879f9' : '#fb923c';
					ctx.fillRect(snap(m.x), snap(m.y), m.size, m.size);
				}
				ctx.restore();
			}

			const heroX = HERO_VANGUARD_X + heroLungeOffset + heroRecoilOffset;
			const heroY = HERO_VANGUARD_Y + heroJumpY;
			const bossX = BOSS_WORLD_X + bossChargeOffset + bossRecoilOffset;
			const shadowScale = Math.max(0.45, 1 + heroJumpY / 360);

			// Gather party draw entries (bench heroes staggered left + active hero in vanguard)
			const benchEntries: Array<{
				teamId: string;
				x: number;
				y: number;
				heroId: BossBattleHeroId;
				color: string;
				anim: AnimState;
				cheerY: number;
			}> = [];
			let slotIdx = 0;
			for (let i = 0; i < teams.length && slotIdx < BENCH_SLOTS.length; i += 1) {
				if (i === spotlightTeamIndex) continue;
				const slot = BENCH_SLOTS[slotIdx];
				const t = teams[i];
				const hId = resolveBossBattleHeroId(t?.mascotId, i);
				const pack = BOSS_BATTLE_HERO_ASSETS[hId];
				if (benchAnims[slotIdx].spec !== pack.idle) {
					benchAnims[slotIdx] = makeAnim(pack.idle);
				}
				const cheerY =
					benchCheerMs > 0 && !reducedMotion
						? -Math.abs(Math.sin(benchCheerMs * 0.018 + slotIdx)) * 22
						: 0;
				benchEntries.push({
					teamId: t?.id ?? '',
					x: slot.x,
					y: slot.y,
					heroId: hId,
					color: t?.color ?? BOSS_BATTLE_HERO_META[hId].color,
					anim: benchAnims[slotIdx],
					cheerY
				});
				slotIdx += 1;
			}
			benchEntries.sort((a, b) => a.y - b.y);

			// Draw bench heroes behind vanguard line
			for (const b of benchEntries) {
				if (b.y > HERO_VANGUARD_Y) continue;
				ctx.save();
				ctx.fillStyle = 'rgba(8, 6, 14, 0.45)';
				ctx.beginPath();
				ctx.ellipse(b.x, b.y - 4, 62, 11, 0, 0, Math.PI * 2);
				ctx.fill();
				ctx.strokeStyle = b.color;
				ctx.globalAlpha = 0.65;
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.ellipse(b.x, b.y - 4, 66, 13, 0, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
				drawFrame(ctx, b.anim, b.x, b.y + b.cheerY, BENCH_SCALE, false, 0);
				if (b.teamId && wardTeamIds.includes(b.teamId)) {
					drawWardDome(ctx, b.x + 42, 1, 0.68, b.y - 102 + b.cheerY);
				}
			}

			// Ground contact shadows + vanguard team ring
			const spotlightColor = spotlightTeam?.color ?? BOSS_BATTLE_HERO_META[spotlightHeroId].color;
			ctx.save();
			ctx.fillStyle = 'rgba(8, 6, 14, 0.56)';
			ctx.beginPath();
			ctx.ellipse(
				heroX,
				HERO_VANGUARD_Y - 6,
				94 * shadowScale,
				16 * shadowScale,
				0,
				0,
				Math.PI * 2
			);
			ctx.fill();
			ctx.strokeStyle = spotlightColor;
			ctx.globalAlpha = 0.85;
			ctx.lineWidth = 5;
			ctx.beginPath();
			ctx.ellipse(
				heroX,
				HERO_VANGUARD_Y - 6,
				102 * shadowScale,
				19 * shadowScale,
				0,
				0,
				Math.PI * 2
			);
			ctx.stroke();
			ctx.globalAlpha = 1;
			ctx.fillStyle = 'rgba(8, 6, 14, 0.58)';
			ctx.beginPath();
			ctx.ellipse(bossX, BOSS_WORLD_Y - 8, 152, 24, 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();

			// Enrage / element aura behind Boss
			if (!bossDefeated) {
				const pulse = 0.5 + 0.5 * Math.sin(enragePulse);
				const grad = ctx.createRadialGradient(
					bossX,
					BOSS_WORLD_Y - 185,
					30,
					bossX,
					BOSS_WORLD_Y - 185,
					230 + pulse * 36
				);
				grad.addColorStop(
					0,
					bossEnraged
						? `rgba(251, 146, 60, ${0.34 + pulse * 0.16})`
						: `rgba(${elem.rgb}, ${0.22 + pulse * 0.1})`
				);
				grad.addColorStop(
					0.55,
					bossEnraged
						? `rgba(220, 38, 38, ${0.18 + pulse * 0.1})`
						: `rgba(${elem.rgb}, ${0.1 + pulse * 0.05})`
				);
				grad.addColorStop(1, `rgba(${elem.rgb}, 0)`);
				ctx.save();
				ctx.fillStyle = grad;
				ctx.beginPath();
				ctx.arc(bossX, BOSS_WORLD_Y - 185, 266, 0, Math.PI * 2);
				ctx.fill();
				ctx.restore();
			}

			// Stage-specific boss silhouette enhancements
			if (stageId === 'glacius' && !bossDefeated) {
				drawGlaciusCrystals(ctx, bossX, BOSS_WORLD_Y);
			} else if (stageId === 'malakor' && !bossDefeated) {
				const spread = activeSeq === 'boss_turn' ? 1 : bossEnraged ? 0.55 : 0.15;
				drawMalakorWings(ctx, bossX, BOSS_WORLD_Y, spread);
			}

			// Speed lines behind hero during Power Strike dash
			if (
				!reducedMotion &&
				phase.kind === 'action_resolve' &&
				phase.moveId === 'strike' &&
				seqElapsedMs > 40 &&
				seqElapsedMs < 350
			) {
				ctx.save();
				const alpha = seqElapsedMs < 160 ? 0.55 : 0.9;
				ctx.fillStyle = BOSS_BATTLE_HERO_META[spotlightHeroId].accent;
				ctx.globalAlpha = alpha;
				for (let i = 0; i < 6; i += 1) {
					const ly = HERO_VANGUARD_Y - 245 + i * 38;
					const len = 70 + ((i * 53) % 90);
					const lx = snap(heroX - 95 - len - ((seqElapsedMs * 0.9 + i * 40) % 60));
					ctx.fillRect(lx, snap(ly), len, 4);
				}
				ctx.restore();
			}

			// Ground dust puff at jump takeoff
			if (groundDustMs > 0) {
				const p = 1 - groundDustMs / 240;
				ctx.save();
				ctx.fillStyle = `rgba(214, 211, 209, ${(1 - p) * 0.7})`;
				ctx.fillRect(snap(HERO_VANGUARD_X - 74 - p * 44), HERO_VANGUARD_Y - 22, 34, 14);
				ctx.fillRect(snap(HERO_VANGUARD_X + 42 + p * 44), HERO_VANGUARD_Y - 22, 34, 14);
				ctx.restore();
			}

			// Rotating arcane rune circle under boots during Shield channel
			if (phase.kind === 'action_resolve' && phase.moveId === 'shield' && seqElapsedMs < 960) {
				const alpha =
					seqElapsedMs < 200
						? seqElapsedMs / 200
						: seqElapsedMs > 700
							? Math.max(0, 1 - (seqElapsedMs - 700) / 260)
							: 1;
				ctx.save();
				ctx.translate(snap(heroX), HERO_VANGUARD_Y - 12);
				ctx.scale(1, 0.3);
				ctx.strokeStyle = `rgba(56, 189, 248, ${alpha * 0.9})`;
				ctx.lineWidth = 8;
				ctx.beginPath();
				ctx.arc(0, 0, 118 + Math.sin(seqElapsedMs * 0.015) * 6, 0, Math.PI * 2);
				ctx.stroke();
				ctx.rotate(seqElapsedMs * 0.005);
				ctx.strokeStyle = `rgba(224, 242, 254, ${alpha * 0.8})`;
				ctx.lineWidth = 4;
				ctx.strokeRect(-72, -72, 144, 144);
				ctx.rotate(Math.PI / 4);
				ctx.strokeRect(-72, -72, 144, 144);
				ctx.restore();

				if (seqElapsedMs < 460) {
					const beamAlpha = Math.sin((seqElapsedMs / 460) * Math.PI) * 0.32;
					ctx.save();
					ctx.fillStyle = `rgba(125, 211, 252, ${beamAlpha})`;
					ctx.fillRect(snap(heroX - 48), 80, 96, HERO_VANGUARD_Y - 90);
					ctx.fillStyle = `rgba(224, 242, 254, ${beamAlpha * 0.9})`;
					ctx.fillRect(snap(heroX - 18), 40, 36, HERO_VANGUARD_Y - 50);
					ctx.restore();
				}
			}

			// Target lock reticle on Active Hero during Meteor Rain telegraph
			if (
				phase.kind === 'boss_turn' &&
				activeBossAttackKind === 'meteor_rain' &&
				seqElapsedMs < 820
			) {
				const pulse = 0.5 + 0.5 * Math.sin(seqElapsedMs * 0.02);
				ctx.save();
				ctx.strokeStyle = `rgba(${elem.rgb}, ${0.55 + pulse * 0.4})`;
				ctx.lineWidth = 5;
				ctx.beginPath();
				ctx.ellipse(HERO_VANGUARD_X, HERO_VANGUARD_Y - 12, 112 + pulse * 14, 26, 0, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
			}

			// Draw hero & boss afterimages
			for (const ghost of afterimages) {
				drawAfterimage(ctx, ghost);
			}

			// Draw foreground vanguard Hero + Boss
			drawFrame(ctx, heroAnim, heroX, heroY, HERO_SCALE, false, heroFlashMs, 'rgba(254, 160, 160,');
			drawFrame(ctx, bossAnim, bossX, BOSS_WORLD_Y, bScale, true, bossFlashMs);

			// Bouncing golden turn marker over active hero when awaiting action
			if (phase.kind === 'arena' || phase.kind === 'choose_action') {
				const bob = reducedMotion ? 0 : Math.sin(enragePulse * 2.2) * 8;
				const mx = snap(heroX);
				const my = snap(HERO_VANGUARD_Y - 332 + bob);
				ctx.save();
				ctx.fillStyle = '#fde047';
				ctx.strokeStyle = '#1c1917';
				ctx.lineWidth = 4;
				ctx.beginPath();
				ctx.moveTo(mx - 18, my - 16);
				ctx.lineTo(mx + 18, my - 16);
				ctx.lineTo(mx, my + 8);
				ctx.closePath();
				ctx.fill();
				ctx.stroke();
				ctx.restore();
			}

			// Draw bench heroes standing slightly in front of vanguard line
			for (const b of benchEntries) {
				if (b.y <= HERO_VANGUARD_Y) continue;
				ctx.save();
				ctx.fillStyle = 'rgba(8, 6, 14, 0.45)';
				ctx.beginPath();
				ctx.ellipse(b.x, b.y - 4, 62, 11, 0, 0, Math.PI * 2);
				ctx.fill();
				ctx.strokeStyle = b.color;
				ctx.globalAlpha = 0.65;
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.ellipse(b.x, b.y - 4, 66, 13, 0, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
				drawFrame(ctx, b.anim, b.x, b.y + b.cheerY, BENCH_SCALE, false, 0);
				if (b.teamId && wardTeamIds.includes(b.teamId)) {
					drawWardDome(ctx, b.x + 42, 1, 0.68, b.y - 102 + b.cheerY);
				}
			}

			// Gold star glint at Risky Crit airborne apex
			if (
				phase.kind === 'action_resolve' &&
				phase.moveId === 'crit' &&
				seqElapsedMs >= 300 &&
				seqElapsedMs <= 500
			) {
				const p = (seqElapsedMs - 300) / 200;
				drawStarGlint(ctx, heroX + 34, heroY - 295, p, slashAccent);
			}

			// Blazing downward plunge trail during Crit descent
			if (
				!reducedMotion &&
				phase.kind === 'action_resolve' &&
				phase.moveId === 'crit' &&
				seqElapsedMs >= 500 &&
				seqElapsedMs <= 620
			) {
				const p = (seqElapsedMs - 500) / 120;
				ctx.save();
				ctx.fillStyle = slashAccent;
				ctx.globalAlpha = (1 - p * 0.4) * 0.72;
				ctx.fillRect(snap(heroX + 36), snap(heroY - 360), 22, 320);
				ctx.fillStyle = '#ffffff';
				ctx.globalAlpha = (1 - p * 0.3) * 0.75;
				ctx.fillRect(snap(heroX + 42), snap(heroY - 380), 10, 340);
				ctx.restore();
			}

			// Blooming / active / parrying hexagonal Aegis Ward dome
			const showWard =
				(wardActive && !wardShattered) ||
				(phase.kind === 'action_resolve' && phase.moveId === 'shield' && wardBloom > 0.02) ||
				(phase.kind === 'boss_turn' && phase.blockedByWard && !wardShattered);
			if (showWard) {
				const domeScale =
					phase.kind === 'action_resolve' && phase.moveId === 'shield' ? wardBloom : 1;
				drawWardDome(ctx, HERO_VANGUARD_X + 66, domeScale);
			}

			// Arcane blade wave projectile fired during Aegis Ward
			if (arcaneWaveActive) {
				const px =
					HERO_VANGUARD_X +
					130 +
					arcaneWaveProgress * (BOSS_WORLD_X - 45 - (HERO_VANGUARD_X + 130));
				const py = HERO_VANGUARD_Y - 155;
				ctx.save();
				ctx.translate(snap(px), snap(py));
				ctx.strokeStyle = slashAccent;
				ctx.lineWidth = 26;
				ctx.lineCap = 'square';
				ctx.beginPath();
				ctx.arc(-44, 0, 108, -0.78, 0.78);
				ctx.stroke();
				ctx.strokeStyle = 'rgba(240, 249, 255, 0.95)';
				ctx.lineWidth = 10;
				ctx.beginPath();
				ctx.arc(-44, 0, 108, -0.66, 0.66);
				ctx.stroke();
				ctx.restore();
			}

			// Arcane rune detonation when Ward projectile hits boss
			if (arcaneBurstMs > 0) {
				const p = 1 - arcaneBurstMs / arcaneBurstMaxMs;
				const cx = BOSS_WORLD_X - 36;
				const cy = BOSS_WORLD_Y - 160;
				ctx.save();
				ctx.translate(snap(cx), snap(cy));
				ctx.strokeStyle = slashAccent;
				ctx.globalAlpha = 1 - p;
				ctx.lineWidth = Math.max(4, 18 * (1 - p));
				ctx.beginPath();
				ctx.arc(0, 0, 38 + p * 165, 0, Math.PI * 2);
				ctx.stroke();
				ctx.rotate(p * 1.1);
				ctx.strokeStyle = '#e0f2fe';
				ctx.lineWidth = Math.max(2, 8 * (1 - p));
				const s = 32 + p * 112;
				ctx.strokeRect(snap(-s), snap(-s), snap(s * 2), snap(s * 2));
				ctx.restore();
			}

			// Slash FX variants (tinted per hero accent!)
			if (slashFxMs > 0 && slashFxKind !== 'none') {
				const p = 1 - slashFxMs / slashFxMaxMs;
				const cx = bossX - 44;
				const cy = BOSS_WORLD_Y - 175;
				if (slashFxKind === 'strike') {
					ctx.save();
					ctx.translate(snap(cx), snap(cy));
					ctx.rotate(-0.18 + p * 0.24);
					ctx.strokeStyle = slashAccent;
					ctx.globalAlpha = Math.max(0, 1 - p);
					ctx.lineWidth = Math.max(4, 28 * (1 - p * 0.65));
					ctx.lineCap = 'square';
					ctx.beginPath();
					ctx.arc(-60, -24, 175 + p * 42, -0.78, 0.78);
					ctx.stroke();
					ctx.strokeStyle = 'rgba(240, 249, 255, 1)';
					ctx.globalAlpha = Math.max(0, 1 - p * 1.1);
					ctx.lineWidth = Math.max(2, 12 * (1 - p));
					ctx.beginPath();
					ctx.arc(-60, -24, 175 + p * 42, -0.64, 0.64);
					ctx.stroke();
					ctx.rotate(0.32);
					ctx.strokeStyle = slashAccent;
					ctx.globalAlpha = Math.max(0, 0.85 - p);
					ctx.lineWidth = Math.max(2, 14 * (1 - p * 0.7));
					ctx.beginPath();
					ctx.arc(-40, 26, 145 + p * 28, -0.6, 0.6);
					ctx.stroke();
					ctx.restore();
				} else if (slashFxKind === 'crit-hit') {
					ctx.save();
					const beamW = Math.max(16, (1 - p * 0.65) * 140);
					ctx.fillStyle = `rgba(253, 224, 71, ${(1 - p) * 0.78})`;
					ctx.fillRect(snap(cx - beamW / 2), 0, snap(beamW), BOSS_WORLD_Y);
					ctx.fillStyle = `rgba(240, 249, 255, ${(1 - p) * 0.9})`;
					ctx.fillRect(snap(cx - beamW / 4), 0, snap(beamW / 2), BOSS_WORLD_Y);

					ctx.translate(snap(cx), snap(cy));
					const len = 160 + p * 145;
					const thick = Math.max(6, 36 * (1 - p * 0.72));
					for (const ang of [-0.72, 0.72]) {
						ctx.save();
						ctx.rotate(ang);
						ctx.fillStyle = slashAccent;
						ctx.globalAlpha = 1 - p;
						ctx.fillRect(snap(-len), snap(-thick / 2), snap(len * 2), snap(thick));
						ctx.fillStyle = '#ffffff';
						ctx.globalAlpha = Math.max(0, 1 - p * 1.1);
						ctx.fillRect(snap(-len * 0.86), snap(-thick / 4), snap(len * 1.72), snap(thick / 2));
						ctx.restore();
					}
					ctx.restore();
				} else if (slashFxKind === 'crit-glance') {
					ctx.save();
					ctx.translate(snap(cx - 18), snap(cy + 16));
					ctx.strokeStyle = `rgba(226, 232, 240, ${1 - p})`;
					ctx.lineWidth = Math.max(2, 10 * (1 - p));
					ctx.beginPath();
					ctx.arc(0, 0, 24 + p * 92, 0, Math.PI * 2);
					ctx.stroke();
					ctx.strokeStyle = `rgba(251, 191, 36, ${(1 - p) * 0.9})`;
					ctx.lineWidth = Math.max(2, 6 * (1 - p));
					ctx.beginPath();
					ctx.moveTo(-40 - p * 20, -40 - p * 20);
					ctx.lineTo(40 + p * 20, 40 + p * 20);
					ctx.stroke();
					ctx.restore();
				}
			}

			// Boss Meteor Rain falling onto Active Hero
			if (phase.kind === 'boss_turn' && activeBossAttackKind === 'meteor_rain') {
				const targetX = phase.blockedByWard ? HERO_VANGUARD_X + 86 : HERO_VANGUARD_X;
				const targetY = HERO_VANGUARD_Y - 125;
				for (const bolt of meteors) {
					if (bolt.impacted || seqElapsedMs < bolt.fireAtMs) continue;
					const t = Math.min(1, (seqElapsedMs - bolt.fireAtMs) / (bolt.arriveAtMs - bolt.fireAtMs));
					const bx = snap(bolt.startX + (targetX - bolt.startX) * t);
					const by = snap(bolt.startY + (targetY - bolt.startY) * t);
					ctx.save();
					// Trail
					ctx.strokeStyle = elem.primary;
					ctx.lineWidth = 28;
					ctx.lineCap = 'round';
					ctx.beginPath();
					ctx.moveTo(bx + 70, by - 95);
					ctx.lineTo(bx, by);
					ctx.stroke();
					// Core
					ctx.fillStyle = elem.bright;
					ctx.fillRect(bx - 22, by - 22, 44, 44);
					ctx.fillStyle = elem.primary;
					ctx.fillRect(bx - 30, by - 12, 60, 24);
					ctx.restore();
				}
			}

			// Boss Energy Beam charging orb & full-arena piercing ray
			if (phase.kind === 'boss_turn' && activeBossAttackKind === 'energy_beam') {
				const originX = 920;
				const originY = HERO_VANGUARD_Y - 155;
				if (beamChargeProgress > 0 && !beamActive && seqElapsedMs < 420) {
					const r = 20 + beamChargeProgress * 64 + Math.sin(seqElapsedMs * 0.04) * 6;
					ctx.save();
					ctx.fillStyle = elem.primary;
					ctx.beginPath();
					ctx.arc(originX, originY, r, 0, Math.PI * 2);
					ctx.fill();
					ctx.fillStyle = elem.bright;
					ctx.beginPath();
					ctx.arc(originX, originY, r * 0.52, 0, Math.PI * 2);
					ctx.fill();
					ctx.restore();
				}
				if (beamActive) {
					const wobble = Math.sin(seqElapsedMs * 0.05) * 10;
					const beamH = 98 + wobble;
					const spanW = Math.max(0, originX - beamEndX);
					ctx.save();
					ctx.fillStyle = elem.primary;
					ctx.globalAlpha = 0.85;
					ctx.fillRect(snap(beamEndX), snap(originY - beamH / 2), snap(spanW), snap(beamH));
					ctx.fillStyle = elem.secondary;
					ctx.fillRect(
						snap(beamEndX),
						snap(originY - beamH * 0.34),
						snap(spanW),
						snap(beamH * 0.68)
					);
					ctx.fillStyle = elem.bright;
					ctx.fillRect(
						snap(beamEndX),
						snap(originY - beamH * 0.16),
						snap(spanW),
						snap(beamH * 0.32)
					);
					// Origin muzzle orb
					ctx.beginPath();
					ctx.arc(originX, originY, 64 + wobble * 0.4, 0, Math.PI * 2);
					ctx.fill();
					// Impact flare at beam endpoint
					if (phase.blockedByWard) {
						ctx.fillStyle = '#38bdf8';
						ctx.beginPath();
						ctx.arc(beamEndX, originY, 72 + wobble * 0.5, 0, Math.PI * 2);
						ctx.fill();
					}
					ctx.restore();
				}
			}

			// Ground shockwave ring
			if (shockwaveMs > 0) {
				const p = 1 - shockwaveMs / shockwaveMaxMs;
				const colorRgb =
					shockwaveColor === 'cyan'
						? '56, 189, 248'
						: shockwaveColor === 'gold'
							? '253, 224, 71'
							: shockwaveColor === 'crimson'
								? '239, 68, 68'
								: shockwaveColor === 'violet'
									? '217, 70, 239'
									: '251, 146, 60';
				ctx.save();
				ctx.strokeStyle = `rgba(${colorRgb}, ${(1 - p) * 0.95})`;
				ctx.lineWidth = Math.max(3, 14 * (1 - p));
				ctx.beginPath();
				ctx.ellipse(
					snap(shockwaveOriginX),
					HERO_VANGUARD_Y - 14,
					52 + p * (shockwaveColor === 'gold' ? 340 : 270),
					14 + p * 44,
					0,
					0,
					Math.PI * 2
				);
				ctx.stroke();
				ctx.restore();
			}

			// Pixel particles
			for (const pt of particles) {
				const alpha = Math.max(0, pt.lifeMs / pt.maxLifeMs);
				ctx.save();
				ctx.globalAlpha = alpha;
				ctx.fillStyle = pt.color;
				ctx.fillRect(snap(pt.x - pt.size / 2), snap(pt.y - pt.size / 2), pt.size, pt.size);
				ctx.restore();
			}

			// Screen impact flash
			if (screenFlashMs > 0) {
				const alpha = Math.max(0, screenFlashMs / screenFlashMaxMs);
				ctx.save();
				ctx.globalAlpha = alpha;
				ctx.fillStyle = screenFlashColor;
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.restore();
			}
		};

		const applyHeroHurt = (pushPx: number, flashMs: number) => {
			heroInHurtPose = true;
			heroRecoilOffset = reducedMotion ? 0 : pushPx;
			heroFlashMs = flashMs;
			const pack = BOSS_BATTLE_HERO_ASSETS[spotlightHeroId];
			if (pack.actions) {
				setHeroActionPose(spotlightHeroId, 5);
			}
		};

		const tick = (ts: number) => {
			if (cancelled) return;
			if (!lastTs) lastTs = ts;
			const rawDt = Math.min(100, ts - lastTs);
			lastTs = ts;
			enragePulse += rawDt * 0.0045;

			// Update ambient stage motes
			if (!reducedMotion) {
				const dtSec = rawDt / 1000;
				const stageId = currentStage.id;
				for (const m of ambientMotes) {
					m.x += m.vx * dtSec;
					m.y += (stageId === 'glacius' ? -m.vy : m.vy) * dtSec;
					if (m.y < -16) m.y = 740;
					if (m.y > 750) m.y = -10;
					if (m.x < -16) m.x = 1450;
					if (m.x > 1456) m.x = -10;
				}
			}

			// Step bench hero idle animations
			for (const bAnim of benchAnims) {
				stepAnim(bAnim, rawDt);
			}

			if (benchCheerMs > 0) benchCheerMs = Math.max(0, benchCheerMs - rawDt);
			if (screenFlashMs > 0) screenFlashMs = Math.max(0, screenFlashMs - rawDt);
			if (slashFxMs > 0) slashFxMs = Math.max(0, slashFxMs - rawDt);
			if (bossFlashMs > 0) bossFlashMs = Math.max(0, bossFlashMs - rawDt);
			if (heroFlashMs > 0) heroFlashMs = Math.max(0, heroFlashMs - rawDt);
			if (shockwaveMs > 0) shockwaveMs = Math.max(0, shockwaveMs - rawDt);
			if (arcaneBurstMs > 0) arcaneBurstMs = Math.max(0, arcaneBurstMs - rawDt);
			if (groundDustMs > 0) groundDustMs = Math.max(0, groundDustMs - rawDt);

			for (let i = afterimages.length - 1; i >= 0; i -= 1) {
				afterimages[i].lifeMs -= rawDt;
				if (afterimages[i].lifeMs <= 0) afterimages.splice(i, 1);
			}
			for (let i = particles.length - 1; i >= 0; i -= 1) {
				const pt = particles[i];
				pt.lifeMs -= rawDt;
				if (pt.lifeMs <= 0) {
					particles.splice(i, 1);
					continue;
				}
				const dtSec = rawDt / 1000;
				pt.vy += pt.gravity * dtSec;
				pt.x += pt.vx * dtSec;
				pt.y += pt.vy * dtSec;
			}

			if (hitstopMs > 0) {
				hitstopMs = Math.max(0, hitstopMs - rawDt);
				render();
				rafId = requestAnimationFrame(tick);
				return;
			}

			const dt = rawDt;
			const stageId = currentStage.id;
			const elem = bossElementColors(stageId);
			const bScale = bossScaleFor(stageId);
			const heroPack = BOSS_BATTLE_HERO_ASSETS[spotlightHeroId];
			const bossPack = BOSS_BATTLE_BOSS_ASSETS[stageId];
			const heroMeta = BOSS_BATTLE_HERO_META[spotlightHeroId];

			if (activeSeq === 'action_resolve' && phase.kind === 'action_resolve') {
				seqElapsedMs += dt;
				const clearedOnly = Boolean(phase.stageCleared) && !phase.bossDefeated;
				const bossFalling = phase.bossDefeated || clearedOnly;

				if (phase.moveId === 'strike') {
					if (!reducedMotion) {
						if (seqElapsedMs < 160) {
							heroLungeOffset = -26 * easeOutCubic(seqElapsedMs / 160);
						} else if (seqElapsedMs < 310) {
							heroLungeOffset = -26 + 420 * easeOutCubic((seqElapsedMs - 160) / 150);
							afterimageCooldownMs -= dt;
							if (afterimageCooldownMs <= 0) {
								afterimageCooldownMs = 36;
								spawnAfterimage(
									heroAnim.spec,
									heroAnim.frameIdx,
									HERO_VANGUARD_X + heroLungeOffset,
									HERO_VANGUARD_Y,
									HERO_SCALE,
									false,
									heroMeta.accent
								);
							}
						} else if (seqElapsedMs < 440) {
							heroLungeOffset = 394;
						} else {
							heroLungeOffset = 394 * (1 - easeOutCubic((seqElapsedMs - 440) / 500));
						}
					}

					if (heroPack.attacks) {
						stepAnim(heroAnim, dt);
					} else {
						setHeroActionPose(spotlightHeroId, seqElapsedMs < 150 ? 0 : seqElapsedMs < 560 ? 1 : 0);
					}

					if (seqElapsedMs >= 290 && !seqHitFired) {
						seqHitFired = true;
						hitstopMs = reducedMotion ? 0 : 65;
						slashFxKind = 'strike';
						slashFxMaxMs = 300;
						slashFxMs = 300;
						bossFlashMs = 180;
						bossRecoilOffset = reducedMotion ? 0 : 34;
						spawnParticles(
							20,
							BOSS_WORLD_X - 42,
							BOSS_WORLD_Y - 175,
							[heroMeta.accent, '#bae6fd', '#ffffff', heroMeta.color],
							{ vxMin: 180, vxMax: 620, vyMin: -360, vyMax: 240, gravity: 780 }
						);
						if (bossFalling) {
							bossAnim = makeAnim(bossPack.defeat, true);
							benchCheerMs = 950;
							playBossBattleSfx(clearedOnly ? 'stageClear' : 'bossDefeat');
						} else {
							bossAnim = makeAnim(bossPack.hurt);
							playBossBattleSfx('swordSlash', { heroId: spotlightHeroId });
							playBossBattleSfx('bossHurt', { stageId, delaySec: 0.055 });
						}
						if (phase.triggeredEnrage) playBossBattleSfx('bossEnrage');
						triggerShake('normal');
						showPopup(
							clearedOnly ? 'STAGE CLEARED!' : `-${phase.damageDealt} HP`,
							clearedOnly ? 'stage' : 'hero'
						);
					}

					if (seqHitFired) {
						stepAnim(bossAnim, dt);
						bossRecoilOffset *= Math.pow(0.004, dt / 1000);
						if (Math.abs(bossRecoilOffset) < 0.3) bossRecoilOffset = 0;
					}

					const finishAtMs = bossFalling ? 1650 : 1080;
					if (seqElapsedMs >= finishAtMs && !seqCompleted) {
						seqCompleted = true;
						heroLungeOffset = 0;
						heroAnim = makeAnim(heroPack.idle);
						if (!bossFalling) bossAnim = makeAnim(bossPack.idle);
						onSequenceComplete?.();
					}
				} else if (phase.moveId === 'crit') {
					if (!reducedMotion) {
						if (seqElapsedMs < 160) {
							heroLungeOffset = 0;
							heroJumpY = 0;
						} else if (seqElapsedMs < 510) {
							const t = (seqElapsedMs - 160) / 350;
							heroLungeOffset = 385 * easeOutCubic(t);
							heroJumpY = -185 * Math.sin(t * Math.PI * 0.72);
							afterimageCooldownMs -= dt;
							if (afterimageCooldownMs <= 0) {
								afterimageCooldownMs = 46;
								spawnAfterimage(
									heroAnim.spec,
									heroAnim.frameIdx,
									HERO_VANGUARD_X + heroLungeOffset,
									HERO_VANGUARD_Y + heroJumpY,
									HERO_SCALE,
									false,
									heroMeta.accent
								);
							}
						} else if (seqElapsedMs < 600) {
							const t = (seqElapsedMs - 510) / 90;
							heroLungeOffset = 385;
							const peakY = -185 * Math.sin(Math.PI * 0.72);
							heroJumpY = peakY * (1 - easeInQuad(t));
						} else if (seqElapsedMs < 740) {
							heroLungeOffset = 385;
							heroJumpY = 0;
						} else if (seqElapsedMs < 1260) {
							const t = (seqElapsedMs - 740) / 520;
							heroLungeOffset = 385 * (1 - easeOutCubic(t));
							heroJumpY = -60 * Math.sin(t * Math.PI);
						} else {
							heroLungeOffset = 0;
							heroJumpY = 0;
						}
					}

					if (heroPack.attacks) {
						stepAnim(heroAnim, dt);
					} else {
						setHeroActionPose(
							spotlightHeroId,
							seqElapsedMs < 160 ? 0 : seqElapsedMs < 540 ? 2 : seqElapsedMs < 820 ? 3 : 0
						);
					}

					if (seqElapsedMs >= 580 && !seqHitFired) {
						seqHitFired = true;
						shockwaveOriginX = BOSS_WORLD_X - 44;
						if (phase.isCrit) {
							hitstopMs = reducedMotion ? 0 : 115;
							benchCheerMs = 800;
							triggerScreenFlash('rgba(254, 243, 199, 0.55)', 180);
							slashFxKind = 'crit-hit';
							slashFxMaxMs = 440;
							slashFxMs = 440;
							shockwaveColor = 'gold';
							shockwaveMaxMs = 520;
							shockwaveMs = 520;
							bossFlashMs = 220;
							bossRecoilOffset = reducedMotion ? 0 : 52;
							spawnParticles(
								34,
								BOSS_WORLD_X - 44,
								BOSS_WORLD_Y - 140,
								['#fde047', heroMeta.accent, '#ffffff', '#fb923c'],
								{
									vxMin: -460,
									vxMax: 680,
									vyMin: -680,
									vyMax: -60,
									sizeMin: 6,
									sizeMax: 14,
									lifeMin: 360,
									lifeMax: 720,
									gravity: 1100
								}
							);
							triggerShake('heavy');
						} else {
							hitstopMs = reducedMotion ? 0 : 35;
							slashFxKind = 'crit-glance';
							slashFxMaxMs = 280;
							slashFxMs = 280;
							bossFlashMs = 120;
							bossRecoilOffset = reducedMotion ? 0 : 14;
							spawnParticles(
								12,
								BOSS_WORLD_X - 64,
								BOSS_WORLD_Y - 155,
								['#e2e8f0', '#fbbf24', '#94a3b8'],
								{ vxMin: -420, vxMax: -100, vyMin: -340, vyMax: 80, gravity: 980 }
							);
							triggerShake('normal');
						}

						if (bossFalling) {
							bossAnim = makeAnim(bossPack.defeat, true);
							benchCheerMs = 950;
							playBossBattleSfx(clearedOnly ? 'stageClear' : 'bossDefeat');
						} else {
							bossAnim = makeAnim(bossPack.hurt);
							playBossBattleSfx(phase.isCrit ? 'critHit' : 'glancingHit', {
								heroId: spotlightHeroId
							});
							if (phase.isCrit) {
								playBossBattleSfx('bossHurt', { stageId, delaySec: 0.06 });
							}
						}
						if (phase.triggeredEnrage) playBossBattleSfx('bossEnrage');
						showPopup(
							clearedOnly
								? 'STAGE CLEARED!'
								: `${phase.isCrit ? 'CRIT! ' : 'Glance '}-${phase.damageDealt} HP`,
							clearedOnly ? 'stage' : phase.isCrit ? 'crit' : 'hero'
						);
					}

					if (seqHitFired) {
						stepAnim(bossAnim, dt);
						bossRecoilOffset *= Math.pow(0.004, dt / 1000);
						if (Math.abs(bossRecoilOffset) < 0.3) bossRecoilOffset = 0;
					}

					const finishAtMs = bossFalling ? 1850 : phase.isCrit ? 1340 : 1140;
					if (seqElapsedMs >= finishAtMs && !seqCompleted) {
						seqCompleted = true;
						heroLungeOffset = 0;
						heroJumpY = 0;
						heroAnim = makeAnim(heroPack.idle);
						if (!bossFalling) bossAnim = makeAnim(bossPack.idle);
						onSequenceComplete?.();
					}
				} else {
					if (!reducedMotion) {
						if (seqElapsedMs < 380) {
							heroLungeOffset = 48 * easeOutCubic(seqElapsedMs / 380);
						} else if (seqElapsedMs < 860) {
							heroLungeOffset = 48;
						} else {
							heroLungeOffset = 48 * (1 - easeOutCubic((seqElapsedMs - 860) / 320));
						}
					}

					wardBloom = Math.min(1, easeOutCubic(seqElapsedMs / 320));
					if (heroPack.attacks) {
						stepAnim(heroAnim, dt);
					} else {
						setHeroActionPose(spotlightHeroId, seqElapsedMs < 420 ? 4 : seqElapsedMs < 760 ? 1 : 0);
					}

					if (seqElapsedMs >= 380 && !seqCastFired) {
						seqCastFired = true;
						arcaneWaveActive = true;
						arcaneWaveProgress = 0;
						playBossBattleSfx('arcaneCast', { heroId: spotlightHeroId });
						spawnParticles(
							12,
							HERO_VANGUARD_X + 75,
							HERO_VANGUARD_Y - 170,
							[heroMeta.accent, '#e0f2fe', '#7dd3fc'],
							{ vxMin: -120, vxMax: 120, vyMin: -320, vyMax: -80, gravity: 180 }
						);
					}

					if (arcaneWaveActive) {
						arcaneWaveProgress += dt / 220;
						const wx =
							HERO_VANGUARD_X +
							130 +
							Math.min(1, arcaneWaveProgress) * (BOSS_WORLD_X - 45 - (HERO_VANGUARD_X + 130));
						if (!reducedMotion && Math.random() < 0.7) {
							spawnParticles(1, wx - 24, HERO_VANGUARD_Y - 155, [heroMeta.accent, '#e0f2fe'], {
								vxMin: -140,
								vxMax: -40,
								vyMin: -90,
								vyMax: 90,
								sizeMin: 4,
								sizeMax: 8,
								lifeMin: 140,
								lifeMax: 260,
								gravity: 0
							});
						}
						if (arcaneWaveProgress >= 1) arcaneWaveActive = false;
					}

					if (seqElapsedMs >= 600 && !seqHitFired) {
						seqHitFired = true;
						arcaneWaveActive = false;
						hitstopMs = reducedMotion ? 0 : 55;
						arcaneBurstMaxMs = 380;
						arcaneBurstMs = 380;
						shockwaveOriginX = BOSS_WORLD_X - 36;
						shockwaveColor = 'cyan';
						shockwaveMaxMs = 460;
						shockwaveMs = 460;
						bossFlashMs = 170;
						bossRecoilOffset = reducedMotion ? 0 : 26;
						spawnParticles(
							22,
							BOSS_WORLD_X - 36,
							BOSS_WORLD_Y - 160,
							[heroMeta.accent, '#22d3ee', '#e0f2fe', '#7dd3fc'],
							{ vxMin: -280, vxMax: 420, vyMin: -420, vyMax: 200, gravity: 620 }
						);
						if (bossFalling) {
							bossAnim = makeAnim(bossPack.defeat, true);
							benchCheerMs = 950;
							playBossBattleSfx(clearedOnly ? 'stageClear' : 'bossDefeat');
						} else {
							bossAnim = makeAnim(bossPack.hurt);
							playBossBattleSfx('arcaneHit', { heroId: spotlightHeroId });
							playBossBattleSfx('bossHurt', { stageId, delaySec: 0.055 });
						}
						if (phase.triggeredEnrage) playBossBattleSfx('bossEnrage');
						triggerShake('normal');
						showPopup(
							clearedOnly
								? 'STAGE CLEARED!'
								: `-${phase.damageDealt} HP${phase.shieldRestored > 0 ? ` +${phase.shieldRestored}🛡` : ''}`,
							clearedOnly ? 'stage' : 'shield'
						);
					}

					if (seqHitFired) {
						stepAnim(bossAnim, dt);
						bossRecoilOffset *= Math.pow(0.004, dt / 1000);
						if (Math.abs(bossRecoilOffset) < 0.3) bossRecoilOffset = 0;
					}

					const finishAtMs = bossFalling ? 1750 : 1240;
					if (seqElapsedMs >= finishAtMs && !seqCompleted) {
						seqCompleted = true;
						heroLungeOffset = 0;
						heroAnim = makeAnim(heroPack.idle);
						if (!bossFalling) bossAnim = makeAnim(bossPack.idle);
						onSequenceComplete?.();
					}
				}
			} else if (activeSeq === 'boss_turn' && phase.kind === 'boss_turn') {
				seqElapsedMs += dt;
				const kind = phase.bossAttackKind ?? 'crush_charge';

				if (kind === 'crush_charge') {
					// Boss charges ALL THE WAY across the arena into melee contact with the Active Hero!
					if (!reducedMotion) {
						if (seqElapsedMs < 240) {
							bossChargeOffset = 32 * easeOutCubic(seqElapsedMs / 240);
						} else if (seqElapsedMs < 560) {
							const t = (seqElapsedMs - 240) / 320;
							const targetDelta = HERO_VANGUARD_X + 195 - BOSS_WORLD_X; // lands at x=630!
							bossChargeOffset = 32 + (targetDelta - 32) * easeInQuad(t);
							afterimageCooldownMs -= dt;
							if (afterimageCooldownMs <= 0) {
								afterimageCooldownMs = 45;
								spawnAfterimage(
									bossAnim.spec,
									bossAnim.frameIdx,
									BOSS_WORLD_X + bossChargeOffset,
									BOSS_WORLD_Y,
									bScale,
									true,
									elem.primary
								);
							}
						} else if (seqElapsedMs < 820) {
							bossChargeOffset = HERO_VANGUARD_X + 195 - BOSS_WORLD_X;
						} else {
							const startDelta = HERO_VANGUARD_X + 195 - BOSS_WORLD_X;
							bossChargeOffset = startDelta * (1 - easeOutCubic((seqElapsedMs - 820) / 440));
						}
					}

					stepAnim(bossAnim, dt);

					if (seqElapsedMs >= 560 && !seqHitFired) {
						seqHitFired = true;
						if (phase.blockedByWard) {
							wardShattered = true;
							bossRecoilOffset = reducedMotion ? 0 : 75;
							shockwaveOriginX = HERO_VANGUARD_X + 95;
							shockwaveColor = 'cyan';
							shockwaveMaxMs = 460;
							shockwaveMs = 460;
							triggerScreenFlash('rgba(186, 230, 253, 0.35)', 140);
							spawnParticles(
								24,
								HERO_VANGUARD_X + 115,
								HERO_VANGUARD_Y - 145,
								['#38bdf8', '#7dd3fc', '#e0f2fe', '#0ea5e9'],
								{ vxMin: -280, vxMax: 320, vyMin: -460, vyMax: 160, sizeMin: 6, sizeMax: 12 }
							);
							playBossBattleSfx('wardBlock');
							showPopup('BLOCKED!', 'block');
						} else {
							hitstopMs = reducedMotion ? 0 : 95;
							shockwaveOriginX = HERO_VANGUARD_X + 15;
							shockwaveColor =
								stageId === 'glacius' ? 'cyan' : stageId === 'malakor' ? 'violet' : 'amber';
							shockwaveMaxMs = 480;
							shockwaveMs = 480;
							applyHeroHurt(-56, 220);
							triggerScreenFlash(`rgba(${elem.rgb}, ${bossEnraged ? 0.38 : 0.24})`, 180);
							spawnParticles(
								26,
								HERO_VANGUARD_X + 10,
								HERO_VANGUARD_Y - 110,
								[elem.primary, elem.bright, '#ef4444', '#292524'],
								{ vxMin: -520, vxMax: 180, vyMin: -560, vyMax: -60, sizeMin: 6, sizeMax: 14 }
							);
							playBossBattleSfx(
								phase.partyDefeated ? 'partyDefeat' : bossEnraged ? 'bossEnrageSlam' : 'bossSlam',
								{ stageId }
							);
							triggerShake(bossEnraged ? 'heavy' : 'normal');
							showPopup(`-${phase.teamPenalty} pts`, 'boss');
						}
					}

					if (seqHitFired) {
						bossRecoilOffset *= Math.pow(0.004, dt / 1000);
						heroRecoilOffset *= Math.pow(0.006, dt / 1000);
					}

					if (seqElapsedMs >= 1260 && !seqCompleted) {
						seqCompleted = true;
						bossChargeOffset = 0;
						bossRecoilOffset = 0;
						heroRecoilOffset = 0;
						heroAnim = makeAnim(heroPack.idle);
						bossAnim = makeAnim(bossPack.idle);
						onSequenceComplete?.();
					}
				} else if (kind === 'meteor_rain') {
					// 3 aimed elemental meteors / frost spires / void comets striking directly on the Active Hero!
					stepAnim(bossAnim, dt);
					let impactedCount = 0;
					for (const bolt of meteors) {
						if (seqElapsedMs >= bolt.arriveAtMs && !bolt.impacted) {
							bolt.impacted = true;
							playBossBattleSfx('meteorFall', { stageId });
							const ix = phase.blockedByWard ? HERO_VANGUARD_X + 86 : HERO_VANGUARD_X;
							shockwaveOriginX = ix;
							if (phase.blockedByWard) {
								const allHit = meteors.every((m) => m.impacted);
								if (allHit) {
									wardShattered = true;
									playBossBattleSfx('wardBlock');
									triggerScreenFlash('rgba(186, 230, 253, 0.35)', 140);
									showPopup('BLOCKED!', 'block');
								}
								shockwaveColor = 'cyan';
								shockwaveMaxMs = 340;
								shockwaveMs = 340;
								spawnParticles(
									allHit ? 24 : 10,
									ix,
									HERO_VANGUARD_Y - 125,
									['#38bdf8', '#e0f2fe', elem.primary],
									{ vxMin: -280, vxMax: 300, vyMin: -420, vyMax: 80 }
								);
							} else {
								shockwaveColor =
									stageId === 'glacius' ? 'cyan' : stageId === 'malakor' ? 'violet' : 'amber';
								shockwaveMaxMs = 380;
								shockwaveMs = 380;
								applyHeroHurt(-42, 160);
								spawnParticles(
									16,
									ix,
									HERO_VANGUARD_Y - 105,
									[elem.primary, elem.bright, '#ef4444'],
									{ vxMin: -420, vxMax: 220, vyMin: -480, vyMax: -40 }
								);
								triggerShake(bossEnraged ? 'heavy' : 'normal');
								if (!seqHitFired) {
									seqHitFired = true;
									showPopup(`-${phase.teamPenalty} pts`, 'boss');
								}
							}
						}
						if (bolt.impacted) impactedCount += 1;
					}
					if (!phase.blockedByWard && impactedCount === 3 && phase.partyDefeated && !seqCastFired) {
						seqCastFired = true;
						playBossBattleSfx('partyDefeat');
					}
					heroRecoilOffset *= Math.pow(0.01, dt / 1000);
					if (seqElapsedMs >= 1240 && !seqCompleted) {
						seqCompleted = true;
						heroRecoilOffset = 0;
						heroAnim = makeAnim(heroPack.idle);
						bossAnim = makeAnim(bossPack.idle);
						onSequenceComplete?.();
					}
				} else {
					// Full-arena Energy Beam bridging Boss -> Active Hero (or stopping on Ward dome!)
					stepAnim(bossAnim, dt);
					beamChargeProgress = Math.min(1, seqElapsedMs / 380);
					if (seqElapsedMs >= 400 && seqElapsedMs <= 900) {
						beamActive = true;
						beamEndX = phase.blockedByWard ? HERO_VANGUARD_X + 125 : 0;
						if (!seqHitFired) {
							seqHitFired = true;
							if (phase.blockedByWard) {
								triggerScreenFlash('rgba(186, 230, 253, 0.3)', 160);
								showPopup('BLOCKED!', 'block');
							} else {
								applyHeroHurt(-44, 340);
								triggerScreenFlash(`rgba(${elem.rgb}, ${bossEnraged ? 0.34 : 0.2})`, 220);
								triggerShake('heavy');
								showPopup(`-${phase.teamPenalty} pts`, 'boss');
							}
						}
						beamParticleTimer -= dt;
						if (!reducedMotion && beamParticleTimer <= 0) {
							beamParticleTimer = 45;
							spawnParticles(
								4,
								phase.blockedByWard ? HERO_VANGUARD_X + 125 : HERO_VANGUARD_X,
								HERO_VANGUARD_Y - 155,
								phase.blockedByWard
									? ['#38bdf8', '#e0f2fe', elem.primary]
									: [elem.primary, elem.bright],
								{ vxMin: -320, vxMax: 320, vyMin: -320, vyMax: 320, gravity: 320 }
							);
						}
						if (phase.blockedByWard && seqElapsedMs >= 820 && !wardShattered) {
							wardShattered = true;
							playBossBattleSfx('wardBlock');
							spawnParticles(
								22,
								HERO_VANGUARD_X + 125,
								HERO_VANGUARD_Y - 150,
								['#38bdf8', '#7dd3fc', '#e0f2fe'],
								{ vxMin: -280, vxMax: 300, vyMin: -460, vyMax: 180 }
							);
						}
					} else {
						beamActive = false;
					}
					if (!phase.blockedByWard && phase.partyDefeated && seqElapsedMs >= 820 && !seqCastFired) {
						seqCastFired = true;
						playBossBattleSfx('partyDefeat');
					}
					if (seqElapsedMs >= 1220 && !seqCompleted) {
						seqCompleted = true;
						beamActive = false;
						heroRecoilOffset = 0;
						heroAnim = makeAnim(heroPack.idle);
						bossAnim = makeAnim(bossPack.idle);
						onSequenceComplete?.();
					}
				}
			} else {
				if (!heroInHurtPose) stepAnim(heroAnim, dt);
				stepAnim(bossAnim, dt);
			}

			render();
			rafId = requestAnimationFrame(tick);
		};

		rafId = requestAnimationFrame(tick);
		return () => {
			cancelled = true;
			cancelAnimationFrame(rafId);
			if (shakeTimer !== undefined) clearTimeout(shakeTimer);
			if (popupTimer !== undefined) clearTimeout(popupTimer);
		};
	});
</script>

<div
	bind:this={stageEl}
	data-testid="boss-battle.arena"
	data-attack-style={attackStyle}
	data-boss-stage={currentStage.id}
	data-active-hero={spotlightHeroId}
	class="relative mx-auto aspect-video max-h-full w-[min(100cqw,calc(100cqh*16/9))] max-w-full overflow-hidden rounded-2xl border-2 border-amber-500/45 bg-stone-950 shadow-2xl"
>
	<div
		class="relative size-full {shakeKind === 'heavy'
			? 'animate-boss-shake-heavy'
			: shakeKind === 'normal'
				? 'animate-boss-shake'
				: ''}"
	>
		<img
			src={BOSS_BATTLE_ASSETS.backdrop}
			alt={`Stage ${bossStageIndex + 1} of ${bossStageCount}: ${currentStage.name} arena`}
			class="size-full object-cover select-none"
			draggable="false"
		/>
		<canvas
			bind:this={canvasEl}
			data-testid="boss-battle.canvas"
			width="1440"
			height="810"
			class="pointer-events-none absolute inset-0 z-10 size-full"
		></canvas>
		{#if popupVisible && popupText}
			<div
				role="status"
				data-testid="boss-battle.damage-popup"
				class="animate-boss-popup pointer-events-none absolute z-20 text-[clamp(24px,4.2cqw,54px)] font-black tracking-wide drop-shadow-[0_4px_0_#1c1917] {popupKind ===
				'crit'
					? 'top-[28%] right-[16%] text-yellow-200'
					: popupKind === 'stage'
						? 'top-[24%] left-1/2 -translate-x-1/2 text-cyan-200'
						: popupKind === 'shield'
							? 'top-[30%] right-[14%] text-cyan-200'
							: popupKind === 'block'
								? 'top-[38%] left-[18%] text-sky-300'
								: popupKind === 'boss'
									? 'top-[40%] left-[18%] text-rose-400'
									: 'top-[30%] right-[18%] text-amber-200'}"
			>
				{popupText}
			</div>
		{/if}
	</div>
</div>

<style>
	@keyframes boss-shake {
		0%,
		100% {
			transform: translate(0, 0);
		}
		20% {
			transform: translate(-8px, 5px);
		}
		40% {
			transform: translate(7px, -4px);
		}
		60% {
			transform: translate(-5px, 3px);
		}
		80% {
			transform: translate(4px, -2px);
		}
	}

	@keyframes boss-shake-heavy {
		0%,
		100% {
			transform: translate(0, 0);
		}
		12% {
			transform: translate(-15px, 10px);
		}
		25% {
			transform: translate(14px, -9px);
		}
		38% {
			transform: translate(-11px, 7px);
		}
		52% {
			transform: translate(10px, -6px);
		}
		66% {
			transform: translate(-7px, 4px);
		}
		82% {
			transform: translate(5px, -3px);
		}
	}

	@keyframes boss-popup {
		0% {
			opacity: 0;
			transform: translateY(14px) scale(0.82);
		}
		18% {
			opacity: 1;
			transform: translateY(-6px) scale(1.12);
		}
		80% {
			opacity: 1;
			transform: translateY(-28px) scale(1);
		}
		100% {
			opacity: 0;
			transform: translateY(-42px) scale(0.92);
		}
	}

	.animate-boss-shake {
		animation: boss-shake 280ms ease-in-out;
	}

	.animate-boss-shake-heavy {
		animation: boss-shake-heavy 420ms ease-in-out;
	}

	.animate-boss-popup {
		animation: boss-popup 980ms ease-out forwards;
	}
</style>
