import { mirrorVox, vox, type VoxelCharacterDef } from '../voxel-kit';

const PANDA_PALETTE = {
	ink: 0x2d2a2e,
	softInk: 0x3c3637,
	fur: 0xf2e8d8,
	lightFur: 0xfbf4e7,
	eyeWhite: 0xfffaf0,
	pupil: 0x18161a,
	nose: 0x1c1a1d,
	mouth: 0x4a3c3b,
	rose: 0xcf9e91,
	blush: 0xd9a99c,
	taupe: 0xa38f7f,
	bamboo: 0x6f9564,
	bambooNode: 0x9bb583,
	bambooLeaf: 0x5f8758
} as const;

const DRAGON_PALETTE = {
	sage: 0x5e8a62,
	forest: 0x436748,
	belly: 0xe8d5a8,
	amber: 0xd99b43,
	ink: 0x221f1d,
	glint: 0xfaf6ef,
	flame: 0xd96b43,
	flameCore: 0xf0c25d
} as const;

export const FLAGSHIP_VOXEL_SPECS: Readonly<Record<'panda' | 'dragon', VoxelCharacterDef>> = {
	// DeepSeek V4.1 Flash flagship (37 boxes / 444 triangles)
	panda: {
		targetHeight: 1.0,
		maxFootprint: 0.9,
		boxes: [
			// Stubby separated legs and forward-stepped feet.
			vox(-3.85, -1.35, 0, 4.0, -2.0, 1.5, PANDA_PALETTE.ink),
			vox(1.35, 3.85, 0, 4.0, -2.0, 1.5, PANDA_PALETTE.ink),
			vox(-4.05, -1.15, 0, 1.45, 1.35, 3.25, PANDA_PALETTE.softInk),
			vox(1.15, 4.05, 0, 1.45, 1.35, 3.25, PANDA_PALETTE.softInk),
			vox(-3.6, -1.6, 0.35, 0.92, 3.15, 3.42, PANDA_PALETTE.taupe),
			vox(1.6, 3.6, 0.35, 0.92, 3.15, 3.42, PANDA_PALETTE.taupe),

			// Torso, shoulder saddle, white belly, tail.
			vox(-4.0, 4.0, 3.4, 10.0, -3.0, 2.5, PANDA_PALETTE.fur),
			vox(-4.7, 4.7, 8.3, 10.0, -3.2, 2.75, PANDA_PALETTE.ink),
			vox(-2.6, 2.6, 4.0, 9.2, 2.5, 3.15, PANDA_PALETTE.lightFur),
			vox(-1.0, 1.0, 4.8, 6.2, -3.65, -2.85, PANDA_PALETTE.lightFur),

			// Left arm gripping the bamboo.
			vox(-5.55, -4.25, 5.4, 8.9, -1.3, 1.4, PANDA_PALETTE.ink),
			vox(-5.75, -4.15, 4.25, 5.5, 0.1, 2.25, PANDA_PALETTE.softInk),

			// Vertical bamboo stalk, two raised node bands, and two stepped leaves.
			vox(-5.95, -5.15, 2.2, 12.7, 2.15, 2.95, PANDA_PALETTE.bamboo),
			vox(-6.03, -5.07, 5.55, 5.95, 2.07, 3.03, PANDA_PALETTE.bambooNode),
			vox(-6.03, -5.07, 9.05, 9.45, 2.07, 3.03, PANDA_PALETTE.bambooNode),
			vox(-6.95, -5.85, 11.55, 12.25, 2.3, 2.95, PANDA_PALETTE.bambooLeaf),
			vox(-5.9, -5.2, 11.95, 12.7, 2.9, 4.15, PANDA_PALETTE.bambooLeaf),

			// Right arm raised in a blocky wave, with a tiny paw pad.
			vox(4.4, 6.0, 8.2, 9.8, -1.3, 1.3, PANDA_PALETTE.ink),
			vox(5.0, 6.45, 9.7, 13.1, -0.9, 1.2, PANDA_PALETTE.ink),
			vox(4.85, 6.6, 13.0, 14.35, -0.8, 1.45, PANDA_PALETTE.softInk),
			vox(5.35, 6.1, 13.38, 14.0, 1.35, 1.58, PANDA_PALETTE.rose),

			// Large friendly head, stepped cream muzzle, nose, and small pixel mouth.
			vox(-4.4, 4.4, 10.0, 15.25, -3.0, 3.0, PANDA_PALETTE.fur),
			vox(-2.15, 2.15, 10.35, 12.45, 3.0, 4.05, PANDA_PALETTE.lightFur),
			vox(-0.8, 0.8, 11.65, 12.35, 3.95, 4.5, PANDA_PALETTE.nose),
			vox(-0.55, 0.55, 11.05, 11.35, 3.95, 4.28, PANDA_PALETTE.mouth),

			// Small crisp three-box pixel eyes: black patch, light eye, dark pupil.
			vox(-3.25, -1.5, 12.55, 14.35, 3.0, 3.2, PANDA_PALETTE.ink),
			vox(-2.75, -1.85, 13.15, 13.88, 3.15, 3.36, PANDA_PALETTE.eyeWhite),
			vox(-2.48, -2.08, 13.22, 13.68, 3.31, 3.46, PANDA_PALETTE.pupil),
			vox(1.5, 3.25, 12.55, 14.35, 3.0, 3.2, PANDA_PALETTE.ink),
			vox(1.85, 2.75, 13.15, 13.88, 3.15, 3.36, PANDA_PALETTE.eyeWhite),
			vox(2.08, 2.48, 13.22, 13.68, 3.31, 3.46, PANDA_PALETTE.pupil),

			// Stepped black ears with inset warm-rose inner pixels.
			vox(-4.9, -2.7, 14.35, 17.0, -1.5, 0.8, PANDA_PALETTE.ink),
			vox(2.7, 4.9, 14.35, 17.0, -1.5, 0.8, PANDA_PALETTE.ink),
			vox(-4.15, -3.25, 15.45, 16.65, 0.7, 0.98, PANDA_PALETTE.rose),
			vox(3.25, 4.15, 15.45, 16.65, 0.7, 0.98, PANDA_PALETTE.rose),

			// Muted cheek pixels.
			vox(-3.92, -3.02, 11.55, 12.05, 3.0, 3.16, PANDA_PALETTE.blush),
			vox(3.02, 3.92, 11.55, 12.05, 3.0, 3.16, PANDA_PALETTE.blush)
		]
	},

	// Gemini Helium flagship (45 boxes / 540 triangles)
	dragon: {
		targetHeight: 1.0,
		maxFootprint: 0.9,
		boxes: [
			// Feet, cream claws & stubby separated legs (6)
			...mirrorVox(1.1, 3.4, 0.0, 1.3, -1.8, 2.2, DRAGON_PALETTE.sage),
			...mirrorVox(1.4, 3.1, 0.05, 0.85, 2.2, 2.7, DRAGON_PALETTE.belly),
			...mirrorVox(1.2, 3.3, 1.3, 3.4, -1.8, 1.4, DRAGON_PALETTE.sage),

			// Torso & stepped butter-cream belly plates (4)
			vox(-3.6, 3.6, 2.8, 8.0, -2.8, 2.4, DRAGON_PALETTE.sage),
			vox(-2.5, 2.5, 3.2, 7.6, 2.4, 2.85, DRAGON_PALETTE.belly),
			vox(-2.2, 2.2, 3.9, 4.7, 2.85, 3.12, DRAGON_PALETTE.belly),
			vox(-2.2, 2.2, 5.5, 6.3, 2.85, 3.12, DRAGON_PALETTE.belly),

			// Stubby arms & cream claw hands (4)
			...mirrorVox(3.6, 4.8, 5.0, 6.5, -0.8, 1.6, DRAGON_PALETTE.sage),
			...mirrorVox(3.75, 4.65, 5.1, 6.0, 1.6, 2.1, DRAGON_PALETTE.belly),

			// Neck, head core & crown step (3)
			vox(-2.8, 2.8, 7.8, 8.9, -2.2, 2.2, DRAGON_PALETTE.sage),
			vox(-3.9, 3.9, 8.7, 13.3, -3.0, 2.8, DRAGON_PALETTE.sage),
			vox(-3.1, 3.1, 13.3, 13.9, -2.4, 2.2, DRAGON_PALETTE.sage),

			// Stepped snout, lower jaw & nostrils (4)
			vox(-2.4, 2.4, 9.0, 10.9, 2.8, 5.1, DRAGON_PALETTE.sage),
			vox(-2.1, 2.1, 8.35, 9.0, 2.8, 4.65, DRAGON_PALETTE.belly),
			...mirrorVox(0.75, 1.55, 10.1, 10.65, 5.1, 5.32, DRAGON_PALETTE.ink),

			// Crisp 2-box pixel eyes & subtle brow ridges (6)
			...mirrorVox(2.0, 3.1, 11.15, 12.25, 2.8, 3.05, DRAGON_PALETTE.ink),
			vox(-2.4, -2.06, 11.82, 12.16, 3.05, 3.18, DRAGON_PALETTE.glint),
			vox(2.7, 3.04, 11.82, 12.16, 3.05, 3.18, DRAGON_PALETTE.glint),
			...mirrorVox(1.75, 3.35, 12.35, 12.9, 2.8, 3.22, DRAGON_PALETTE.forest),

			// Orthogonal stepped amber horns (4)
			...mirrorVox(1.8, 3.2, 13.3, 14.9, -1.8, -0.4, DRAGON_PALETTE.amber),
			...mirrorVox(2.0, 3.0, 14.9, 16.0, -2.4, -1.0, DRAGON_PALETTE.amber),

			// Dorsal ridge blocks along head crest & spine (4)
			vox(-0.6, 0.6, 13.9, 14.9, -1.3, 0.1, DRAGON_PALETTE.amber),
			vox(-0.6, 0.6, 10.8, 12.6, -3.9, -3.0, DRAGON_PALETTE.amber),
			vox(-0.6, 0.6, 8.0, 9.6, -3.3, -2.2, DRAGON_PALETTE.amber),
			vox(-0.6, 0.6, 5.4, 6.9, -3.8, -2.8, DRAGON_PALETTE.amber),

			// Orthogonal stepped pixel wings (6)
			...mirrorVox(1.8, 4.2, 5.8, 7.6, -3.7, -2.8, DRAGON_PALETTE.forest),
			...mirrorVox(3.8, 5.6, 6.4, 8.8, -4.2, -3.2, DRAGON_PALETTE.amber),
			...mirrorVox(5.0, 6.6, 7.6, 10.2, -4.5, -3.6, DRAGON_PALETTE.forest),

			// Stepped tail & tiny pixel flame (4)
			vox(-1.7, 1.7, 2.9, 4.9, -4.9, -2.8, DRAGON_PALETTE.sage),
			vox(-1.05, 1.05, 3.6, 5.1, -6.5, -4.9, DRAGON_PALETTE.forest),
			vox(-0.85, 0.85, 4.5, 6.3, -7.5, -6.2, DRAGON_PALETTE.flame),
			vox(-0.45, 0.45, 6.0, 7.1, -7.25, -6.55, DRAGON_PALETTE.flameCore)
		]
	}
};
