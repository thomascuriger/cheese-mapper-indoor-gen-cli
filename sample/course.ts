/**
 * Example course on the sample school: node sample/course.ts
 * Writes sample/school/_karte/school-course.omap, the base map plus a map part "Course" with the overprint.
 * Positions are metres in the plans of the floors.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { layOut, type MapObject } from '../src/draw.ts';
import { add, bounds, dist, lerp, type Pt } from '../src/geometry.ts';
import { writeOmap } from '../src/omap.ts';
import { planPoints, planSchema } from '../src/plan.ts';
import { linkFloors } from '../src/stairs.ts';

interface Site { level: number; at: Pt }

const START: Site = { level: 1, at: [26.6, 9] };
const FINISH: Site = { level: 1, at: [8, 8.5] };
/** `label` is the middle of the control number. */
const CONTROLS: (Site & { label: Pt })[] = [
	{ level: 1, at: [25.4, 1.55], label: [32.2, 1.8] }, // table
	{ level: 1, at: [13.2, 3.75], label: [8.3, 3.5] }, // middle shelf, north end
	{ level: 2, at: [5.75, 14.1], label: [5.75, 19] }, // table, east end
	{ level: 2, at: [18.6, 1.3], label: [22.6, 2.6] }, // sofa, south end
	{ level: 2, at: [14.8, 14.1], label: [14.8, 19] }, // middle table, west end
	{ level: 2, at: [23.5, 14.25], label: [23.5, 19] }, // middle row, west end
	{ level: 1, at: [25.12, 14.4], label: [32.2, 14.2] }, // table, south end
	{ level: 1, at: [14.4, 13.2], label: [14.4, 19] }, // U of tables, end of the west leg
];
/** One-way passages: staircase A only up, staircase B only down, the gallery clockwise around the void. */
const ARROWS: (Site & { direction: number })[] = [
	{ level: 1, at: [4.3, 10.15], direction: 180 }, // into A
	{ level: 2, at: [4.9, 9], direction: 0 }, // out of A
	{ level: 2, at: [28.5, 6.75], direction: 180 }, // into B
	{ level: 1, at: [21.7, 6.8], direction: 180 }, // out of B
];
const ARROW_LINES: { level: number; from: Pt; to: Pt }[] = [
	{ level: 2, from: [12.3, 10.17], to: [19.7, 10.17] },
	{ level: 2, from: [19.7, 6.8], to: [12.3, 6.8] },
];
/** Staircase A goes on to a floor that is not on the map. */
const TAPES: { level: number; from: Pt; to: Pt }[] = [{ level: 2, from: [3.75, 9.75], to: [3.75, 10.85] }];

/** Outer radius of the symbols in metres at 1:700, with a small gap to the course line. */
const RADIUS = { start: 2.85, control: 2.35, finish: 2.7 };

const plans = new URL('./school/_karte/plans/', import.meta.url);
const building = linkFloors([1, 2].map(level => ({
	name: `${level}. stock`, level, plan: planSchema.parse(JSON.parse(readFileSync(new URL(`level${level}.json`, plans), 'utf8'))),
})));
const parts = layOut(building);

// layOut puts the floor number 5 m to the right of the lower right corner of the building: that gives the shift of each floor.
const b = bounds(building.floors.flatMap(f => planPoints(f.plan)));
const shifts = new Map(building.floors.map((f, i) => {
	const [x, y] = parts[i].objects.find(o => o.code === '1782')!.pts[0];
	return [f.level, [x - b.maxX - 5, y - b.minY] as Pt];
}));
const place = (level: number, p: Pt) => add(p, shifts.get(level)!);
const angle = (p: Pt, q: Pt) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;

const stops = [
	{ at: place(START.level, START.at), radius: RADIUS.start },
	...CONTROLS.map(c => ({ at: place(c.level, c.at), radius: RADIUS.control })),
	{ at: place(FINISH.level, FINISH.at), radius: RADIUS.finish },
];
const course: MapObject[] = [
	// The triangle points north and the arrow 1771.300 points east when they are not turned.
	{ code: '701', pts: [stops[0].at], rotation: angle(stops[0].at, stops[1].at) - 90 },
	...stops.slice(1).map(({ at: q, radius }, i): MapObject => {
		const { at: p, radius: r } = stops[i], d = dist(p, q);
		return { code: '705', pts: [lerp(p, q, r / d), lerp(p, q, 1 - radius / d)] };
	}),
	...CONTROLS.map((c): MapObject => ({ code: '703', pts: [place(c.level, c.at)] })),
	// Text starts at the left end of the base line; a digit is about 2.2 m wide and 2.8 m high.
	...CONTROLS.map((c, i): MapObject => ({ code: '704', pts: [add(place(c.level, c.label), [-1.1, -1.4])], text: String(i + 1) })),
	{ code: '706', pts: [stops.at(-1)!.at] },
	...ARROWS.map((a): MapObject => ({ code: '1771.300', pts: [place(a.level, a.at)], rotation: a.direction })),
	...ARROW_LINES.map((a): MapObject => ({ code: '1771.200', pts: [place(a.level, a.from), place(a.level, a.to)] })),
	...TAPES.map((t): MapObject => ({ code: '1775', pts: [place(t.level, t.from), place(t.level, t.to)] })),
];

const out = new URL('./school/_karte/school-course.omap', import.meta.url);
mkdirSync(new URL('.', out), { recursive: true });
writeFileSync(out, writeOmap([...parts, { name: 'Course', objects: course }]));
console.log(`Course with ${CONTROLS.length} controls: ${decodeURIComponent(out.pathname.replace(/^\/(?=\w:)/, ''))}`);
