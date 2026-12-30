import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutWall, drawFloor, drawTransition, layOut, placeLetters, trimToWalls } from '../src/draw.ts';
import { parseLevel } from '../src/floors.ts';
import { add, area, bounds, dist, inPolygon, rect, rotate, subtract, type Pt } from '../src/geometry.ts';
import { focalPixels, sharpness } from '../src/media.ts';
import { readSymbols, writeOmap } from '../src/omap.ts';
import { checkPlan, planSchema, type FloorPlan, type Transition } from '../src/plan.ts';
import { linkFloors, renameShafts } from '../src/stairs.ts';
import { readFileSync } from 'node:fs';

const stairs = (over: Partial<Transition> = {}): Transition => ({
	shaft: 'S1', kind: 'u_stairs', center: [10, 2], length: 4, width: 2, direction: 0, goesUp: true, goesDown: false,
	upSide: 'right', looks: '', evidence: '', confidence: 'high', ...over,
});
const plan = (transitions: Transition[], over: Partial<FloorPlan> = {}): FloorPlan => ({
	measurements: [], objects: [], shapes: [], internalStairs: [], questions: [], transitions,
	rooms: [{ name: 'hall', polygon: [[0, 0], [8, 0], [8, 4], [0, 4]], access: 'runnable', evidence: '', confidence: 'high' }],
	lines: [{ kind: 'outer_wall', points: [[0, 0], [8, 0], [8, 4], [0, 4]], closed: true }],
	openings: [{ at: [8, 2], width: 1, kind: 'open' }], ...over,
});
const floor = (level: number, p: FloorPlan) => ({ name: `${level}. stock`, level, plan: p });
const close = (a: Pt, b: Pt) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01, `${a} != ${b}`);

test('folder names give the level', () => {
	const cases: [string, number | 'top' | null][] = [['1. stock', 1], ['2.Stock', 2], ['EG', 0], ['1. OG', 1], ['UG', -1], ['2. UG', -2],
		['Erdgeschoss', 0], ['floor 3', 3], ['level -1', -1], ['4', 4], ['3', 3], ['Dachstock', 'top'], ['Attika', 'top'], ['2. stock (Attika)', 2], ['1_stock', 1], ['Treppenhaus', null], ['Ferien 2024', null]];
	for (const [name, level] of cases) assert.equal(parseLevel(name), level, name);
});

test('openings cut walls, also across the start of a closed wall', () => {
	const open = cutWall([[0, 0], [10, 0]], false, [{ at: [4, 0.2], width: 2 }]);
	assert.deepEqual(open.pieces, [[[0, 0], [3, 0]], [[5, 0], [10, 0]]]);
	assert.deepEqual(open.cuts, [[[3, 0], [5, 0]]]);
	const square: Pt[] = [[0, 0], [4, 0], [4, 4], [0, 4]];
	const { pieces } = cutWall(square, true, [{ at: [0, 0], width: 2 }]);
	assert.deepEqual(pieces, [[[1, 0], [4, 0], [4, 4], [0, 4], [0, 1]]]);
	assert.deepEqual(cutWall(square, true, [{ at: [2, 4], width: 2 }]).pieces, [[[1, 4], [0, 4], [0, 0], [4, 0], [4, 4], [3, 4]]]);
	assert.deepEqual(cutWall([[0, 0], [1, 0]], false, [{ at: [0.5, 0], width: 3 }]).pieces, []);
});

test('an opening cuts a wall drawn twice, but not the wall opposite', () => {
	const p = plan([], { lines: [0, 0.1, 2].map(y => ({ kind: 'inner_wall', points: [[0, y], [8, y]], closed: false })), openings: [{ at: [4, 0], width: 1, kind: 'auto_closing' }] });
	const drawn = drawFloor(p);
	assert.equal(drawn.filter(o => o.code === '1103').length, 5);
	assert.equal(drawn.filter(o => o.code === '1104').length, 2);
});

test('up flight starts at the entry on the stated side', () => {
	for (const [direction, upSide, entry] of [[0, 'right', [8.2, 1.2]], [0, 'left', [8.2, 2.8]], [90, 'right', [10.8, 0.2]]] as const) {
		const both = drawTransition(stairs({ goesDown: true, direction, upSide }));
		const hit = (objects: typeof both) => objects.filter(o => o.closed && inPolygon(entry as unknown as Pt, o.pts)).map(o => o.code);
		assert.deepEqual(hit(both), ['1206']);
		assert.deepEqual(hit(drawTransition(stairs({ direction, upSide }))), ['1206']);
		assert.deepEqual(hit(drawTransition(stairs({ direction, upSide, goesUp: false, goesDown: true }))), ['1222']);
		const total = both.filter(o => o.closed).reduce((sum, o) => sum + area(o.pts), 0);
		assert.ok(Math.abs(total - 8) < 1e-6);
	}
});

test('stairs stop at the face of the walls around them', () => {
	const p = plan([], { lines: [
		{ kind: 'outer_wall', points: [[12, 0], [12, 8]], closed: false }, // far end
		{ kind: 'partition', points: [[0, 3], [12, 3]], closed: false }, // left
		{ kind: 'inner_wall', points: [[0, -2], [12, -2]], closed: false }, // too far away
	] });
	const t = trimToWalls(stairs(), p);
	const b = bounds(rect(t.center, t.length, t.width, t.direction));
	close([b.minX, b.minY], [8, 1]);
	close([b.maxX, b.maxY], [11.72, 2.86]);
	const drawn = drawFloor(plan([stairs()], { lines: p.lines, openings: [] })).map(o => o.code);
	assert.ok(drawn.indexOf('1102') > drawn.lastIndexOf('1206'));
});

test('the staircase letter stands beside the stairs, outside if possible, at the same spot on all floors', () => {
	const t = stairs({ center: [2, 2.9], length: 3 });
	// Upstairs a wall runs where the letter would stand on the lower floor alone.
	const alone = placeLetters([plan([t])], new Map([['S1', 'A']])).get('S1')!.at;
	const upper = plan([t], { lines: [{ kind: 'outer_wall', points: [add(alone, [-1, 0]), add(alone, [1, 0])], closed: false }] });
	const { at } = placeLetters([plan([t]), upper], new Map([['S1', 'A']])).get('S1')!;
	assert.notDeepEqual(at, alone);
	for (const p of [alone, at]) {
		assert.ok(!inPolygon(p, rect(t.center, t.length, t.width, 0)));
		assert.ok(!inPolygon(p, plan([]).rooms[0].polygon));
	}
	const letter = (p: FloorPlan) => drawFloor(p, new Map([['S1', { text: 'A', at }]])).filter(o => o.code === '1221').map(o => o.pts[0]);
	assert.deepEqual(letter(upper), [at]);
	assert.deepEqual(letter(plan([])), []);
});

test('floors are moved until two shared shafts coincide', () => {
	const lift = stairs({ shaft: 'L1', kind: 'lift', center: [2, 5] });
	const shift = (p: Pt): Pt => { const q = rotate(p, 8); return [q[0] + 3, q[1] - 1]; };
	const upper = plan([stairs({ center: shift([10, 2]), goesDown: true, goesUp: false }), { ...lift, center: shift([2, 5]) }]);
	const { floors, warnings } = linkFloors([floor(2, upper), floor(1, plan([stairs(), lift]))]);
	assert.deepEqual(floors.map(f => f.level), [1, 2]);
	close(floors[1].plan.transitions[0].center, [10, 2]);
	close(floors[1].plan.transitions[1].center, [2, 5]);
	assert.ok(warnings.every(w => w.startsWith('L1')), warnings.join());
});

test('stairs missing on the neighbouring floor are added there', () => {
	const { floors, warnings } = linkFloors([floor(1, plan([stairs({ kind: 'straight_stairs' })])), floor(2, plan([]))]);
	const added = floors[1].plan.transitions[0];
	assert.deepEqual([added.goesUp, added.goesDown, added.direction, added.confidence], [false, true, 180, 'low']);
	assert.ok(warnings.some(w => w.includes('was not found')));
});

test('a missing storey is not bridged', () => {
	const { floors, warnings } = linkFloors([floor(1, plan([stairs()])), floor(3, plan([]))]);
	assert.equal(floors[1].plan.transitions.length, 0);
	assert.ok(warnings.some(w => w.includes('no footage between')));
});

test('letters are the same on all floors and skip lifts', () => {
	const ts = [stairs({ shaft: 'S7', center: [20, 0] }), stairs({ shaft: 'L1', kind: 'lift' }), stairs({ shaft: 'S9', center: [1, 0] })];
	const { letters } = linkFloors([floor(1, plan(ts)), floor(2, plan(ts))]);
	assert.deepEqual([...letters], [['S9', 'A'], ['S7', 'B']]);
});

test('contradictions are reported', () => {
	assert.deepEqual(checkPlan(plan([])), []);
	const room = plan([]).rooms[0];
	const bad = checkPlan(plan([stairs({ center: [30, 2] }), stairs({ center: [30, 2] })], { rooms: [room, { ...room, name: 'copy' }], openings: [{ at: [4, 2], width: 1, kind: 'open' }] })).join('\n');
	for (const part of ['not on a wall', 'overlap by 32', 'walled in', 'S1 appears twice']) assert.match(bad, new RegExp(part));
});

test('focal length refers to the image diagonal', () => {
	assert.ok(Math.abs(focalPixels(43.27, 4000, 3000) - 5000) < 0.01);
});

test('floors form a grid from the bottom left, all at the same spot of their cell', () => {
	const tall = plan([], { rooms: [{ ...plan([]).rooms[0], polygon: [[0, 0], [30, 0], [30, 40], [0, 40]] }], lines: [], openings: [] });
	const parts = layOut(linkFloors([-1, 0, 1, 2, 3].map(l => floor(l, tall))));
	const corner = parts.map(p => p.objects[0].pts[0]);
	assert.equal(corner[0][1], corner[1][1]);
	assert.ok(corner[1][0] > corner[0][0] + 30 && corner[2][1] > corner[0][1] + 40);
	assert.equal(corner[2][0], corner[0][0]);
	assert.equal(parts.flatMap(p => p.objects).filter(o => o.code === '1784').length, 3);
});

test('the map uses existing symbols, 1 m is 1/0.7 mm and floors do not overlap', () => {
	const symbols = readSymbols(readFileSync(new URL('../assets/ISInOM-2027_700.omap', import.meta.url), 'utf8'));
	assert.equal(symbols.size, 129);
	assert.deepEqual(symbols.get('1205'), { id: 29, type: 4, rotatable: true });
	assert.equal(symbols.get('1102')!.rotatable, false);
	const objects = (['table', 'round_table', 'cupboard', 'couch', 'round_pillar', 'square_pillar', 'plant', 'large_plant', 'sculpture', 'toilet', 'shower', 'sink', 'water_feature', 'other_round', 'other'] as const)
		.map((kind, i) => ({ kind, center: [i / 2, 1] as Pt, length: 1, width: 0.5, direction: 30 }));
	const lines = (['outer_wall', 'inner_wall', 'partition', 'curtain', 'passable_railing', 'uncrossable_railing', 'step', 'stage_edge'] as const)
		.map((kind, i) => ({ kind, points: [[0, i], [7, i]] as Pt[], closed: false }));
	const rooms = (['runnable', 'obstacles', 'dense_obstacles', 'forbidden', 'out_of_bounds', 'closed', 'open_air', 'outdoor'] as const).map(access => ({ ...plan([]).rooms[0], access }));
	const transitions = (['u_stairs', 'straight_stairs', 'spiral_stairs', 'escalator', 'ramp', 'lift'] as const).map((kind, i) => stairs({ kind, shaft: `S${i}`, goesDown: true }));
	const p = plan(transitions, { objects, lines, rooms, shapes: [{ kind: 'table', polygon: [[0, 0], [3, 0], [0, 3]] }], internalStairs: [{ center: [1, 1], length: 1, width: 2, direction: 90 }] });
	const parts = layOut(linkFloors([floor(1, p), floor(2, p)]));
	const boxes = parts.map(q => bounds(q.objects.filter(o => o.code !== '1784').flatMap(o => o.pts)));
	assert.ok(boxes[0].maxY < boxes[1].minY || boxes[0].maxX < boxes[1].minX);
	const xml = writeOmap(parts);
	assert.match(xml, /<parts count="2" current="0">\n<part name="1\. stock"><objects count="\d+">/);
	assert.ok(!xml.includes('NaN'));
	const wall = writeOmap([{ name: 'a&b', objects: [{ code: '1102', pts: [[0, 0], [7, -7]] }] }]);
	assert.match(wall, /<part name="a&#38;b">/);
	assert.match(wall, /symbol="2"><coords count="2">0 0;10000 10000 16;</);
});

test('voids are pink, but never over stairs', () => {
	const hall: Pt[] = [[0, 0], [10, 0], [10, 10], [4, 10], [4, 6], [0, 6]];
	const t = stairs({ kind: 'straight_stairs', center: [5, 5], length: 4, width: 2, direction: 30 });
	const pink = drawFloor(plan([t], { rooms: [{ ...plan([]).rooms[0], polygon: hall, access: 'open_air' }], lines: [] })).filter(o => o.code === '1222');
	const covered = (p: Pt) => pink.some(o => inPolygon(p, o.pts));
	const hole = rect(t.center, 4, 2, 30);
	for (let x = 0.03; x < 10; x += 0.27) for (let y = 0.04; y < 10; y += 0.29) {
		assert.equal(covered([x, y]), inPolygon([x, y], hall) && !inPolygon([x, y], hole), `${x} ${y}`);
	}
	assert.deepEqual(subtract(hall, rect([20, 20], 1, 1, 0)), [hall]);
});

test('floors that were surveyed the other way round are turned back', () => {
	const u = stairs({ shaft: 'S1', center: [20, 3], direction: 0 }), s = stairs({ shaft: 'S2', kind: 'straight_stairs', center: [4, 9], length: 4.6, width: 1.4, direction: 180 });
	for (const turn of [0, 90, 180, 270]) for (const shafts of [[u], [s], [u, s]]) {
		const move = (p: Pt): Pt => add(rotate(p, -turn), [7, -2]);
		const upper = plan(shafts.map(t => ({ ...t, center: move(t.center), direction: t.direction - turn + (t === s ? 180 : 0), goesUp: false, goesDown: true })));
		const { floors, warnings } = linkFloors([floor(1, plan(shafts)), floor(2, upper)]);
		assert.deepEqual(warnings, []);
		shafts.forEach((t, i) => assert.ok(dist(floors[1].plan.transitions[i].center, t.center) < 1e-6, `${turn}`));
	}
});

test('shafts get building-wide ids, and never the same one twice on a floor', () => {
	const floors = [floor(1, plan([stairs({ shaft: 'S1' }), stairs({ shaft: 'S2' })])), floor(2, plan([stairs({ shaft: 'S1' })]))];
	const m = (level: number, shaft: string, building: string) => ({ level, shaft, building, reason: '' });
	const ids = renameShafts(floors, [m(1, 'S1', 'S1'), m(1, 'S2', 'S1'), m(2, 'S1', 'S1')]).map(f => f.plan.transitions.map(t => t.shaft));
	assert.deepEqual(ids, [['S1', 'S2-level1'], ['S1']]);
});

test('a blurred frame counts as less sharp', () => {
	const edge = (soft: number) => Uint8Array.from({ length: 40 * 30 }, (_, i) => 255 * Math.min(1, Math.max(0, ((i % 40) - 20) / soft + 0.5)));
	assert.ok(sharpness(edge(1), 40) > 2 * sharpness(edge(6), 40));
});

test('the samples are linked without contradictions', () => {
	for (const [name, levels, letters] of [['school', [1, 2], ['A', 'B']], ['house', [-1, 0, 1, 2], ['A']]] as const) {
		const floors = levels.map(level => floor(level, planSchema.parse(JSON.parse(readFileSync(new URL(`../sample/${name}/_karte/plans/level${level}.json`, import.meta.url), 'utf8')))));
		for (const f of floors) assert.deepEqual(checkPlan(f.plan), []);
		const building = linkFloors(floors);
		assert.deepEqual(building.warnings, []);
		assert.deepEqual([...building.letters.values()], [...letters]);
		assert.ok(!writeOmap(layOut(building)).includes('NaN'));
	}
});
