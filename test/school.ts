/**
 * A harder synthetic building than synthetic.ts: L-shaped, two staircases, a void, furniture, toilets and locked rooms.
 *   node test/school.ts <folder>             render a walk through both floors
 *   node test/school.ts <folder> --compare   compare the survey with the true dimensions
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import ffmpegStatic from 'ffmpeg-static';
import { bounds, dist, rotate, type Pt } from '../src/geometry.ts';
import { planSchema, type FloorPlan } from '../src/plan.ts';
import { linkFloors, movePlan } from '../src/stairs.ts';
import { render, type Box, type Pose, type V3 } from './synthetic.ts';

type Rect = [number, number, number, number]; // x0, y0, x1, y1
interface Item { kind: 'table' | 'cupboard' | 'couch' | 'square_pillar' | 'plant' | 'toilet' | 'sink'; at: Pt; size: Pt }
interface Floor {
	rooms: Record<string, Rect>;
	closed: Record<string, Rect>;
	/** Position on the wall, width; `shut` doors belong to closed rooms. */
	doors: { at: Pt; width: number; shut?: boolean }[];
	items: Item[];
	/** Camera path; `look` turns around on the spot. */
	walk: { at: Pt; look?: boolean }[];
}

const STOREY = 3.1, CLEAR = 2.8, DOOR = 2.05, T = 0.075;
const A = { x: 26.5, end: 30, y0: 6, mid: 7.3, y1: 8.6 }; // U-stairs, entered from the west
const B = { x0: 2.36, x1: 7, y0: 9.6, y1: 11 }; // straight stairs, going up towards the west
const VOID: Rect = [10, 7.5, 18, 9.5];

const items = (kind: Item['kind'], size: Pt, ...at: Pt[]): Item[] => at.map(p => ({ kind, at: p, size }));
const WC = [...items('toilet', [0.4, 0.6], [18.55, 0.4], [19.65, 0.4], [20.75, 0.4]), ...items('sink', [0.4, 0.5], [18.28, 3.2], [18.28, 4.2])];
const CUBICLES = [19.1, 20.2, 21.3];

const FLOORS: Record<string, Floor> = {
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
		walk: [
			{ at: [28.3, 9.8] }, { at: [23, 8.6], look: true }, { at: [20, 7.9] }, { at: [20, 4.6], look: true }, { at: [20, 7.9] }, { at: [14, 8.5], look: true },
			{ at: [14, 12.6], look: true }, { at: [14, 8.5] }, { at: [10.7, 8.2] }, { at: [10.2, 4.7], look: true }, { at: [10.2, 6.8] }, { at: [9, 8.5] }, { at: [9.4, 12.6], look: true },
			{ at: [9, 8.5] }, { at: [7.8, 7.5] }, { at: [7.8, 4.6], look: true }, { at: [7.8, 7.5] }, { at: [9, 10.3] }, { at: [8.6, 10.3] }, { at: [8, 8.4] }, { at: [2.5, 8.2], look: true }, { at: [23.6, 8] }, { at: [24.6, 7.3] },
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
		walk: [
			{ at: [24.6, 7.3] }, { at: [23.5, 8.5], look: true }, { at: [23.5, 7] }, { at: [23.5, 4.8], look: true }, { at: [23.5, 7] }, { at: [20, 6.8] }, { at: [20, 4.6], look: true }, { at: [20, 6.8] },
			{ at: [16.4, 6.8] }, { at: [16.4, 4.8], look: true }, { at: [16.4, 6.8] }, { at: [7.8, 6.8] }, { at: [7.8, 4.9], look: true }, { at: [7.8, 6.8] }, { at: [8.6, 8.6], look: true },
			{ at: [9.4, 10.3] }, { at: [9.4, 12.6], look: true }, { at: [9.4, 10.3] }, { at: [15.8, 10.3] }, { at: [20, 9.5], look: true }, { at: [15.8, 10.3] }, { at: [9, 10.2] }, { at: [8, 8.4] },
			{ at: [1.2, 8.3], look: true }, { at: [1, 10.3] }, { at: [1.4, 10.3] },
		],
	},
};

function scene(): Box[] {
	const out: Box[] = [];
	const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: V3, tile?: number) => out.push({ lo: [x0, y0, z0], hi: [x1, y1, z1], color, tile });
	/** A slab over the whole building, without the holes. */
	const slab = (z0: number, z1: number, color: V3, holes: Rect[]) => {
		const ys = [-1, 18, ...holes.flatMap(h => [h[1], h[3]])].sort((a, b) => a - b);
		for (let i = 1; i < ys.length; i++) {
			const y0 = ys[i - 1], y1 = ys[i];
			if (y1 - y0 < 1e-6) continue;
			let x = -1;
			for (const h of holes.filter(h => h[1] < y1 && h[3] > y0).sort((a, b) => a[0] - b[0])) { box(x, y0, z0, h[0], y1, z1, color, 0.5); x = h[2]; }
			box(x, y0, z0, 31, y1, z1, color, 0.5);
		}
	};
	const shaftA: Rect = [A.x, A.y0, A.end, A.y1], shaftB: Rect = [B.x0, B.y0, B.x1, B.y1];
	const tiles: V3 = [190, 180, 165], white: V3 = [235, 235, 232], brown: V3 = [120, 75, 40];
	slab(-0.3, 0, tiles, []);
	for (const [z, holes] of [[STOREY, [shaftA, shaftB, VOID]], [2 * STOREY, [shaftA]]] as [number, Rect[]][]) {
		slab(z - 0.3, z - 0.15, white, holes);
		slab(z - 0.15, z, tiles, holes);
	}
	box(25, 5, 3 * STOREY, 31, 10, 3 * STOREY + 0.2, white);

	const colors: V3[] = [[150, 185, 205], [200, 165, 150], [205, 220, 200], [225, 215, 190], [190, 175, 205]];
	Object.values(FLOORS).forEach((f, level) => {
		const z = level * STOREY;
		const wall = (a: Pt, b: Pt, color: V3) => {
			const k = a[0] === b[0] ? 1 : 0, c = a[1 - k];
			const part = (from: number, to: number, z0: number, z1: number, col = color, t = T) =>
				k ? box(c - t, from, z + z0, c + t, to, z + z1, col) : box(from, c - t, z + z0, to, c + t, z + z1, col);
			let at = a[k] - T;
			for (const d of f.doors.filter(d => d.at[1 - k] === c && d.at[k] > a[k] && d.at[k] < b[k]).sort((p, q) => p.at[k] - q.at[k])) {
				const lo = d.at[k] - d.width / 2, hi = d.at[k] + d.width / 2;
				part(at, lo - 0.06, 0, CLEAR);
				part(lo - 0.06, hi + 0.06, DOOR, CLEAR);
				part(lo - 0.06, lo, 0, DOOR, brown, T + 0.02); part(hi, hi + 0.06, 0, DOOR, brown, T + 0.02);
				part(lo - 0.06, hi + 0.06, DOOR - 0.06, DOOR, brown, T + 0.02);
				if (d.shut) {
					part(lo, hi, 0, DOOR - 0.06, [150, 40, 40], 0.03);
					part(hi - 0.14, hi - 0.04, 1, 1.08, [230, 230, 230], 0.09);
				}
				at = hi + 0.06;
			}
			part(at, b[k] + T, 0, CLEAR);
		};
		const outer: V3 = [225, 225, 220];
		wall([0, 0], [30, 0], outer); wall([0, 0], [0, 17], outer); wall([30, 0], [30, 11], outer);
		wall([0, 17], [20, 17], outer); wall([20, 11], [20, 17], outer);
		wall([0, 6], [30, 6], colors[2]); wall([0, 11], [30, 11], colors[3]);
		const all = Object.values({ ...f.rooms, ...f.closed });
		for (const [i, r] of all.filter(r => r[3] === 6 && r[2] < 30).entries()) wall([r[2], 0], [r[2], 6 - 2 * T], colors[i % 2]);
		wall([12, 11 + 2 * T], [12, 17], colors[4]);
		for (const x of CUBICLES) box(x - 0.03, 0, z, x + 0.03, 1.6, z + 2, [90, 130, 160]);
		for (const { kind, at: [x, y], size: [w, h] } of f.items) {
			const put = (z0: number, z1: number, color: V3, k = 1) => box(x - w / 2 * k, y - h / 2 * k, z + z0, x + w / 2 * k, y + h / 2 * k, z + z1, color);
			if (kind === 'table') { put(0.7, 0.75, [215, 180, 120]); put(0, 0.7, [110, 105, 100], 0.85); }
			if (kind === 'cupboard') put(0, 1.9, [160, 165, 175]);
			if (kind === 'couch') put(0, 0.45, [40, 130, 130]);
			if (kind === 'square_pillar') put(0, CLEAR, [170, 90, 80]);
			if (kind === 'plant') { put(0, 0.4, [140, 90, 60], 0.7); put(0.4, 1.3, [50, 140, 60]); }
			if (kind === 'toilet') { put(0, 0.42, [250, 250, 250]); box(x - 0.2, y - 0.3, z, x + 0.2, y - 0.12, z + 0.85, [240, 240, 240]); }
			if (kind === 'sink') { put(0.7, 0.85, [250, 250, 250]); box(x - 0.2, y - 0.3, z + 1.2, x - 0.17, y + 0.3, z + 1.9, [150, 190, 220]); }
		}
	});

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
	box(A.x, A.y0 - T, 2 * STOREY, A.end, A.y0 + T, 3 * STOREY, colors[2]);
	box(A.end - T, A.y0, CLEAR, A.end + T, A.y1, 3 * STOREY, [225, 225, 220]);
	for (let i = 0; i < 16; i++) box(B.x1 - (i + 1) * run, B.y0, 0, B.x1 - i * run, B.y1, (i + 1) * rise - (i === 15 ? 0.001 : 0), i % 2 ? [185, 150, 110] : [205, 172, 130]);

	const railing = (a: Pt, b: Pt) => {
		const n = Math.ceil(dist(a, b)), r = 0.025, black: V3 = [45, 45, 50];
		for (const h of [0.35, 0.68, 1]) box(Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, STOREY + h - 0.04, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, STOREY + h, black);
		for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; box(x - r, y - r, STOREY, x + r, y + r, STOREY + 1, black); }
	};
	const [x0, y0, x1, y1] = VOID;
	railing([x0, y0], [x1, y0]); railing([x1, y0], [x1, y1]); railing([x0, y1], [x1, y1]); railing([x0, y0], [x0, y1]);
	railing([B.x0, B.y0], [B.x1, B.y0]); railing([B.x1, B.y0], [B.x1, B.y1]);
	return out;
}

function poses(f: Floor, level: number): Pose[] {
	const out: Pose[] = [], angle = (a: number) => ((a + 540) % 360) - 180;
	let [x, y] = f.walk[0].at, heading = level ? 0 : 180;
	const turn = (by: number, pitch: number) => {
		const n = Math.max(1, Math.round(Math.abs(by) / 40)), from = heading;
		for (let i = 1; i <= n; i++) out.push({ x, y, heading: heading = from + by * i / n, pitch });
	};
	const stairs = () => { for (const pitch of [-35, -10, 15]) out.push({ x, y, heading, pitch }); };
	if (level) stairs();
	turn(360, -8);
	for (const { at, look } of f.walk.slice(1)) {
		const by = angle(Math.atan2(at[1] - y, at[0] - x) * 180 / Math.PI - heading);
		if (Math.abs(by) > 20) turn(by, -8);
		heading = Math.atan2(at[1] - y, at[0] - x) * 180 / Math.PI;
		const n = Math.max(1, Math.round(dist([x, y], at) / 1.6)), fx = x, fy = y;
		for (let i = 1; i <= n; i++) out.push({ x: x = fx + (at[0] - fx) * i / n, y: y = fy + (at[1] - fy) * i / n, heading, pitch: -8 });
		if (look) turn(360, -18);
		// Up or down one of the staircases
		if (dist(at, [8.6, 10.3]) < 0.01 || dist(at, [1.4, 10.3]) < 0.01 || (!level && dist(at, [24.6, 7.3]) < 0.01)) { turn(angle((at[0] === 8.6 ? 180 : 0) - heading), -10); stairs(); }
	}
	return out;
}

async function renderAll(dir: string) {
	const w = 960, h = 720, jobs = Object.entries(FLOORS).flatMap(([name, f], level) => poses(f, level).map((pose, i) => ({ name, level, pose, i })));
	const frames: Record<string, Buffer[]> = { '1. stock': [], '2. stock': [] };
	let next = 0;
	await Promise.all(Array.from({ length: 6 }, () => new Promise<void>((done, fail) => {
		const worker = new Worker(new URL(import.meta.url), { workerData: { w, h } });
		const feed = () => next < jobs.length ? worker.postMessage(jobs[next++]) : (void worker.terminate(), done());
		worker.on('error', fail);
		worker.on('message', (m: { name: string; i: number; data: Uint8Array }) => { frames[m.name][m.i] = Buffer.from(m.data); feed(); });
		feed();
	})));
	for (const [name, list] of Object.entries(frames)) {
		mkdirSync(join(dir, name), { recursive: true });
		execFileSync(ffmpegStatic as unknown as string, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-r', '1', '-i', '-', '-r', '3', '-pix_fmt', 'yuv420p', '-crf', '20', join(dir, name, 'tour.mp4')], { input: Buffer.concat(list), maxBuffer: 1 << 28 });
		console.log(`${name}: ${list.length} s of video`);
	}
}

function compare(dir: string) {
	const worst = { room: 0, door: 0, item: 0 };
	const read = (level: number) => planSchema.parse(JSON.parse(readFileSync(join(dir, '_karte', 'plans', `level${level}.json`), 'utf8')));
	const linked = linkFloors(Object.keys(FLOORS).map((name, i) => ({ name, level: i + 1, plan: read(i + 1) })));
	for (const w of linked.warnings) console.log(`! ${w}`);
	// The first floor may be drawn in any of four directions; the others must follow it.
	const corner = (p: FloorPlan, r: Rect) => { const a = bounds(p.rooms.flatMap(r => r.polygon)); return Math.min(...p.rooms.map(q => { const b = bounds(q.polygon); return Math.abs(b.minX - a.minX - r[0]) + Math.abs(b.minY - a.minY - r[1]) + Math.abs(b.maxX - a.minX - r[2]) + Math.abs(b.maxY - a.minY - r[3]); })); };
	const turned = [0, 90, 180, 270].map(q => linked.floors.map(f => movePlan(f.plan, q, p => rotate(p, q))));
	const score = (plans: FloorPlan[]) => Object.values(FLOORS['1. stock'].rooms).reduce((s, r) => s + corner(plans[0], r), 0);
	const plans = turned.reduce((a, b) => (score(b) < score(a) ? b : a));
	const origin = bounds(plans[0].rooms.flatMap(r => r.polygon));
	Object.entries(FLOORS).forEach(([name, f], level) => {
		const plan = plans[level];
		const all = { ...bounds(plan.rooms.flatMap(r => r.polygon)), minX: origin.minX, minY: origin.minY }, at = (p: Pt): Pt => [p[0] + all.minX, p[1] + all.minY];
		console.log(`\n${name}: ${(all.maxX - all.minX).toFixed(2)} x ${(all.maxY - all.minY).toFixed(2)} m (true 30.00 x 17.00)`);
		for (const [room, r] of Object.entries({ ...f.rooms, ...f.closed })) {
			const off = Math.min(...plan.rooms.map(p => { const b = bounds(p.polygon), [x0, y0] = at([r[0], r[1]]), [x1, y1] = at([r[2], r[3]]); return Math.max(Math.abs(b.minX - x0), Math.abs(b.minY - y0), Math.abs(b.maxX - x1), Math.abs(b.maxY - y1)); }));
			if (!(room in f.closed)) worst.room = Math.max(worst.room, off);
			console.log(`  ${room.padEnd(10)} walls off by at most ${off.toFixed(2)} m${room in f.closed ? ' (locked, not visible)' : ''}`);
		}
		for (const d of f.doors) {
			const off = Math.min(...plan.openings.map(o => dist(o.at, at(d.at))));
			if (d.shut) console.log(`  shut door at ${d.at}: ${off < 0.6 ? 'WRONG, drawn as opening' : 'closed'}`);
			else { worst.door = Math.max(worst.door, off); console.log(`  door at ${d.at}: off by ${off.toFixed(2)} m`); }
		}
		const found = [...plan.objects.map(o => ({ kind: o.kind as string, at: o.center })), ...plan.shapes.map(s => { const b = bounds(s.polygon); return { kind: s.kind as string, at: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2] as Pt }; })];
		for (const kind of [...new Set(f.items.map(i => i.kind))]) {
			const offs = f.items.filter(i => i.kind === kind).map(i => Math.min(Infinity, ...found.filter(o => o.kind === kind || (kind === 'plant' && o.kind === 'large_plant')).map(o => dist(o.at, at(i.at)))));
			const near = offs.filter(o => o < 0.75);
			worst.item = Math.max(worst.item, ...near);
			console.log(`  ${kind}: ${near.length} of ${offs.length} found within 0.75 m, ${found.filter(o => o.kind === kind).length} drawn`);
		}
		console.log(`  void: ${plan.rooms.filter(r => r.access === 'open_air').map(r => { const b = bounds(r.polygon); return `${(b.maxX - b.minX).toFixed(2)} x ${(b.maxY - b.minY).toFixed(2)}`; }).join(', ') || 'none'} (true ${level ? '8.00 x 2.00, maybe also above staircase B' : 'none'})`);
		for (const t of plan.transitions) {
			const [cx, cy] = [t.center[0] - all.minX, t.center[1] - all.minY], isA = cx > 15;
			console.log(`  ${t.shaft} ${t.kind} off by ${dist([cx, cy], isA ? [28.25, 7.3] : [4.68, 10.3]).toFixed(2)} m, ${t.length} x ${t.width} (true ${isA ? 'u_stairs 3.5 x 2.6' : 'straight_stairs 4.64 x 1.4'}), direction ${t.direction}, up ${t.goesUp}, down ${t.goesDown}`);
		}
	});
	console.log(`\nWorst: rooms ${worst.room.toFixed(2)} m, doors ${worst.door.toFixed(2)} m, furniture ${worst.item.toFixed(2)} m`);
}

if (!isMainThread) {
	const boxes = scene(), { w, h } = workerData;
	parentPort!.on('message', ({ name, level, pose, i }) => {
		const z = level * STOREY;
		const moved = boxes.map(b => ({ ...b, lo: [b.lo[0], b.lo[1], b.lo[2] - z] as V3, hi: [b.hi[0], b.hi[1], b.hi[2] - z] as V3 }));
		parentPort!.postMessage({ name, i, data: render(moved, pose, w, h, 72) });
	});
} else if (import.meta.main) {
	const [dir, flag] = process.argv.slice(2);
	if (!dir) throw new Error('Usage: node test/school.ts <folder> [--compare]');
	if (flag === '--compare') compare(dir); else await renderAll(dir);
}
