/** Compares the surveyed plans of the synthetic building with its true dimensions: node test/compare.ts <folder> */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bounds, inPolygon, type Pt } from '../src/geometry.ts';
import { parseLevel } from '../src/floors.ts';
import { planSchema } from '../src/plan.ts';
import { STAIRS, TRUTH } from './synthetic.ts';

for (const [name, truth] of Object.entries(TRUTH)) {
	const plan = planSchema.parse(JSON.parse(readFileSync(join(process.argv[2], '_karte', 'plans', `level${parseLevel(name)}.json`), 'utf8')));
	// The origin is free: use the outside corner of the surveyed rooms.
	const all = bounds(plan.rooms.flatMap(r => r.polygon));
	const at = (x: number, y: number): Pt => [x + all.minX, y + all.minY];
	console.log(`\n${name} (origin ${all.minX.toFixed(2)}, ${all.minY.toFixed(2)})`);
	for (const [room, [x0, y0, x1, y1]] of Object.entries(truth.rooms)) {
		const found = plan.rooms.find(r => inPolygon(at((x0 + Math.min(x1, x0 + 6)) / 2, (y0 + y1) / 2), r.polygon));
		const b = found && bounds(found.polygon);
		console.log(`  ${room.padEnd(10)} true ${(x1 - x0).toFixed(2)} x ${(y1 - y0).toFixed(2)}   surveyed ${b ? `${(b.maxX - b.minX).toFixed(2)} x ${(b.maxY - b.minY).toFixed(2)}  (${found.name}, ${found.confidence})` : 'missing'}`);
	}
	for (const d of truth.doors) {
		const p = at(d.x, d.wall === 'south' ? 4 : 6.4);
		const o = plan.openings.map(o => ({ ...o, d: Math.hypot(o.at[0] - p[0], o.at[1] - p[1]) })).sort((a, b) => a.d - b.d)[0];
		console.log(`  door ${d.wall} x=${d.x} w=${d.width}   ${o && o.d < 2 ? `off by ${o.d.toFixed(2)} m, w=${o.width}` : 'missing'}`);
	}
	console.log(`  openings: ${plan.openings.length} surveyed, ${truth.doors.length} true; pillars ${plan.objects.filter(o => o.kind.includes('pillar')).length} of ${truth.pillars.length}`);
	const [cx, cy] = at((STAIRS.x + STAIRS.end) / 2, (STAIRS.up[0] + STAIRS.down[1]) / 2);
	for (const t of plan.transitions) console.log(`  ${t.shaft} ${t.kind} off by ${Math.hypot(t.center[0] - cx, t.center[1] - cy).toFixed(2)} m, ${t.length} x ${t.width} (true ${STAIRS.end - STAIRS.x} x 2.4), direction ${t.direction} (0), up ${t.goesUp} on the ${t.upSide} (right), down ${t.goesDown}`);
}
