/**
 * Renders a walk through a small invented building with known dimensions, as input for an end-to-end check:
 *   node test/synthetic.ts <folder>
 * Everything is an axis-aligned box; x east, y north, z up, metres.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import ffmpegStatic from 'ffmpeg-static';
import sharp from 'sharp';

export type V3 = [number, number, number];
export interface Box { lo: V3; hi: V3; color: V3; tile?: number }
interface Door { wall: 'south' | 'north'; x: number; width: number }
interface Truth { rooms: Record<string, [number, number, number, number]>; doors: Door[]; walk: [number, number][]; pillars: [number, number][] }

const HEIGHT = 2.8, DOOR = 2.05, T = 0.075; // T: half a wall
export const CORRIDOR = [4, 6.4] as const;
export const STAIRS = { x: 13.5, end: 17, up: [4, 5.2], down: [5.2, 6.4] } as const;

/** Rooms as x0, y0, x1, y1. Every room is entered from the corridor. */
export const TRUTH: Record<string, Truth> = {
	'1. stock': {
		rooms: { corridor: [0, 4, 13.5, 6.4], southWest: [0, 0, 6, 4], southEast: [6, 0, 17, 4], northWest: [0, 6.4, 8, 9], northEast: [8, 6.4, 17, 9] },
		doors: [{ wall: 'north', x: 2, width: 0.9 }, { wall: 'south', x: 4.5, width: 0.9 }, { wall: 'south', x: 8, width: 0.9 }, { wall: 'north', x: 10, width: 0.9 }],
		walk: [[2, 7.5], [4.5, 2.6], [8, 2.4], [10, 7.5]], pillars: [],
	},
	'2. stock': {
		rooms: { corridor: [0, 4, 13.5, 6.4], southWest: [0, 0, 10, 4], southEast: [10, 0, 17, 4], northWest: [0, 6.4, 5, 9], northEast: [5, 6.4, 17, 9] },
		doors: [{ wall: 'north', x: 3.5, width: 0.9 }, { wall: 'north', x: 6.5, width: 2 }, { wall: 'south', x: 7, width: 0.9 }, { wall: 'south', x: 11.5, width: 0.9 }],
		walk: [[3.5, 7.5], [6.5, 7.5], [7, 2.8], [11.5, 2.4]], pillars: [[3, 2], [5, 2]],
	},
};

function boxes(name: string): Box[] {
	const t = TRUTH[name], first = name.startsWith('1');
	const out: Box[] = [];
	const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: V3, tile?: number) =>
		out.push({ lo: [x0, y0, z0], hi: [x1, y1, z1], color, tile });
	const wall = (x0: number, y0: number, x1: number, y1: number, color: V3, z0 = 0, z1 = HEIGHT) => box(x0 - T, y0 - T, z0, x1 + T, y1 + T, z1, color);
	const floor: V3 = [190, 180, 165], ceiling: V3 = [235, 235, 232];
	box(-1, -1, -0.3, STAIRS.x, 10, 0, floor, 0.5);
	box(-1, -1, -0.3, 18, 4, 0, floor, 0.5);
	box(-1, 6.4, -0.3, 18, 10, 0, floor, 0.5);
	box(-1, -1, HEIGHT, STAIRS.x, 10, HEIGHT + 0.3, ceiling, 0.6);
	box(-1, -1, HEIGHT, 18, 4, HEIGHT + 0.3, ceiling, 0.6);
	box(-1, 6.4, HEIGHT, 18, 10, HEIGHT + 0.3, ceiling, 0.6);
	const outer: V3 = [225, 215, 190];
	wall(0, 0, 17, 0, outer); wall(0, 9, 17, 9, outer); wall(0, 0, 0, 9, outer); wall(17, 0, 17, 9, outer, -HEIGHT, 2 * HEIGHT);
	const divider = (x: number, y0: number, y1: number, c: V3) => wall(x, y0, x, y1, c);
	divider(t.rooms.southWest[2], 0, 4 - 2 * T, [150, 185, 205]);
	divider(t.rooms.northWest[2], 6.4 + 2 * T, 9, [200, 165, 150]);
	for (const side of ['south', 'north'] as const) {
		const y = side === 'south' ? 4 : 6.4, color: V3 = side === 'south' ? [225, 225, 220] : [205, 220, 200];
		let x = 0;
		for (const d of t.doors.filter(o => o.wall === side).sort((a, b) => a.x - b.x)) {
			const a = d.x - d.width / 2, b = d.x + d.width / 2, brown: V3 = [120, 75, 40];
			box(x - T, y - T, 0, a - 0.06, y + T, HEIGHT, color);
			box(a - 0.06, y - T, DOOR, b + 0.06, y + T, HEIGHT, color);
			box(a - 0.06, y - T - 0.02, 0, a, y + T + 0.02, DOOR, brown);
			box(b, y - T - 0.02, 0, b + 0.06, y + T + 0.02, DOOR, brown);
			box(a - 0.06, y - T - 0.02, DOOR - 0.06, b + 0.06, y + T + 0.02, DOOR, brown);
			x = b + 0.06 + T;
		}
		box(x - T, y - T, first ? 0 : -HEIGHT, 17, y + T, 2 * HEIGHT, color);
	}
	for (const [x, y] of t.pillars) box(x - 0.2, y - 0.2, 0, x + 0.2, y + 0.2, HEIGHT, [170, 90, 80]);

	// Stairwell: 8 steps, half landing, 8 steps. The storey above and below repeats it.
	const rise = HEIGHT / 16, run = 0.29, step: V3 = [150, 150, 155], { x, end, up, down } = STAIRS;
	for (const z of first ? [0] : [0, -HEIGHT]) {
		for (let i = 0; i < 8; i++) {
			const c: V3 = i % 2 ? step : [170, 170, 175];
			box(x + i * run, up[0], z + i * rise - 0.12, x + (i + 1) * run, up[1] - 0.05, z + (i + 1) * rise, c);
			box(x + i * run, down[0] + 0.05, z + HEIGHT - (i + 1) * rise - 0.12, x + (i + 1) * run, down[1], z + HEIGHT - i * rise, c);
		}
		box(x + 8 * run, up[0], z + HEIGHT / 2 - 0.2, end, down[1], z + HEIGHT / 2, step);
	}
	box(x, 5.15, first ? 0 : -HEIGHT, x + 8 * run, 5.25, HEIGHT + 0.9, [60, 110, 170]); // blue centre wall between the flights
	if (first) box(x, down[0], -0.3, end, down[1], 0, floor);
	box(x, 4, 2 * HEIGHT, 18, 6.4, 2 * HEIGHT + 0.3, ceiling);
	return out;
}

export interface Pose { x: number; y: number; heading: number; pitch: number }

function walk(name: string, rate: number): Pose[] {
	const poses: Pose[] = [];
	let x = 0.7, y = 5.2, heading = 0;
	const push = (pitch = -5) => poses.push({ x, y, heading, pitch });
	const turn = (by: number, pitch?: number) => {
		const n = Math.max(1, Math.round((Math.abs(by) / 75) * rate)), from = heading;
		for (let i = 1; i <= n; i++) { heading = from + (by * i) / n; push(pitch); }
	};
	const go = (tx: number, ty: number) => {
		const target = (Math.atan2(ty - y, tx - x) * 180) / Math.PI;
		const by = ((target - heading + 540) % 360) - 180;
		if (Math.abs(by) > 1) turn(by);
		const n = Math.max(1, Math.round(Math.hypot(tx - x, ty - y) * rate)), fx = x, fy = y;
		for (let i = 1; i <= n; i++) { x = fx + ((tx - fx) * i) / n; y = fy + ((ty - fy) * i) / n; push(); }
	};
	push();
	for (const [rx, ry] of TRUTH[name].walk) { go(rx, 5.2); go(rx, ry); turn(360, -12); go(rx, 5.2); }
	go(12.2, 5.2);
	turn(-heading % 360);
	for (const pitch of [-15, -30, 0, 15, 25]) { push(pitch); push(pitch); }
	turn(-35, -20); turn(70, -20);
	return poses;
}

export function render(scene: Box[], p: Pose, w: number, h: number, hfov: number): Buffer {
	const out = Buffer.alloc(w * h * 3);
	const r = Math.PI / 180, f = w / 2 / Math.tan((hfov / 2) * r);
	const ch = Math.cos(p.heading * r), sh = Math.sin(p.heading * r), cp = Math.cos(p.pitch * r), sp = Math.sin(p.pitch * r);
	const o: V3 = [p.x, p.y, 1.6];
	const ray = (i: number, j: number): V3 => {
		const u = (i + 0.5 - w / 2) / f, v = (h / 2 - j - 0.5) / f, fwd = cp - v * sp;
		return [ch * fwd + sh * u, sh * fwd - ch * u, sp + v * cp];
	};
	// Test only the boxes whose bounding sphere touches the cone around a tile of pixels, nearest first.
	const balls = scene.map(b => {
		const c = [0, 1, 2].map(k => (b.lo[k] + b.hi[k]) / 2 - o[k]), near = Math.hypot(...[0, 1, 2].map(k => Math.max(b.lo[k] - o[k], 0, o[k] - b.hi[k])));
		return { b, c, near, d: Math.hypot(...c), r: Math.hypot(...[0, 1, 2].map(k => b.hi[k] - b.lo[k])) / 2 };
	}).sort((a, b) => a.near - b.near);
	const TILE = 16;
	for (let tj = 0; tj < h; tj += TILE) for (let ti = 0; ti < w; ti += TILE) {
		const axis3 = ray(ti + TILE / 2 - 0.5, tj + TILE / 2 - 0.5), len = Math.hypot(...axis3);
		const half = TILE / f; // more than half the diagonal of the tile, in radians
		const seen = balls.filter(({ c, d, r }) => d <= r || Math.acos(Math.max(-1, Math.min(1, (c[0] * axis3[0] + c[1] * axis3[1] + c[2] * axis3[2]) / d / len))) <= half + Math.asin(r / d));
		for (let j = tj; j < Math.min(h, tj + TILE); j++) for (let i = ti; i < Math.min(w, ti + TILE); i++) shade(i, j, seen);
	}
	return out;

	function shade(i: number, j: number, seen: typeof balls) {
		const d = ray(i, j), size = Math.hypot(...d);
		let best = Infinity, hit: Box | undefined, axis = 0;
		for (const { b, near: closest } of seen) {
			if (closest > best * size) break;
			let near = 1e-3, far = best, a = -1;
			for (let k = 0; k < 3; k++) {
				const inv = 1 / d[k];
				let t0 = (b.lo[k] - o[k]) * inv, t1 = (b.hi[k] - o[k]) * inv;
				if (t0 > t1) { const s = t0; t0 = t1; t1 = s; }
				if (t0 > near) { near = t0; a = k; }
				if (t1 < far) far = t1;
				if (near >= far) break;
			}
			if (near < far && a >= 0) { best = near; hit = b; axis = a; }
		}
		if (!hit) return;
		const q = [0, 1, 2].map(k => o[k] + d[k] * best);
		let light = [0.82, 0.95, d[2] > 0 ? 0.9 : 1][axis] * (1 / (1 + best * 0.025));
		// Dark lines along box edges and between tiles, about 1 cm wide.
		const [k1, k2] = [0, 1, 2].filter(k => k !== axis), line = 0.008 + best * 0.0012;
		if (!hit.tile && Math.min(q[k1] - hit.lo[k1], hit.hi[k1] - q[k1], q[k2] - hit.lo[k2], hit.hi[k2] - q[k2]) < line) light *= 0.6;
		if (hit.tile) for (const k of [0, 1]) { const m = ((q[k] % hit.tile) + hit.tile) % hit.tile; if (Math.min(m, hit.tile - m) < line) light *= 0.75; }
		for (let k = 0; k < 3; k++) out[(j * w + i) * 3 + k] = Math.min(255, hit.color[k] * light);
	}
}

async function renderFloor(dir: string, name: string) {
	const w = 768, h = 576, rate = 2, scene = boxes(name), poses = walk(name, rate);
	const raw = Buffer.concat(poses.map(p => render(scene, p, w, h, 72)));
	execFileSync(ffmpegStatic as unknown as string, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-r', String(rate), '-i', '-', '-pix_fmt', 'yuv420p', '-crf', '20', join(dir, name, 'rundgang.mp4')], { input: raw, maxBuffer: 1 << 28 });
	// 26 mm equivalent, like a phone: 69.4° over the long side of a 4:3 image.
	const photo = render(scene, { x: 11.4, y: 5.2, heading: 0, pitch: -12 }, 1200, 900, 69.4);
	await sharp(photo, { raw: { width: 1200, height: 900, channels: 3 } }).withExif({ IFD2: { FocalLengthIn35mmFilm: '26' } }).jpeg().toFile(join(dir, name, 'treppe.jpg'));
	console.log(`${name}: ${poses.length / rate} s of video`);
}

if (!isMainThread && workerData.name) await renderFloor(workerData.dir, workerData.name);
else if (import.meta.main) {
	const dir = process.argv[2];
	if (!dir) throw new Error('Usage: node test/synthetic.ts <folder>');
	for (const name of Object.keys(TRUTH)) {
		mkdirSync(join(dir, name), { recursive: true });
		new Worker(new URL(import.meta.url), { workerData: { dir, name } });
	}
}
