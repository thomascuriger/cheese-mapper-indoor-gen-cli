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
