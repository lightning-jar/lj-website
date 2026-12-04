// CI failure probe (Vercel CI pilot): a deliberate Biome error. Never merge.
export function ciProbeLint(): number {
	debugger;
	return 1;
}
