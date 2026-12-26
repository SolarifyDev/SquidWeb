import type { Plugin } from "vite";

/** The first group of chunks that import each other, as the path that leads back to where it started. */
export function findChunkCycle(imports: Record<string, string[]>): string[] | null {
  const checked = new Set<string>();

  function follow(file: string, path: string[]): string[] | null {
    if (path.includes(file)) return [...path.slice(path.indexOf(file)), file];
    if (checked.has(file)) return null;

    for (const next of imports[file] ?? []) {
      const cycle = follow(next, [...path, file]);
      if (cycle) return cycle;
    }

    checked.add(file);
    return null;
  }

  for (const file of Object.keys(imports)) {
    const cycle = follow(file, []);
    if (cycle) return cycle;
  }

  return null;
}

/** Of two chunks that import each other, one runs before the other exists: the app stays blank although the build succeeds. */
export function noCircularChunks(): Plugin {
  return {
    name: "no-circular-chunks",
    apply: "build",
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
      const cycle = findChunkCycle(Object.fromEntries(chunks.map((chunk) => [chunk.fileName, chunk.imports])));

      if (cycle) this.error(`These chunks import each other, so the app would not start: ${cycle.join(" -> ")}`);
    },
  };
}
