import sharp from 'sharp';
import type { MapObject } from './draw.ts';
import { bounds, rad } from './geometry.ts';
import { pointSymbol } from './omap.ts';

/** Fill, stroke and stroke width in metres. An approximation of ISInOM, for checking the plan only. */
const STYLE: Record<string, [string, string, number]> = {
	'1102': ['none', '#000', 0.5], '1103': ['none', '#000', 0.25], '1105': ['none', '#888', 0.25], '1106': ['none', '#a6a', 0.2],
	'516': ['none', '#000', 0.1], '518': ['none', '#000', 0.15], '1201': ['none', '#d06d0b', 0.15], '1202': ['none', '#d06d0b', 0.3], '1104': ['none', '#4dd', 0.25],
	'1203': ['#fff', '#ccc', 0.03], '1407': ['#dfd', '#ccc', 0.03], '1408': ['#9d9', '#ccc', 0.03], '520': ['#9eba00', '#000', 0.1], '1222': ['#f2bfff', '#ccc', 0.03], '521': ['#999', '#ccc', 0.03],
	'1204': ['none', '#8c00ff', 0.2], '1205': ['#f6dcc4', '#d06d0b', 0.1], '1206': ['#ff1a1a', 'none', 0], '1207': ['#4da6ff', 'none', 0], '1214': ['#c21414', 'none', 0], '1215': ['#297acc', 'none', 0],
	'1219': ['#ff8c8c', 'none', 0], '1220': ['#a6d1ff', 'none', 0], '1207.100': ['none', '#fff', 0.25], '1217': ['#ffd900', '#000', 0.05],
	'1401.100': ['#ccffbf', '#000', 0.06], '1402.1': ['#ccc', '#000', 0.06], '1403.1': ['#41d08d', '#000', 0.06], '1784': ['none', '#4da6ff', 0.8],
};

export async function renderPreview(objects: MapObject[], names: { at: [number, number]; text: string }[] = [], grid = true): Promise<Buffer> {
	const b = bounds(objects.flatMap(o => o.pts));
	const pad = 3, w = b.maxX - b.minX + 2 * pad, h = b.maxY - b.minY + 2 * pad;
	const k = Math.min(60, 1500 / Math.max(w, h));
	const x = (v: number) => ((v - b.minX + pad) * k).toFixed(1), y = (v: number) => ((b.maxY + pad - v) * k).toFixed(1);
	const text = (at: [number, number], s: string, size: number, fill = '#000', bold = false) =>
		`<text x="${x(at[0])}" y="${y(at[1])}" font-family="Arial" font-size="${size}" fill="${fill}" text-anchor="middle" dominant-baseline="central"${bold ? ' font-weight="bold" stroke="#fff" stroke-width="3" paint-order="stroke"' : ''}>${s.replace(/[<>&]/g, c => `&#${c.charCodeAt(0)};`)}</text>`;
	const body: string[] = [];
	if (grid) {
		const step = Math.max(w, h) > 60 ? 10 : Math.max(w, h) > 25 ? 5 : 1;
		for (let v = Math.ceil((b.minX - pad) / step) * step; v <= b.maxX + pad; v += step)
			body.push(`<path d="M${x(v)} 0V${h * k}" stroke="#bcd" stroke-width="1"/>`, text([v, b.minY - pad + 14 / k], String(v), 13, '#468'));
		for (let v = Math.ceil((b.minY - pad) / step) * step; v <= b.maxY + pad; v += step)
			body.push(`<path d="M0 ${y(v)}H${w * k}" stroke="#bcd" stroke-width="1"/>`, text([b.minX - pad + 16 / k, v], String(v), 13, '#468'));
	}
	for (const o of objects) {
		if (o.text !== undefined) body.push(text(o.pts[0], o.text, 22, '#000', true));
		else if (pointSymbol(o.code)) {
			const { rotatable, shapes } = pointSymbol(o.code)!;
			const turn = rotatable ? rad(o.rotation ?? 0) : 0, [cx, cy] = o.pts[0];
			const place = ([px, py]: [number, number]) => `${x(cx + px * Math.cos(turn) - py * Math.sin(turn))} ${y(cy + px * Math.sin(turn) + py * Math.cos(turn))}`;
			for (const s of shapes) body.push(`<path d="${s.paths.map(p => `M${p.map(place).join('L')}${s.fill ? 'Z' : ''}`).join('')}" fill="${s.fill ?? 'none'}" fill-rule="evenodd" stroke="${s.stroke ?? 'none'}" stroke-width="${(s.width * k).toFixed(2)}"/>`);
		}
		else {
			const [fill, stroke, width] = STYLE[o.code] ?? ['none', '#f0f', 0.2];
			body.push(`<path d="M${o.pts.map(p => `${x(p[0])} ${y(p[1])}`).join('L')}${o.closed ? 'Z' : ''}" fill="${fill}" fill-opacity="0.85" stroke="${stroke}" stroke-width="${width * k}"/>`);
			if (o.code === '1205' && o.rotation !== undefined) {
				const [c, s] = [Math.sin(rad(o.rotation)), -Math.cos(rad(o.rotation))];
				const m = o.pts.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
				body.push(`<path d="M${x(m[0] - c * 0.5)} ${y(m[1] - s * 0.5)}L${x(m[0] + c * 0.5)} ${y(m[1] + s * 0.5)}" stroke="#000"/>`);
			}
		}
	}
	for (const n of names) body.push(text(n.at, n.text, 13, '#a00'));
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w * k)}" height="${Math.ceil(h * k)}"><rect width="100%" height="100%" fill="#f4f4f0"/>${body.join('')}</svg>`;
	return sharp(Buffer.from(svg)).png().toBuffer();
}
