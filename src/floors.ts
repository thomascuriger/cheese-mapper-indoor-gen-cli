import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface FloorFolder { name: string; path: string; level: number }

/**
 * Reads the level from a folder name: "1. stock" = 1, "EG" = 0, "2. UG" = -2, "floor 3" = 3.
 * "top" means an attic or "Attika", whose level depends on the other folders. null: not a floor.
 */
export function parseLevel(folder: string): number | 'top' | null {
	const s = folder.normalize('NFC').toLowerCase().replace(/[_]/g, ' ').trim();
	const n = s.match(/-?\d+/);
	const num = n ? Number(n[0]) : null;
	if (/\b(ug|untergeschoss|keller|basement)\b/.test(s)) return -Math.abs(num ?? 1);
	if (/\b(eg|erdgeschoss|parterre|ground)\b/.test(s)) return 0;
	if (/\battika\b/.test(s)) return num ?? 'top';
	if (/\b(dg|dachgeschoss|dachstock|estrich|attic)\b/.test(s)) return 'top';
	if (num === null) return null;
	if (/^-?\d+\.?$/.test(s) || /\b(stock|stockwerk|og|obergeschoss|etage|geschoss|floor|level|ebene)\b/.test(s)) return num;
	return null;
}

export function findFloors(root: string): { floors: FloorFolder[]; ignored: string[] } {
	const ignored: string[] = [];
	const found: { name: string; level: number | 'top' }[] = [];
	for (const e of readdirSync(root, { withFileTypes: true })) {
		if (!e.isDirectory() || /^[._]/.test(e.name)) continue;
		const level = parseLevel(e.name);
		if (level === null) ignored.push(e.name);
		else found.push({ name: e.name, level });
	}
	const top = Math.max(0, ...found.map(f => (f.level === 'top' ? 0 : f.level))) + 1;
	const floors = found
		.map(f => ({ name: f.name, path: join(root, f.name), level: f.level === 'top' ? top : f.level }))
		.sort((a, b) => a.level - b.level);
	for (let i = 1; i < floors.length; i++) {
		if (floors[i].level === floors[i - 1].level)
			throw new Error(`"${floors[i - 1].name}" and "${floors[i].name}" both mean level ${floors[i].level}. Rename one of them.`);
	}
	return { floors, ignored };
}
