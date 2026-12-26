// Auto-extracted from `Road Runner Template.pptx` slide 4 and normalized to 1600x900.
// Do not hand-edit coordinates; regenerate from the deck if the template art changes.

export const ROAD_RUNNER_MAP_WIDTH = 1600;
export const ROAD_RUNNER_MAP_HEIGHT = 900;
export const ROAD_RUNNER_START_NODE = 1;

export type RoadRunnerMapNode = {
	id: number;
	x: number;
	y: number;
	itemX?: number;
	itemY?: number;
};

export const BLACK_ROAD_SVG_PATH: string =
	'M 32.6 460.0 L 657.3 467.4 C 785.2 468.5 782.5 451.5 809.4 406.5 C 836.2 361.5 765.7 232.2 818.4 197.3 C 871.2 162.5 1009.5 176.5 1078.9 192.2 C 1148.4 207.9 1187.6 274.3 1235.2 291.3 C 1282.8 308.3 1333.2 312.3 1364.5 294.1 C 1395.7 275.9 1374.4 200.7 1422.7 182.3 C 1471.0 164.0 1502.0 167.0 1518.6 236.2 C 1535.3 305.5 1524.2 518.5 1522.4 597.8 C 1520.6 677.1 1504.4 699.2 1470.6 699.4 C 1436.8 699.5 1406.7 671.5 1403.0 567.5 C 1399.3 463.6 1409.1 417.9 1368.2 391.3 C 1327.3 364.7 1196.4 353.8 1157.6 408.1 C 1118.8 462.4 1153.8 649.4 1135.4 717.1 C 1117.0 784.9 1083.4 815.7 1047.2 814.6 C 1010.9 813.4 975.5 781.5 959.0 741.2 C 942.5 700.8 974.7 602.2 948.1 572.5 C 921.6 542.8 827.3 548.8 799.7 562.7 C 772.2 576.7 805.6 639.5 782.7 656.4 C 759.7 673.3 691.8 677.9 662.1 663.9 C 632.5 650.0 672.5 590.1 604.7 572.7 C 536.9 555.4 320.2 594.1 255.3 560.0 C 190.3 525.8 194.1 415.1 214.8 367.7 C 235.6 320.3 350.8 384.0 354.8 325.1 C 358.7 266.2 252.4 171.4 250.8 126.0 C 249.3 80.5 306.1 35.0 345.2 52.3 C 384.3 69.6 425.1 198.1 485.2 229.8 C 545.2 261.5 658.1 261.7 705.4 242.5 C 752.7 223.4 728.5 139.6 769.1 114.7 C 809.6 89.8 931.3 57.1 969.5 108.6 C 1007.7 160.1 966.2 358.4 998.3 423.8 C 1030.3 489.2 1086.7 484.1 1143.0 479.0';

export const ROAD_RUNNER_NODES: readonly RoadRunnerMapNode[] = [
	{ id: 1, x: 102.4, y: 458.7 },
	{ id: 2, x: 203.7, y: 460.9, itemX: 265.7, itemY: 435.2 },
	{ id: 3, x: 343.4, y: 460.9, itemX: 381.7, itemY: 483.4 },
	{ id: 4, x: 487.3, y: 462.6, itemX: 443.8, itemY: 485.4 },
	{ id: 5, x: 616.4, y: 464.6, itemX: 647.8, itemY: 483.4 },
	{ id: 6, x: 741.7, y: 459.2, itemX: 779.2, itemY: 483.0 },
	{ id: 7, x: 815.8, y: 375.4, itemX: 855.8, itemY: 370.9 },
	{ id: 8, x: 801.9, y: 267.5, itemX: 763.7, itemY: 273.8 },
	{ id: 9, x: 876.5, y: 177.4, itemX: 917.7, itemY: 202.0 },
	{ id: 10, x: 987.3, y: 176.1, itemX: 1032.9, itemY: 198.9 },
	{ id: 11, x: 1113.3, y: 200.4, itemX: 1152.2, itemY: 234.1 },
	{ id: 12, x: 1223.3, y: 283.2, itemX: 1278.1, itemY: 268.9 },
	{ id: 13, x: 1354.6, y: 296.1, itemX: 1385.1, itemY: 300.5 },
	{ id: 14, x: 1417.8, y: 182.9, itemX: 1459.5, itemY: 157.2 },
	{ id: 15, x: 1516.3, y: 220.4, itemX: 1493.4, itemY: 263.3 },
	{ id: 16, x: 1529.1, y: 367.9, itemX: 1548.6, itemY: 408.1 },
	{ id: 17, x: 1526.4, y: 509.3, itemX: 1496.3, itemY: 551.9 },
	{ id: 18, x: 1521.7, y: 631.5, itemX: 1492.0, itemY: 677.9 },
	{ id: 19, x: 1407.0, y: 610.0, itemX: 1440.3, itemY: 637.4 },
	{ id: 20, x: 1403.7, y: 508.1, itemX: 1433.6, itemY: 550.0 },
	{ id: 21, x: 1379.5, y: 397.2, itemX: 1442.5, itemY: 422.2 },
	{ id: 22, x: 1215.6, y: 373.4, itemX: 1172.7, itemY: 359.8 },
	{ id: 23, x: 1135.5, y: 477.1, itemX: 1158.5, itemY: 526.1 },
	{ id: 24, x: 1141.6, y: 641.3, itemX: 1114.8, itemY: 677.9 },
	{ id: 25, x: 1052.0, y: 812.1, itemX: 996.3, itemY: 830.5 },
	{ id: 26, x: 959.3, y: 650.2, itemX: 918.2, itemY: 684.7 },
	{ id: 27, x: 873.4, y: 548.5, itemX: 825.4, itemY: 566.5 },
	{ id: 28, x: 776.7, y: 657.4, itemX: 722.7, itemY: 669.4 },
	{ id: 29, x: 648.8, y: 626.0, itemX: 609.9, itemY: 594.0 },
	{ id: 30, x: 486.9, y: 566.2, itemX: 537.1, itemY: 591.0 },
	{ id: 31, x: 351.6, y: 570.3, itemX: 319.1, itemY: 587.7 },
	{ id: 32, x: 247.1, y: 552.6, itemX: 200.6, itemY: 560.3 },
	{ id: 33, x: 218.0, y: 360.8, itemX: 273.0, itemY: 363.4 },
	{ id: 34, x: 345.8, y: 340.7, itemX: 394.3, itemY: 340.8 },
	{ id: 35, x: 311.6, y: 224.5, itemX: 348.0, itemY: 250.4 },
	{ id: 36, x: 254.8, y: 102.9, itemX: 296.7, itemY: 70.8 },
	{ id: 37, x: 394.9, y: 108.3, itemX: 432.3, itemY: 114.2 },
	{ id: 38, x: 468.8, y: 215.8, itemX: 514.4, itemY: 208.0 },
	{ id: 39, x: 593.8, y: 250.6, itemX: 651.6, itemY: 274.9 },
	{ id: 40, x: 730.3, y: 218.3, itemX: 686.9, itemY: 194.4 },
	{ id: 41, x: 790.2, y: 101.4, itemX: 835.7, itemY: 81.7 },
	{ id: 42, x: 932.8, y: 83.0, itemX: 980.8, itemY: 96.6 },
	{ id: 43, x: 985.4, y: 312.1, itemX: 946.4, itemY: 340.7 },
	{ id: 44, x: 1008.8, y: 436.4, itemX: 963.3, itemY: 427.6 }
];

/**
 * Undirected road adjacency (each edge listed in both directions).
 * - Main loop: 1-2-3-...-32-2
 * - North-west loop: 2-33-34-...-42-10
 * - Center shortcut: 10-43-44-23
 */
export const ROAD_NODE_ADJACENCY: Readonly<Record<number, readonly number[]>> = {
	1: [2],
	2: [1, 3, 32, 33],
	3: [2, 4],
	4: [3, 5],
	5: [4, 6],
	6: [5, 7],
	7: [6, 8],
	8: [7, 9],
	9: [8, 10],
	10: [9, 11, 42, 43],
	11: [10, 12],
	12: [11, 13],
	13: [12, 14],
	14: [13, 15],
	15: [14, 16],
	16: [15, 17],
	17: [16, 18],
	18: [17, 19],
	19: [18, 20],
	20: [19, 21],
	21: [20, 22],
	22: [21, 23],
	23: [22, 24, 44],
	24: [23, 25],
	25: [24, 26],
	26: [25, 27],
	27: [26, 28],
	28: [27, 29],
	29: [28, 30],
	30: [29, 31],
	31: [30, 32],
	32: [2, 31],
	33: [2, 34],
	34: [33, 35],
	35: [34, 36],
	36: [35, 37],
	37: [36, 38],
	38: [37, 39],
	39: [38, 40],
	40: [39, 41],
	41: [40, 42],
	42: [10, 41],
	43: [10, 44],
	44: [23, 43]
};

/**
 * Returns all nodes reachable from `startNode` in between 1 and `maxSteps`
 * non-revisiting steps, sorted ascending. Never includes `startNode`.
 */
export function computeReachableNodes(startNode: number, maxSteps: number): number[] {
	const reachable = new Set<number>();
	const maxDepth = Math.max(0, Math.floor(maxSteps));
	if (!ROAD_NODE_ADJACENCY[startNode] || maxDepth === 0) return [];
	const stack: Array<{ node: number; path: number[] }> = [{ node: startNode, path: [startNode] }];
	while (stack.length > 0) {
		const current = stack.pop();
		if (!current) break;
		if (current.path.length - 1 >= maxDepth) continue;
		for (const next of ROAD_NODE_ADJACENCY[current.node] ?? []) {
			if (current.path.includes(next)) continue;
			reachable.add(next);
			stack.push({ node: next, path: [...current.path, next] });
		}
	}
	return [...reachable].sort((a, b) => a - b);
}

/**
 * BFS over simple paths returning `[startNode, ..., targetNode]` when reachable
 * within `maxSteps` non-revisiting steps, otherwise `null`.
 */
export function findShortestSimplePath(
	startNode: number,
	targetNode: number,
	maxSteps: number
): number[] | null {
	if (startNode === targetNode || maxSteps < 1) return null;
	if (!ROAD_NODE_ADJACENCY[startNode] || !ROAD_NODE_ADJACENCY[targetNode]) return null;
	const maxDepth = Math.floor(maxSteps);
	const queue: number[][] = [[startNode]];
	let head = 0;
	while (head < queue.length) {
		const path = queue[head];
		head += 1;
		const current = path[path.length - 1];
		if (path.length - 1 >= maxDepth) continue;
		for (const next of ROAD_NODE_ADJACENCY[current] ?? []) {
			if (path.includes(next)) continue;
			const nextPath = [...path, next];
			if (next === targetNode) return nextPath;
			queue.push(nextPath);
		}
	}
	return null;
}
