import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import type { Plugin } from "vite";

// Never index.html: the container writes its settings into that file when it starts, so a copy made here would be out of date.
const TEXT_ASSET = /^assets\/.+\.(?:js|css|svg)$/;

const toBrotli = promisify(brotliCompress);
const toGzip = promisify(gzip);

async function compressFile(path: string) {
  const content = await readFile(path);
  const [brotli, gzipped] = await Promise.all([toBrotli(content, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: content.length } }), toGzip(content, { level: constants.Z_BEST_COMPRESSION })]);

  await Promise.all([writeFile(`${path}.br`, brotli), writeFile(`${path}.gz`, gzipped)]);
}

/** Puts a .br and a .gz next to each script and stylesheet. */
export async function precompress(dir: string, files: string[]) {
  await Promise.all(files.filter((file) => TEXT_ASSET.test(file)).map((file) => compressFile(join(dir, file))));
}

/** Compresses once, as hard as possible, while building. The server then sends the small copy without doing any work itself. */
export function precompressAssets(): Plugin {
  return {
    name: "precompress-assets",
    apply: "build",
    async writeBundle({ dir }, bundle) {
      if (dir) await precompress(dir, Object.keys(bundle));
    },
  };
}
