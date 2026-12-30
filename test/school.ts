/**
 * A harder synthetic building than synthetic.ts: L-shaped, two staircases, a void, furniture, toilets and locked rooms.
 *   node test/school.ts <folder>             render a walk through both floors
 *   node test/school.ts <folder> --compare   compare the survey with the true dimensions
 */
import { type Pt } from '../src/geometry.ts';
import { main, T, type Building, type Floor, type Item, type Kit, type Rect } from './building.ts';
import { type V3 } from './synthetic.ts';

const STOREY = 3.1, CLEAR = 2.8, SLAB: Rect = [-1, -1, 31, 18];
const A = { x: 26.5, end: 30, y0: 6, mid: 7.3, y1: 8.6 }; // U-stairs, entered from the west
const B = { x0: 2.36, x1: 7, y0: 9.6, y1: 11 }; // straight stairs, going up towards the west
const VOID: Rect = [10, 7.5, 18, 9.5];

const items = (kind: Item['kind'], size: Pt, ...at: Pt[]): Item[] => at.map(p => ({ kind, at: p, size }));
const WC = [...items('toilet', [0.4, 0.6], [18.55, 0.4], [19.65, 0.4], [20.75, 0.4]), ...items('sink', [0.4, 0.5], [18.28, 3.2], [18.28, 4.2])];
const CUBICLES = [19.1, 20.2, 21.3];

const FLOORS: Record<string, Omit<Floor, 'walls'>> = {
	'1. stock': {
		rooms: { classroom: [0, 0, 9, 6], seminar: [9, 0, 18, 6], toilets: [18, 0, 22, 6], cafeteria: [0, 11, 12, 17], library: [12, 11, 20, 17] },
		closed: { storage: [22, 0, 30, 6] },
		doors: [
			{ at: [7.8, 6], width: 0.9 }, { at: [10.2, 6], width: 0.9 }, { at: [20, 6], width: 0.9 }, { at: [24.5, 6], width: 0.9, shut: true },
			{ at: [9.5, 11], width: 1.8 }, { at: [14, 11], width: 0.9 }, { at: [30, 9.8], width: 1.8 },
		],
		items: [
			...items('table', [0.7, 2], [3, 1.5], [4.8, 1.5], [6.6, 1.5], [3, 4.2], [4.8, 4.2], [6.6, 4.2]), ...items('table', [0.8, 1.6], [1.2, 3]),
			...items('table', [5, 0.7], [13.5, 1.2]), ...items('table', [0.7, 2.4], [11.35, 2.75], [15.65, 2.75]), ...items('cupboard', [0.5, 3], [17.65, 3]),
			...WC,
			...items('table', [1, 1], [2, 13], [4.5, 13], [7, 13], [2, 15.3], [4.5, 15.3], [7, 15.3]), ...items('table', [0.8, 4], [10.9, 14.7]),
			...items('cupboard', [0.5, 3.4], [15.2, 15], [16.9, 15], [18.6, 15]), ...items('table', [1, 1.6], [13.2, 15.4]),
			...items('cupboard', [4, 0.45], [4, 6.32]), ...items('couch', [2.4, 0.8], [22.5, 10.45]), ...items('plant', [0.5, 0.5], [20.6, 10.5], [24.4, 10.5]),
			...items('square_pillar', [0.4, 0.4], [10, 7.5], [18, 7.5], [10, 9.5], [18, 9.5]),
		],
		start: { heading: 180 },
		walk: [
			{ at: [28.3, 9.8] }, { at: [23, 8.6], look: true }, { at: [20, 7.9] }, { at: [20, 4.6], look: true }, { at: [20, 7.9] }, { at: [14, 8.5], look: true },
			{ at: [14, 12.6], look: true }, { at: [14, 8.5] }, { at: [10.7, 8.2] }, { at: [10.2, 4.7], look: true }, { at: [10.2, 6.8] }, { at: [9, 8.5] }, { at: [9.4, 12.6], look: true },
			{ at: [9, 8.5] }, { at: [7.8, 7.5] }, { at: [7.8, 4.6], look: true }, { at: [7.8, 7.5] }, { at: [9, 10.3] }, { at: [8.6, 10.3], stairs: 180 }, { at: [8, 8.4] }, { at: [2.5, 8.2], look: true }, { at: [23.6, 8] }, { at: [24.6, 7.3], stairs: 0 },
		],
	},
	'2. stock': {
		rooms: { classroom: [0, 0, 9, 6], computers: [9, 0, 18, 6], toilets: [18, 0, 22, 6], staff: [22, 0, 30, 6], music: [0, 11, 12, 17] },
		closed: { office: [12, 11, 20, 17] },
		doors: [
			{ at: [7.8, 6], width: 0.9 }, { at: [16.4, 6], width: 0.9 }, { at: [20, 6], width: 0.9 }, { at: [23.5, 6], width: 0.9 },
			{ at: [9.5, 11], width: 0.9 }, { at: [16, 11], width: 0.9, shut: true },
		],
		items: [
			...items('table', [5, 0.6], [4, 1.2], [4, 2.7], [4, 4.2]), ...items('table', [0.8, 1.6], [8.1, 2.6]),
			...items('table', [7, 0.7], [13.5, 0.5]), ...items('table', [0.7, 3], [9.5, 2.8]), ...items('table', [4, 1.4], [13.2, 3]),
			...WC,
			...items('table', [3.6, 1.5], [26, 3]), ...items('couch', [0.8, 2.4], [29.45, 3]), ...items('cupboard', [5, 0.5], [26, 0.4]),
			...items('table', [1.6, 1.4], [3, 14.5]), ...items('cupboard', [4, 0.5], [6, 16.65]), ...items('couch', [0.8, 2.4], [11.45, 14.5]),
			...items('cupboard', [3, 0.4], [24.5, 10.7]), ...items('plant', [0.5, 0.5], [21, 10.5]), ...items('couch', [2, 0.8], [3, 6.55]),
		],
		voids: '8.00 x 2.00, maybe also above staircase B',
		start: { heading: 0, stairs: true },
		walk: [
			{ at: [24.6, 7.3] }, { at: [23.5, 8.5], look: true }, { at: [23.5, 7] }, { at: [23.5, 4.8], look: true }, { at: [23.5, 7] }, { at: [20, 6.8] }, { at: [20, 4.6], look: true }, { at: [20, 6.8] },
			{ at: [16.4, 6.8] }, { at: [16.4, 4.8], look: true }, { at: [16.4, 6.8] }, { at: [7.8, 6.8] }, { at: [7.8, 4.9], look: true }, { at: [7.8, 6.8] }, { at: [8.6, 8.6], look: true },
			{ at: [9.4, 10.3] }, { at: [9.4, 12.6], look: true }, { at: [9.4, 10.3] }, { at: [15.8, 10.3] }, { at: [20, 9.5], look: true }, { at: [15.8, 10.3] }, { at: [9, 10.2] }, { at: [8, 8.4] },
			{ at: [1.2, 8.3], look: true }, { at: [1, 10.3] }, { at: [1.4, 10.3], stairs: 0 },
		],
	},
};

const COLORS: V3[] = [[150, 185, 205], [200, 165, 150], [205, 220, 200], [225, 215, 190], [190, 175, 205]];
const walls = (f: Omit<Floor, 'walls'>): Floor['walls'] => {
	const outer: V3 = [225, 225, 220];
	return [
		[[0, 0], [30, 0], outer], [[0, 0], [0, 17], outer], [[30, 0], [30, 11], outer], [[0, 17], [20, 17], outer], [[20, 11], [20, 17], outer],
		[[0, 6], [30, 6], COLORS[2]], [[0, 11], [30, 11], COLORS[3]], [[12, 11 + 2 * T], [12, 17], COLORS[4]],
		...Object.values({ ...f.rooms, ...f.closed }).filter(r => r[3] === 6 && r[2] < 30).map((r, i): [Pt, Pt, V3] => [[r[2], 0], [r[2], 6 - 2 * T], COLORS[i % 2]]),
	];
};

function structure({ box, slab, railing }: Kit) {
	const shaftA: Rect = [A.x, A.y0, A.end, A.y1], shaftB: Rect = [B.x0, B.y0, B.x1, B.y1];
	const tiles: V3 = [190, 180, 165], white: V3 = [235, 235, 232];
	slab(SLAB, -0.3, 0, tiles, []);
	for (const [z, holes] of [[STOREY, [shaftA, shaftB, VOID]], [2 * STOREY, [shaftA]]] as [number, Rect[]][]) {
		slab(SLAB, z - 0.3, z - 0.15, white, holes);
		slab(SLAB, z - 0.15, z, tiles, holes);
	}
	box(25, 5, 3 * STOREY, 31, 10, 3 * STOREY + 0.2, white);

	for (const level of [0, 1]) for (const x of CUBICLES) box(x - 0.03, 0, level * STOREY, x + 0.03, 1.6, level * STOREY + 2, [90, 130, 160]);
	const rise = STOREY / 16, run = 0.29, step: V3 = [150, 150, 155], light: V3 = [172, 172, 178];
	for (const z of [0, STOREY]) {
		for (let i = 0; i < 8; i++) {
			const c = i % 2 ? step : light;
			box(A.x + i * run, A.y0, z + i * rise - 0.12, A.x + (i + 1) * run, A.mid - 0.05, z + (i + 1) * rise, c);
			box(A.x + i * run, A.mid + 0.05, z + STOREY - (i + 1) * rise - 0.12, A.x + (i + 1) * run, A.y1, z + STOREY - i * rise, c);
		}
		box(A.x + 8 * run, A.y0, z + STOREY / 2 - 0.2, A.end, A.y1, z + STOREY / 2, step);
	}
	box(A.x, A.mid - 0.05, 0, A.x + 8 * run, A.mid + 0.05, 2 * STOREY + 0.9, [60, 110, 170]);
	box(A.x, A.y1 - T, 0, A.end, A.y1 + T, 3 * STOREY, [215, 200, 160]);
	box(A.x, A.y0 - T, 2 * STOREY, A.end, A.y0 + T, 3 * STOREY, COLORS[2]);
	box(A.end - T, A.y0, CLEAR, A.end + T, A.y1, 3 * STOREY, [225, 225, 220]);
	for (let i = 0; i < 16; i++) box(B.x1 - (i + 1) * run, B.y0, 0, B.x1 - i * run, B.y1, (i + 1) * rise - (i === 15 ? 0.001 : 0), i % 2 ? [185, 150, 110] : [205, 172, 130]);

	const [x0, y0, x1, y1] = VOID;
	railing([x0, y0], [x1, y0], STOREY); railing([x1, y0], [x1, y1], STOREY); railing([x0, y1], [x1, y1], STOREY); railing([x0, y0], [x0, y1], STOREY);
	railing([B.x0, B.y0], [B.x1, B.y0], STOREY); railing([B.x1, B.y0], [B.x1, B.y1], STOREY);
}

const school: Building = {
	size: '30.00 x 17.00', storey: STOREY, clear: CLEAR, structure,
	floors: Object.fromEntries(Object.entries(FLOORS).map(([name, f]) => [name, { ...f, walls: walls(f) }])),
	shafts: [{ kind: 'u_stairs', center: [28.25, 7.3], length: 3.5, width: 2.6 }, { kind: 'straight_stairs', center: [4.68, 10.3], length: 4.64, width: 1.4 }],
};
await main(school, import.meta.url, import.meta.main);
export default school;
