/**
 * An invented family house on a slope: basement with garage, ground floor with terrace, first floor, set-back top floor
 * ("Attika") with roof terrace, one staircase.
 *   node test/house.ts <folder>             render a walk through the four floors
 *   node test/house.ts <folder> --compare   compare the survey with the true dimensions
 */
import type { Pt } from '../src/geometry.ts';
import { main, T, type Building, type Floor, type Item, type Kit, type Rect } from './building.ts';
import type { V3 } from './synthetic.ts';

const W = 11, D = 9, STOREY = 2.8, CLEAR = 2.5;
const S = { x0: 4.2, mid: 5.3, x1: 6.4, y: 5.6, end: D }; // U-stairs, entered from the south, going up on the left
const TERRACE: Rect = [-3, 4.5, 0, 8.5];
const TOP: Rect = [1.6, 3, 9.4, D]; // the set-back top floor

const item = (kind: Item['kind'], at: Pt, size: Pt, face?: number): Item => ({ kind, at, size, face });
const PLASTER: V3 = [232, 228, 218], BLUE: V3 = [160, 188, 205], GREEN: V3 = [196, 212, 182], RED: V3 = [208, 172, 155], GREY: V3 = [205, 205, 208];
const wall = (x0: number, y0: number, x1: number, y1: number, color: V3): Floor['walls'][number] => [[x0, y0], [x1, y1], color];
/** Outside walls, and the two walls that run through on all floors. They end at the inner face of the outside walls. */
const shell = (west: V3, east: V3) => [
	wall(0, 0, W, 0, PLASTER), wall(0, D, W, D, PLASTER), wall(0, 0, 0, D, PLASTER), wall(W, 0, W, D, PLASTER),
	wall(S.x0, 2 * T, S.x0, D - 2 * T, west), wall(S.x1, 2 * T, S.x1, D - 2 * T, east),
];
const across = (y: number, x0: number, x1: number, color: V3) => wall(x0 + 2 * T, y, x1 - 2 * T, y, color);

const house: Building = {
	size: '11.00 x 9.00', storey: STOREY, clear: CLEAR,
	shafts: [{ kind: 'u_stairs', center: [S.mid, (S.y + S.end) / 2], length: S.end - S.y, width: S.x1 - S.x0 }],
	floors: {
		Keller: {
			rooms: { garage: [0, 0, 4.2, 9], cellar: [4.2, 0, 6.4, 3], laundry: [6.4, 4.5, 11, 9] },
			closed: { heating: [6.4, 0, 11, 4.5] },
			doors: [{ at: [2.1, 0], width: 2.6 }, { at: [4.2, 4.3], width: 0.8 }, { at: [5.3, 3], width: 0.8 }, { at: [6.4, 5.05], width: 0.8 }, { at: [6.4, 3.8], width: 0.8, shut: true }],
			walls: [...shell(GREY, GREY), across(3, S.x0, S.x1, RED), across(4.5, S.x1, W, BLUE)],
			items: [
				item('car', [1.8, 3], [1.8, 4.3]), item('cupboard', [2.4, 8.68], [3, 0.45]), item('table', [0.45, 7], [0.7, 2]),
				item('cupboard', [4.5, 1.3], [0.4, 2.2]), item('cupboard', [6.1, 1.3], [0.4, 2.2]),
				item('table', [9.2, 8.58], [2.4, 0.65]), item('cupboard', [10.6, 6], [0.6, 1.8]), item('sink', [6.7, 7.6], [0.4, 0.6], 0),
			],
			start: { heading: 90, stairs: true },
			walk: [
				{ at: [5.3, 4.2] }, { at: [3.6, 4.3] }, { at: [3, 6.4], look: true }, { at: [3.6, 4.3] }, { at: [3.6, 1.6], look: true }, { at: [3.6, 4.3] }, { at: [5.3, 4.2], look: true },
				{ at: [5.3, 1.9], look: true }, { at: [5.3, 4.4] }, { at: [7.2, 5.05] }, { at: [8.5, 6.6], look: true }, { at: [7.2, 5.05] }, { at: [5.3, 4.6], stairs: 90 },
			],
		},
		EG: {
			rooms: { living: [0, 0, 4.2, 9], toilet: [6.4, 0, 11, 1.7], office: [6.4, 1.7, 11, 4], kitchen: [6.4, 4, 11, 9] },
			closed: {}, outdoor: { terrace: TERRACE },
			doors: [{ at: [5.3, 0], width: 0.95 }, { at: [4.2, 3.9], width: 1.4 }, { at: [0, 6.5], width: 1.6 }, { at: [6.4, 0.9], width: 0.75 }, { at: [6.4, 2.9], width: 0.8 }, { at: [6.4, 4.85], width: 0.8 }],
			windows: [{ at: [2.1, 0], width: 2 }, { at: [2.1, 9], width: 1.4 }, { at: [11, 2.9], width: 1.2 }, { at: [11, 6.4], width: 1.4 }, { at: [9.8, 0], width: 0.6 }],
			walls: [...shell(BLUE, GREEN), across(1.7, S.x1, W, PLASTER), across(4, S.x1, W, RED)],
			items: [
				item('couch', [0.6, 2.2], [0.9, 2.2]), item('table', [1.9, 2.2], [0.6, 1.1]), item('cupboard', [3.9, 1.6], [0.4, 2]), item('table', [2.2, 7.3], [0.95, 2]), item('plant', [0.5, 8.5], [0.5, 0.5]),
				item('cupboard', [4.5, 1.7], [0.45, 1.6]),
				item('toilet', [8.6, 0.42], [0.4, 0.6], 90), item('sink', [7.6, 1.4], [0.6, 0.4], 270),
				item('table', [10.5, 2.85], [0.8, 1.6]), item('cupboard', [8.6, 3.72], [2.4, 0.4]),
				item('table', [9.1, 8.6], [3.6, 0.62]), item('table', [10.6, 6.75], [0.62, 3.08]), item('table', [8.6, 6.4], [1.8, 0.8]), item('cupboard', [6.8, 8.6], [0.6, 0.62]),
			],
			start: { heading: 90 },
			walk: [
				{ at: [5.5, 0.9] }, { at: [5.5, 2.9], look: true }, { at: [7.6, 2.8], look: true }, { at: [5.5, 2.8] }, { at: [5.5, 0.9] }, { at: [7.3, 0.85], look: true }, { at: [5.5, 0.9] },
				{ at: [5.4, 3.9] }, { at: [3, 3.9], look: true }, { at: [1, 5.1] }, { at: [0.8, 6.5] }, { at: [-1.6, 6.5], look: true }, { at: [0.8, 6.5] }, { at: [3.3, 5.6], look: true }, { at: [3, 3.9] },
				{ at: [5.4, 4.3] }, { at: [7.3, 4.85], look: true }, { at: [7.3, 7.3], look: true }, { at: [7.3, 4.85] }, { at: [5.3, 4.6], stairs: 90 },
			],
		},
		'1. stock': {
			rooms: { bedroom: [0, 0, 4.2, 4.5], childWest: [0, 4.5, 4.2, 9], childEast: [6.4, 4.5, 11, 9], guest: [6.4, 0, 11, 4.5], bathroom: [4.2, 0, 6.4, 2.5] },
			closed: {},
			doors: [{ at: [4.2, 3.7], width: 0.8 }, { at: [4.2, 5.05], width: 0.8 }, { at: [6.4, 5.05], width: 0.8 }, { at: [6.4, 3.7], width: 0.8 }, { at: [5.3, 2.5], width: 0.8 }],
			windows: [{ at: [0, 2.2], width: 1.4 }, { at: [0, 6.6], width: 1.2 }, { at: [11, 6.8], width: 1.4 }, { at: [11, 1.6], width: 1.2 }, { at: [5.3, 0], width: 0.6 }],
			walls: [...shell(GREEN, BLUE), across(4.5, 0, S.x0, RED), across(4.5, S.x1, W, RED), across(2.5, S.x0, S.x1, PLASTER)],
			items: [
				item('couch', [1.1, 2.2], [2, 1.8]), item('cupboard', [2, 0.4], [2.6, 0.6]),
				item('couch', [0.6, 7.9], [0.95, 2]), item('table', [3.2, 8.55], [1.4, 0.7]), item('cupboard', [2, 4.8], [1.6, 0.4]),
				item('couch', [10.4, 7.9], [0.95, 2]), item('table', [7.5, 8.55], [1.4, 0.7]), item('cupboard', [9.4, 4.82], [1.8, 0.45]),
				item('couch', [9.8, 0.62], [2, 0.95]), item('cupboard', [10.65, 3.2], [0.5, 2]), item('table', [7.4, 0.45], [1.2, 0.6]),
				item('toilet', [4.75, 0.42], [0.4, 0.6], 90), item('sink', [4.5, 1.6], [0.4, 0.6], 0), item('shower', [5.85, 0.55], [0.9, 0.9]),
			],
			start: { heading: 90, stairs: true },
			walk: [
				{ at: [5.5, 4.5] }, { at: [5.3, 3.9], look: true }, { at: [3.1, 3.7], look: true }, { at: [5.3, 3.8] }, { at: [5.2, 5] }, { at: [3.2, 5.1] }, { at: [2.4, 6.6], look: true }, { at: [3.2, 5.1] },
				{ at: [5.3, 4.9] }, { at: [7.4, 5.05] }, { at: [8.4, 6.6], look: true }, { at: [7.4, 5.05] }, { at: [5.3, 4.9] }, { at: [5.3, 3.8] }, { at: [7.6, 3.6], look: true }, { at: [5.3, 3.7] },
				{ at: [5.3, 1.8], look: true }, { at: [5.3, 4.5], stairs: 90 },
			],
		},
		'2. stock (Attika)': {
			size: '7.80 x 6.00',
			rooms: { bedroom: [1.6, 4.6, 4.2, 9], bathroom: [1.6, 3, 4.2, 4.6], studio: [6.4, 3, 9.4, 9] },
			closed: {}, outdoor: { roof: [0, 0, W, 3] },
			doors: [{ at: [4.2, 5.1], width: 0.8 }, { at: [4.2, 3.8], width: 0.75 }, { at: [6.4, 4.3], width: 0.9 }, { at: [5.3, 3], width: 1 }, { at: [7.9, 3], width: 1.6 }],
			windows: [{ at: [1.6, 7], width: 1.2 }, { at: [9.4, 6.2], width: 1.4 }],
			walls: [
				wall(TOP[0], TOP[1], TOP[2], TOP[1], PLASTER), wall(TOP[0], D, TOP[2], D, PLASTER), wall(TOP[0], TOP[1], TOP[0], D, PLASTER), wall(TOP[2], TOP[1], TOP[2], D, PLASTER),
				wall(S.x0, TOP[1] + 2 * T, S.x0, D - 2 * T, RED), wall(S.x1, TOP[1] + 2 * T, S.x1, D - 2 * T, GREEN), across(4.6, TOP[0], S.x0, BLUE),
			],
			items: [
				item('couch', [2.65, 7.9], [1.8, 2]), item('cupboard', [1.92, 5.7], [0.5, 1.6]),
				item('toilet', [3.1, 3.42], [0.4, 0.6], 90), item('sink', [1.88, 4.3], [0.4, 0.5], 0), item('shower', [2.15, 3.55], [0.9, 0.9]),
				item('table', [7.6, 8.6], [2.2, 0.62]), item('couch', [8.85, 7.1], [0.9, 2.2]), item('cupboard', [6.7, 6.4], [0.4, 1.6]), item('table', [8.75, 4.6], [0.9, 1.6]),
				item('table', [9.6, 1.4], [1, 1.6]), item('plant', [0.6, 0.6], [0.5, 0.5]), item('plant', [10.4, 0.6], [0.5, 0.5]),
			],
			start: { heading: 90, stairs: true },
			walk: [
				{ at: [5.5, 4.5] }, { at: [5.3, 4], look: true }, { at: [5.2, 5] }, { at: [3.3, 5.15] }, { at: [3.2, 6.2], look: true }, { at: [3.3, 5.15] }, { at: [5.3, 4.9] }, { at: [5.3, 3.9] },
				{ at: [3.75, 3.9], look: true }, { at: [5.3, 4] }, { at: [7.1, 4.3] }, { at: [7.6, 6.1], look: true }, { at: [7.7, 4] }, { at: [7.9, 1.8], look: true }, { at: [2.8, 1.6], look: true },
				{ at: [5.3, 1.6] }, { at: [5.3, 4.5], stairs: 90 },
			],
		},
	},
	structure({ box, slab, railing }: Kit) {
		const area: Rect = [-T, -T, W + T, D + T], shaft: Rect = [S.x0, S.y, S.x1, S.end];
		const screed: V3 = [175, 175, 172], wood: V3 = [196, 164, 122], white: V3 = [238, 238, 235], lawn: V3 = [120, 165, 85], paving: V3 = [185, 180, 172];
		slab(area, -0.3, 0, screed, []);
		const top: Rect = [TOP[0] - T, TOP[1] - T, TOP[2] + T, TOP[3] + T];
		for (const k of [1, 2, 3, 4]) {
			const z = k * STOREY, holes = k < 4 ? [shaft] : [], inside = k < 3 ? area : top;
			slab(k < 4 ? area : top, z - 0.3, z - 0.15, white, holes);
			slab(inside, z - 0.15, z, wood, holes);
			if (k === 4) break;
			// The shaft walls go through the slabs.
			for (const x of [S.x0, S.x1]) box(x - T, S.y, z - 0.3, x + T, S.end, z, PLASTER);
			box(S.x0, D - T, z - 0.3, S.x1, D + T, z, PLASTER);
		}

		const rise = STOREY / 16, run = 0.27, landing = S.y + 8 * run;
		for (const z of [0, STOREY, 2 * STOREY]) {
			for (let i = 0; i < 8; i++) {
				const c: V3 = i % 2 ? [165, 125, 85] : [182, 142, 100];
				box(S.x0, S.y + i * run, z + i * rise - 0.12, S.mid - 0.04, S.y + (i + 1) * run, z + (i + 1) * rise, c);
				box(S.mid + 0.04, S.y + i * run, z + STOREY - (i + 1) * rise - 0.12, S.x1, S.y + (i + 1) * run, z + STOREY - i * rise, c);
			}
			box(S.x0, landing, z + STOREY / 2 - 0.2, S.x1, S.end, z + STOREY / 2, [165, 125, 85]);
		}
		box(S.mid - 0.04, S.y, 0, S.mid + 0.04, landing, 3 * STOREY + 0.9, [245, 245, 245]);
		railing([S.x0, S.y], [S.mid, S.y], 3 * STOREY);

		// The roof around the top floor: terrace in the south, gravel behind railings at the sides.
		const roof = 3 * STOREY, gravel: V3 = [150, 148, 145];
		box(-T, -T, roof - 0.15, W + T, top[1], roof - 0.01, paving, 0.5);
		box(-T, top[1], roof - 0.15, top[0], D + T, roof - 0.05, gravel);
		box(top[2], top[1], roof - 0.15, W + T, D + T, roof - 0.05, gravel);
		railing([0, 0], [W, 0], roof); railing([0, 0], [0, TOP[1]], roof); railing([W, 0], [W, TOP[1]], roof);
		railing([0, TOP[1]], [TOP[0], TOP[1]], roof); railing([TOP[2], TOP[1]], [W, TOP[1]], roof);

		// The slope: the garden is one storey above the short drive to the garage and the road.
		const g = STOREY - 0.05, far = 14;
		slab([-far, -far, -T, D + far], 0, g, lawn, []);
		slab([W + T, -far, W + far, D + far], 0, g, lawn, []);
		slab([-T, D + T, W + T, D + far], 0, g, lawn, []);
		slab([4.4, -far, W + T, -T], 0, g, lawn, []);
		slab([-T, -4, 4.4, -T], -0.3, 0, paving, []);
		box(-T, -far, -0.3, 4.4, -4, -0.03, [80, 80, 84]);
		box(TERRACE[0], TERRACE[1], g, -T, TERRACE[3], STOREY - 0.01, paving, 0.5);
		box(4.7, -4, g, 5.9, -T, STOREY - 0.01, paving, 0.5);
		const sky: V3 = [175, 210, 240], a = -far, bx = W + far, by = D + far;
		box(a - 1, a, -1, a, by, 20, sky); box(bx, a, -1, bx + 1, by, 20, sky); box(a, a - 1, -1, bx, a, 20, sky); box(a, by, -1, bx, by + 1, 20, sky); box(a, a, 20, bx, by, 21, sky);
	},
};
await main(house, import.meta.url, import.meta.main);
export default house;
