import { readFileSync } from 'node:fs';
import { rad, type Pt } from './geometry.ts';
import type { MapObject, Part } from './draw.ts';

const SCALE = 700;
const UNITS_PER_METRE = 1e6 / SCALE; // map coordinates are 1/1000 mm on paper
const TEMPLATE = new URL('../assets/ISInOM-2027_700.omap', import.meta.url);

interface Symbol { id: number; type: number; rotatable: boolean }

export function readSymbols(omap: string): Map<string, Symbol> {
	const symbols = new Map<string, Symbol>();
	const starts = [...omap.matchAll(/<symbol\b[^>]*\bid="\d+"[^>]*>/g)];
	starts.forEach((m, i) => {
		const attr = (n: string) => m[0].match(new RegExp(`\\b${n}="([^"]*)"`))?.[1];
		const body = omap.slice(m.index, starts[i + 1]?.index);
		symbols.set(attr('code')!, { id: Number(attr('id')), type: Number(attr('type')), rotatable: /<(point|area)_symbol\b[^>]*\brotatable="true"/.test(body) });
	});
	return symbols;
}

/** A piece of a point symbol in metres around its anchor, y up, unrotated. Width is the stroke width in metres.
 * Shapes come sorted as Mapper paints them: the lowest colour priority last, on top. */
export interface SymbolShape { paths: Pt[][]; fill?: string; stroke?: string; width: number; priority: number }
export interface PointSymbol { rotatable: boolean; shapes: SymbolShape[] }

interface Element { name: string; attrs: Record<string, string>; children: Element[]; text: string }

/** Enough XML for symbol definitions: tags, attributes and text, no comments or CDATA. */
function parseXml(xml: string): Element {
	const root: Element = { name: '', attrs: {}, children: [], text: '' };
	const stack = [root];
	for (const m of xml.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g)) {
		const top = stack.at(-1)!;
		if (m[5] !== undefined) top.text += m[5];
		else if (m[1]) stack.pop();
		else {
			const el: Element = { name: m[2], attrs: Object.fromEntries([...m[3].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], a[2]])), children: [], text: '' };
			top.children.push(el);
			if (!m[4]) stack.push(el);
		}
	}
	return root;
}

const child = (el: Element, name: string) => el.children.find(c => c.name === name);

/** Coordinates of a symbol element in metres. Flag 1 starts a cubic curve, 16 ends a part (a hole follows). */
function symbolPaths(text: string): Pt[][] {
	const raw = text.split(';').map(t => t.trim()).filter(Boolean).map(t => t.split(/\s+/).map(Number));
	const at = (i: number): Pt => [raw[i][0] / UNITS_PER_METRE, -raw[i][1] / UNITS_PER_METRE];
	const parts: Pt[][] = [];
	let part: Pt[] = raw.length ? [at(0)] : [];
	for (let i = 0; i < raw.length;) {
		const flags = raw[i][2] ?? 0;
		if (flags & 1 && i + 3 < raw.length) {
			const [a, b, c, d] = [at(i), at(i + 1), at(i + 2), at(i + 3)];
			for (let s = 1; s <= 8; s++) {
				const t = s / 8, u = 1 - t;
				part.push([0, 1].map(j => u * u * u * a[j] + 3 * u * u * t * b[j] + 3 * u * t * t * c[j] + t * t * t * d[j]) as Pt);
			}
			i += 3;
			continue;
		}
		if (flags & 16) { parts.push(part); part = []; }
		if (++i < raw.length) part.push(at(i));
	}
	if (part.length) parts.push(part);
	return parts;
}

const circle = (c: Pt, r: number): Pt[] => Array.from({ length: 25 }, (_, i) => [c[0] + r * Math.cos(i * Math.PI / 12), c[1] + r * Math.sin(i * Math.PI / 12)] as Pt);

function pointShapes(point: Element, colours: string[], at: Pt, turn: number): SymbolShape[] {
	const colour = (i: string | undefined) => colours[Number(i ?? -1)];
	const priority = (i: string | undefined) => Number(i);
	const place = (p: Pt): Pt => [at[0] + p[0] * Math.cos(turn) - p[1] * Math.sin(turn), at[1] + p[0] * Math.sin(turn) + p[1] * Math.cos(turn)];
	const a = point.attrs, r = Number(a.inner_radius ?? 0) / UNITS_PER_METRE, w = Number(a.outer_width ?? 0) / UNITS_PER_METRE;
	const shapes: SymbolShape[] = [];
	if (colour(a.inner_color) && r > 0) shapes.push({ paths: [circle(at, r)], fill: colour(a.inner_color), width: 0, priority: priority(a.inner_color) });
	if (colour(a.outer_color) && w > 0) shapes.push({ paths: [circle(at, r + w / 2)], stroke: colour(a.outer_color), width: w, priority: priority(a.outer_color) });
	for (const element of point.children.filter(c => c.name === 'element')) {
		const symbol = child(element, 'symbol'), object = child(element, 'object');
		const coords = object && child(object, 'coords');
		if (!symbol || !coords) continue;
		const paths = symbolPaths(coords.text).map(p => p.map(place));
		const type = symbol.attrs.type, def = symbol.children[0];
		if (!def || !paths.length) continue;
		if (type === '1') shapes.push(...pointShapes(def, colours, paths[0][0], turn + Number(object.attrs.rotation ?? 0)));
		else if (type === '2' && colour(def.attrs.color)) shapes.push({ paths, stroke: colour(def.attrs.color), width: Number(def.attrs.line_width ?? 0) / UNITS_PER_METRE, priority: priority(def.attrs.color) });
		else if (type === '4' && colour(def.attrs.inner_color)) shapes.push({ paths, fill: colour(def.attrs.inner_color), width: 0, priority: priority(def.attrs.inner_color) });
	}
	return shapes;
}

/** The point symbols of the symbol set, drawn as shapes in metres, for the preview. */
export function readPointSymbols(omap: string): Map<string, PointSymbol> {
	const colours: string[] = [];
	for (const m of omap.matchAll(/<color\b[^>]*>/g)) {
		const v = (n: string) => Number(m[0].match(new RegExp(`\\b${n}="([^"]*)"`))?.[1] ?? 0);
		const rgb = [v('c'), v('m'), v('y')].map(x => Math.round(255 * (1 - x) * (1 - v('k'))));
		colours[v('priority')] = `rgb(${rgb.join(',')})`;
	}
	const symbols = new Map<string, PointSymbol>();
	const starts = [...omap.matchAll(/<symbol\b[^>]*\bid="\d+"[^>]*>/g)];
	starts.forEach((m, i) => {
		const root = parseXml(omap.slice(m.index, starts[i + 1]?.index ?? omap.indexOf('</symbols>', m.index))).children[0];
		const point = root && root.attrs.type === '1' && child(root, 'point_symbol');
		if (point) symbols.set(root.attrs.code, { rotatable: point.attrs.rotatable === 'true', shapes: pointShapes(point, colours, [0, 0], 0).sort((a, b) => b.priority - a.priority) });
	});
	return symbols;
}

let pointSymbols: Map<string, PointSymbol> | undefined;
export const pointSymbol = (code: string) => (pointSymbols ??= readPointSymbols(readFileSync(TEMPLATE, 'utf8'))).get(code);

const escape = (s: string) => s.replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
const coord = (p: Pt, flags = 0) => `${Math.round(p[0] * UNITS_PER_METRE)} ${Math.round(-p[1] * UNITS_PER_METRE)}${flags ? ` ${flags}` : ''};`;

function objectXml(o: MapObject, symbols: Map<string, Symbol>): string {
	const s = symbols.get(o.code);
	if (!s) throw new Error(`The symbol set has no symbol ${o.code}.`);
	const turn = s.rotatable && o.rotation ? rad(((o.rotation % 360) + 360) % 360) : 0;
	if (s.type === 1) return `<object type="0" symbol="${s.id}"${turn ? ` rotation="${turn.toFixed(5)}"` : ''}><coords count="1">${coord(o.pts[0])}</coords></object>`;
	if (s.type === 8) {
		const centred = o.code === '1221';
		return `<object type="4" symbol="${s.id}" h_align="${centred ? 1 : 0}" v_align="${centred ? 2 : 0}"><coords count="1">${coord(o.pts[0])}</coords><text>${escape(o.text ?? '')}</text></object>`;
	}
	// Flag 16 ends a path, 2 marks it as closed.
	const pts = o.closed ? [...o.pts, o.pts[0]] : o.pts;
	const coords = pts.map((p, i) => coord(p, i < pts.length - 1 ? 0 : o.closed ? 18 : 16)).join('');
	return `<object type="1" symbol="${s.id}"><coords count="${pts.length}">${coords}</coords><pattern rotation="${turn.toFixed(5)}"><coord x="0" y="0"/></pattern></object>`;
}

export function writeOmap(parts: Part[]): string {
	const template = readFileSync(TEMPLATE, 'utf8');
	const symbols = readSymbols(template);
	const xml = parts.map(p =>
		`<part name="${escape(p.name)}"><objects count="${p.objects.length}">\n${p.objects.map(o => objectXml(o, symbols)).join('\n')}\n</objects></part>`);
	const out = template.replace(/<parts\b[\s\S]*<\/parts>/, () => `<parts count="${parts.length}" current="0">\n${xml.join('\n')}\n</parts>`);
	if (out === template) throw new Error('The template has no <parts> element.');
	return out;
}
