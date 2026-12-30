import { spawn } from 'node:child_process';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

export interface ClaudeOptions { cwd: string; system: string; model: string; effort: string; onProgress: (text: string) => void }
export interface Answer<T> { data: T; session: string }

/**
 * Asks Claude through the installed Claude Code, which brings its own login.
 * Claude can only read files below `cwd`: no commands, no network, no other tools.
 */
export async function ask<T>(schema: z.ZodType<T>, prompt: string, o: ClaudeOptions, more: { images?: string[]; resume?: string } = {}): Promise<Answer<T>> {
	const { $schema, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
	const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', o.model, '--effort', o.effort,
		'--tools', 'Read', '--allowedTools', 'Read', '--restricted', '--strict-mcp-config', '--disable-slash-commands',
		'--system-prompt', o.system, '--json-schema', JSON.stringify(jsonSchema)];
	if (more.resume) args.push('--resume', more.resume);
	const child = spawn(process.env.CLAUDE_PATH ?? 'claude', args, { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
	let stderr = '';
	child.stderr.on('data', d => { stderr += d; });
	const exit = new Promise<number | null>((resolve, reject) => {
		child.on('error', e => reject((e as NodeJS.ErrnoException).code === 'ENOENT'
			? new Error('Claude Code was not found. Install it (https://claude.com/claude-code), or set CLAUDE_PATH to its executable.') : e));
		child.on('close', resolve);
	});
	exit.catch(() => {}); // reported by the await below
	child.stdin.on('error', () => {}); // a failed start is reported through the exit code
	// Images sent along save Claude a round of opening them.
	const content = [{ type: 'text', text: prompt }, ...(more.images ?? []).flatMap(f => [
		{ type: 'text', text: `${basename(f)}:` },
		{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: readFileSync(f).toString('base64') } },
	])];
	child.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');

	let result: any, images = 0;
	for await (const line of createInterface({ input: child.stdout })) {
		let event: any;
		try { event = JSON.parse(line); } catch { continue; }
		if (event.type === 'assistant') {
			for (const b of event.message?.content ?? []) {
				if (b.type === 'tool_use' && b.name === 'Read') o.onProgress(`${++images} images viewed, now ${String(b.input?.file_path).split(/[\\/]/).pop()}`);
				if (b.type === 'tool_use' && b.name === 'StructuredOutput') o.onProgress('writing the plan');
			}
		}
		if (event.type === 'result') result = event;
	}
	const code = await exit;
	if (!result) throw new Error(`Claude Code stopped without a result (exit code ${code}). ${stderr.trim()}`);
	if (result.is_error || !result.structured_output)
		throw new Error(`Claude did not deliver a result (${result.subtype}): ${result.result ?? result.errors?.join('; ') ?? stderr.trim()}`);
	return { data: schema.parse(result.structured_output), session: result.session_id };
}
