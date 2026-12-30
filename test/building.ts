/**
 * Invented buildings with known dimensions: renders a walk through each floor as video, and compares a survey with the truth.
 * Used by school.ts and house.ts. x east, y north, z up, metres; the lowest floor is at z = 0.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import ffmpegStatic from 'ffmpeg-static';
import { bounds, dist, rotate, type Pt } from '../src/geometry.ts';
import { planSchema, type FloorPlan, type Transition } from '../src/plan.ts';
import { parseLevel } from '../src/floors.ts';
import { linkFloors, movePlan } from '../src/stairs.ts';
import { render, type Box, type Pose, type V3 } from './synthetic.ts';

export type Rect = [number, number, number, number]; // x0, y0, x1, y1
/** `face`: direction from the wall into the room, for toilets and sinks. */
export interface Item { kind: FloorPlan['objects'][number]['kind'] | 'car'; at: Pt; size: Pt; face?: number }
export interface Floor {
	/** If it differs from the building */
	size?: string;
	rooms: Record<string, Rect>;
	closed: Record<string, Rect>;
	/** Usable terraces outside the walls */
	outdoor?: Record<string, Rect>;
	/** Position on the wall, width; `shut` doors belong to closed rooms. */
	doors: { at: Pt; width: number; shut?: boolean }[];
	windows?: { at: Pt; width: number }[];
	walls: [Pt, Pt, V3][];
	items: Item[];
	voids?: string;
	/** Camera path. The first point says where the camera looks. `look` turns around on the spot, `stairs` looks at stairs in that direction. */
	start: { heading: number; stairs?: boolean };
	walk: { at: Pt; look?: boolean; stairs?: number }[];
}
export interface Building {
	size: string;
	storey: number;
	clear: number;
	/** From the bottom up, by folder name */
	floors: Record<string, Floor>;
	shafts: { kind: Transition['kind']; center: Pt; length: number; width: number }[];
	/** Slabs, stairs, railings and whatever else is special about the building */
	structure(kit: Kit): void;
}

const DOOR = 2.05;
export const T = 0.075; // half a wall

export function makeKit(storey: number) {
	const out: Box[] = [];
	const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: V3, tile?: number) => { out.push({ lo: [x0, y0, z0], hi: [x1, y1, z1], color, tile }); };
	/** A slab over the whole area, without the holes. */
	const slab = ([left, bottom, right, top]: Rect, z0: number, z1: number, color: V3, holes: Rect[]) => {
		const ys = [bottom, top, ...holes.flatMap(h => [h[1], h[3]])].sort((a, b) => a - b);
		for (let i = 1; i < ys.length; i++) {
			const y0 = ys[i - 1], y1 = ys[i];
			if (y1 - y0 < 1e-6) continue;
			let x = left;
			for (const h of holes.filter(h => h[1] < y1 && h[3] > y0).sort((a, b) => a[0] - b[0])) { box(x, y0, z0, h[0], y1, z1, color, 0.5); x = h[2]; }
			box(x, y0, z0, right, y1, z1, color, 0.5);
		}
	};
	const railing = (a: Pt, b: Pt, z: number) => {
		const n = Math.ceil(dist(a, b)), r = 0.025, black: V3 = [45, 45, 50];
		for (const h of [0.35, 0.68, 1]) box(Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, z + h - 0.04, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, z + h, black);
		for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; box(x - r, y - r, z, x + r, y + r, z + 1, black); }
	};
	return { out, box, slab, railing, storey };
}
export type Kit = ReturnType<typeof makeKit>;

export function scene(b: Building): Box[] {
	const kit = makeKit(b.storey), { box } = kit, CLEAR = b.clear, brown: V3 = [120, 75, 40];
	b.structure(kit);
	Object.values(b.floors).forEach((f, level) => {
		const z = level * b.storey;
		const wall = (a: Pt, b: Pt, color: V3) => {
			const k = a[0] === b[0] ? 1 : 0, c = a[1 - k];
			const part = (from: number, to: number, z0: number, z1: number, col = color, t = T) =>
				k ? box(c - t, from, z + z0, c + t, to, z + z1, col) : box(from, c - t, z + z0, to, c + t, z + z1, col);
			let at = a[k] - T;
			const openings: { at: Pt; width: number; shut?: boolean; sill?: number }[] = [...f.doors, ...(f.windows ?? []).map(o => ({ ...o, sill: 0.9 }))];
			for (const d of openings.filter(d => d.at[1 - k] === c && d.at[k] > a[k] && d.at[k] < b[k]).sort((p, q) => p.at[k] - q.at[k])) {
				const lo = d.at[k] - d.width / 2, hi = d.at[k] + d.width / 2;
				part(at, lo - 0.06, 0, CLEAR);
				part(lo - 0.06, hi + 0.06, DOOR, CLEAR);
				const frame = d.sill ? [240, 240, 240] as V3 : brown, low = d.sill ?? 0;
				if (d.sill) { part(lo - 0.06, hi + 0.06, 0, low); part(lo - 0.06, hi + 0.06, low - 0.06, low, frame, T + 0.02); }
				part(lo - 0.06, lo, low, DOOR, frame, T + 0.02); part(hi, hi + 0.06, low, DOOR, frame, T + 0.02);
				part(lo - 0.06, hi + 0.06, DOOR - 0.06, DOOR, frame, T + 0.02);
				if (d.shut) {
					part(lo, hi, 0, DOOR - 0.06, [150, 40, 40], 0.03);
					part(hi - 0.14, hi - 0.04, 1, 1.08, [230, 230, 230], 0.09);
				}
				at = hi + 0.06;
			}
			part(at, b[k] + T, 0, CLEAR);
		};
		for (const [p, q, color] of f.walls) wall(p, q, color);
		for (const { kind, at: [x, y], size: [w, h], face } of f.items) {
			const put = (z0: number, z1: number, color: V3, k = 1) => box(x - w / 2 * k, y - h / 2 * k, z + z0, x + w / 2 * k, y + h / 2 * k, z + z1, color);
			if (kind === 'table') { put(0.7, 0.75, [215, 180, 120]); put(0, 0.7, [110, 105, 100], 0.85); }
			if (kind === 'cupboard') put(0, 1.9, [160, 165, 175]);
			if (kind === 'couch') put(0, 0.45, [40, 130, 130]);
			if (kind === 'square_pillar') put(0, CLEAR, [170, 90, 80]);
			if (kind === 'plant') { put(0, 0.4, [140, 90, 60], 0.7); put(0.4, 1.3, [50, 140, 60]); }
			// A box behind the thing, at the wall: `depth` deep, seen from the room
			const back = (dir: number, d0: number, d1: number, half: number, z0: number, z1: number, color: V3) => {
				const [u, v] = [Math.round(Math.cos(dir * Math.PI / 180)), Math.round(Math.sin(dir * Math.PI / 180))];
				const p = [x - u * d0 - v * half, y - v * d0 - u * half], q = [x - u * d1 + v * half, y - v * d1 + u * half];
				box(Math.min(p[0], q[0]), Math.min(p[1], q[1]), z + z0, Math.max(p[0], q[0]), Math.max(p[1], q[1]), z + z1, color);
			};
			if (kind === 'toilet') { put(0, 0.42, [250, 250, 250]); back(face ?? 90, 0.12, 0.3, 0.2, 0, 0.85, [240, 240, 240]); }
			if (kind === 'sink') { put(0.7, 0.85, [250, 250, 250]); back(face ?? 0, 0.17, 0.2, 0.3, 1.2, 1.9, [150, 190, 220]); }
			if (kind === 'shower') { put(0, 0.08, [250, 250, 250]); box(x - w / 2, y + h / 2 - 0.02, z, x + w / 2, y + h / 2, z + 1.95, [170, 205, 215]); box(x - 0.03, y - h / 2, z + 0.9, x + 0.03, y - h / 2 + 0.06, z + 2.1, [90, 90, 95]); }
			if (kind === 'car') {
				put(0.3, 0.85, [180, 40, 45]); box(x - w / 2 + 0.12, y - h / 4, z + 0.85, x + w / 2 - 0.12, y + h / 3, z + 1.42, [60, 75, 90]);
				for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(x + sx * (w / 2 - 0.1) - 0.11, y + sy * h * 0.31 - 0.32, z, x + sx * (w / 2 - 0.1) + 0.11, y + sy * h * 0.31 + 0.32, z + 0.64, [30, 30, 32]);
			}
		}
	});
	return kit.out;
}

export function poses(f: Floor): Pose[] {
	const out: Pose[] = [], angle = (a: number) => ((a + 540) % 360) - 180;
	let [x, y] = f.walk[0].at, heading = f.start.heading;
	const turn = (by: number, pitch: number) => {
		const n = Math.max(1, Math.round(Math.abs(by) / 40)), from = heading;
		for (let i = 1; i <= n; i++) out.push({ x, y, heading: heading = from + by * i / n, pitch });
	};
	const stairs = () => { for (const pitch of [-35, -10, 15]) out.push({ x, y, heading, pitch }); };
	if (f.start.stairs) stairs();
	turn(360, -8);
	for (const { at, look, stairs: up } of f.walk.slice(1)) {
		const by = angle(Math.atan2(at[1] - y, at[0] - x) * 180 / Math.PI - heading);
		if (Math.abs(by) > 20) turn(by, -8);
		heading = Math.atan2(at[1] - y, at[0] - x) * 180 / Math.PI;
		const n = Math.max(1, Math.round(dist([x, y], at) / 1.6)), fx = x, fy = y;
		for (let i = 1; i <= n; i++) out.push({ x: x = fx + (at[0] - fx) * i / n, y: y = fy + (at[1] - fy) * i / n, heading, pitch: -8 });
		if (look) turn(360, -18);
		if (up !== undefined) { turn(angle(up - heading), -10); stairs(); }
	}
	return out;
}

async function renderAll(b: Building, dir: string, script: string) {
	const w = 960, h = 720, jobs = Object.entries(b.floors).flatMap(([name, f], level) => poses(f).map((pose, i) => ({ name, level, pose, i })));
	const frames: Record<string, Buffer[]> = Object.fromEntries(Object.keys(b.floors).map(n => [n, []]));
	let next = 0;
	await Promise.all(Array.from({ length: 6 }, () => new Promise<void>((done, fail) => {
		const worker = new Worker(new URL(script), { workerData: { w, h } });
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

/** The building without terraces and drives */
const outline = (p: FloorPlan) => bounds(p.rooms.filter(r => r.access !== 'outdoor').flatMap(r => r.polygon));

function compare(b: Building, dir: string) {
	const FLOORS = b.floors, levels = Object.keys(FLOORS).map(n => parseLevel(n) as number);
	const worst = { room: 0, door: 0, item: 0 };
	const read = (level: number) => planSchema.parse(JSON.parse(readFileSync(join(dir, '_karte', 'plans', `level${level}.json`), 'utf8')));
	const linked = linkFloors(Object.keys(FLOORS).map((name, i) => ({ name, level: levels[i], plan: read(levels[i]) })));
	for (const w of linked.warnings) console.log(`! ${w}`);
	// The first floor may be drawn in any of four directions; the others must follow it.
	const corner = (p: FloorPlan, r: Rect) => { const a = outline(p); return Math.min(...p.rooms.map(q => { const b = bounds(q.polygon); return Math.abs(b.minX - a.minX - r[0]) + Math.abs(b.minY - a.minY - r[1]) + Math.abs(b.maxX - a.minX - r[2]) + Math.abs(b.maxY - a.minY - r[3]); })); };
	const turned = [0, 90, 180, 270].map(q => linked.floors.map(f => movePlan(f.plan, q, p => rotate(p, q))));
	const score = (plans: FloorPlan[]) => Object.values(Object.values(FLOORS)[0].rooms).reduce((s, r) => s + corner(plans[0], r), 0);
	const plans = turned.reduce((a, b) => (score(b) < score(a) ? b : a));
	const origin = outline(plans[0]);
	Object.entries(FLOORS).forEach(([name, f], level) => {
		const plan = plans[level];
		const all = { ...outline(plan), minX: origin.minX, minY: origin.minY }, at = (p: Pt): Pt => [p[0] + all.minX, p[1] + all.minY];
		console.log(`\n${name}: ${(all.maxX - all.minX).toFixed(2)} x ${(all.maxY - all.minY).toFixed(2)} m (true ${f.size ?? b.size})`);
		for (const [room, r] of Object.entries({ ...f.rooms, ...f.closed, ...f.outdoor })) {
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
		console.log(`  void: ${plan.rooms.filter(r => r.access === 'open_air').map(r => { const b = bounds(r.polygon); return `${(b.maxX - b.minX).toFixed(2)} x ${(b.maxY - b.minY).toFixed(2)}`; }).join(', ') || 'none'} (true ${f.voids ?? 'none'})`);
		for (const t of plan.transitions) {
			const at: Pt = [t.center[0] - all.minX, t.center[1] - all.minY];
			const s = b.shafts.reduce((p, q) => (dist(q.center, at) < dist(p.center, at) ? q : p));
			console.log(`  ${t.shaft} ${t.kind} off by ${dist(at, s.center).toFixed(2)} m, ${t.length} x ${t.width} (true ${s.kind} ${+s.length.toFixed(2)} x ${+s.width.toFixed(2)}), direction ${t.direction}, up ${t.goesUp}, down ${t.goesDown}`);
		}
	});
	console.log(`\nWorst: rooms ${worst.room.toFixed(2)} m, doors ${worst.door.toFixed(2)} m, furniture ${worst.item.toFixed(2)} m`);
}

/** Entry point of a building script, also for its render workers. */
export async function main(b: Building, script: string, direct: boolean) {
	if (!isMainThread) {
		const boxes = scene(b), { w, h } = workerData;
		parentPort!.on('message', ({ name, level, pose, i }) => {
			const z = level * b.storey;
			const moved = boxes.map(b => ({ ...b, lo: [b.lo[0], b.lo[1], b.lo[2] - z] as V3, hi: [b.hi[0], b.hi[1], b.hi[2] - z] as V3 }));
			parentPort!.postMessage({ name, i, data: render(moved, pose, w, h, 72) });
		});
	} else if (direct) {
		const [dir, flag] = process.argv.slice(2);
		if (!dir) throw new Error('Usage: node <script> <folder> [--compare]');
		if (flag === '--compare') compare(b, dir); else await renderAll(b, dir, script);
	}
}
