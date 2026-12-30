import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { availableParallelism } from 'node:os';
import exifr from 'exifr';
import ffmpegStatic from 'ffmpeg-static';
import heicConvert from 'heic-convert';
import sharp from 'sharp';

const run = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH ?? (ffmpegStatic as unknown as string);

const PHOTO = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.tif', '.tiff']);
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.webm', '.3gp', '.mts']);
const NOTE = new Set(['.txt', '.md']);

const LONG_SIDE = 1568; // larger images are scaled down before Claude sees them anyway
const SHEET = { columns: 3, rows: 3, tile: 512 };
const CANDIDATES = 3; // frames compared per kept frame, to skip motion blur
const GREY = 320; // width of the images used to compare sharpness
const VERSION = 3;

export interface FloorMedia { photos: string[]; videos: string[]; notes: string[]; skipped: string[] }

export function findMedia(dir: string): FloorMedia {
	const m: FloorMedia = { photos: [], videos: [], notes: [], skipped: [] };
	const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)).sort();
	for (const f of files) {
		const ext = extname(f).toLowerCase();
		if (basename(f).startsWith('.')) continue;
		(PHOTO.has(ext) ? m.photos : VIDEO.has(ext) ? m.videos : NOTE.has(ext) ? m.notes : m.skipped).push(f);
	}
	return m;
}

export interface PreparedMedia {
	/** Everything Claude needs to know about the images, one line each. */
	index: string;
	images: number;
	/** Contact sheets and photos, to be shown to Claude right away. */
	overview: string[];
	warnings: string[];
}

export async function videoSeconds(file: string): Promise<number> {
	// Without an output file ffmpeg prints the metadata and exits with an error.
	const text = await run(ffmpeg, ['-hide_banner', '-i', file]).then(r => r.stderr, e => String(e.stderr));
	const m = text.match(/Duration: (\d+):(\d+):([\d.]+)/);
	if (!m) throw new Error(`Cannot read the video ${file}:\n${text.trim().split('\n').slice(-2).join('\n')}`);
	return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export async function pooled<T, R>(items: T[], fn: (item: T, i: number) => Promise<R>, size = Math.max(4, Math.floor(availableParallelism() / 2))): Promise<R[]> {
	const out: R[] = [];
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
		while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
	}));
	return out;
}

/** Focal length in pixels of the delivered image, from the 35 mm equivalent (which refers to the diagonal). */
export const focalPixels = (f35: number, width: number, height: number) => (f35 / 43.27) * Math.hypot(width, height);

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function preparePhoto(file: string, target: string): Promise<string> {
	const exif = await exifr.parse(file, ['FocalLengthIn35mmFormat']).catch(() => undefined);
	const heic = /\.hei[cf]$/i.test(file);
	const input = heic ? Buffer.from(await heicConvert({ buffer: readFileSync(file) as unknown as ArrayBuffer, format: 'JPEG', quality: 0.9 })) : file;
	// Written without metadata: the GPS position of the building stays on this computer. heic-convert already applies the rotation.
	const info = await sharp(input).rotate().resize(LONG_SIDE, LONG_SIDE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(target);
	const f = exif?.FocalLengthIn35mmFormat;
	return `${info.width}x${info.height} px, ${f ? `focal length ${focalPixels(f, info.width, info.height).toFixed(0)} px` : 'focal length unknown'}`;
}

async function contactSheet(frames: { file: string; label: string }[], target: string) {
	const { width = 1, height = 1 } = await sharp(frames[0].file).metadata();
	const k = SHEET.tile / Math.max(width, height);
	const w = Math.round(width * k), h = Math.round(height * k);
	const tiles = await Promise.all(frames.map(async (f, i) => ({
		input: await sharp(f.file).resize(w, h, { fit: 'fill' }).composite([{
			input: Buffer.from(`<svg width="${w}" height="24"><rect width="${f.label.length * 9 + 10}" height="24" fill="#000"/><text x="5" y="17" font-family="Arial" font-size="15" fill="#ff0">${f.label}</text></svg>`),
			left: 0, top: 0,
		}]).toBuffer(),
		left: (i % SHEET.columns) * (w + 4), top: Math.floor(i / SHEET.columns) * (h + 4),
	})));
	const rows = Math.ceil(frames.length / SHEET.columns);
	await sharp({ create: { width: SHEET.columns * (w + 4), height: rows * (h + 4), channels: 3, background: '#fff' } }).composite(tiles).jpeg({ quality: 82 }).toFile(target);
}

/** Variance of the Laplacian: blurred images have weak edges. */
export function sharpness(grey: Uint8Array, width: number): number {
	let n = 0, sum = 0, squares = 0;
	for (let i = width; i < grey.length - width; i++) {
		if (i % width === 0 || i % width === width - 1) continue;
		const v = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - width] - grey[i + width];
		n++; sum += v; squares += v * v;
	}
	return squares / n - (sum / n) ** 2;
}

async function prepareVideo(file: string, dir: string, id: string, fps: number, maxFrames: number) {
	const seconds = await videoSeconds(file);
	const rate = Math.min(fps, maxFrames / seconds);
	const raw = join(dir, `${id}-raw`);
	mkdirSync(raw);
	const grey = join(raw, 'grey');
	await run(ffmpeg, ['-v', 'error', '-i', file, '-filter_complex',
		`[0:v]fps=${rate * CANDIDATES},split[a][b];[a]scale='min(${LONG_SIDE},iw)':'min(${LONG_SIDE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2[full];[b]scale=${GREY}:-2,format=gray[small]`,
		'-map', '[full]', '-q:v', '3', join(raw, '%06d.jpg'), '-map', '[small]', '-f', 'rawvideo', grey],
	{ maxBuffer: 1 << 26 });
	const all = readdirSync(raw).filter(n => n.endsWith('.jpg')).sort();
	if (!all.length) throw new Error(`ffmpeg found no frames in ${file}.`);
	const pixels = readFileSync(grey), bytes = Math.floor(pixels.length / all.length);
	const frames = Array.from({ length: Math.ceil(all.length / CANDIDATES) }, (_, g) => {
		const scored = all.slice(g * CANDIDATES, (g + 1) * CANDIDATES).map((n, i) =>
			({ n, i, s: sharpness(pixels.subarray((g * CANDIDATES + i) * bytes, (g * CANDIDATES + i + 1) * bytes), GREY) }));
		const best = scored.reduce((a, b) => (b.s > a.s ? b : a));
		const target = join(dir, `${id}_${String(g + 1).padStart(3, '0')}.jpg`);
		renameSync(join(raw, best.n), target);
		return { file: target, label: `${id}_${String(g + 1).padStart(3, '0')}  ${clock((g * CANDIDATES + best.i) / (rate * CANDIDATES))}` };
	});
	const { width, height } = await sharp(frames[0].file).metadata();
	rmSync(raw, { recursive: true });
	const size = SHEET.columns * SHEET.rows, sheets: string[] = [];
	for (let i = 0; i < frames.length; i += size) sheets.push(`${id}_sheet${String(sheets.length + 1).padStart(2, '0')}.jpg`);
	await pooled(sheets, (s, i) => contactSheet(frames.slice(i * size, (i + 1) * size), join(dir, s)));
	return { seconds, rate, frames: frames.length, sheets, width, height };
}

/** Writes scaled photos, sharp video frames and contact sheets to `out`. Reuses them while the footage is unchanged. */
export async function prepareMedia(floorDir: string, out: string, opts: { fps: number; maxFrames: number }): Promise<PreparedMedia> {
	const media = findMedia(floorDir);
	const key = JSON.stringify([VERSION, opts, [...media.photos, ...media.videos, ...media.notes].map(f => {
		const s = statSync(f);
		return [relative(floorDir, f), s.size, s.mtimeMs];
	})]);
	const cache = join(out, 'media.json');
	if (existsSync(cache)) {
		const old = JSON.parse(readFileSync(cache, 'utf8'));
		if (old.key === key) return old.result;
	}
	rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });

	const name = (f: string) => relative(floorDir, f).replaceAll('\\', '/');
	const warnings: string[] = [];
	const lines: string[] = [];
	let images = media.photos.length;
	const photoLines = await pooled(media.photos, async (f, i) => {
		const id = `P${String(i + 1).padStart(2, '0')}`;
		return `- ${id}.jpg: photo "${name(f)}", ${await preparePhoto(f, join(out, `${id}.jpg`))}`;
	});
	lines.push(...photoLines);
	const overview = photoLines.map((_, i) => join(out, `P${String(i + 1).padStart(2, '0')}.jpg`));
	for (const [i, f] of media.videos.entries()) {
		const id = `V${i + 1}`;
		const v = await prepareVideo(f, out, id, opts.fps, opts.maxFrames);
		images += v.frames;
		overview.push(...v.sheets.map(s => join(out, s)));
		if (v.rate < opts.fps) warnings.push(`${name(f)} is ${clock(v.seconds)} long: only one frame every ${(1 / v.rate).toFixed(1)} s is used. Film shorter clips or raise --max-frames.`);
		lines.push(`- ${id}: video "${name(f)}", ${clock(v.seconds)} min, ${v.frames} frames ${id}_001.jpg to ${id}_${String(v.frames).padStart(3, '0')}.jpg (one every ${(1 / v.rate).toFixed(2)} s, ${v.width}x${v.height} px, focal length unknown). Overview: ${v.sheets.join(', ')}`);
	}
	for (const f of media.notes) lines.push(`- Note by the mapper "${name(f)}":\n${readFileSync(f, 'utf8').trim().replace(/^/gm, '    ')}`);
	const result = { index: lines.join('\n'), images, overview, warnings };
	writeFileSync(cache, JSON.stringify({ key, result }));
	return result;
}
