import { add, bounds, closestOnSegment, dist, inPolygon, lerp, mul, rect, sub, unit, type Pt, subtract } from './geometry.ts';
import { planPoints, type FloorPlan, type Transition } from './plan.ts';
import type { LinkedBuilding } from './stairs.ts';

/** An object on the map, still in metres. `code` is the ISInOM 2027 symbol number. */
export interface MapObject { code: string; pts: Pt[]; closed?: boolean; rotation?: number; text?: string }

const LINES: Record<FloorPlan['lines'][number]['kind'], string> = {
	outer_wall: '1102', inner_wall: '1103', partition: '1105', curtain: '1106',
	passable_railing: '516', uncrossable_railing: '518', step: '1201', stage_edge: '1202',
};
/** Closed rooms are grey blocks. Voids are pink, because white means runnable. */
const ROOMS: Record<FloorPlan['rooms'][number]['access'], string> = {
	runnable: '1203', obstacles: '1407', dense_obstacles: '1408', forbidden: '520', out_of_bounds: '1222', open_air: '1222', closed: '521', outdoor: '1203',
};
const BOXES: Partial<Record<FloorPlan['objects'][number]['kind'], string>> = { table: '1401.100', cupboard: '1402.1', couch: '1403.1' };
const POINTS: Partial<Record<FloorPlan['objects'][number]['kind'], string>> = {
	round_pillar: '1107', square_pillar: '1109', plant: '418', large_plant: '417', sculpture: '526',
	toilet: '1302', shower: '1303', sink: '1304', water_feature: '1305', other_round: '530', other: '531',
};
/** Up and down symbol per kind. */
const FLIGHTS = { u_stairs: ['1206', '1207'], straight_stairs: ['1206', '1207'], escalator: ['1214', '1215'], ramp: ['1219', '1220'] };

/** Smallest gaps that stay readable at 1:700: the check circles 1102.100 and 1103.400 of the symbol set. */
const MIN_GAP = { outer_wall: 0.84, other: 0.7 };

/** Cuts the openings into a wall. Returns the remaining pieces and the gaps, each as a polyline. */
export function cutWall(points: Pt[], closed: boolean, gaps: { at: Pt; width: number }[]): { pieces: Pt[][]; cuts: Pt[][] } {
	const line = closed ? [...points, points[0]] : points;
	const pos = [0];
	for (let i = 1; i < line.length; i++) pos.push(pos[i - 1] + dist(line[i - 1], line[i]));
	const total = pos[pos.length - 1];

	const ranges: [number, number][] = [];
	for (const g of gaps) {
		let best = { d: Infinity, s: 0 };
		for (let i = 1; i < line.length; i++) {
			const c = closestOnSegment(g.at, line[i - 1], line[i]);
			if (c.d < best.d) best = { d: c.d, s: pos[i - 1] + c.t * (pos[i] - pos[i - 1]) };
		}
		const a = best.s - g.width / 2, b = best.s + g.width / 2;
		if (closed && a < 0) ranges.push([a + total, total], [0, b]);
		else if (closed && b > total) ranges.push([a, total], [0, b - total]);
		else ranges.push([Math.max(0, a), Math.min(total, b)]);
	}
	const slice = (a: number, b: number): Pt[] => {
		const at = (s: number): Pt => {
			const i = Math.max(1, pos.findIndex(p => p >= s - 1e-9));
			return lerp(line[i - 1], line[i], pos[i] === pos[i - 1] ? 0 : (s - pos[i - 1]) / (pos[i] - pos[i - 1]));
		};
		return [at(a), ...line.filter((_, i) => pos[i] > a + 1e-6 && pos[i] < b - 1e-6), at(b)];
	};
	const pieces: Pt[][] = [];
	let s = 0;
	for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
		if (a - s > 0.05) pieces.push(slice(s, a));
		s = Math.max(s, b);
	}
	if (total - s > 0.05) pieces.push(slice(s, total));
	// Without a gap at the start of a closed wall, its corner there has to stay in one piece.
	if (closed && pieces.length > 1 && dist(pieces[0][0], pieces.at(-1)!.at(-1)!) < 1e-6) pieces.unshift([...pieces.pop()!, ...pieces.shift()!.slice(1)]);
	return { pieces, cuts: ranges.map(([a, b]) => slice(a, b)) };
}

function drawWalls(plan: FloorPlan): MapObject[] {
	const out: MapObject[] = [];
	const distance = (o: { at: Pt }, l: FloorPlan['lines'][number]) => {
		const pts = l.closed ? [...l.points, l.points[0]] : l.points;
		return Math.min(...pts.slice(1).map((p, i) => closestOnSegment(o.at, pts[i], p).d));
	};
	const nearest = plan.openings.map(o => Math.min(Infinity, ...plan.lines.map(l => distance(o, l))));
	for (const l of plan.lines) {
		const min = l.kind === 'outer_wall' ? MIN_GAP.outer_wall : MIN_GAP.other;
		// Two parallel lines may describe the same wall, so an opening cuts everything as close as the nearest one.
		const hits = plan.openings.filter((o, i) => nearest[i] < 0.75 && distance(o, l) < nearest[i] + 0.25);
		if (!hits.length) {
			out.push({ code: LINES[l.kind], pts: l.points, closed: l.closed });
			continue;
		}
		const { pieces } = cutWall(l.points, l.closed, hits.map(o => ({ at: o.at, width: Math.max(min, o.width) })));
		out.push(...pieces.map(pts => ({ code: LINES[l.kind], pts })));
		for (const o of hits.filter(h => h.kind === 'auto_closing'))
			for (const pts of cutWall(l.points, l.closed, [{ at: o.at, width: Math.max(min, o.width) }]).cuts) out.push({ code: '1104', pts });
	}
	return out;
}

/** Local coordinates of a shaft: `s` metres from the entry along direction, `c` metres to the left of its centre line. */
const inShaft = (t: Transition) => (s: number, c: number): Pt =>
	add(t.center, add(mul(unit(t.direction), s - t.length / 2), mul(unit(t.direction + 90), c)));

/**
 * Flights as on competition maps: the plan is a section at chest height. The flight going up is visible until the
 * diagonal cut, behind the cut you see the flight that comes from below.
 */
export function drawTransition(t: Transition): MapObject[] {
	const at = inShaft(t), L = t.length, W = t.width / 2;
	if (t.kind === 'lift') return [{ code: '1217', pts: rect(t.center, L, t.width, t.direction), closed: true }];
	if (t.kind === 'spiral_stairs') return [{ code: t.goesUp && t.goesDown ? '1210' : t.goesUp ? '1208' : '1209', pts: [t.center], rotation: t.direction }];
	const [up, down] = FLIGHTS[t.kind];
	const both = t.goesUp && t.goesDown;
	if (t.kind === 'u_stairs') {
		// The near part is the start of the flight going up. With only one direction it is the side you cannot enter.
		const side = (t.upSide === 'left' ? W : -W) * (t.goesUp && !t.goesDown ? -1 : 1);
		const outer = at(L * 0.3, side), centre = at(L * 0.5, 0);
		return [
			{ code: both ? up : '1222', pts: [at(0, side), outer, centre, at(0, 0)], closed: true },
			{ code: t.goesDown ? down : up, pts: [outer, at(L, side), at(L, -side), at(0, -side), at(0, 0), centre], closed: true },
			{ code: '1207.100', pts: [outer, centre] },
			{ code: '1103', pts: [at(0, 0), at(L - Math.min(W, L * 0.4), 0)] },
		];
	}
	if (!both) return [{ code: t.goesUp ? up : down, pts: rect(t.center, L, t.width, t.direction), closed: true }];
	if (t.kind === 'escalator') {
		const side = t.upSide === 'left' ? W : -W;
		return [
			{ code: up, pts: [at(0, 0), at(0, side), at(L, side), at(L, 0)], closed: true },
			{ code: down, pts: [at(0, 0), at(0, -side), at(L, -side), at(L, 0)], closed: true },
			{ code: '1207.100', pts: [at(0, 0), at(L, 0)] },
		];
	}
	// Flights above each other: you enter the one going up here, and the one going down at the far end.
	const slant = Math.min(W, L / 4) / 2, a = at(L / 2 - slant, W), b = at(L / 2 + slant, -W);
	return [
		{ code: up, pts: [at(0, W), a, b, at(0, -W)], closed: true },
		{ code: down, pts: [a, at(L, W), at(L, -W), b], closed: true },
		{ code: '1207.100', pts: [a, b] },
	];
}

/** Half the drawn width of a wall in metres. */
const halfWidth = (kind: FloorPlan['lines'][number]['kind']) => (kind === 'outer_wall' ? 0.28 : 0.14);

/** Walls are drawn wider than a line, so a shaft that reaches the middle of a wall is cut back to its face. */
export function trimToWalls(t: Transition, plan: FloorPlan): Transition {
	const walls = plan.lines.filter(l => l.kind !== 'step' && l.kind !== 'stage_edge').flatMap(l =>
		l.points.slice(l.closed ? 0 : 1).map((p, i) => ({ a: l.points.at(l.closed ? i - 1 : i)!, b: p, half: halfWidth(l.kind) })));
	const dot = (p: Pt, q: Pt) => p[0] * q[0] + p[1] * q[1];
	const side = (angle: number, reach: number, across: number) => {
		const out = unit(t.direction + angle), edge = unit(t.direction + angle + 90);
		let limit = reach;
		for (const { a, b, half } of walls) {
			const p = sub(a, t.center), q = sub(b, t.center);
			const parallel = Math.abs(dot(sub(q, p), out)) < 0.15 * dist(p, q);
			const from = Math.max(-across, Math.min(dot(p, edge), dot(q, edge))), to = Math.min(across, Math.max(dot(p, edge), dot(q, edge)));
			const wall = (dot(p, out) + dot(q, out)) / 2;
			if (parallel && to - from > 0.3 && Math.abs(wall - reach) < half + 0.25) limit = Math.min(limit, wall - half);
		}
		return limit;
	};
	const L = t.length / 2, W = t.width / 2;
	const far = side(0, L, W), left = side(90, W, L), near = side(180, L, W), right = side(270, W, L);
	const shift = add(mul(unit(t.direction), (far - near) / 2), mul(unit(t.direction + 90), (left - right) / 2));
	return { ...t, center: add(t.center, shift), length: far + near, width: left + right };
}

export interface Letter { text: string; at: Pt }

/**
 * Puts each letter beside its staircase, at the same spot on every floor: preferably outside the building or on a closed
 * room, off walls and furniture. The floors must already lie on top of each other.
 */
export function placeLetters(plans: FloorPlan[], letters: Map<string, string>): Map<string, Letter> {
	const box = 1.1;
	const floors = plans.map(plan => ({
		plan,
		shafts: plan.transitions.map(o => rect(o.center, o.length, o.width, o.direction)),
		furniture: [...plan.shapes.map(o => o.polygon), ...plan.objects.map(o => rect(o.center, o.length + 0.4, o.width + 0.4, o.direction))],
		runnable: plan.rooms.filter(r => r.access !== 'closed' && r.access !== 'open_air').map(r => r.polygon),
		walls: plan.lines.flatMap(l => l.points.slice(l.closed ? 0 : 1).map((p, i) => [l.points.at(l.closed ? i - 1 : i)!, p] as [Pt, Pt])),
	}));
	const placed = new Map<string, Letter>();
	for (const [shaft, text] of letters) {
		const on = floors.flatMap(f => f.plan.transitions.filter(t => t.shaft === shaft).map(t => ({ ...f, t })));
		if (!on.length) continue;
		const b = bounds(on.flatMap(({ t }) => (t.kind === 'spiral_stairs' ? rect(t.center, 2, 2, 0) : rect(t.center, t.length, t.width, t.direction))));
		const middle: Pt = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
		let best = { cost: Infinity, at: middle };
		for (let k = 0; k < 4; k++) for (let angle = 0; angle < 360; angle += 15) {
			// Walk along a rectangle around the shaft.
			const reach: Pt = [(b.maxX - b.minX) / 2 + box + 0.3 + k * 0.7, (b.maxY - b.minY) / 2 + box + 0.3 + k * 0.7];
			const u = unit(angle), scale = Math.min(reach[0] / Math.abs(u[0]), reach[1] / Math.abs(u[1]));
			const p = add(middle, mul(u, scale)), own = dist(p, middle);
			let cost = [...placed.values()].some(o => dist(o.at, p) < 2.5) ? 1000 : 0;
			for (const { plan, shafts, walls, furniture, runnable } of on) {
				// Straight above, below or beside looks best, and it must not seem to belong to another staircase.
				cost += k * 3 + (angle % 90 ? 0.2 : 0) + (plan.transitions.some(o => o.shaft !== shaft && dist(o.center, p) < own * 1.5) ? 10 : 0);
				for (let x = -box; x <= box; x += box / 2) for (let y = -box; y <= box; y += box / 2) {
					const q = add(p, [x, y]);
					if (shafts.some(s => inPolygon(q, s))) cost += 5;
					if (walls.some(([v, w]) => closestOnSegment(q, v, w).d < 0.35)) cost += 2;
					if (furniture.some(f => inPolygon(q, f))) cost += 1.5;
					if (runnable.some(r => inPolygon(q, r))) cost += 0.4;
				}
			}
			if (cost < best.cost) best = { cost, at: p };
		}
		placed.set(shaft, { text, at: best.at });
	}
	return placed;
}

export function drawFloor(plan: FloorPlan, letters: Map<string, Letter> = new Map()): MapObject[] {
	const shafts = [...plan.transitions, ...plan.internalStairs].map(t => rect(t.center, t.length, t.width, t.direction));
	return [
		...plan.rooms.flatMap(r => {
			// Mapper paints pink over stairs.
			const pieces = ROOMS[r.access] === '1222' ? shafts.reduce((all, s) => all.flatMap(p => subtract(p, s)), [r.polygon]) : [r.polygon];
			return pieces.map(pts => ({ code: ROOMS[r.access], pts, closed: true }));
		}),
		...plan.rooms.filter(r => r.access === 'outdoor').map(r => ({ code: '1204', pts: r.polygon, closed: true })),
		...plan.internalStairs.map(s => ({ code: '1205', pts: rect(s.center, s.length, s.width, s.direction), closed: true, rotation: s.direction + 90 })),
		...plan.shapes.map(s => ({ code: BOXES[s.kind]!, pts: s.polygon, closed: true })),
		...plan.objects.map((o): MapObject => {
			const code = BOXES[o.kind];
			if (code) return { code, pts: rect(o.center, o.length, o.width, o.direction), closed: true };
			// The two round tables of the set are 0.75 and 1.45 m wide.
			if (o.kind === 'round_table') return { code: Math.max(o.length, o.width) > 1.1 ? '1401.111' : '1401.110', pts: [o.center] };
			// Unrotated, the toilet and sink symbols face down the page.
			const turn = o.kind === 'toilet' || o.kind === 'sink' ? 90 : 0;
			return { code: o.kind === 'round_pillar' && Math.max(o.length, o.width) > 0.7 ? '1108' : POINTS[o.kind]!, pts: [o.center], rotation: o.direction + turn };
		}),
		...plan.transitions.flatMap(t => drawTransition(t.kind === 'spiral_stairs' ? t : trimToWalls(t, plan))),
		...drawWalls(plan),
		...[...letters].filter(([shaft]) => plan.transitions.some(t => t.shaft === shaft)).map(([, l]) => ({ code: '1221', pts: [l.at], text: l.text })),
	];
}

export interface Part { name: string; objects: MapObject[] }

const PAPER = Math.SQRT2;

/**
 * Places the floors in a grid like on competition maps: lowest floor at the bottom left, every floor at the same spot of
 * its cell and in the same orientation, blue lines between the cells. The number of columns gives the smallest sheet.
 */
export function layOut({ floors, letters }: LinkedBuilding): Part[] {
	const b = bounds(floors.flatMap(f => planPoints(f.plan)));
	const placed = placeLetters(floors.map(f => f.plan), letters);
	const digits = Math.max(...floors.map(f => String(f.level).length));
	const cell: Pt = [b.maxX - b.minX + 12 + digits * 5, Math.max(b.maxY - b.minY, 7) + 10];
	const sheet = (columns: number) => {
		const w = columns * cell[0], h = Math.ceil(floors.length / columns) * cell[1];
		return Math.max(Math.max(w, h) / PAPER, Math.min(w, h));
	};
	const columns = floors.map((_, i) => i + 1).reduce((best, c) => (sheet(c) < sheet(best) - 0.01 ? c : best), 1);
	const rows = Math.ceil(floors.length / columns);
	const parts = floors.map((f, i): Part => {
		// Lower left corner of the cell; the whole grid is centred on the map origin.
		const corner: Pt = [((i % columns) - columns / 2) * cell[0], (Math.floor(i / columns) - rows / 2) * cell[1]];
		const objects = drawFloor(f.plan, placed);
		objects.push({ code: '1782', pts: [[b.maxX + 5, b.minY]], text: String(f.level) });
		return { name: f.name, objects: objects.map(o => ({ ...o, pts: o.pts.map(p => add(p, [corner[0] + 5 - b.minX, corner[1] + 5 - b.minY])) })) };
	});
	const W = (columns * cell[0]) / 2, H = (rows * cell[1]) / 2;
	for (let r = 1; r < rows; r++) parts[0].objects.push({ code: '1784', pts: [[-W, r * cell[1] - H], [W, r * cell[1] - H]] });
	for (let c = 1; c < columns; c++) parts[0].objects.push({ code: '1784', pts: [[c * cell[0] - W, -H], [c * cell[0] - W, H]] });
	return parts;
}
