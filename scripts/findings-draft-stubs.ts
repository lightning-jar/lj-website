// scripts/findings-draft-stubs.ts
//
// Second stage of the swamp findings-sweep workflow: turn the sweep's
// newly detected claims into CMS DRAFT STUBS in the Findings blog, so
// review starts from an entry in the editor rather than a diff in an
// email. Mechanical by design — the stub carries the verbatim source
// block plus a review banner; house-style rewriting stays with humans
// and agents, and nothing here publishes.
//
// Writes go through replicator's stateless MCP endpoint
// (`tools/call` JSON-RPC) using a Bearer org agent key with blog
// scope. Numbering is tracked locally (ops/findings-numbering.json,
// gitignored) and checked against the CMS before each run: the next
// number clears the highest published number (from the sweep's report)
// and every draft's number (read through the same endpoint).
//
// One stub failing does not stop the run, and the number counter and
// the stub list (ops/last-stubs.json, the rewrite stage's input) are
// saved after every stub. On 2026-11-23 a slug collision on the 21st
// stub killed the run before either was written: the rewrite stage
// never saw the 20 stubs before it, and the next run reused their
// numbers.
//
// Exit codes: 0 = created stubs (count on stdout) or nothing to do,
// including a run where some stubs failed and others were created (the
// failures are on stdout and in ops/last-stubs-failed.json),
// 1 = probe/setup error (missing key, MCP failure) or every stub failed.
//
// Usage: bun run scripts/findings-draft-stubs.ts [--dry-run]
//        [--report <path>] [--numbering <path>]

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	type ClaimStyle,
	isClaimLike,
	readSource,
	SOURCES,
	stripDateNote,
} from "./findings-sweep";

// CLI script: runs under `bunx varlock run -- bun …` (the lj-ops-script
// behavior wraps it), so resolved env arrives via process.env — the
// varlock/env ENV import is for vite-built src/ code, not ops scripts.

const HOME = process.env.HOME ?? "/home/exedev";
const OPS = join(HOME, "projects/lj-website/ops");
const FINDINGS_BLOG_ID = "n52rePFua2SDvsie_srrX";

// Per-source defaults a stub needs. The corpora themselves (path,
// style, git ref) come from findings-sweep.ts SOURCES; a test keeps the
// two lists aligned.
export const SOURCE_META: Record<
	string,
	{ path: string; project: string; defaultArea: string }
> = {
	"stem-shovel": {
		path: join(HOME, "projects/stem-shovel/FINDINGS.md"),
		project: "Stem Shovel",
		defaultArea: "Browser Platform",
	},
	"woof-editor": {
		path: join(HOME, "projects/woof-editor/CHANGELOG.md"),
		project: "Woof Editor",
		defaultArea: "Web Platform",
	},
	replicator: {
		path: join(HOME, "projects/replicator/FINDINGS.md"),
		project: "Replicator",
		defaultArea: "Tooling",
	},
	"ccrta-website": {
		path: join(HOME, "projects/ccrta-website/FINDINGS.md"),
		project: "CCRTA Website",
		defaultArea: "Web Platform",
	},
	barmark: {
		path: join(HOME, "projects/barmark/FINDINGS.md"),
		project: "Barmark",
		defaultArea: "Tooling",
	},
};

// FINDINGS.md section headings → series areas.
const AREA_BY_HEADING: Record<string, string> = {
	"web audio": "Web Audio",
	"browser platform": "Browser Platform",
	"svelte and the page": "Web Platform",
	testing: "Testing",
	"database and tooling": "Tooling",
	packages: "Tooling",
};

const TAGS_BY_AREA: Record<string, string[]> = {
	"Web Audio": ["Web Audio", "Browsers"],
	"Browser Platform": ["Browsers"],
	"Web Platform": ["Browsers"],
	Testing: ["Testing"],
	Tooling: ["Developer Tools"],
};

export interface SourceEntry {
	claim: string;
	block: string;
	heading: string | null;
}

/**
 * Entries in a corpus. "bullets": every finding-shaped bullet with its
 * block and nearest h2/h3. "headings": every h3/h4 with the text under
 * it up to the next heading of the same or higher level, and its h2.
 * Only claim-like leads are kept (the sweep's own filter).
 */
export function extractEntries(
	markdown: string,
	style: ClaimStyle = "bullets",
): SourceEntry[] {
	const all =
		style === "headings"
			? extractHeadingEntries(markdown)
			: extractBulletEntries(markdown);
	return all.filter((e) => isClaimLike(e.claim));
}

function extractHeadingEntries(markdown: string): SourceEntry[] {
	const entries: SourceEntry[] = [];
	let section: string | null = null;
	let current: {
		level: number;
		claim: string;
		lines: string[];
		section: string | null;
	} | null = null;
	const flush = () => {
		if (current) {
			entries.push({
				claim: current.claim,
				block: current.lines.join("\n").trimEnd(),
				heading: current.section,
			});
		}
		current = null;
	};
	for (const line of markdown.split("\n")) {
		const h = line.match(/^(#{2,4}) (.+)$/);
		if (h) {
			const level = h[1].length;
			if (level === 2) {
				flush();
				section = h[2].trim();
				continue;
			}
			if (!current || level <= current.level) {
				flush();
				current = {
					level,
					claim: stripDateNote(h[2].replace(/\s+/g, " ").trim()),
					lines: [line],
					section,
				};
				continue;
			}
		}
		current?.lines.push(line);
	}
	flush();
	return entries;
}

function extractBulletEntries(markdown: string): SourceEntry[] {
	const lines = markdown.split("\n");
	const entries: SourceEntry[] = [];
	let heading: string | null = null;
	let current: { startHeading: string | null; lines: string[] } | null = null;

	const flush = () => {
		if (!current) return;
		const block = current.lines.join("\n").trimEnd();
		const m = block.match(/^[-*] \*\*([\s\S]+?)\*\*/);
		if (m) {
			entries.push({
				block,
				claim: m[1].replace(/\s+/g, " ").trim(),
				heading: current.startHeading,
			});
		}
		current = null;
	};

	for (const line of lines) {
		const h = line.match(/^#{2,3} (.+)$/);
		if (h) {
			flush();
			heading = h[1].trim();
			continue;
		}
		if (/^[-*] \*\*/.test(line)) {
			flush();
			current = { startHeading: heading, lines: [line] };
		} else if (current) {
			if (/^\S/.test(line) && line.trim() !== "") {
				// unindented non-bullet text ends the entry
				flush();
			} else {
				current.lines.push(line);
			}
		}
	}
	flush();
	return entries;
}

/** Short kebab slug from a claim's leading significant words. */
export function slugFromClaim(claim: string): string {
	const words = claim
		.toLowerCase()
		.replace(/`/g, "")
		.replace(/[^a-z0-9\s-]/g, "")
		.split(/\s+/)
		.filter((w) => w.length > 1 && !["the", "a", "an", "of", "to"].includes(w));
	return words.slice(0, 5).join("-") || "finding";
}

/**
 * A slug nothing else holds. `slugFromClaim` keeps a claim's first five
 * words, so two claims with the same opening share a slug and the CMS
 * refuses the second. The entry's number, which is unique, breaks the tie.
 */
export function uniqueSlug(
	base: string,
	taken: ReadonlySet<string>,
	number: number,
): string {
	return taken.has(base) ? `${base}-${number}` : base;
}

/**
 * The number to give the next stub: the local counter, unless a number
 * already in the CMS is at or past it. Anything that is not a whole
 * positive number is ignored.
 */
export function nextFreeNumber(
	localNext: number,
	inUse: Iterable<number>,
): number {
	let next = localNext;
	for (const n of inUse) {
		if (Number.isInteger(n) && n > 0 && n >= next) next = n + 1;
	}
	return next;
}

/** First sentence after the claim (or the claim itself), ~180 chars. */
export function descriptionFrom(entry: SourceEntry): string {
	const afterClaim = entry.block
		.replace(/^[-*] \*\*[\s\S]+?\*\*/, "")
		.replace(/^#{3,4} .*\n?/, "")
		.replace(/\s+/g, " ")
		.trim();
	const firstSentence = afterClaim.match(/^(.+?[.!?])(\s|$)/)?.[1] ?? "";
	const base = firstSentence || entry.claim;
	return base.length > 180 ? `${base.slice(0, 177)}...` : base;
}

export function areaFor(sourceName: string, entry: SourceEntry): string {
	const byHeading =
		entry.heading && AREA_BY_HEADING[entry.heading.toLowerCase()];
	return byHeading || SOURCE_META[sourceName].defaultArea;
}

// --- MCP plumbing (stateless streamable HTTP) -------------------------

async function mcpCall(
	tool: string,
	args: Record<string, unknown>,
): Promise<unknown> {
	// One retry on transient failure (5xx/network): the live-fire hit a
	// one-off Internal Error that succeeded on replay — cheap insurance,
	// same lesson as Findings No. 12.
	try {
		return await mcpCallOnce(tool, args);
	} catch (e) {
		if (!String(e).includes("HTTP 5") && !String(e).includes("fetch")) throw e;
		await new Promise((r) => setTimeout(r, 3000));
		return await mcpCallOnce(tool, args);
	}
}

async function mcpCallOnce(
	tool: string,
	args: Record<string, unknown>,
): Promise<unknown> {
	const base = (process.env.BLOG_CMS_BASE_URL ?? "").replace(/\/$/, "");
	const key = process.env.REPLICATOR_AGENT_KEY;
	if (!base || !key) {
		throw new Error("BLOG_CMS_BASE_URL / REPLICATOR_AGENT_KEY not set");
	}
	const res = await fetch(`${base}/api/mcp`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${key}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: tool, arguments: args },
		}),
		signal: AbortSignal.timeout(30_000),
	});
	const text = await res.text();
	if (!res.ok)
		throw new Error(`${tool}: HTTP ${res.status} ${text.slice(0, 200)}`);
	// streamable HTTP may answer as SSE; take the last data: payload
	const payload =
		text.startsWith("event:") || text.includes("\ndata:")
			? (text
					.match(/data: (.+)/g)
					?.at(-1)
					?.slice(6) ?? text)
			: text;
	const parsed = JSON.parse(payload) as {
		error?: { message?: string };
		result?: { isError?: boolean; content?: { text?: string }[] };
	};
	if (parsed.error) throw new Error(`${tool}: ${parsed.error.message}`);
	const inner = parsed.result?.content?.[0]?.text;
	if (parsed.result?.isError) throw new Error(`${tool}: ${inner}`);
	return inner ? JSON.parse(inner) : parsed.result;
}

/**
 * Fail early, and say why, when the key cannot write to the blog. On
 * 2026-10-28 and again 2026-11-09 REPLICATOR_AGENT_KEY resolved to the
 * chat-log key, and the stage died on "Tool article_create not found".
 */
async function assertBlogScope(): Promise<void> {
	const base = (process.env.BLOG_CMS_BASE_URL ?? "").replace(/\/$/, "");
	const key = process.env.REPLICATOR_AGENT_KEY;
	if (!base || !key) {
		throw new Error("BLOG_CMS_BASE_URL / REPLICATOR_AGENT_KEY not set");
	}
	const res = await fetch(`${base}/api/mcp`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${key}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
		signal: AbortSignal.timeout(30_000),
	});
	const text = await res.text();
	const tools = [...text.matchAll(/"name"\s*:\s*"([a-z_]+)"/g)].map(
		(m) => m[1],
	);
	if (tools.includes("article_create")) return;
	let label = "unknown";
	try {
		const who = (await mcpCallOnce("whoami", {})) as { agentKeyLabel?: string };
		label = who.agentKeyLabel ?? label;
	} catch {
		// the label is a diagnostic nicety
	}
	throw new Error(
		`REPLICATOR_AGENT_KEY has no blog scope: it resolves to agent key "${label}" ` +
			`(tools: ${tools.join(", ") || "none"}). Put a blog-scoped org agent key ` +
			"in the 1Password environment as REPLICATOR_AGENT_KEY.",
	);
}

/**
 * The numbers and slugs the Findings blog's drafts already hold. The
 * list call returns neither frontmatter nor more than 50 rows, so each
 * draft is read in turn; `full` says the list was cut off.
 */
export async function draftsInCms(): Promise<{
	numbers: number[];
	slugs: string[];
	full: boolean;
}> {
	const LIMIT = 50;
	const list = (await mcpCall("article_list", {
		blogId: FINDINGS_BLOG_ID,
		status: "draft",
		limit: LIMIT,
	})) as { articles?: { id: string; slug?: string }[] };
	const articles = list.articles ?? [];
	const numbers: number[] = [];
	const slugs: string[] = [];
	for (const article of articles) {
		if (article.slug) slugs.push(article.slug);
		const got = (await mcpCall("article_get", { articleId: article.id })) as {
			frontmatter?: { number?: unknown };
		};
		const n = Number(got.frontmatter?.number);
		if (Number.isInteger(n) && n > 0) numbers.push(n);
	}
	return { numbers, slugs, full: articles.length >= LIMIT };
}

// --- main -------------------------------------------------------------

async function main() {
	const args = process.argv.slice(2);
	const dryRun = args.includes("--dry-run");
	const flag = (name: string, fallback: string) => {
		const i = args.indexOf(name);
		return i !== -1 ? args[i + 1] : fallback;
	};
	const reportPath = flag("--report", join(OPS, "last-sweep-report.json"));
	const numberingPath = flag(
		"--numbering",
		join(OPS, "findings-numbering.json"),
	);

	if (!existsSync(reportPath)) {
		console.error(`no sweep report at ${reportPath}`);
		process.exit(1);
	}
	const report = JSON.parse(readFileSync(reportPath, "utf8")) as {
		newBySource: Record<string, string[]>;
		published?: { maxNumber?: number } | null;
	};
	const newTotal = Object.values(report.newBySource).reduce(
		(n, l) => n + l.length,
		0,
	);
	if (newTotal === 0) {
		console.log(JSON.stringify({ created: 0, note: "nothing to do" }));
		process.exit(0);
	}

	// Local numbering: drafts are invisible to the public read API, so the
	// next number lives here. Seed/repair manually if humans hand-number.
	const numbering = existsSync(numberingPath)
		? (JSON.parse(readFileSync(numberingPath, "utf8")) as { next: number })
		: { next: 29 };

	if (!dryRun) await assertBlogScope();

	// Numbers and slugs already in use. Best effort: a failed lookup
	// leaves the local counter as it is and says so, because a collision
	// can be renumbered by hand and a skipped week of drafts cannot.
	const takenSlugs = new Set<string>();
	const notes: string[] = [];
	const inUse: number[] = [report.published?.maxNumber ?? 0];
	if (!dryRun) {
		try {
			const drafts = await draftsInCms();
			inUse.push(...drafts.numbers);
			for (const slug of drafts.slugs) takenSlugs.add(slug);
			if (drafts.full) {
				notes.push(
					"50 or more drafts in the Findings blog: only the first 50 were checked for numbers and slugs",
				);
			}
		} catch (e) {
			notes.push(
				`could not read the drafts' numbers, numbering from the local counter alone: ${String(e).slice(0, 160)}`,
			);
		}
	}
	const startedAt = numbering.next;
	numbering.next = nextFreeNumber(numbering.next, inUse);
	if (numbering.next !== startedAt) {
		notes.push(
			`local counter said ${startedAt}, the CMS already holds up to ${numbering.next - 1}: numbering from ${numbering.next}`,
		);
	}

	const created: { number: number; title: string; previewUrl?: string }[] = [];
	const failed: { title: string; reason: string }[] = [];
	const stubRecords: Record<string, unknown>[] = [];
	// Written after every stub, so a run that dies partway leaves the
	// counter and the rewrite stage's input matching what is in the CMS.
	const saveState = () => {
		writeFileSync(numberingPath, JSON.stringify(numbering, null, "\t"));
		writeFileSync(
			join(OPS, "last-stubs.json"),
			JSON.stringify(stubRecords, null, "\t"),
		);
	};
	for (const [sourceName, claims] of Object.entries(report.newBySource)) {
		if (claims.length === 0) continue;
		const meta = SOURCE_META[sourceName];
		const source = SOURCES.find((s) => s.name === sourceName);
		if (!meta || !source) {
			console.error(`no stub metadata for source ${sourceName}, skipping`);
			continue;
		}
		const entries = extractEntries(readSource(source), source.style);
		for (const claim of claims) {
			const entry = entries.find(
				(e) => e.claim.toLowerCase() === claim.toLowerCase(),
			);
			if (!entry) {
				console.error(`entry vanished from source, skipping: ${claim}`);
				continue;
			}
			const number = numbering.next;
			const area = areaFor(sourceName, entry);
			const title = entry.claim.replace(/\.$/, "");
			const frontmatter = {
				title,
				slug: uniqueSlug(slugFromClaim(entry.claim), takenSlugs, number),
				description: descriptionFrom(entry),
				number,
				area,
				project: meta.project,
				verified: new Date().toISOString().slice(0, 10),
				tags: TAGS_BY_AREA[area] ?? [],
			};
			const markdown = [
				"> DRAFT STUB, auto-created by the findings-sweep workflow.",
				"> Verify the receipt, rewrite into house style (symptom, cause,",
				"> fix, receipt; no em dashes; scan against ai-writing-tells),",
				"> and renumber if this collides before publishing.",
				"",
				entry.block,
				"",
				`Source: ${sourceName} (${meta.path.split("/projects/")[1]})`,
			].join("\n");

			takenSlugs.add(frontmatter.slug);
			if (dryRun) {
				console.error(`[dry-run] would create No. ${number}: ${title}`);
				created.push({ number, title });
				numbering.next = number + 1;
				continue;
			}
			// One stub failing must not take the rest of the run with it.
			let res: { articleId: string; slug?: string; draftPreviewUrl?: string };
			try {
				res = (await mcpCall("article_create", {
					blogId: FINDINGS_BLOG_ID,
					title,
					frontmatter,
					markdown,
				})) as typeof res;
			} catch (e) {
				failed.push({ title, reason: String(e).slice(0, 300) });
				console.error(`could not create a stub for: ${title}: ${e}`);
				continue;
			}
			// The article exists from here on, so its number is spent
			// whatever happens to the slug.
			numbering.next = number + 1;
			// The CMS derives a long slug from the title; ask for the short
			// one. A refusal (the slug is held by an article the lookup
			// above could not see, a published one for instance) gets one
			// more try with the number appended, and after that the stub
			// keeps the slug the CMS gave it.
			let slug = frontmatter.slug;
			try {
				await mcpCall("article_update", { articleId: res.articleId, slug });
			} catch {
				slug = `${frontmatter.slug}-${number}`;
				try {
					await mcpCall("article_update", { articleId: res.articleId, slug });
				} catch (e) {
					slug = res.slug ?? slug;
					notes.push(
						`No. ${number} kept the CMS's own slug: ${String(e).slice(0, 160)}`,
					);
				}
			}
			takenSlugs.add(slug);
			created.push({ number, title, previewUrl: res.draftPreviewUrl });
			// handoff for the rewrite stage (findings-rewrite.ts)
			stubRecords.push({
				articleId: res.articleId,
				claim: entry.claim,
				block: entry.block,
				source: sourceName,
				number,
				area,
				project: meta.project,
				verified: frontmatter.verified,
				slug,
			});
			saveState();
		}
	}

	if (!dryRun) {
		saveState();
		writeFileSync(
			join(OPS, "last-stubs-failed.json"),
			JSON.stringify(failed, null, "\t"),
		);
	}
	console.log(
		JSON.stringify(
			{ created: created.length, stubs: created, failed, notes },
			null,
			2,
		),
	);
	// Some created: the rewrite stage should run on them. None created
	// and some failed: the stage failed.
	if (failed.length > 0 && created.length === 0) process.exit(1);
}

if (import.meta.main) {
	await main();
}
