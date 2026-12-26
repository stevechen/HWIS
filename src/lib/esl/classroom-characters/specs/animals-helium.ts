import { mirrorVox, vox, type VoxelCharacterDef } from '../voxel-kit';

export const HELIUM_ANIMAL_SPECS: Readonly<Record<string, VoxelCharacterDef>> = {
	dino: {
		targetHeight: 1.0,
		maxFootprint: 0.9,
		boxes: [
			// Feet & claws (grounded at Y = 0)
			...mirrorVox(0.08, 0.28, 0.0, 0.1, -0.06, 0.24, 0x3b7752),
			...mirrorVox(0.1, 0.22, 0.0, 0.05, 0.24, 0.28, 0xf0e7d0),
			// Thighs
			...mirrorVox(0.09, 0.26, 0.1, 0.24, -0.08, 0.14, 0x4d9468),
			// Torso & upper chest/neck
			vox(-0.24, 0.24, 0.2, 0.56, -0.18, 0.18, 0x4d9468),
			vox(-0.2, 0.2, 0.54, 0.64, -0.14, 0.18, 0x4d9468),
			// Cream belly plates (proud of +Z = 0.18)
			vox(-0.16, 0.16, 0.22, 0.32, 0.18, 0.22, 0xe2d2ab),
			vox(-0.15, 0.15, 0.34, 0.44, 0.18, 0.22, 0xefe4c8),
			vox(-0.13, 0.13, 0.46, 0.55, 0.18, 0.22, 0xefe4c8),
			// Tiny front arms
			...mirrorVox(0.22, 0.3, 0.38, 0.46, 0.06, 0.18, 0x4d9468),
			...mirrorVox(0.23, 0.29, 0.35, 0.42, 0.18, 0.24, 0x64ab7d),
			// Chunky stepped tail (-Z)
			vox(-0.18, 0.18, 0.2, 0.38, -0.34, -0.16, 0x4d9468),
			vox(-0.14, 0.14, 0.17, 0.32, -0.48, -0.32, 0x4d9468),
			vox(-0.1, 0.1, 0.14, 0.26, -0.6, -0.46, 0x3b7752),
			vox(-0.06, 0.06, 0.12, 0.2, -0.7, -0.58, 0x3b7752),
			// Head & crown
			vox(-0.24, 0.24, 0.62, 0.93, -0.16, 0.2, 0x4d9468),
			vox(-0.18, 0.18, 0.93, 0.98, -0.12, 0.16, 0x64ab7d),
			// Protruding snout, cream jaw & nostrils
			vox(-0.17, 0.17, 0.65, 0.78, 0.2, 0.36, 0x4d9468),
			vox(-0.15, 0.15, 0.62, 0.65, 0.2, 0.33, 0xefe4c8),
			...mirrorVox(0.06, 0.11, 0.72, 0.76, 0.36, 0.38, 0x2a543a),
			// Eyes & directional white glints (proud of Z = 0.20, above snout)
			...mirrorVox(0.09, 0.17, 0.79, 0.88, 0.2, 0.23, 0x22262b),
			vox(-0.13, -0.095, 0.84, 0.875, 0.23, 0.25, 0xf7f5ef),
			vox(0.13, 0.165, 0.84, 0.875, 0.23, 0.25, 0xf7f5ef),
			// Rosy cheeks flanking snout
			...mirrorVox(0.175, 0.23, 0.7, 0.75, 0.2, 0.225, 0xe08f90),
			// Dorsal ridge blocks (reaching maxY = 1.00)
			vox(-0.05, 0.05, 0.94, 1.0, -0.06, 0.06, 0xd8a852),
			vox(-0.05, 0.05, 0.8, 0.9, -0.22, -0.15, 0xd8a852),
			vox(-0.05, 0.05, 0.64, 0.74, -0.22, -0.14, 0xd8a852),
			vox(-0.05, 0.05, 0.46, 0.56, -0.24, -0.17, 0xd8a852),
			vox(-0.05, 0.05, 0.34, 0.43, -0.25, -0.17, 0xd8a852),
			vox(-0.04, 0.04, 0.35, 0.42, -0.32, -0.24, 0xd8a852),
			vox(-0.035, 0.035, 0.29, 0.36, -0.45, -0.37, 0xd8a852)
		]
	},

	shark: {
		targetHeight: 0.96,
		maxFootprint: 0.9,
		boxes: [
			// Stubby mascot feet (grounded at Y = 0)
			...mirrorVox(0.08, 0.22, 0.0, 0.1, -0.06, 0.16, 0x3f5e78),
			// Upright plump torso, head & crown
			vox(-0.24, 0.24, 0.08, 0.42, -0.2, 0.2, 0x557a99),
			vox(-0.22, 0.22, 0.4, 0.66, -0.18, 0.22, 0x557a99),
			vox(-0.21, 0.21, 0.64, 0.8, -0.16, 0.22, 0x557a99),
			vox(-0.15, 0.15, 0.8, 0.86, -0.13, 0.14, 0x6e94b3),
			// White belly (proud of +Z = 0.20)
			vox(-0.14, 0.14, 0.08, 0.11, 0.18, 0.23, 0xe1dcd0),
			vox(-0.16, 0.16, 0.1, 0.36, 0.2, 0.24, 0xf2eee4),
			vox(-0.18, 0.18, 0.34, 0.46, 0.2, 0.245, 0xf2eee4),
			// Stepped snout, nose ridge, mouth interior & chin
			vox(-0.2, 0.2, 0.56, 0.63, 0.22, 0.35, 0x6e94b3),
			vox(-0.14, 0.14, 0.63, 0.66, 0.2, 0.31, 0x6e94b3),
			vox(-0.18, 0.18, 0.46, 0.56, 0.22, 0.3, 0x2d3540),
			vox(-0.17, 0.17, 0.43, 0.47, 0.22, 0.33, 0xf2eee4),
			// Upper & lower pixel teeth inside grin
			vox(-0.13, -0.09, 0.52, 0.56, 0.3, 0.325, 0xf2eee4),
			vox(-0.02, 0.02, 0.52, 0.56, 0.3, 0.325, 0xf2eee4),
			vox(0.09, 0.13, 0.52, 0.56, 0.3, 0.325, 0xf2eee4),
			vox(-0.075, -0.035, 0.47, 0.5, 0.3, 0.325, 0xf2eee4),
			vox(0.035, 0.075, 0.47, 0.5, 0.3, 0.325, 0xf2eee4),
			// Eyes & directional white glints (proud of Z = 0.22)
			...mirrorVox(0.08, 0.16, 0.68, 0.76, 0.22, 0.25, 0x1e242b),
			vox(-0.12, -0.085, 0.725, 0.755, 0.25, 0.27, 0xf7f5ef),
			vox(0.12, 0.155, 0.725, 0.755, 0.25, 0.27, 0xf7f5ef),
			// Rosy cheeks flanking nose ridge
			...mirrorVox(0.16, 0.21, 0.64, 0.675, 0.22, 0.24, 0xe2979d),
			// Side flippers
			...mirrorVox(0.22, 0.34, 0.28, 0.42, -0.06, 0.1, 0x3f5e78),
			...mirrorVox(0.32, 0.4, 0.22, 0.36, -0.1, 0.04, 0x3f5e78),
			// Gill slits
			...mirrorVox(0.22, 0.24, 0.46, 0.55, 0.04, 0.07, 0x354f66),
			...mirrorVox(0.22, 0.24, 0.46, 0.55, -0.02, 0.01, 0x354f66),
			// Stepped dorsal fin (reaching maxY = 0.96)
			vox(-0.045, 0.045, 0.8, 0.88, -0.16, 0.0, 0x3f5e78),
			vox(-0.04, 0.04, 0.86, 0.92, -0.18, -0.06, 0x3f5e78),
			vox(-0.035, 0.035, 0.9, 0.96, -0.22, -0.11, 0x3f5e78),
			// Swept caudal tail stalk & forked fluke
			vox(-0.14, 0.14, 0.14, 0.32, -0.32, -0.18, 0x557a99),
			vox(-0.08, 0.08, 0.16, 0.29, -0.44, -0.3, 0x3f5e78),
			vox(-0.05, 0.05, 0.22, 0.4, -0.52, -0.4, 0x3f5e78),
			vox(-0.04, 0.04, 0.34, 0.48, -0.57, -0.47, 0x3f5e78),
			vox(-0.045, 0.045, 0.08, 0.22, -0.51, -0.4, 0x3f5e78)
		]
	},

	octopus: {
		targetHeight: 0.92,
		maxFootprint: 0.9,
		boxes: [
			// Lower mantle skirt
			vox(-0.22, 0.22, 0.08, 0.28, -0.22, 0.22, 0x7d5e99),
			// 8 stubby splayed tentacles (all grounded at Y = 0)
			...mirrorVox(0.06, 0.17, 0.0, 0.14, 0.2, 0.34, 0x9c7bb8),
			...mirrorVox(0.07, 0.16, 0.0, 0.09, 0.32, 0.42, 0xb598ce),
			...mirrorVox(0.08, 0.15, 0.08, 0.105, 0.35, 0.4, 0xe4d5ee),
			...mirrorVox(0.2, 0.34, 0.0, 0.14, 0.06, 0.19, 0x9c7bb8),
			...mirrorVox(0.32, 0.42, 0.0, 0.09, 0.08, 0.18, 0xb598ce),
			...mirrorVox(0.2, 0.34, 0.0, 0.14, -0.19, -0.06, 0x9c7bb8),
			...mirrorVox(0.32, 0.42, 0.0, 0.09, -0.18, -0.08, 0x7d5e99),
			...mirrorVox(0.06, 0.17, 0.0, 0.14, -0.34, -0.2, 0x9c7bb8),
			...mirrorVox(0.07, 0.16, 0.0, 0.09, -0.42, -0.32, 0x7d5e99),
			// Tall bulbous stepped head (reaching maxY = 0.92)
			vox(-0.27, 0.27, 0.24, 0.64, -0.26, 0.26, 0x9c7bb8),
			vox(-0.24, 0.24, 0.62, 0.78, -0.23, 0.23, 0x9c7bb8),
			vox(-0.19, 0.19, 0.76, 0.86, -0.18, 0.18, 0xb598ce),
			vox(-0.12, 0.12, 0.85, 0.92, -0.11, 0.11, 0xb598ce),
			// Glossy 3-box pixel eyes (proud of Z = 0.26)
			...mirrorVox(0.09, 0.2, 0.42, 0.55, 0.26, 0.29, 0x221d29),
			vox(-0.145, -0.095, 0.49, 0.54, 0.29, 0.31, 0xf8f6f2),
			vox(0.145, 0.195, 0.49, 0.54, 0.29, 0.31, 0xf8f6f2),
			vox(-0.185, -0.155, 0.435, 0.465, 0.29, 0.31, 0xf8f6f2),
			vox(0.105, 0.135, 0.435, 0.465, 0.29, 0.31, 0xf8f6f2),
			// Rosy cheeks & tiny cute mouth
			...mirrorVox(0.15, 0.24, 0.35, 0.41, 0.26, 0.285, 0xe695a5),
			vox(-0.04, 0.04, 0.37, 0.43, 0.26, 0.285, 0x4e3263),
			// Subtle raised head spots
			...mirrorVox(0.26, 0.29, 0.48, 0.56, -0.1, 0.0, 0xb598ce),
			vox(0.05, 0.13, 0.68, 0.75, 0.23, 0.255, 0xe4d5ee),
			vox(-0.14, -0.06, 0.77, 0.83, 0.18, 0.205, 0xe4d5ee)
		]
	},

	bee: {
		targetHeight: 0.84,
		maxFootprint: 0.9,
		boxes: [
			// 6 stubby charcoal legs (grounded at Y = 0)
			...mirrorVox(0.11, 0.18, 0.0, 0.16, 0.12, 0.2, 0x2e2c2f),
			...mirrorVox(0.12, 0.19, 0.0, 0.16, -0.04, 0.04, 0x2e2c2f),
			...mirrorVox(0.11, 0.18, 0.0, 0.16, -0.2, -0.12, 0x2e2c2f),
			// Chubby honey-gold & charcoal striped body
			vox(-0.23, 0.23, 0.14, 0.56, 0.12, 0.3, 0xf0c757),
			vox(-0.24, 0.24, 0.13, 0.57, 0.0, 0.12, 0x2e2c2f),
			vox(-0.25, 0.25, 0.12, 0.58, -0.14, 0.0, 0xe8b63a),
			vox(-0.24, 0.24, 0.13, 0.57, -0.25, -0.14, 0x2e2c2f),
			vox(-0.21, 0.21, 0.16, 0.54, -0.35, -0.25, 0xe8b63a),
			vox(-0.15, 0.15, 0.21, 0.49, -0.43, -0.35, 0x2e2c2f),
			// Small stinger nub (-Z)
			vox(-0.07, 0.07, 0.28, 0.38, -0.49, -0.43, 0x2e2c2f),
			vox(-0.035, 0.035, 0.3, 0.35, -0.55, -0.49, 0x3d3a40),
			// Plump front face plate (+Z = 0.30..0.34)
			vox(-0.19, 0.19, 0.18, 0.51, 0.3, 0.34, 0xf0c757),
			// Eyes & directional white glints (proud of Z = 0.34)
			...mirrorVox(0.065, 0.155, 0.33, 0.44, 0.34, 0.37, 0x1c1b1e),
			vox(-0.11, -0.07, 0.39, 0.43, 0.37, 0.39, 0xf7f5ef),
			vox(0.11, 0.15, 0.39, 0.43, 0.37, 0.39, 0xf7f5ef),
			// Rosy cheeks & tiny smile
			...mirrorVox(0.11, 0.175, 0.25, 0.305, 0.34, 0.365, 0xe69092),
			vox(-0.045, 0.045, 0.26, 0.295, 0.34, 0.365, 0x2e2c2f),
			// Twin stepped antennae (reaching maxY = 0.84)
			...mirrorVox(0.08, 0.13, 0.55, 0.68, 0.2, 0.25, 0x2e2c2f),
			...mirrorVox(0.09, 0.14, 0.66, 0.76, 0.24, 0.29, 0x2e2c2f),
			...mirrorVox(0.08, 0.15, 0.75, 0.84, 0.26, 0.33, 0x3d3a40),
			// Pale translucent-look stepped voxel wings
			...mirrorVox(0.06, 0.18, 0.56, 0.68, -0.13, 0.02, 0xdcecf5),
			...mirrorVox(0.16, 0.32, 0.62, 0.74, -0.19, -0.02, 0xdcecf5),
			...mirrorVox(0.28, 0.41, 0.67, 0.78, -0.23, -0.08, 0xf2f7fa),
			...mirrorVox(0.14, 0.26, 0.56, 0.64, -0.25, -0.13, 0xf2f7fa)
		]
	},

	koala: {
		targetHeight: 0.96,
		maxFootprint: 0.9,
		boxes: [
			// Stubby feet & toe pads (grounded at Y = 0)
			...mirrorVox(0.08, 0.24, 0.0, 0.11, -0.06, 0.2, 0x7d848c),
			...mirrorVox(0.09, 0.21, 0.0, 0.07, 0.2, 0.23, 0x9ea5ad),
			// Torso, off-white belly patch & soft tail nub
			vox(-0.24, 0.24, 0.1, 0.48, -0.17, 0.18, 0x9ea5ad),
			vox(-0.15, 0.15, 0.13, 0.42, 0.18, 0.215, 0xeeeae2),
			vox(-0.11, 0.11, 0.42, 0.47, 0.18, 0.215, 0xbcc2c9),
			vox(-0.08, 0.08, 0.16, 0.28, -0.24, -0.17, 0x7d848c),
			// Left arm resting at side
			vox(-0.33, -0.22, 0.28, 0.44, -0.04, 0.12, 0x9ea5ad),
			vox(-0.31, -0.21, 0.2, 0.3, 0.0, 0.15, 0x7d848c),
			// Right arm raised forward holding eucalyptus sprig
			vox(0.22, 0.33, 0.3, 0.44, 0.0, 0.16, 0x9ea5ad),
			vox(0.21, 0.32, 0.31, 0.41, 0.16, 0.25, 0x7d848c),
			// Tiny green eucalyptus sprig
			vox(0.255, 0.295, 0.35, 0.56, 0.21, 0.25, 0x6d6148),
			vox(0.28, 0.39, 0.46, 0.54, 0.2, 0.26, 0x6e9a6b),
			vox(0.19, 0.27, 0.48, 0.56, 0.22, 0.27, 0x87b382),
			vox(0.24, 0.33, 0.54, 0.62, 0.2, 0.26, 0x87b382),
			// Wide chibi head & stepped crown tuft
			vox(-0.25, 0.25, 0.46, 0.84, -0.18, 0.19, 0x9ea5ad),
			vox(-0.19, 0.19, 0.84, 0.9, -0.14, 0.15, 0x9ea5ad),
			vox(-0.13, 0.13, 0.9, 0.94, -0.1, 0.11, 0xbcc2c9),
			// Large stepped ears & white inner tufts (reaching maxY = 0.96)
			...mirrorVox(0.22, 0.36, 0.64, 0.92, -0.1, 0.08, 0x9ea5ad),
			...mirrorVox(0.26, 0.41, 0.7, 0.88, -0.09, 0.07, 0x9ea5ad),
			...mirrorVox(0.25, 0.34, 0.7, 0.96, -0.08, 0.06, 0xbcc2c9),
			...mirrorVox(0.25, 0.36, 0.7, 0.86, 0.07, 0.11, 0xeeeae2),
			// Signature tall charcoal oval-block nose & subtle bridge highlight
			vox(-0.075, 0.075, 0.52, 0.69, 0.19, 0.275, 0x34373c),
			vox(-0.055, 0.055, 0.54, 0.63, 0.275, 0.295, 0x34373c),
			vox(-0.04, 0.04, 0.63, 0.665, 0.275, 0.295, 0x4c5057),
			// Eyes & directional white glints (proud of Z = 0.19)
			...mirrorVox(0.11, 0.185, 0.63, 0.72, 0.19, 0.22, 0x1e2024),
			vox(-0.145, -0.115, 0.68, 0.71, 0.22, 0.24, 0xf7f5ef),
			vox(0.145, 0.175, 0.68, 0.71, 0.22, 0.24, 0xf7f5ef),
			// Rosy cheeks flanking nose
			...mirrorVox(0.12, 0.2, 0.55, 0.6, 0.19, 0.215, 0xe29fa4)
		]
	},

	turtle: {
		targetHeight: 0.78,
		maxFootprint: 0.9,
		boxes: [
			// 4 stubby legs & light toe nubs (grounded at Y = 0)
			...mirrorVox(0.18, 0.34, 0.0, 0.14, 0.08, 0.24, 0x5b8a57),
			...mirrorVox(0.2, 0.32, 0.0, 0.06, 0.24, 0.27, 0x75a66e),
			...mirrorVox(0.18, 0.34, 0.0, 0.14, -0.26, -0.1, 0x5b8a57),
			...mirrorVox(0.2, 0.32, 0.0, 0.06, -0.29, -0.26, 0x75a66e),
			// Cute stubby tail
			vox(-0.07, 0.07, 0.1, 0.2, -0.39, -0.27, 0x5b8a57),
			vox(-0.04, 0.04, 0.11, 0.17, -0.46, -0.38, 0x75a66e),
			// Sand-cream underbelly plastron
			vox(-0.28, 0.28, 0.08, 0.18, -0.28, 0.24, 0xe2d4ae),
			// Stepped domed olive shell tiers & warm gold crown scute
			vox(-0.36, 0.36, 0.16, 0.26, -0.34, 0.26, 0x4c5f34),
			vox(-0.31, 0.31, 0.26, 0.4, -0.28, 0.21, 0x637a3e),
			vox(-0.22, 0.22, 0.4, 0.5, -0.2, 0.13, 0x637a3e),
			vox(-0.14, 0.14, 0.5, 0.56, -0.13, 0.06, 0xcda248),
			// Raised warm-gold patterned scute plates
			...mirrorVox(0.28, 0.335, 0.28, 0.37, -0.16, 0.08, 0xcda248),
			...mirrorVox(0.18, 0.245, 0.41, 0.48, -0.12, 0.05, 0xcda248),
			vox(-0.13, 0.13, 0.28, 0.38, -0.305, -0.26, 0xcda248),
			vox(-0.13, 0.13, 0.28, 0.38, 0.19, 0.235, 0xcda248),
			vox(-0.08, 0.08, 0.41, 0.48, -0.225, -0.18, 0xcda248),
			vox(-0.08, 0.08, 0.41, 0.48, 0.11, 0.155, 0xcda248),
			// Shell rim bevel accents
			...mirrorVox(0.2, 0.3, 0.18, 0.24, 0.25, 0.285, 0x637a3e),
			...mirrorVox(0.2, 0.3, 0.18, 0.24, -0.365, -0.33, 0x637a3e),
			// Neck, peering head, crown & cream chin
			vox(-0.11, 0.11, 0.14, 0.28, 0.2, 0.33, 0x5b8a57),
			vox(-0.15, 0.15, 0.18, 0.41, 0.29, 0.47, 0x5b8a57),
			vox(-0.11, 0.11, 0.41, 0.445, 0.31, 0.44, 0x75a66e),
			vox(-0.12, 0.12, 0.17, 0.22, 0.31, 0.46, 0xe2d4ae),
			// Eyes & directional white glints (proud of Z = 0.47)
			...mirrorVox(0.055, 0.125, 0.29, 0.37, 0.47, 0.495, 0x1e241f),
			vox(-0.095, -0.06, 0.335, 0.365, 0.495, 0.515, 0xf7f5ef),
			vox(0.09, 0.12, 0.335, 0.365, 0.495, 0.515, 0xf7f5ef),
			// Rosy cheeks & gentle smile
			...mirrorVox(0.085, 0.14, 0.23, 0.275, 0.47, 0.49, 0xdf9790),
			vox(-0.04, 0.04, 0.235, 0.26, 0.47, 0.49, 0x2f4d2c)
		]
	},

	whale: {
		targetHeight: 0.86,
		maxFootprint: 0.9,
		boxes: [
			// Pale cream grooved belly (grounded at Y = 0)
			vox(-0.26, 0.26, 0.0, 0.14, -0.14, 0.35, 0xd9cfba),
			vox(-0.05, 0.05, 0.0, 0.18, 0.35, 0.39, 0xeee8d8),
			...mirrorVox(0.1, 0.2, 0.0, 0.18, 0.35, 0.39, 0xeee8d8),
			...mirrorVox(0.24, 0.275, 0.02, 0.14, -0.11, 0.34, 0xeee8d8),
			vox(-0.24, 0.24, 0.15, 0.185, 0.35, 0.375, 0xeee8d8),
			// Plump ocean-blue body, brow, crown & rounded forehead front
			vox(-0.29, 0.29, 0.13, 0.5, -0.16, 0.36, 0x437da8),
			vox(-0.26, 0.26, 0.5, 0.6, -0.11, 0.33, 0x437da8),
			vox(-0.2, 0.2, 0.6, 0.65, -0.05, 0.26, 0x5b96bf),
			vox(-0.27, 0.27, 0.18, 0.44, 0.36, 0.41, 0x437da8),
			// Wide-set front/side corner-wrapping pixel eyes & directional glints
			...mirrorVox(0.19, 0.275, 0.29, 0.38, 0.37, 0.435, 0x1b2530),
			vox(-0.23, -0.195, 0.335, 0.37, 0.435, 0.455, 0xf7f5ef),
			vox(0.23, 0.265, 0.335, 0.37, 0.435, 0.455, 0xf7f5ef),
			// Rosy cheeks & gentle smile
			...mirrorVox(0.15, 0.22, 0.22, 0.27, 0.41, 0.43, 0xe4989f),
			vox(-0.07, 0.07, 0.215, 0.24, 0.41, 0.43, 0x2f5f85),
			// Side flippers
			...mirrorVox(0.27, 0.38, 0.14, 0.26, 0.04, 0.2, 0x2f5f85),
			...mirrorVox(0.36, 0.44, 0.08, 0.2, -0.02, 0.13, 0x2f5f85),
			// Stepped tail stalk curling up into wide forked fluke
			vox(-0.2, 0.2, 0.12, 0.36, -0.3, -0.14, 0x437da8),
			vox(-0.14, 0.14, 0.2, 0.4, -0.41, -0.28, 0x437da8),
			vox(-0.09, 0.09, 0.3, 0.48, -0.48, -0.38, 0x2f5f85),
			vox(-0.08, 0.08, 0.43, 0.51, -0.5, -0.4, 0x2f5f85),
			...mirrorVox(0.06, 0.24, 0.42, 0.5, -0.53, -0.39, 0x2f5f85),
			...mirrorVox(0.2, 0.29, 0.45, 0.52, -0.56, -0.43, 0x2f5f85),
			// Tiny pale-blue water spout voxel on top (reaching maxY = 0.86)
			vox(-0.04, 0.04, 0.64, 0.74, 0.05, 0.13, 0xa8d8ef),
			vox(-0.045, 0.045, 0.73, 0.81, 0.05, 0.13, 0xd8effa),
			...mirrorVox(0.03, 0.12, 0.73, 0.8, 0.04, 0.14, 0xa8d8ef),
			...mirrorVox(0.08, 0.16, 0.79, 0.86, 0.04, 0.14, 0xd8effa)
		]
	}
};
