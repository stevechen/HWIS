import * as THREE from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { UNLOCKABLE_CLASSROOM_CHARACTERS } from '../../../src/convex/shared/esl_classroom_characters';
import {
	ClipSequenceController,
	QUIRKY_CLIP_SEQUENCES,
	sampleQuirkyHeroMotion
} from '../../../src/lib/esl/classroom-characters/clip-sequence-controller';
import {
	SPECIAL_HERO_IDS,
	applySelectedHeroMotion,
	applyStandardShowcaseMotion,
	captureRest,
	resetHeroRigRest,
	servoStep,
	type EmissivePulseRef,
	type HeroRigRefs
} from '../../../src/lib/esl/classroom-characters/hero-rig';
import {
	getSelectedClipEndHoldSec,
	getThumbnailPoseConfig,
	prepareLoadedGlbTemplate
} from '../../../src/lib/esl/classroom-characters/procedural-models';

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

function makePulseRef(color = 0x38bdf8, intensity = 0.5): EmissivePulseRef {
	const mat = new THREE.MeshStandardMaterial({
		color,
		emissive: color,
		emissiveIntensity: intensity
	});
	return { mat, baseIntensity: intensity, baseColor: color, baseEmissive: color };
}

function expectFiniteDelta(
	delta: ReturnType<typeof applySelectedHeroMotion>,
	requireMotion = true
) {
	for (const value of Object.values(delta)) {
		expect(Number.isFinite(value)).toBe(true);
	}
	if (requireMotion) {
		const magnitude =
			Math.abs(delta.offsetY) +
			Math.abs(delta.rotX) +
			Math.abs(delta.rotY) +
			Math.abs(delta.rotZ) +
			Math.abs(delta.scaleX) +
			Math.abs(delta.scaleY) +
			Math.abs(delta.scaleZ);
		expect(magnitude).toBeGreaterThan(0);
	}
}

describe('esl classroom hero-rig & clip-sequence-controller', () => {
	it('tracks all 28 unlockable special heroes', () => {
		expect(SPECIAL_HERO_IDS.size).toBe(UNLOCKABLE_CLASSROOM_CHARACTERS.length);
		expect(SPECIAL_HERO_IDS.size).toBe(28);
		expect(SPECIAL_HERO_IDS.has('bunny_duo')).toBe(false);
		expect(SPECIAL_HERO_IDS.has('gecko_buddy')).toBe(false);
		expect(SPECIAL_HERO_IDS.has('king_crab')).toBe(false);
	});

	it('produces smooth-stepped servo dwells and transitions', () => {
		const targets = [-0.4, 0, 0.4, 0];
		expect(servoStep(0.1, 4.0, targets)).toBeCloseTo(-0.4, 4);
		expect(servoStep(0.4, 4.0, targets)).toBeCloseTo(-0.4, 4);
		const mid = servoStep(0.75, 4.0, targets);
		expect(mid).toBeGreaterThan(-0.4);
		expect(mid).toBeLessThan(0);
		expect(servoStep(2.2, 4.0, targets)).toBeCloseTo(0.4, 4);
	});

	it('drives ClipSequenceController crossfades, speed multipliers, stop decay, and reduced motion', () => {
		const root = new THREE.Group();
		const mixer = new THREE.AnimationMixer(root);
		const idleClip = new THREE.AnimationClip('Idle_A', 0.42, []);
		const flyClip = new THREE.AnimationClip('Fly', 0.42, []);

		const ctrl = ClipSequenceController.create({
			THREE,
			mixer,
			animations: [idleClip, flyClip],
			sequence: QUIRKY_CLIP_SEQUENCES.sparrow
		});
		expect(ctrl).not.toBeNull();
		ctrl!.start(0.1);
		expect(ctrl!.isRunning).toBe(true);
		ctrl!.update(0.12);
		expect(ctrl!.view.gain).toBe(1);
		expect(ctrl!.view.beatIndex).toBe(0);

		// Advance past Idle_A (0.55s) into Fly beat with active crossfade
		ctrl!.update(0.5);
		expect(ctrl!.view.beatIndex).toBe(1);
		expect(ctrl!.view.previousBeatIndex).toBe(0);
		ctrl!.setSpeedMultiplier(1.5);
		ctrl!.update(0.3);
		expect(ctrl!.view.blend).toBe(1);
		expect(ctrl!.view.previousBeatIndex).toBe(-1);

		// Smooth stop decays gain cleanly to 0
		ctrl!.stop(0.2);
		ctrl!.update(0.1);
		expect(ctrl!.view.gain).toBeGreaterThan(0);
		expect(ctrl!.view.gain).toBeLessThan(1);
		ctrl!.update(0.15);
		expect(ctrl!.view.gain).toBe(0);
		expect(ctrl!.isActive).toBe(false);

		// Reduced motion disables start cleanly
		ctrl!.setReducedMotion(true);
		ctrl!.start(0.1);
		expect(ctrl!.isRunning).toBe(false);
		expect(ctrl!.view.gain).toBe(0);

		ctrl!.dispose();
		mixer.stopAllAction();
		mixer.uncacheRoot(root);
	});

	it('samples Quirky root motion cleanly (sparrow flight, fish buoyancy, grounded zeros)', () => {
		const sparrowFly = sampleQuirkyHeroMotion('sparrow', 1.8, true);
		expect(sparrowFly).not.toBeNull();
		expect(sparrowFly!.offsetY).toBeGreaterThan(0.28);

		const herringSwim = sampleQuirkyHeroMotion('herring', 0.5, true);
		expect(herringSwim!.offsetY).toBeGreaterThan(0.05);
		const inkfishSwim = sampleQuirkyHeroMotion('inkfish', 0.5, true);
		expect(inkfishSwim!.offsetY).toBeGreaterThan(0.05);

		// Inkfish vertical jet propulsion stays phase-locked to the 10/24s stroke cycle at 0.5x
		const inkPeak = sampleQuirkyHeroMotion('inkfish', 0.0, true);
		const inkTrough = sampleQuirkyHeroMotion('inkfish', 10 / 24, true);
		expect(inkPeak!.offsetY).toBeGreaterThan(inkTrough!.offsetY + 0.03);

		// Samurai hold & posed thumbnail config
		expect(getSelectedClipEndHoldSec('samurai')).toBe(2.0);
		expect(getThumbnailPoseConfig('samurai')).toEqual({ clip: 'attack', time: 0.75 });
		expect(getSelectedClipEndHoldSec('mini_knight')).toBe(0);
		expect(getThumbnailPoseConfig('retro_bot')).toBeNull();

		const taipanWeave = sampleQuirkyHeroMotion('taipan', 2.0, true);
		expect(taipanWeave!.offsetY).toBe(0);
		expect(Math.abs(taipanWeave!.rotY)).toBeGreaterThan(0);

		for (const id of ['pudu', 'muskrat', 'colobus', 'quirky_gecko']) {
			const grounded = sampleQuirkyHeroMotion(id, 1.5, true);
			expect(grounded).toEqual({
				offsetY: 0,
				rotX: 0,
				rotY: 0,
				rotZ: 0,
				scaleX: 0,
				scaleY: 0,
				scaleZ: 0
			});
		}
	});

	it('animates spider quaternion gait, max_bot local-Z servos + multi-phase lights, and resets cleanly', () => {
		// Spider Bot: quaternion sweep (local X) + lift (local Z) + eye scan (local Z) + blink (local X)
		const spiderRig = makeEmptyRig();
		const hip = new THREE.Object3D();
		const knee = new THREE.Object3D();
		const eyelid = new THREE.Object3D();
		const eye = new THREE.Object3D();
		const facePulse = makePulseRef(0xffffff, 1.0);
		spiderRig.spiderLegs.push({
			hip: captureRest(hip),
			knee: captureRest(knee),
			side: 1,
			phaseOffset: 0
		});
		spiderRig.spiderEyelidL = captureRest(eyelid);
		spiderRig.spiderEyeL = captureRest(eye);
		spiderRig.spiderFaceMats.push(facePulse);

		const spiderDelta = applySelectedHeroMotion('spider_bot', spiderRig, 2.75, false);
		expectFiniteDelta(spiderDelta);
		expect(spiderDelta.offsetY).toBe(0);
		expect(hip.quaternion.equals(spiderRig.spiderLegs[0].hip!.quat)).toBe(false);
		expect(knee.quaternion.equals(spiderRig.spiderLegs[0].knee!.quat)).toBe(false);
		expect(eyelid.quaternion.equals(spiderRig.spiderEyelidL!.quat)).toBe(false);
		expect(eye.quaternion.equals(spiderRig.spiderEyeL!.quat)).toBe(false);

		// Max Bot: local-Z head nod & arm swings + multi-phase status lights + scanner ring
		const maxRig = makeEmptyRig();
		const maxHead = new THREE.Object3D();
		const maxArmL = new THREE.Object3D();
		const eyePulse = makePulseRef(0x38bdf8, 1.0);
		const bodyPulse = makePulseRef(0x7dd3fc, 0.5);
		const ringMat = new THREE.MeshBasicMaterial({ opacity: 0 });
		maxRig.maxHead = captureRest(maxHead);
		maxRig.maxArmL = captureRest(maxArmL);
		maxRig.maxEyeMats.push(eyePulse);
		maxRig.maxBodyMats.push(bodyPulse);
		maxRig.accentRing = {
			mesh: new THREE.Mesh(new THREE.RingGeometry(0.3, 0.4, 8), ringMat),
			mat: ringMat,
			baseY: 0.03
		};
		const maxDelta = applySelectedHeroMotion('max_bot', maxRig, 3.5, false);
		expect(maxDelta.offsetY).toBe(0);
		expect(maxHead.quaternion.equals(maxRig.maxHead!.quat)).toBe(false);
		expect(maxArmL.quaternion.equals(maxRig.maxArmL!.quat)).toBe(false);
		expect(maxRig.accentRing.mesh.visible).toBe(true);
		expect(bodyPulse.mat.emissiveIntensity).toBeGreaterThan(0.5);
		// Mode 2 (t=3.5 => floor(3.5/1.4)=2): amber pulse (0xfbbf24)
		expect(eyePulse.mat.emissive.getHex()).toBe(0xfbbf24);

		// Grounded robots & critters (no bouncing)
		for (const id of [
			'cyber_bot',
			'retro_bot',
			'rig_bot',
			'skeleton',
			'blue_monster',
			'utility_robot'
		]) {
			const d = applySelectedHeroMotion(id, makeEmptyRig(), 0.35, false);
			expectFiniteDelta(d, id !== 'retro_bot' && id !== 'cyber_bot' && id !== 'utility_robot');
			expect(d.offsetY).toBe(0);
		}

		// Retro Bot articulates directly on head/arms/visor refs with zero root bounce
		const retroRig = makeEmptyRig();
		const retroHead = new THREE.Object3D();
		const retroArms = new THREE.Object3D();
		const retroFace = makePulseRef(0x38bdf8, 1.0);
		retroRig.retroHead = captureRest(retroHead);
		retroRig.retroArms = captureRest(retroArms);
		retroRig.retroFaceMats.push(retroFace);
		expect(applySelectedHeroMotion('retro_bot', retroRig, 0.35, false).offsetY).toBe(0);
		expect(retroHead.quaternion.equals(retroRig.retroHead!.quat)).toBe(false);
		expect(retroArms.quaternion.equals(retroRig.retroArms!.quat)).toBe(false);
		expect(retroFace.mat.emissiveIntensity).toBeGreaterThan(0.5);

		// Smooth hoverers
		expect(
			applySelectedHeroMotion('space_alien', makeEmptyRig(), 0.4, false).offsetY
		).toBeGreaterThan(0.1);
		expect(
			applySelectedHeroMotion('mini_robo', makeEmptyRig(), 0.4, false).offsetY
		).toBeGreaterThan(0.1);
		expect(
			applySelectedHeroMotion('goofy_green', makeEmptyRig(), 0.4, true).offsetY
		).toBeGreaterThan(0.05);

		// Reset restores exact rest quaternions, emissive intensities, and ring visibility
		resetHeroRigRest(spiderRig);
		expect(hip.quaternion.equals(spiderRig.spiderLegs[0].hip!.quat)).toBe(true);
		expect(eyelid.quaternion.equals(spiderRig.spiderEyelidL!.quat)).toBe(true);
		expect(facePulse.mat.emissiveIntensity).toBe(1.0);
		resetHeroRigRest(maxRig);
		expect(maxHead.quaternion.equals(maxRig.maxHead!.quat)).toBe(true);
		expect(maxRig.accentRing.mesh.visible).toBe(false);
		expect(eyePulse.mat.emissiveIntensity).toBe(1.0);
		expect(bodyPulse.mat.emissiveIntensity).toBe(0.5);
		resetHeroRigRest(retroRig);
		expect(retroHead.quaternion.equals(retroRig.retroHead!.quat)).toBe(true);
		expect(retroArms.quaternion.equals(retroRig.retroArms!.quat)).toBe(true);
		expect(retroFace.mat.emissiveIntensity).toBe(1.0);

		expectFiniteDelta(applyStandardShowcaseMotion(0.35));

		facePulse.mat.dispose();
		eyePulse.mat.dispose();
		bodyPulse.mat.dispose();
		retroFace.mat.dispose();
		ringMat.dispose();
		maxRig.accentRing.mesh.geometry.dispose();
	});

	it('animates skeleton head-catch, rig_bot joints/eyes, blue_monster wave, mini_robo, space_alien, and retro_bot', () => {
		// Skeleton: skull drops fast nearly straight down to belly while elbows bend inward & catch
		const skelRig = makeEmptyRig();
		const skull = new THREE.Object3D();
		skull.position.set(0, 2.25, 0);
		const skelArmL = new THREE.Object3D();
		const skelForearmL = new THREE.Object3D();
		const skelArmR = new THREE.Object3D();
		const skelForearmR = new THREE.Object3D();
		skelRig.skelSkull = captureRest(skull);
		skelRig.skelArmL = captureRest(skelArmL);
		skelRig.skelForearmL = captureRest(skelForearmL);
		skelRig.skelArmR = captureRest(skelArmR);
		skelRig.skelForearmR = captureRest(skelForearmR);
		const skelDelta = applySelectedHeroMotion('skeleton', skelRig, 1.05, false);
		expect(skelDelta.offsetY).toBe(0);
		expect(skull.position.y).toBeLessThan(1.3);
		expect(skull.position.z).toBeGreaterThan(0.35);
		expect(skelArmL.quaternion.equals(skelRig.skelArmL!.quat)).toBe(false);
		expect(skelForearmL.quaternion.equals(skelRig.skelForearmL!.quat)).toBe(false);
		expect(skelArmR.quaternion.equals(skelRig.skelArmR!.quat)).toBe(false);
		expect(skelForearmR.quaternion.equals(skelRig.skelForearmR!.quat)).toBe(false);
		// Mid-placement (t=2.25): skull rises while arms stay raised holding it (not thrown)
		applySelectedHeroMotion('skeleton', skelRig, 2.25, false);
		expect(skull.position.y).toBeGreaterThan(1.4);
		expect(skull.position.y).toBeLessThan(2.25);
		expect(skelArmR.rotation.x).toBeLessThan(-0.7);
		// Two-handed twist left (t=3.16) & twist right (t=3.74) once seated on neck
		applySelectedHeroMotion('skeleton', skelRig, 3.16, false);
		expect(skull.position.y).toBeGreaterThan(2.15);
		expect(Math.abs(skull.position.z)).toBeLessThan(0.05);
		expect(skull.rotation.y).toBeLessThan(-0.25);
		expect(Math.abs(skelArmL.rotation.x - skelArmR.rotation.x)).toBeGreaterThan(0.2);
		applySelectedHeroMotion('skeleton', skelRig, 3.74, false);
		expect(skull.position.y).toBeGreaterThan(2.15);
		expect(Math.abs(skull.position.z)).toBeLessThan(0.05);
		expect(skull.rotation.y).toBeGreaterThan(0.25);
		expect(Math.abs(skelArmL.rotation.x - skelArmR.rotation.x)).toBeGreaterThan(0.2);
		resetHeroRigRest(skelRig);
		expect(skull.position.y).toBeCloseTo(2.25, 5);
		expect(skull.position.z).toBeCloseTo(0, 5);
		expect(skull.quaternion.equals(skelRig.skelSkull!.quat)).toBe(true);
		expect(skelArmL.quaternion.equals(skelRig.skelArmL!.quat)).toBe(true);
		expect(skelArmR.quaternion.equals(skelRig.skelArmR!.quat)).toBe(true);
		expect(skelForearmL.quaternion.equals(skelRig.skelForearmL!.quat)).toBe(true);

		// Vintage Bot (rig_bot): head, eyes, shoulders, elbows, thumbs/fingers, legs articulate & reset
		const vintageRig = makeEmptyRig();
		const rigHead = new THREE.Object3D();
		const rigEyeL = new THREE.Object3D();
		const rigEyeR = new THREE.Object3D();
		const rigArmR = new THREE.Object3D();
		const rigForearmR = new THREE.Object3D();
		const rigThumbR = new THREE.Object3D();
		const rigFingerFrontR = new THREE.Object3D();
		const rigFingerBackR = new THREE.Object3D();
		const rigArmL = new THREE.Object3D();
		const rigForearmL = new THREE.Object3D();
		const rigThumbL = new THREE.Object3D();
		const rigFingerFrontL = new THREE.Object3D();
		const rigFingerBackL = new THREE.Object3D();
		const rigLegL = new THREE.Object3D();
		const rigLegR = new THREE.Object3D();
		vintageRig.rigHead = captureRest(rigHead);
		vintageRig.rigEyeL = captureRest(rigEyeL);
		vintageRig.rigEyeR = captureRest(rigEyeR);
		vintageRig.rigArmR = captureRest(rigArmR);
		vintageRig.rigForearmR = captureRest(rigForearmR);
		vintageRig.rigThumbR = captureRest(rigThumbR);
		vintageRig.rigFingerFrontR = captureRest(rigFingerFrontR);
		vintageRig.rigFingerBackR = captureRest(rigFingerBackR);
		vintageRig.rigArmL = captureRest(rigArmL);
		vintageRig.rigForearmL = captureRest(rigForearmL);
		vintageRig.rigThumbL = captureRest(rigThumbL);
		vintageRig.rigFingerFrontL = captureRest(rigFingerFrontL);
		vintageRig.rigFingerBackL = captureRest(rigFingerBackL);
		vintageRig.rigLegL = captureRest(rigLegL);
		vintageRig.rigLegR = captureRest(rigLegR);
		expect(applySelectedHeroMotion('rig_bot', vintageRig, 2.9, false).offsetY).toBe(0);
		expect(rigHead.quaternion.equals(vintageRig.rigHead!.quat)).toBe(false);
		expect(rigEyeL.quaternion.equals(vintageRig.rigEyeL!.quat)).toBe(false);
		expect(rigEyeR.quaternion.equals(vintageRig.rigEyeR!.quat)).toBe(false);
		expect(rigArmR.quaternion.equals(vintageRig.rigArmR!.quat)).toBe(false);
		expect(rigForearmR.quaternion.equals(vintageRig.rigForearmR!.quat)).toBe(false);
		expect(rigThumbR.quaternion.equals(vintageRig.rigThumbR!.quat)).toBe(false);
		expect(rigFingerFrontR.quaternion.equals(vintageRig.rigFingerFrontR!.quat)).toBe(false);
		expect(rigFingerBackR.quaternion.equals(vintageRig.rigFingerBackR!.quat)).toBe(false);
		expect(rigArmL.quaternion.equals(vintageRig.rigArmL!.quat)).toBe(false);
		expect(rigForearmL.quaternion.equals(vintageRig.rigForearmL!.quat)).toBe(false);
		expect(rigThumbL.quaternion.equals(vintageRig.rigThumbL!.quat)).toBe(false);
		expect(rigFingerFrontL.quaternion.equals(vintageRig.rigFingerFrontL!.quat)).toBe(false);
		expect(rigFingerBackL.quaternion.equals(vintageRig.rigFingerBackL!.quat)).toBe(false);
		expect(rigLegL.quaternion.equals(vintageRig.rigLegL!.quat)).toBe(false);
		resetHeroRigRest(vintageRig);
		expect(rigEyeL.quaternion.equals(vintageRig.rigEyeL!.quat)).toBe(true);
		expect(rigForearmR.quaternion.equals(vintageRig.rigForearmR!.quat)).toBe(true);
		expect(rigThumbR.quaternion.equals(vintageRig.rigThumbR!.quat)).toBe(true);
		expect(rigFingerFrontL.quaternion.equals(vintageRig.rigFingerFrontL!.quat)).toBe(true);

		// Cyber Bot: ED-209 reverse-joint bipedal stomp with weight shift, IK knee tuck & flat feet
		const cyberRig = makeEmptyRig();
		const cyberPelvis = new THREE.Object3D();
		cyberPelvis.position.set(0, 1.2209, 0.002);
		const cyberTurret = new THREE.Object3D();
		const cyberLegL = new THREE.Object3D();
		cyberLegL.position.set(-0.7569, 0, 0);
		const cyberShinL = new THREE.Object3D();
		cyberShinL.position.set(-0.0083, -0.4649, -1.1949);
		const cyberFootL = new THREE.Object3D();
		cyberFootL.position.set(0, -0.6405, 0.5565);
		const cyberLegR = new THREE.Object3D();
		cyberLegR.position.set(0.7569, 0, 0);
		const cyberShinR = new THREE.Object3D();
		cyberShinR.position.set(0.0083, -0.4649, -1.1949);
		const cyberFootR = new THREE.Object3D();
		cyberFootR.position.set(0, -0.6405, 0.5565);
		cyberRig.cyberPelvis = captureRest(cyberPelvis);
		cyberRig.cyberTurret = captureRest(cyberTurret);
		cyberRig.cyberLegL = captureRest(cyberLegL);
		cyberRig.cyberShinL = captureRest(cyberShinL);
		cyberRig.cyberFootL = captureRest(cyberFootL);
		cyberRig.cyberLegR = captureRest(cyberLegR);
		cyberRig.cyberShinR = captureRest(cyberShinR);
		cyberRig.cyberFootR = captureRest(cyberFootR);
		// Swing lift (t=0.42 => s≈0.47, right leg planted, left leg tucked up & forward)
		expect(applySelectedHeroMotion('cyber_bot', cyberRig, 0.42, false).offsetY).toBe(0);
		expect(cyberPelvis.position.x).toBeGreaterThan(0);
		expect(cyberTurret.quaternion.equals(cyberRig.cyberTurret!.quat)).toBe(false);
		expect(cyberLegL.quaternion.equals(cyberRig.cyberLegL!.quat)).toBe(false);
		expect(cyberShinL.rotation.x).toBeLessThan(-0.1);
		expect(cyberFootL.quaternion.equals(cyberRig.cyberFootL!.quat)).toBe(false);
		expect(cyberLegR.quaternion.equals(cyberRig.cyberLegR!.quat)).toBe(false);
		// Stomp impact compression (t=0.80 => s≈0.89, heavy downward chassis dip)
		expect(applySelectedHeroMotion('cyber_bot', cyberRig, 0.8, false).offsetY).toBe(0);
		expect(cyberPelvis.position.y).toBeLessThan(cyberRig.cyberPelvis!.posY - 0.2);
		resetHeroRigRest(cyberRig);
		expect(cyberPelvis.position.x).toBeCloseTo(cyberRig.cyberPelvis!.posX, 5);
		expect(cyberPelvis.position.y).toBeCloseTo(cyberRig.cyberPelvis!.posY, 5);
		expect(cyberLegL.quaternion.equals(cyberRig.cyberLegL!.quat)).toBe(true);
		expect(cyberShinL.quaternion.equals(cyberRig.cyberShinL!.quat)).toBe(true);
		expect(cyberFootL.quaternion.equals(cyberRig.cyberFootL!.quat)).toBe(true);

		// Blue Monster: forward gentle wave, blinks, grins & resets
		const blueRig = makeEmptyRig();
		const blueArmR = new THREE.Object3D();
		const blueEyeL = new THREE.Object3D();
		const blueMouth = new THREE.Object3D();
		blueRig.blueArmR = captureRest(blueArmR);
		blueRig.blueEyeL = captureRest(blueEyeL);
		blueRig.blueMouth = captureRest(blueMouth);
		expect(applySelectedHeroMotion('blue_monster', blueRig, 2.94, false).offsetY).toBe(0);
		expect(blueArmR.quaternion.equals(blueRig.blueArmR!.quat)).toBe(false);
		expect(blueEyeL.scale.y).toBeLessThan(0.5);
		expect(blueMouth.scale.x).toBeGreaterThanOrEqual(1);
		resetHeroRigRest(blueRig);
		expect(blueEyeL.scale.y).toBeCloseTo(1, 5);
		expect(blueMouth.scale.x).toBeCloseTo(1, 5);

		// Mini Robo: head tilt, arm wave, expressive visor eyes/smile blink & reset
		const miniRig = makeEmptyRig();
		const mrHead = new THREE.Object3D();
		const mrArmR = new THREE.Object3D();
		const mrArmL = new THREE.Object3D();
		const mrEyeL = new THREE.Object3D();
		const mrSmile = new THREE.Object3D();
		const mrFaceMat = makePulseRef(0x38bdf8, 0.5);
		miniRig.miniRoboHead = captureRest(mrHead);
		miniRig.miniRoboArmR = captureRest(mrArmR);
		miniRig.miniRoboArmL = captureRest(mrArmL);
		miniRig.miniRoboEyeL = captureRest(mrEyeL);
		miniRig.miniRoboSmile = captureRest(mrSmile);
		miniRig.miniRoboFaceMats.push(mrFaceMat);
		expect(applySelectedHeroMotion('mini_robo', miniRig, 3.12, false).offsetY).toBeGreaterThan(
			0.05
		);
		expect(mrHead.quaternion.equals(miniRig.miniRoboHead!.quat)).toBe(false);
		expect(mrArmR.quaternion.equals(miniRig.miniRoboArmR!.quat)).toBe(false);
		expect(mrArmL.quaternion.equals(miniRig.miniRoboArmL!.quat)).toBe(false);
		expect(mrEyeL.scale.y).toBeLessThan(0.5);
		expect(mrFaceMat.mat.emissiveIntensity).toBeGreaterThan(0.5);
		resetHeroRigRest(miniRig);
		expect(mrArmR.quaternion.equals(miniRig.miniRoboArmR!.quat)).toBe(true);
		expect(mrEyeL.scale.y).toBeCloseTo(1, 5);
		expect(mrFaceMat.mat.emissiveIntensity).toBeCloseTo(0.5, 5);
		mrFaceMat.mat.dispose();

		// Space Alien: unified antenna, two-arm wave, blink, orb glow & reset
		const alienRig = makeEmptyRig();
		const alArmR = new THREE.Object3D();
		const alArmL = new THREE.Object3D();
		const alAnt = new THREE.Object3D();
		const alEyeL = new THREE.Object3D();
		const orbMat = makePulseRef(0x4ade80, 0.4);
		alienRig.alienArmR = captureRest(alArmR);
		alienRig.alienArmL = captureRest(alArmL);
		alienRig.alienAntenna = captureRest(alAnt);
		alienRig.alienEyeL = captureRest(alEyeL);
		alienRig.alienOrbMats.push(orbMat);
		expect(applySelectedHeroMotion('space_alien', alienRig, 2.9, false).offsetY).toBeGreaterThan(
			0.1
		);
		expect(alArmR.quaternion.equals(alienRig.alienArmR!.quat)).toBe(false);
		expect(alArmL.quaternion.equals(alienRig.alienArmL!.quat)).toBe(false);
		expect(alAnt.quaternion.equals(alienRig.alienAntenna!.quat)).toBe(false);
		expect(alEyeL.scale.y).toBeLessThan(0.5);
		expect(orbMat.mat.emissiveIntensity).toBeGreaterThan(0.4);
		resetHeroRigRest(alienRig);
		expect(alEyeL.scale.y).toBeCloseTo(1, 5);
		expect(orbMat.mat.emissiveIntensity).toBeCloseTo(0.4, 5);

		// Retro Bot: new upright 3-level rig waves, turns head, blinks CRT eyes & resets
		const retroNewRig = makeEmptyRig();
		const rHead = new THREE.Object3D();
		const rArmR = new THREE.Object3D();
		const rForearmR = new THREE.Object3D();
		const rHandR = new THREE.Object3D();
		const rEyeL = new THREE.Object3D();
		const rEyeMat = makePulseRef(0x38bdf8, 0.8);
		retroNewRig.retroHead = captureRest(rHead);
		retroNewRig.retroArmR = captureRest(rArmR);
		retroNewRig.retroForearmR = captureRest(rForearmR);
		retroNewRig.retroHandR = captureRest(rHandR);
		retroNewRig.retroEyeL = captureRest(rEyeL);
		retroNewRig.retroEyeMats.push(rEyeMat);
		expect(applySelectedHeroMotion('retro_bot', retroNewRig, 3.04, false).offsetY).toBe(0);
		expect(rHead.quaternion.equals(retroNewRig.retroHead!.quat)).toBe(false);
		expect(rArmR.quaternion.equals(retroNewRig.retroArmR!.quat)).toBe(false);
		expect(rForearmR.quaternion.equals(retroNewRig.retroForearmR!.quat)).toBe(false);
		expect(rHandR.quaternion.equals(retroNewRig.retroHandR!.quat)).toBe(false);
		expect(rEyeL.scale.y).toBeLessThan(0.5);
		expect(rEyeMat.mat.emissiveIntensity).toBeGreaterThan(0.8);
		resetHeroRigRest(retroNewRig);
		expect(rEyeL.scale.y).toBeCloseTo(1, 5);
		expect(rForearmR.quaternion.equals(retroNewRig.retroForearmR!.quat)).toBe(true);
		expect(rEyeMat.mat.emissiveIntensity).toBeCloseTo(0.8, 5);

		orbMat.mat.dispose();
		rEyeMat.mat.dispose();
	});

	it('enlarges flamingo width and height while staying centered and grounded', () => {
		const scene = new THREE.Group();
		const geom = new THREE.BoxGeometry(0.215, 1.02, 0.538);
		const mat = new THREE.MeshBasicMaterial();
		const mesh = new THREE.Mesh(geom, mat);
		mesh.position.set(0.1, 0.25, -0.05);
		scene.add(mesh);

		const prepared = prepareLoadedGlbTemplate(THREE, 'flamingo', { scene, animations: [] });
		prepared.root.updateMatrixWorld(true);
		const box = new THREE.Box3().setFromObject(prepared.root);
		const size = new THREE.Vector3();
		box.getSize(size);
		expect(size.y).toBeCloseTo(1.18, 2);
		expect(size.x).toBeGreaterThan(0.34);
		expect(box.min.y).toBeCloseTo(0, 4);

		geom.dispose();
		mat.dispose();
	});

	it('animates utility_robot head scan, zooming eye, dual drills, weld sparks, and resets cleanly', () => {
		const rig = makeEmptyRig();
		const pelvis = new THREE.Object3D();
		const head = new THREE.Object3D();
		const eye = new THREE.Object3D();
		const armL = new THREE.Object3D();
		const armR = new THREE.Object3D();
		const foreL = new THREE.Object3D();
		const foreR = new THREE.Object3D();
		const toolL = new THREE.Object3D();
		const toolR = new THREE.Object3D();
		const drillL = new THREE.Object3D();
		const drillR = new THREE.Object3D();
		const eyePulse = makePulseRef(0xef4444, 0.45);
		const sparkMatL = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
		const sparkMatR = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
		const sparkGeom = new THREE.OctahedronGeometry(1, 0);
		const sparkL = new THREE.Mesh(sparkGeom, sparkMatL);
		const sparkR = new THREE.Mesh(sparkGeom, sparkMatR);
		sparkL.visible = false;
		sparkR.visible = false;

		rig.utilityPelvis = captureRest(pelvis);
		rig.utilityHead = captureRest(head);
		rig.utilityEye = captureRest(eye);
		rig.utilityArmL = captureRest(armL);
		rig.utilityArmR = captureRest(armR);
		rig.utilityForearmL = captureRest(foreL);
		rig.utilityForearmR = captureRest(foreR);
		rig.utilityToolL = captureRest(toolL);
		rig.utilityToolR = captureRest(toolR);
		rig.utilityDrillL = captureRest(drillL);
		rig.utilityDrillR = captureRest(drillR);
		rig.utilityEyeMats.push(eyePulse);
		rig.utilitySparkL = sparkL;
		rig.utilitySparkR = sparkR;
		rig.utilitySparkMatL = sparkMatL;
		rig.utilitySparkMatR = sparkMatR;

		const delta = applySelectedHeroMotion('utility_robot', rig, 2.0, false);
		expect(delta.offsetY).toBe(0);
		expect(pelvis.position.y).toBeLessThan(-0.9);
		expect(head.quaternion.equals(rig.utilityHead!.quat)).toBe(false);
		expect(eye.scale.x).toBeGreaterThan(1.0);
		expect(eyePulse.mat.emissiveIntensity).toBeGreaterThan(1.5);
		expect(foreL.quaternion.equals(rig.utilityForearmL!.quat)).toBe(false);
		expect(toolR.quaternion.equals(rig.utilityToolR!.quat)).toBe(false);
		expect(drillL.quaternion.equals(rig.utilityDrillL!.quat)).toBe(false);
		expect(drillR.quaternion.equals(rig.utilityDrillR!.quat)).toBe(false);
		expect(sparkL.visible || sparkR.visible).toBe(true);

		resetHeroRigRest(rig);
		expect(pelvis.position.y).toBeCloseTo(rig.utilityPelvis!.posY, 5);
		expect(head.quaternion.equals(rig.utilityHead!.quat)).toBe(true);
		expect(eye.scale.x).toBeCloseTo(1, 5);
		expect(eyePulse.mat.emissiveIntensity).toBeCloseTo(0.45, 5);
		expect(drillL.quaternion.equals(rig.utilityDrillL!.quat)).toBe(true);
		expect(sparkL.visible).toBe(false);
		expect(sparkR.visible).toBe(false);

		eyePulse.mat.dispose();
		sparkGeom.dispose();
		sparkMatL.dispose();
		sparkMatR.dispose();
	});
});
