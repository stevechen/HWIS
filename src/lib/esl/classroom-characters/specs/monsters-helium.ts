import { mirrorVox, vox, type VoxelCharacterDef } from '../voxel-kit';

const buildRobot = (): VoxelCharacterDef => {
	const SKY = 0x7cb8d9;
	const SKY_LIGHT = 0x9ed0eb;
	const SKY_DARK = 0x558cae;
	const SCREEN = 0x263442;
	const SCREEN_BEZEL = 0x43576b;
	const CYAN_GLOW = 0x7ee6f2;
	const CYAN_BRIGHT = 0xe8fcff;
	const CREAM = 0xf4efe6;
	const CORAL = 0xe87d6b;
	const AMBER = 0xf0be59;
	const MINT = 0x6ec9a2;
	const SLATE = 0x4b5c6e;

	return {
		targetHeight: 1.0,
		maxFootprint: 0.9,
		boxes: [
			// Feet and legs
			...mirrorVox(0.06, 0.22, 0.0, 0.07, -0.1, 0.14, SLATE),
			...mirrorVox(0.07, 0.21, 0.07, 0.1, -0.09, 0.09, SKY_DARK),
			...mirrorVox(0.08, 0.2, 0.1, 0.23, -0.08, 0.08, SKY),
			// Torso and backpack
			vox(-0.22, 0.22, 0.23, 0.27, -0.15, 0.15, SKY_DARK),
			vox(-0.24, 0.24, 0.27, 0.54, -0.16, 0.16, SKY),
			vox(-0.15, 0.15, 0.3, 0.51, -0.22, -0.16, SKY_DARK),
			vox(-0.12, 0.12, 0.51, 0.54, -0.21, -0.16, SKY_LIGHT),
			// Chest gauge panel and buttons (+Z proud)
			vox(-0.16, 0.16, 0.34, 0.48, 0.16, 0.18, CREAM),
			vox(-0.13, -0.06, 0.38, 0.44, 0.18, 0.205, CORAL),
			vox(-0.035, 0.035, 0.38, 0.44, 0.18, 0.205, AMBER),
			vox(0.06, 0.13, 0.38, 0.44, 0.18, 0.205, MINT),
			vox(-0.1, 0.1, 0.355, 0.37, 0.18, 0.195, SKY_DARK),
			// Articulated boxy arms
			...mirrorVox(0.24, 0.31, 0.44, 0.53, -0.09, 0.09, SKY_LIGHT),
			...mirrorVox(0.28, 0.36, 0.34, 0.44, -0.06, 0.06, SKY),
			...mirrorVox(0.285, 0.355, 0.3, 0.34, -0.055, 0.055, SKY_DARK),
			...mirrorVox(0.28, 0.36, 0.22, 0.3, -0.055, 0.085, SKY_LIGHT),
			...mirrorVox(0.29, 0.35, 0.17, 0.22, -0.02, 0.1, SLATE),
			// Neck, head, ears, and top plate
			vox(-0.09, 0.09, 0.54, 0.58, -0.08, 0.08, SKY_DARK),
			vox(-0.23, 0.23, 0.58, 0.87, -0.17, 0.17, SKY),
			...mirrorVox(0.23, 0.28, 0.68, 0.78, -0.06, 0.06, SKY_DARK),
			...mirrorVox(0.28, 0.3, 0.7, 0.76, -0.04, 0.04, AMBER),
			vox(-0.18, 0.18, 0.87, 0.9, -0.13, 0.13, SKY_LIGHT),
			// Face screen, glowing cyan pixel eyes, glints, cheeks, smile (+Z proud)
			vox(-0.19, 0.19, 0.62, 0.83, 0.17, 0.19, SCREEN_BEZEL),
			vox(-0.165, 0.165, 0.64, 0.81, 0.19, 0.205, SCREEN),
			...mirrorVox(0.045, 0.125, 0.705, 0.785, 0.205, 0.22, CYAN_GLOW),
			vox(-0.115, -0.085, 0.75, 0.778, 0.22, 0.232, CYAN_BRIGHT),
			vox(0.055, 0.085, 0.75, 0.778, 0.22, 0.232, CYAN_BRIGHT),
			vox(-0.055, 0.055, 0.665, 0.682, 0.205, 0.218, CYAN_GLOW),
			...mirrorVox(0.11, 0.145, 0.665, 0.69, 0.205, 0.218, CORAL),
			// Antenna bulb
			vox(-0.045, 0.045, 0.9, 0.925, -0.045, 0.045, SKY_DARK),
			vox(-0.018, 0.018, 0.925, 0.96, -0.018, 0.018, SLATE),
			vox(-0.04, 0.04, 0.955, 1.0, -0.04, 0.04, CYAN_GLOW)
		]
	};
};

const buildAlien = (): VoxelCharacterDef => {
	const LIME = 0x8cc962;
	const LIME_LIGHT = 0xaee083;
	const LIME_DARK = 0x67a343;
	const SUIT = 0x5c6f82;
	const SUIT_LIGHT = 0x9aa8b6;
	const BOOT = 0x43505e;
	const BOOT_SOLE = 0x2c3640;
	const BUCKLE = 0xecc45c;
	const SCLERA = 0xf7f5ef;
	const PUPIL = 0x202730;
	const GLINT = 0xfdfcf9;
	const BLUSH = 0xeb9b8e;

	return {
		targetHeight: 0.98,
		maxFootprint: 0.9,
		boxes: [
			// Stubby space boots and legs
			...mirrorVox(0.055, 0.215, 0.0, 0.04, -0.095, 0.14, BOOT_SOLE),
			...mirrorVox(0.06, 0.21, 0.04, 0.13, -0.085, 0.125, BOOT),
			...mirrorVox(0.065, 0.205, 0.13, 0.165, -0.08, 0.09, SUIT_LIGHT),
			...mirrorVox(0.075, 0.195, 0.165, 0.23, -0.07, 0.07, SUIT),
			// Suit torso, silver belt trim, buckle, back pack, collar
			vox(-0.22, 0.22, 0.23, 0.48, -0.15, 0.15, SUIT),
			vox(-0.235, 0.235, 0.27, 0.325, -0.165, 0.165, SUIT_LIGHT),
			vox(-0.055, 0.055, 0.265, 0.33, 0.165, 0.185, BUCKLE),
			vox(-0.12, 0.12, 0.34, 0.46, -0.2, -0.15, SUIT_LIGHT),
			vox(-0.16, 0.16, 0.48, 0.52, -0.12, 0.12, SUIT_LIGHT),
			// Stubby arms and lime hands
			...mirrorVox(0.22, 0.31, 0.35, 0.455, -0.065, 0.065, SUIT),
			...mirrorVox(0.225, 0.305, 0.31, 0.35, -0.06, 0.06, SUIT_LIGHT),
			...mirrorVox(0.23, 0.3, 0.255, 0.31, -0.04, 0.075, LIME),
			// Head, side ear nubs, and crown step
			vox(-0.255, 0.255, 0.52, 0.84, -0.18, 0.18, LIME),
			...mirrorVox(0.255, 0.295, 0.63, 0.72, -0.05, 0.05, LIME_DARK),
			vox(-0.2, 0.2, 0.84, 0.875, -0.14, 0.14, LIME),
			// Three crisp pixel eyes (+Z proud)
			vox(-0.185, -0.075, 0.625, 0.735, 0.18, 0.2, SCLERA),
			vox(-0.155, -0.095, 0.645, 0.705, 0.2, 0.215, PUPIL),
			vox(-0.125, -0.1, 0.68, 0.702, 0.215, 0.226, GLINT),
			vox(0.075, 0.185, 0.625, 0.735, 0.18, 0.2, SCLERA),
			vox(0.095, 0.155, 0.645, 0.705, 0.2, 0.215, PUPIL),
			vox(0.125, 0.15, 0.68, 0.702, 0.215, 0.226, GLINT),
			vox(-0.048, 0.048, 0.72, 0.815, 0.18, 0.2, SCLERA),
			vox(-0.025, 0.025, 0.74, 0.79, 0.2, 0.215, PUPIL),
			vox(0.002, 0.022, 0.768, 0.788, 0.215, 0.226, GLINT),
			// Smile and cheek blush
			vox(-0.045, 0.045, 0.565, 0.585, 0.18, 0.195, LIME_DARK),
			...mirrorVox(0.14, 0.205, 0.575, 0.608, 0.18, 0.193, BLUSH),
			// Twin bobble antennae
			...mirrorVox(0.085, 0.12, 0.875, 0.93, -0.02, 0.02, LIME_DARK),
			...mirrorVox(0.068, 0.138, 0.925, 0.98, -0.035, 0.035, LIME_LIGHT)
		]
	};
};

const buildCyclops = (): VoxelCharacterDef => {
	const VIOLET = 0x8265a8;
	const VIOLET_LIGHT = 0x9f84c4;
	const VIOLET_DARK = 0x5c447d;
	const IRIS_TEAL = 0x4fb3b8;
	const SCLERA = 0xf7f5ef;
	const PUPIL = 0x1f242c;
	const GLINT = 0xfdfcf9;
	const HORN_BASE = 0xe6d3b1;
	const HORN_TIP = 0xc9b089;
	const TOOTH = 0xf7f4eb;
	const BLUSH = 0xdf8fa6;

	return {
		targetHeight: 0.98,
		maxFootprint: 0.9,
		boxes: [
			// Feet, toes, and legs
			...mirrorVox(0.06, 0.23, 0.0, 0.075, -0.11, 0.165, VIOLET_DARK),
			...mirrorVox(0.09, 0.14, 0.0, 0.04, 0.165, 0.195, HORN_BASE),
			...mirrorVox(0.165, 0.21, 0.0, 0.04, 0.165, 0.195, HORN_BASE),
			...mirrorVox(0.075, 0.215, 0.075, 0.19, -0.09, 0.1, VIOLET),
			// Chunky body, belly patch, crown step, and tail nub
			vox(-0.26, 0.26, 0.19, 0.3, -0.2, 0.2, VIOLET),
			vox(-0.275, 0.275, 0.3, 0.77, -0.21, 0.21, VIOLET),
			vox(-0.165, 0.165, 0.22, 0.41, 0.21, 0.225, VIOLET_LIGHT),
			vox(-0.22, 0.22, 0.77, 0.85, -0.17, 0.17, VIOLET),
			vox(-0.07, 0.07, 0.22, 0.33, -0.26, -0.2, VIOLET_DARK),
			// Stubby arms and hands
			...mirrorVox(0.275, 0.35, 0.38, 0.55, -0.075, 0.075, VIOLET),
			...mirrorVox(0.285, 0.36, 0.3, 0.38, -0.06, 0.095, VIOLET_DARK),
			// Expressive stepped single eye (+Z proud)
			vox(-0.165, 0.165, 0.7, 0.755, 0.21, 0.242, VIOLET_DARK),
			vox(-0.155, 0.155, 0.545, 0.675, 0.21, 0.23, SCLERA),
			vox(-0.125, 0.125, 0.515, 0.7, 0.21, 0.23, SCLERA),
			vox(-0.088, 0.088, 0.548, 0.672, 0.23, 0.248, IRIS_TEAL),
			vox(-0.048, 0.048, 0.578, 0.642, 0.248, 0.262, PUPIL),
			vox(0.015, 0.055, 0.625, 0.665, 0.262, 0.276, GLINT),
			// Blush, smile, and tiny white tooth
			...mirrorVox(0.16, 0.23, 0.46, 0.505, 0.21, 0.224, BLUSH),
			vox(-0.105, 0.105, 0.428, 0.472, 0.21, 0.228, VIOLET_DARK),
			vox(-0.078, -0.032, 0.436, 0.472, 0.228, 0.242, TOOTH),
			// Tiny horn, hair tuft, and back ridges
			vox(0.055, 0.145, 0.85, 0.905, -0.045, 0.045, HORN_BASE),
			vox(0.072, 0.142, 0.905, 0.948, -0.035, 0.035, HORN_BASE),
			vox(0.09, 0.14, 0.948, 0.98, -0.025, 0.025, HORN_TIP),
			vox(-0.13, -0.055, 0.85, 0.9, -0.038, 0.038, VIOLET_LIGHT),
			vox(-0.055, 0.005, 0.85, 0.885, -0.03, 0.03, VIOLET_LIGHT),
			vox(-0.05, 0.05, 0.56, 0.65, -0.25, -0.21, VIOLET_LIGHT),
			vox(-0.055, 0.055, 0.42, 0.51, -0.255, -0.21, VIOLET_LIGHT)
		]
	};
};

const buildCactus = (): VoxelCharacterDef => {
	const POT = 0xc96e4b;
	const POT_DARK = 0xa85538;
	const POT_RIM = 0xd9805d;
	const SOIL = 0x5c4230;
	const CACTUS = 0x62a35d;
	const CACTUS_RIB = 0x4d8749;
	const CACTUS_LIGHT = 0x80bd74;
	const EYE = 0x222923;
	const GLINT = 0xfdfcf9;
	const BLUSH = 0xeb928d;
	const FLOWER = 0xe87166;
	const FLOWER_LIGHT = 0xf2968c;
	const FLOWER_CORE = 0xf4cf64;

	return {
		targetHeight: 0.98,
		maxFootprint: 0.9,
		boxes: [
			// Terracotta pot with stepped rim and soil
			vox(-0.145, 0.145, 0.0, 0.055, -0.145, 0.145, POT_DARK),
			vox(-0.17, 0.17, 0.055, 0.145, -0.17, 0.17, POT),
			vox(-0.195, 0.195, 0.145, 0.24, -0.195, 0.195, POT),
			vox(-0.205, 0.205, 0.18, 0.21, -0.205, 0.205, POT_DARK),
			vox(-0.22, 0.22, 0.24, 0.285, -0.22, 0.22, POT_RIM),
			vox(-0.235, 0.235, 0.285, 0.34, -0.235, 0.235, POT_RIM),
			vox(-0.195, 0.195, 0.34, 0.37, -0.195, 0.195, SOIL),
			// Main cactus trunk, ribs, and spine nubs
			vox(-0.165, 0.165, 0.37, 0.805, -0.155, 0.155, CACTUS),
			vox(-0.135, 0.135, 0.805, 0.845, -0.125, 0.125, CACTUS),
			...mirrorVox(0.155, 0.182, 0.39, 0.77, -0.09, 0.09, CACTUS_RIB),
			...mirrorVox(0.055, 0.1, 0.39, 0.78, -0.175, -0.155, CACTUS_RIB),
			...mirrorVox(0.182, 0.205, 0.67, 0.698, -0.015, 0.015, CACTUS_LIGHT),
			// Left orthogonal cactus arm
			vox(-0.325, -0.165, 0.56, 0.655, -0.06, 0.06, CACTUS),
			vox(-0.335, -0.235, 0.56, 0.775, -0.065, 0.065, CACTUS),
			vox(-0.32, -0.25, 0.775, 0.805, -0.05, 0.05, CACTUS_LIGHT),
			vox(-0.355, -0.335, 0.67, 0.7, -0.018, 0.018, CACTUS_LIGHT),
			// Right orthogonal cactus arm (slightly lower)
			vox(0.165, 0.325, 0.48, 0.575, -0.06, 0.06, CACTUS),
			vox(0.235, 0.335, 0.48, 0.695, -0.065, 0.065, CACTUS),
			vox(0.25, 0.32, 0.695, 0.725, -0.05, 0.05, CACTUS_LIGHT),
			vox(0.335, 0.355, 0.59, 0.62, -0.018, 0.018, CACTUS_LIGHT),
			// Cute pixel face and blush (+Z proud)
			...mirrorVox(0.045, 0.098, 0.585, 0.655, 0.155, 0.175, EYE),
			vox(-0.072, -0.05, 0.625, 0.648, 0.175, 0.188, GLINT),
			vox(0.072, 0.094, 0.625, 0.648, 0.175, 0.188, GLINT),
			...mirrorVox(0.088, 0.145, 0.535, 0.57, 0.155, 0.17, BLUSH),
			vox(-0.036, 0.036, 0.545, 0.568, 0.155, 0.17, EYE),
			// Tiny coral pixel flower on top
			vox(-0.025, 0.025, 0.845, 0.885, -0.025, 0.025, CACTUS_RIB),
			vox(-0.055, 0.055, 0.88, 0.905, -0.055, 0.055, FLOWER_LIGHT),
			vox(-0.032, 0.032, 0.895, 0.96, -0.032, 0.032, FLOWER_CORE),
			vox(-0.038, 0.038, 0.885, 0.945, 0.032, 0.082, FLOWER),
			vox(-0.038, 0.038, 0.885, 0.945, -0.082, -0.032, FLOWER),
			...mirrorVox(0.032, 0.082, 0.885, 0.945, -0.038, 0.038, FLOWER),
			vox(-0.022, 0.022, 0.96, 0.98, -0.022, 0.022, FLOWER_CORE)
		]
	};
};

const buildGolem = (): VoxelCharacterDef => {
	const STONE = 0x9b9287;
	const STONE_LIGHT = 0xb5aca0;
	const STONE_DARK = 0x6f675e;
	const MOSS = 0x689457;
	const MOSS_LIGHT = 0x87b371;
	const AMBER_CORE = 0xf2a93b;
	const AMBER_GLOW = 0xffd578;
	const AMBER_DARK = 0xc97b1e;

	return {
		targetHeight: 1.02,
		maxFootprint: 0.9,
		boxes: [
			// Sturdy stone feet, shins, and knees
			...mirrorVox(0.065, 0.25, 0.0, 0.09, -0.115, 0.16, STONE_DARK),
			...mirrorVox(0.08, 0.235, 0.09, 0.24, -0.1, 0.11, STONE),
			...mirrorVox(0.095, 0.22, 0.16, 0.22, 0.11, 0.135, STONE_LIGHT),
			// Broad warm-stone torso and mossy back ridge
			vox(-0.24, 0.24, 0.24, 0.34, -0.16, 0.16, STONE_DARK),
			vox(-0.3, 0.3, 0.34, 0.72, -0.19, 0.19, STONE),
			vox(-0.27, 0.27, 0.68, 0.74, -0.175, 0.175, STONE_LIGHT),
			vox(-0.19, 0.19, 0.42, 0.69, -0.245, -0.19, STONE_DARK),
			vox(-0.17, 0.17, 0.63, 0.7, -0.25, -0.18, MOSS),
			// Glowing amber chest core gem (+Z proud)
			vox(-0.105, 0.105, 0.435, 0.625, 0.19, 0.212, STONE_DARK),
			vox(-0.082, 0.082, 0.458, 0.602, 0.212, 0.228, AMBER_DARK),
			vox(-0.062, 0.062, 0.478, 0.582, 0.228, 0.246, AMBER_CORE),
			vox(-0.03, 0.03, 0.508, 0.552, 0.246, 0.258, AMBER_GLOW),
			// Broad mossy shoulders and heavy blocky forearms
			...mirrorVox(0.3, 0.415, 0.54, 0.73, -0.14, 0.14, STONE),
			...mirrorVox(0.285, 0.425, 0.69, 0.755, -0.15, 0.15, MOSS),
			...mirrorVox(0.32, 0.405, 0.755, 0.785, -0.09, 0.09, MOSS_LIGHT),
			...mirrorVox(0.315, 0.4, 0.43, 0.54, -0.09, 0.09, STONE_DARK),
			...mirrorVox(0.305, 0.435, 0.18, 0.43, -0.125, 0.145, STONE),
			...mirrorVox(0.315, 0.425, 0.21, 0.255, -0.132, 0.152, STONE_LIGHT),
			...mirrorVox(0.32, 0.42, 0.13, 0.18, -0.09, 0.14, STONE_DARK),
			// Neck, gentle blocky head, brow plate, and crown moss
			vox(-0.135, 0.135, 0.74, 0.77, -0.115, 0.115, STONE_DARK),
			vox(-0.175, 0.175, 0.77, 0.96, -0.145, 0.145, STONE),
			vox(-0.182, 0.182, 0.895, 0.95, 0.135, 0.168, STONE_LIGHT),
			vox(-0.15, 0.08, 0.96, 1.0, -0.11, 0.11, MOSS),
			vox(-0.1, -0.03, 1.0, 1.02, -0.04, 0.04, MOSS_LIGHT),
			vox(0.08, 0.15, 0.96, 0.99, -0.08, 0.08, STONE_LIGHT),
			// Warm amber pixel eyes and glints (+Z proud)
			...mirrorVox(0.038, 0.132, 0.82, 0.895, 0.145, 0.162, STONE_DARK),
			...mirrorVox(0.052, 0.118, 0.835, 0.882, 0.162, 0.178, AMBER_CORE),
			vox(-0.085, -0.06, 0.858, 0.878, 0.178, 0.19, AMBER_GLOW),
			vox(0.082, 0.107, 0.858, 0.878, 0.178, 0.19, AMBER_GLOW)
		]
	};
};

export const HELIUM_MONSTER_SPECS: Readonly<Record<string, VoxelCharacterDef>> = {
	robot: buildRobot(),
	alien: buildAlien(),
	cyclops: buildCyclops(),
	cactus: buildCactus(),
	golem: buildGolem()
};
