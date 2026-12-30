import { z } from 'zod';
import { area, bounds, closestOnSegment, inPolygon, type Pt } from './geometry.ts';

// Claude Code rejects the JSON schema of a tuple (prefixItems), hence a list of length two.
const pt = z.array(z.number()).length(2) as unknown as z.ZodType<Pt>;
const confidence = z.enum(['high', 'medium', 'low']);
const box = {
	center: pt,
	length: z.number().positive().describe('metres along direction'),
	width: z.number().positive().describe('metres across direction'),
	direction: z.number().describe('degrees counter-clockwise from +x'),
};

export const transitionSchema = z.strictObject({
	shaft: z.string().describe('id shared by all floors this staircase or lift connects, e.g. S1, L1'),
	kind: z.enum(['u_stairs', 'straight_stairs', 'spiral_stairs', 'escalator', 'ramp', 'lift']),
	...box,
	goesUp: z.boolean(),
	goesDown: z.boolean(),
	upSide: z.enum(['left', 'right']).describe('side where the flight going up starts (or would start), seen when facing along direction'),
	looks: z.string().describe('features that identify it on other floors'),
	evidence: z.string(),
	confidence,
});

export const planSchema = z.strictObject({
	measurements: z.array(z.strictObject({ what: z.string(), metres: z.number(), basis: z.string(), confidence })),
	rooms: z.array(z.strictObject({
		name: z.string(),
		polygon: z.array(pt).min(3),
		access: z.enum(['runnable', 'obstacles', 'dense_obstacles', 'forbidden', 'out_of_bounds', 'closed', 'open_air', 'outdoor']),
		evidence: z.string(),
		confidence,
	})),
	lines: z.array(z.strictObject({
		kind: z.enum(['outer_wall', 'inner_wall', 'partition', 'curtain', 'passable_railing', 'uncrossable_railing', 'step', 'stage_edge']),
		points: z.array(pt).min(2),
		closed: z.boolean(),
	})),
	openings: z.array(z.strictObject({ at: pt, width: z.number().positive(), kind: z.enum(['open', 'auto_closing']) })),
	objects: z.array(z.strictObject({
		kind: z.enum(['table', 'round_table', 'cupboard', 'couch', 'round_pillar', 'square_pillar', 'plant', 'large_plant', 'sculpture',
			'toilet', 'shower', 'sink', 'water_feature', 'other_round', 'other']),
		...box,
	})),
	shapes: z.array(z.strictObject({ kind: z.enum(['table', 'cupboard', 'couch']), polygon: z.array(pt).min(3) }))
		.describe('furniture that is not a plain rectangle, e.g. tables pushed together'),
	internalStairs: z.array(z.strictObject(box)).describe('stairs that stay on this floor'),
	transitions: z.array(transitionSchema),
	questions: z.array(z.string()),
});

export type FloorPlan = z.infer<typeof planSchema>;
export type Transition = z.infer<typeof transitionSchema>;

export const planJsonSchema = () => {
	const { $schema, ...schema } = z.toJSONSchema(planSchema) as Record<string, unknown>;
	return schema;
};

export const planPoints = (p: FloorPlan): Pt[] => [
	...p.rooms.flatMap(r => r.polygon), ...p.lines.flatMap(l => l.points), ...p.transitions.map(t => t.center),
];

const segments = (pts: Pt[], closed: boolean): [Pt, Pt][] =>
	pts.slice(0, closed ? pts.length : -1).map((p, i) => [p, pts[(i + 1) % pts.length]]);

const near = (p: Pt, pts: Pt[], closed: boolean) => Math.min(...segments(pts, closed).map(([a, b]) => closestOnSegment(p, a, b).d));

/** Contradictions inside one floor. They go back to Claude for the review and into the report. */
export function checkPlan(plan: FloorPlan): string[] {
	const out: string[] = [];
	if (!plan.rooms.length) return ['The plan has no rooms.'];
	const walls = plan.lines.filter(l => !['step', 'stage_edge'].includes(l.kind));
	for (const o of plan.openings) {
		if (!walls.some(w => near(o.at, w.points, w.closed) < 0.75)) out.push(`Opening at (${o.at}) is not on a wall.`);
		if (o.width < 0.6 || o.width > 8) out.push(`Opening at (${o.at}) is ${o.width} m wide.`);
	}
	for (const r of plan.rooms) {
		if (area(r.polygon) < 0.8) out.push(`Room "${r.name}" has only ${area(r.polygon).toFixed(1)} m².`);
		const enclosed = segments(r.polygon, true).every(([a, b]) => {
			const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
			return walls.some(w => near(m, w.points, w.closed) < 0.4);
		});
		if (enclosed && ['runnable', 'obstacles', 'dense_obstacles'].includes(r.access)
			&& !plan.openings.some(o => near(o.at, r.polygon, true) < 0.75)
			&& !plan.transitions.some(t => inPolygon(t.center, r.polygon) || near(t.center, r.polygon, true) < t.length))
			out.push(`Room "${r.name}" is walled in: no opening on its boundary.`);
	}
	const b = bounds(plan.rooms.flatMap(r => r.polygon));
	const step = Math.max(0.25, Math.max(b.maxX - b.minX, b.maxY - b.minY) / 400);
	const overlap = new Map<string, number>();
	for (let x = b.minX + step / 2; x < b.maxX; x += step) {
		for (let y = b.minY + step / 2; y < b.maxY; y += step) {
			const hit = plan.rooms.filter(r => inPolygon([x, y], r.polygon));
			for (let i = 1; i < hit.length; i++) {
				const key = `Rooms "${hit[0].name}" and "${hit[i].name}" overlap`;
				overlap.set(key, (overlap.get(key) ?? 0) + step * step);
			}
		}
	}
	for (const [k, a] of overlap) if (a > 1) out.push(`${k} by ${a.toFixed(1)} m².`);
	const ids = plan.transitions.map(t => t.shaft);
	for (const id of new Set(ids.filter((s, i) => ids.indexOf(s) !== i))) out.push(`Shaft ${id} appears twice on this floor.`);
	for (const t of plan.transitions) if (!t.goesUp && !t.goesDown) out.push(`Shaft ${t.shaft} goes neither up nor down.`);
	return out;
}
