import { add, dist, mul, rotate, sub, type Pt } from './geometry.ts';
import type { FloorPlan, Transition } from './plan.ts';

export interface Floor { name: string; level: number; plan: FloorPlan }
export interface LinkedBuilding { floors: Floor[]; letters: Map<string, string>; warnings: string[] }

const MAX_ROTATION = 15;

function movePlan(plan: FloorPlan, turn: number, move: (p: Pt) => Pt): FloorPlan {
	const box = <T extends { center: Pt; direction: number }>(o: T): T => ({ ...o, center: move(o.center), direction: o.direction + turn });
	return {
		...plan,
		rooms: plan.rooms.map(r => ({ ...r, polygon: r.polygon.map(move) })),
		lines: plan.lines.map(l => ({ ...l, points: l.points.map(move) })),
		openings: plan.openings.map(o => ({ ...o, at: move(o.at) })),
		objects: plan.objects.map(box), internalStairs: plan.internalStairs.map(box), transitions: plan.transitions.map(box),
	};
}

/** Best rotation and shift that puts the points `from` onto `to` (least squares, no scaling). */
export function fit(from: Pt[], to: Pt[]): { turn: number; move: (p: Pt) => Pt; residual: number } {
	const mean = (ps: Pt[]): Pt => mul(ps.reduce(add, [0, 0]), 1 / ps.length);
	const cf = mean(from), ct = mean(to);
	let sin = 0, cos = 0;
	from.forEach((p, i) => {
		const a = sub(p, cf), b = sub(to[i], ct);
		cos += a[0] * b[0] + a[1] * b[1];
		sin += a[0] * b[1] - a[1] * b[0];
	});
	const turn = from.length < 2 ? 0 : (Math.atan2(sin, cos) * 180) / Math.PI;
	const move = (p: Pt) => add(rotate(sub(p, cf), turn), ct);
	return { turn, move, residual: Math.max(...from.map((p, i) => dist(move(p), to[i]))) };
}

/** What a transition looks like from the other floor, for a floor where it was not filmed. */
function counterpart(t: Transition, goes: 'up' | 'down'): Transition {
	const arrivesOpposite = t.kind === 'straight_stairs' || t.kind === 'escalator' || t.kind === 'ramp';
	return {
		...t, goesUp: goes === 'up', goesDown: goes === 'down',
		direction: arrivesOpposite ? t.direction + 180 : t.direction,
		evidence: 'inferred from the neighbouring floor', confidence: 'low',
	};
}

/**
 * Turns separately drawn floors into one building:
 * stairs and lifts are vertical, so floors are moved until shared shafts lie on top of each other;
 * a flight going up must arrive as a flight going down; every shared staircase gets one letter.
 */
export function linkFloors(input: Floor[]): LinkedBuilding {
	const warnings: string[] = [];
	const floors = structuredClone(input).sort((a, b) => a.level - b.level);

	for (let i = 1; i < floors.length; i++) {
		const below = floors[i - 1], here = floors[i];
		const pairs = here.plan.transitions.flatMap(t => {
			const s = below.plan.transitions.find(o => o.shaft === t.shaft);
			return s ? [[t.center, s.center] as [Pt, Pt]] : [];
		});
		if (!pairs.length) {
			warnings.push(`"${here.name}" and "${below.name}" share no staircase or lift. Their position relative to each other is a guess.`);
			continue;
		}
		let f = fit(pairs.map(p => p[0]), pairs.map(p => p[1]));
		if (Math.abs(f.turn) > MAX_ROTATION) {
			warnings.push(`The shafts of "${here.name}" and "${below.name}" would need a ${f.turn.toFixed(0)}° turn to match. Only shifted; check the shaft ids.`);
			const shift = mul(pairs.reduce<Pt>((s, [a, b]) => add(s, sub(b, a)), [0, 0]), 1 / pairs.length);
			const move = (p: Pt) => add(p, shift);
			f = { turn: 0, move, residual: Math.max(...pairs.map(([a, b]) => dist(move(a), b))) };
		}
		if (f.residual > 1.5) warnings.push(`Shafts of "${here.name}" and "${below.name}" are still ${f.residual.toFixed(1)} m apart after aligning. One floor is probably scaled wrongly.`);
		here.plan = movePlan(here.plan, f.turn, f.move);
	}

	for (let i = 0; i + 1 < floors.length; i++) {
		const lower = floors[i], upper = floors[i + 1];
		if (upper.level - lower.level !== 1) {
			warnings.push(`There is no footage between "${lower.name}" and "${upper.name}".`);
			continue;
		}
		for (const t of [...lower.plan.transitions]) {
			const u = upper.plan.transitions.find(o => o.shaft === t.shaft);
			if (u) {
				if (!t.goesUp || !u.goesDown) warnings.push(`${t.shaft}: seen on "${lower.name}" and "${upper.name}", but only one side says they are connected. Connected them.`);
				t.goesUp = u.goesDown = true;
			} else if (t.goesUp) {
				upper.plan.transitions.push(counterpart(t, 'down'));
				warnings.push(`${t.shaft} goes up from "${lower.name}" but was not found on "${upper.name}". Added it there.`);
			}
		}
		for (const u of upper.plan.transitions) {
			if (u.goesDown && !lower.plan.transitions.some(o => o.shaft === u.shaft)) {
				lower.plan.transitions.push(counterpart(u, 'up'));
				warnings.push(`${u.shaft} goes down from "${upper.name}" but was not found on "${lower.name}". Added it there.`);
			}
		}
	}

	const first = new Map<string, Pt>();
	for (const f of floors) for (const t of f.plan.transitions) if (t.kind !== 'lift' && !first.has(t.shaft)) first.set(t.shaft, t.center);
	const letters = new Map([...first].sort(([, a], [, b]) => a[0] - b[0] || b[1] - a[1])
		.map(([id], i) => [id, i < 26 ? String.fromCharCode(65 + i) : `A${i - 25}`] as [string, string]));
	return { floors, letters, warnings };
}
