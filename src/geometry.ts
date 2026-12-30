/** Metres; x to the right, y up on the map. Angles in degrees, counter-clockwise from +x. */
export type Pt = [number, number];

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const rad = (deg: number) => (deg * Math.PI) / 180;
export const unit = (deg: number): Pt => [Math.cos(rad(deg)), Math.sin(rad(deg))];
export const rotate = (p: Pt, deg: number): Pt => {
	const [c, s] = unit(deg);
	return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};

/** Rectangle whose `length` runs along `direction`; order: entry right, entry left, far left, far right. */
export function rect(center: Pt, length: number, width: number, direction: number): Pt[] {
	const corners: Pt[] = [[-length / 2, -width / 2], [-length / 2, width / 2], [length / 2, width / 2], [length / 2, -width / 2]];
	return corners.map(c => add(center, rotate(c, direction)));
}

export function closestOnSegment(p: Pt, a: Pt, b: Pt): { t: number; d: number } {
	const ab = sub(b, a);
	const len2 = ab[0] ** 2 + ab[1] ** 2;
	const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / len2));
	return { t, d: dist(p, lerp(a, b, t)) };
}

export function inPolygon(p: Pt, poly: Pt[]): boolean {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const a = poly[i], b = poly[j];
		if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
	}
	return inside;
}

export function area(poly: Pt[]): number {
	let s = 0;
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i], b = poly[(i + 1) % poly.length];
		s += a[0] * b[1] - b[0] * a[1];
	}
	return Math.abs(s / 2);
}

export function bounds(pts: Pt[]) {
	const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
	return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** The part of a polygon to the left (or right) of the line a-b. Concave polygons may get edges on top of each other. */
function clip(poly: Pt[], a: Pt, b: Pt, left: boolean): Pt[] {
	const side = (p: Pt) => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * (left ? 1 : -1);
	return poly.flatMap((p, i) => {
		const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
		const out: Pt[] = sp >= 0 ? [p] : [];
		if (sp * sq < 0) out.push([p[0] + (q[0] - p[0]) * sp / (sp - sq), p[1] + (q[1] - p[1]) * sp / (sp - sq)]);
		return out;
	});
}

/** Cuts a convex hole out of a polygon. The rest comes in pieces that overlap by 20 cm, so that no seams show. */
export function subtract(poly: Pt[], hole: Pt[]): Pt[][] {
	const pieces: Pt[][] = [];
	const [m, n] = [0, 1].map(k => hole.reduce((sum, p) => sum + p[k], 0) / hole.length);
	const [p, q] = hole;
	const inside = (q[0] - p[0]) * (n - p[1]) - (q[1] - p[1]) * (m - p[0]) > 0;
	let rest = poly;
	for (let i = 0; i < hole.length && rest.length > 2; i++) {
		const a = hole[i], b = hole[(i + 1) % hole.length];
		pieces.push(clip(rest, a, b, !inside));
		const out = mul(rotate(mul(sub(b, a), 1 / dist(a, b)), inside ? -90 : 90), 0.2);
		rest = clip(rest, add(a, out), add(b, out), inside);
	}
	// Nothing left means that they do not overlap.
	if (rest.length < 3 || Math.abs(area(rest)) < 1e-6) return [poly];
	return pieces.filter(p => p.length > 2 && Math.abs(area(p)) > 1e-6);
}
