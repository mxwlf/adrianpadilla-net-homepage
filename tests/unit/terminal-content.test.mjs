import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { terminalText, writeTerminalContent } from "../../eng/scripts/terminal-content.mjs";

test("terminal text decodes the public page and preserves paragraph breaks", () => {
  const html =
    "<header>Menu</header><main><h1>About &amp; links</h1><p>Visit <a>us</a>.</p>" +
    '<span hidden>hidden</span><svg aria-hidden="true"><title>icon</title></svg></main>';
  assert.equal(terminalText(html), "About & links\n\nVisit us.\n");
  assert.throws(
    () => terminalText('<meta name="robots" content="noindex"><main>Private</main>'),
    /noindex/
  );
});

test("the export maps root and nested pages to hashed text and their canonical routes", (t) => {
  const output = mkdtempSync(path.join(tmpdir(), "terminal-content-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const outputPath = path.join(output, "page.html");
  writeFileSync(outputPath, "<main><p>Public text.</p></main>");
  const pages = [
    { data: { terminalPath: "/README.md" }, url: "/", outputPath },
    { data: { terminalPath: "/about/README.md" }, url: "/about/", outputPath },
    { data: { terminalPath: "/about/work/project.md" }, url: "/projects/example/", outputPath },
  ];
  writeTerminalContent(output, pages);
  const directory = path.join(output, "terminal-content");
  const { version, entries } = JSON.parse(readFileSync(path.join(directory, "index.json"), "utf8"));
  assert.equal(version, 1);
  const revision = createHash("sha256").update("Public text.\n").digest("hex");
  assert.deepEqual(
    entries.find((entry) => entry.path === "/about/work/project.md"),
    {
      path: "/about/work/project.md",
      kind: "file",
      canonicalUrl: "/projects/example/",
      revision,
    }
  );
  assert.deepEqual(
    entries.filter((entry) => entry.kind === "directory"),
    [
      { path: "/about", kind: "directory", canonicalUrl: "/about/" },
      { path: "/about/work", kind: "directory", canonicalUrl: null },
    ]
  );
  assert.equal(entries.find((entry) => entry.path === "/README.md").canonicalUrl, "/");
  assert.equal(readFileSync(path.join(directory, revision + ".txt"), "utf8"), "Public text.\n");
  assert.throws(
    () => writeTerminalContent(output, [...pages, pages[0]]),
    /duplicate terminal path/
  );
  const conflict = { data: { terminalPath: "/about/work.md" }, url: "/work/", outputPath };
  assert.throws(
    () => writeTerminalContent(output, [...pages, conflict]),
    /file and directory share a path/
  );
});
