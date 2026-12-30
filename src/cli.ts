#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Command, InvalidArgumentError } from 'commander';
import { ask } from './claude.ts';
import { drawFloor, layOut, placeLetters } from './draw.ts';
import { findFloors, type FloorFolder } from './floors.ts';
import { bounds } from './geometry.ts';
import { findMedia, pooled, prepareMedia, videoSeconds } from './media.ts';
import { writeOmap } from './omap.ts';
import { checkPlan, planSchema, type FloorPlan } from './plan.ts';
import { renderPreview } from './preview.ts';
import { floorPrompt, matchPrompt, reviewPrompt, SYSTEM } from './prompt.ts';
import { linkFloors, matchSchema, renameShafts, type Floor, type LinkedBuilding } from './stairs.ts';

const number = (min: number) => (s: string) => {
	const n = Number(s);
	if (!(n >= min)) throw new InvalidArgumentError(`Must be a number, at least ${min}.`);
	return n;
};
const id = (f: { level: number }) => `level${f.level}`;
const planFile = (out: string, f: { level: number }) => join(out, 'plans', `${id(f)}.json`);

function openBuilding(folder: string, out?: string) {
	const root = resolve(folder);
	if (!existsSync(root)) throw new Error(`The folder ${root} does not exist.`);
	const { floors, ignored } = findFloors(root);
	for (const n of ignored) console.warn(`Ignored: "${n}" is not a floor name (expected e.g. "1. stock", "EG", "UG").`);
	if (!floors.length) throw new Error(`No floor folders in ${root}. Expected e.g. "EG", "1. stock", "2. stock".`);
	return { root, floors, out: resolve(out ?? join(root, '_karte')) };
}

const preview = (plan: FloorPlan) => {
	const names = plan.rooms.map(r => {
		const b = bounds(r.polygon);
		return { at: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2] as [number, number], text: r.name };
	});
	return renderPreview(drawFloor(plan, placeLetters([plan], new Map(plan.transitions.map(t => [t.shaft, t.shaft])))), names);
};

function readPlan(file: string): FloorPlan {
	try {
		return planSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
	} catch (e) {
		throw new Error(`${file} is not a valid plan: ${(e as Error).message}`);
	}
}

function report(floors: Floor[], building: LinkedBuilding, extra: string[]): string {
	const list = (items: string[]) => (items.length ? items.map(i => `- ${i}`).join('\n') : '- none');
	const stairs = [...building.letters].map(([shaft, letter]) =>
		`${letter} (${shaft}): ${building.floors.flatMap(f => f.plan.transitions.filter(t => t.shaft === shaft)
			.map(t => `${f.name} ${t.goesUp ? 'up' : ''}${t.goesUp && t.goesDown ? '+' : ''}${t.goesDown ? 'down' : ''}`)).join(', ')}`);
	return [`# Map report`, 'Dimensions are estimates from photos and videos. Check these points before using the map.',
		`## Building\n${list([...extra, ...building.warnings])}`, `## Staircases\n${list(stairs)}`,
		...floors.map(({ name, plan }) => [`## ${name}`,
			`Contradictions:\n${list(checkPlan(plan))}`,
			`To check on site:\n${list(plan.questions)}`,
			`Uncertain:\n${list([...plan.rooms.map(r => ({ n: r.name, ...r })), ...plan.transitions.map(t => ({ n: t.shaft, ...t }))].filter(r => r.confidence === 'low').map(r => `${r.n}: ${r.evidence}`))}`,
			`Scale is based on:\n${list(plan.measurements.map(m => `${m.what}: ${m.metres} m (${m.basis}, ${m.confidence})`))}`].join('\n\n')),
	].join('\n\n') + '\n';
}

async function build(root: string, floors: FloorFolder[], out: string, extra: string[] = []) {
	const available = floors.filter(f => existsSync(planFile(out, f)));
	if (!available.length) throw new Error(`There are no plans in ${join(out, 'plans')} yet. Run "map" first.`);
	const missing = floors.filter(f => !available.includes(f)).map(f => `"${f.name}" has no plan yet and is not on the map.`);
	const loaded = available.map(f => ({ name: f.name, level: f.level, plan: readPlan(planFile(out, f)) }));
	const building = linkFloors(loaded);
	const parts = layOut(building);
	const target = join(out, `${basename(root)}.omap`);
	writeFileSync(target, writeOmap(parts));
	writeFileSync(join(out, 'preview.png'), await renderPreview(parts.flatMap(p => p.objects), [], false));
	writeFileSync(join(out, 'report.md'), report(loaded, building, [...extra, ...missing]));
	for (const w of [...extra, ...missing, ...building.warnings]) console.warn(`! ${w}`);
	console.log(`\nMap:     ${target}\nPreview: ${join(out, 'preview.png')}\nReport:  ${join(out, 'report.md')}`);
}

const program = new Command('cheese-mapper-indoor-gen-cli')
	.description('Turns photos and videos of a building into an indoor orienteering map (ISInOM 2027, 1:700).');

program.command('scan').argument('<folder>', 'folder with one subfolder per floor')
	.description('show which floors and files would be used; sends nothing')
	.action(async (folder: string) => {
		const { floors } = openBuilding(folder);
		for (const f of floors) {
			const m = findMedia(f.path);
			const seconds = (await Promise.all(m.videos.map(videoSeconds))).reduce((a, b) => a + b, 0);
			console.log(`Level ${f.level}  "${f.name}": ${m.photos.length} photos, ${m.videos.length} videos (${Math.round(seconds)} s), ${m.notes.length} notes`);
			if (m.skipped.length) console.log(`         not usable: ${m.skipped.map(s => basename(s)).join(', ')}`);
		}
	});

program.command('map').argument('<folder>', 'folder with one subfolder per floor')
	.description('let Claude survey all floors and write the map; sends the images to Anthropic')
	.option('-o, --out <dir>', 'output folder (default: <folder>/_karte)')
	.option('--model <id>', 'Claude model', 'claude-opus-5-6')
	.option('--effort <level>', 'low, medium, high, xhigh or max', 'high')
	.option('--fps <n>', 'video frames per second', number(0.1), 1)
	.option('--max-frames <n>', 'most frames per video', number(9), 240)
	.option('--reviews <n>', 'how often Claude checks its drawing against the footage', number(0), 1)
	.option('--parallel <n>', 'floors surveyed at the same time', number(1), 4)
	.option('--force', 'survey again, also floors that already have a plan')
	.action(async (folder: string, o) => {
		const { root, floors, out } = openBuilding(folder, o.out);
		mkdirSync(join(out, 'plans'), { recursive: true });
		const media = join(out, 'media');
		const warnings: string[] = [];
		const claude = { cwd: media, system: SYSTEM, model: o.model, effort: o.effort };
		// All floors at the same time, each in its own coordinates. The staircases bring them together afterwards.
		let fresh = 0;
		const survey = async (f: FloorFolder): Promise<Floor | undefined> => {
			const start = Date.now();
			const log = (s: string) => console.log(`[${f.name}] ${s}`);
			if (existsSync(planFile(out, f)) && !o.force) {
				log(`plan exists, kept. Delete ${planFile(out, f)} to survey this floor again, or use --force for all.`);
				return { name: f.name, level: f.level, plan: readPlan(planFile(out, f)) };
			}
			const prepared = await prepareMedia(f.path, join(media, id(f)), { fps: o.fps, maxFrames: o.maxFrames });
			warnings.push(...prepared.warnings.map(w => `${f.name}: ${w}`));
			if (!prepared.images) {
				warnings.push(`"${f.name}" contains no photos or videos.`);
				return undefined;
			}
			log(`${prepared.images} images, asking Claude`);
			let last = 0;
			const options = { ...claude, onProgress: (s: string) => { if (Date.now() - last > 5000) { last = Date.now(); log(s); } } };
			let answer = await ask(planSchema, floorPrompt({ ...f, dir: id(f), index: prepared.index, others: floors }), options, { images: prepared.overview });
			for (let i = 1; i <= o.reviews; i++) {
				const file = `${id(f)}/plan${i}.png`;
				writeFileSync(join(media, file), await preview(answer.data));
				log(`${answer.data.rooms.length} rooms, checking the drawing against the footage`);
				answer = await ask(planSchema, reviewPrompt(file, checkPlan(answer.data)), options, { resume: answer.session });
			}
			const plan = answer.data;
			log(`done in ${Math.round((Date.now() - start) / 1000)} s: ${plan.rooms.length} rooms, ${plan.openings.length} openings, ${plan.transitions.length} staircases/lifts`);
			// Until the staircases are matched, no shaft is shared.
			const [floor] = renameShafts([{ name: f.name, level: f.level, plan }], []);
			writeFileSync(planFile(out, f), JSON.stringify(floor.plan, null, 1));
			fresh++;
			return floor;
		};
		// A floor that fails must not cost the others.
		const surveyed = await pooled(floors, f => survey(f).catch((e: Error) => { warnings.push(`"${f.name}" could not be surveyed, run the command again: ${e.message}`); return undefined; }), o.parallel);
		let plans = surveyed.filter(f => f !== undefined);
		if (fresh && plans.filter(f => f.plan.transitions.length).length > 1) {
			console.log('Matching the staircases of all floors');
			const match = await ask(matchSchema, matchPrompt(plans.map(f => ({ ...f, dir: id(f) }))), { ...claude, effort: 'medium', onProgress: () => {} })
				.catch(e => { warnings.push(`The staircases could not be matched, correct the shaft ids in the plans: ${e.message}`); return { data: { shafts: [] } }; });
			if (match.data.shafts.length) plans = renameShafts(plans, match.data.shafts);
			for (const f of plans) writeFileSync(planFile(out, f), JSON.stringify(f.plan, null, 1));
		}
		await build(root, floors, out, warnings);
	});

program.command('build').argument('<folder>', 'folder with one subfolder per floor')
	.description('write the map again from the (edited) plans, without Claude')
	.option('-o, --out <dir>', 'output folder (default: <folder>/_karte)')
	.action(async (folder: string, o) => {
		const { root, floors, out } = openBuilding(folder, o.out);
		await build(root, floors, out);
	});

program.parseAsync().catch(e => {
	console.error(`Error: ${(e as Error).message}`);
	process.exitCode = 1;
});
