import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { decodeHTML } from "entities";
import { HtmlValidate, Parser } from "html-validate";

const parserConfig = new HtmlValidate({ root: true }).getConfigForSync("terminal.html");
const blocks = new Set([
  "article",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "p",
  "section",
]);
const omitted = new Set(["script", "style", "svg", "template"]);

function visibleText(node) {
  if (node.nodeType === 3) return decodeHTML(node.textContent).replace(/\s+/g, " ");
  if (
    omitted.has(node.tagName) ||
    node.hasAttribute("hidden") ||
    node.getAttributeValue("aria-hidden") === "true"
  )
    return "";
  if (node.tagName === "br") return "\n";
  const text = node.childNodes.map(visibleText).join("");
  return blocks.has(node.tagName) ? "\n" + text + "\n" : text;
}

export function terminalText(html) {
  const document = new Parser(parserConfig).parseHtml(html);
  const robots = document.querySelector('meta[name="robots"]')?.getAttributeValue("content");
  if (
    robots
      ?.toLowerCase()
      .split(/[\s,]+/)
      .some((rule) => rule === "noindex" || rule === "none")
  ) {
    throw new Error("A noindex page cannot be exported to the terminal");
  }
  const main = document.querySelector("main");
  if (!main) throw new Error("A terminal page must have a main element");
  const lines = visibleText(main)
    .split("\n")
    .map((line) => line.replace(/ +/g, " ").trim());
  const body =
    lines
      .join("\n")
      .trim()
      .replace(/\n{3,}/g, "\n\n") + "\n";
  if (Buffer.byteLength(body) > 65536) throw new Error("Terminal page exceeds 64 KiB");
  return body;
}

export function writeTerminalContent(output, pages) {
  const entries = new Map();
  const files = new Map();
  for (const { data, url, outputPath } of pages) {
    const file = data.terminalPath;
    if (
      typeof file !== "string" ||
      file.length > 150 ||
      !/^(\/[a-z0-9-]+)*\/(?:[a-z0-9-]+|README)\.md$/.test(file) ||
      typeof url !== "string" ||
      url.length > 150 ||
      !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*\/?)?$/.test(url) ||
      !outputPath ||
      entries.has(file)
    ) {
      throw new Error("Invalid or duplicate terminal path for " + url);
    }
    const body = terminalText(readFileSync(outputPath, "utf8"));
    const revision = createHash("sha256").update(body).digest("hex");
    files.set(revision, body);
    entries.set(file, { path: file, kind: "file", canonicalUrl: url, revision });
    for (let dir = path.posix.dirname(file); dir !== "/"; dir = path.posix.dirname(dir)) {
      if (!entries.has(dir)) entries.set(dir, { path: dir, kind: "directory", canonicalUrl: null });
    }
  }
  for (const entry of entries.values()) {
    if (entry.kind === "directory") {
      if (entries.has(entry.path + ".md")) {
        throw new Error("Terminal file and directory share a path at " + entry.path);
      }
      entry.canonicalUrl = entries.get(entry.path + "/README.md")?.canonicalUrl ?? null;
    }
  }
  const ordered = [...entries.keys()].sort().map((file) => entries.get(file));
  const index = JSON.stringify({ version: 1, entries: ordered }) + "\n";
  if (entries.size > 512 || Buffer.byteLength(index) > 256 * 1024) {
    throw new Error("Terminal index exceeds the entry or byte limit");
  }
  const directory = path.join(output, "terminal-content");
  mkdirSync(directory, { recursive: true });
  for (const [revision, body] of files)
    writeFileSync(path.join(directory, revision + ".txt"), body);
  writeFileSync(path.join(directory, "index.json"), index);
}
