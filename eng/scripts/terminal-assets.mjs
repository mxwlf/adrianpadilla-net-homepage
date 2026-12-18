import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

const runtime = new URL("../../terminal-runtime/", import.meta.url);
const archive = new URL("adrianpadilla-net-distro-web.tar.gz", runtime);

export function configureTerminal(eleventyConfig) {
  const expected = readFileSync(new URL("sha256.txt", runtime), "utf8").trim();
  const actual = createHash("sha256").update(readFileSync(archive)).digest("hex");
  if (actual !== expected) throw new Error("Terminal bundle checksum mismatch");

  const directory = "terminal/" + actual.slice(0, 16);
  eleventyConfig.addGlobalData("terminalFrame", "/" + directory + "/frame.html");
  eleventyConfig.on("eleventy.after", ({ directories, outputMode }) => {
    if (outputMode !== "fs") return;
    const output = path.join(directories.output, directory);
    mkdirSync(output, { recursive: true });
    execFileSync("tar", ["-xzf", fileURLToPath(archive), "-C", output]);
    // Azure negotiates Brotli for WebAssembly when a .br sibling is present.
    for (const name of ["v86.wasm", "v86-fallback.wasm"]) {
      const wasm = path.join(output, "assets", name);
      writeFileSync(
        wasm + ".br",
        brotliCompressSync(readFileSync(wasm), { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
      );
    }
  });
}
