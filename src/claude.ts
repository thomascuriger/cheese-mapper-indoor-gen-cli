import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { planJsonSchema, planSchema, type FloorPlan } from './plan.ts';

export interface ClaudeOptions { cwd: string; system: string; model: string; effort: string; onProgress: (text: string) => void }
export interface PlanAnswer { plan: FloorPlan; session: string; turns: number }

/**
 * Asks Claude through the installed Claude Code, which brings its own login.
 * Claude can only read files below `cwd`: no commands, no network, no other tools.
 */
export async function askForPlan(prompt: string, o: ClaudeOptions, resume?: string): Promise<PlanAnswer> {
	const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', o.model, '--effort', o.effort,
		'--tools', 'Read', '--allowedTools', 'Read', '--restricted', '--strict-mcp-config', '--disable-slash-commands',
		'--system-prompt', o.system, '--json-schema', JSON.stringify(planJsonSchema())];
	if (resume) args.push('--resume', resume);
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
	child.stdin.end(prompt);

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
		throw new Error(`Claude did not deliver a plan (${result.subtype}): ${result.result ?? result.errors?.join('; ') ?? stderr.trim()}`);
	return { plan: planSchema.parse(result.structured_output), session: result.session_id, turns: result.num_turns };
}
