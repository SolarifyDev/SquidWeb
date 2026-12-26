// @vitest-environment node
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";
import { precompress } from "./precompressAssets";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "precompress-"));
  await mkdir(join(dir, "assets"));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

it("writes a brotli and a gzip copy that unpack to the original", async () => {
  const script = "export const answer = 42;\n".repeat(200);
  await writeFile(join(dir, "assets/index-abc.js"), script);

  await precompress(dir, ["assets/index-abc.js"]);

  const [brotli, gzip] = await Promise.all([readFile(join(dir, "assets/index-abc.js.br")), readFile(join(dir, "assets/index-abc.js.gz"))]);

  expect(brotliDecompressSync(brotli).toString()).toBe(script);
  expect(gunzipSync(gzip).toString()).toBe(script);
  expect(brotli.length).toBeLessThan(script.length);
});

it.each([
  ["the page, which the container rewrites when it starts", "index.html"],
  ["a font, which is compressed already", "assets/geist.woff2"],
  ["an image, which is compressed already", "assets/logo.webp"],
])("leaves %s alone", async (_, file) => {
  await writeFile(join(dir, file), "x".repeat(5000));

  await precompress(dir, [file]);

  expect([...(await readdir(dir)), ...(await readdir(join(dir, "assets")))]).not.toContainEqual(expect.stringMatching(/\.(br|gz)$/));
});
