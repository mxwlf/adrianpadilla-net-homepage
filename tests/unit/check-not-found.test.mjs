import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = new URL("../../scripts/check-not-found.sh", import.meta.url).pathname;

const CONFIG = {
  globalHeaders: {
    "Content-Security-Policy": "default-src 'self'",
    "X-Robots-Tag": "noindex, nofollow",
  },
};

const HEADERS = [
  "HTTP/2 404",
  "content-type: text/html",
  "content-security-policy: default-src 'self'",
  "x-robots-tag: noindex, nofollow",
];

const SITE_BODY = "<h1>404 &mdash; Page Not Found</h1>";
const AZURE_BODY = "<title>Azure Static Web Apps - 404: Not found</title>";

function check(headers, body) {
  const dir = mkdtempSync(join(tmpdir(), "not-found-"));
  const files = ["headers.txt", "body.html", "config.json"].map((name) => join(dir, name));
  writeFileSync(files[0], headers.join("\r\n") + "\r\n");
  writeFileSync(files[1], body);
  writeFileSync(files[2], JSON.stringify(CONFIG));
  const { status, stdout } = spawnSync("bash", [SCRIPT, "--response", ...files], {
    encoding: "utf8",
  });
  return { status, stdout };
}

describe("check-not-found.sh", () => {
  it("check_WhenTheSite404PageIsServedWithEveryHeader_ThenPasses", () => {
    const { status, stdout } = check(HEADERS, SITE_BODY);
    assert.equal(status, 0, stdout);
  });

  it("check_WhenTheMissingUrlAnswers200_ThenFailsAsASoft404", () => {
    const { status, stdout } = check(["HTTP/2 200", ...HEADERS.slice(1)], SITE_BODY);
    assert.equal(status, 1, stdout);
    assert.match(stdout, /returned HTTP 200, want 404/);
  });

  it("check_WhenTheBodyIsAzuresDefaultPage_ThenFails", () => {
    const { status, stdout } = check(HEADERS, AZURE_BODY);
    assert.equal(status, 1, stdout);
    assert.match(stdout, /responseOverrides was not applied/);
  });

  it("check_WhenADeclaredHeaderIsAbsent_ThenFailsNamingIt", () => {
    const { status, stdout } = check(
      HEADERS.filter((line) => !line.startsWith("x-robots-tag")),
      SITE_BODY
    );
    assert.equal(status, 1, stdout);
    assert.match(stdout, /missing globalHeaders: X-Robots-Tag$/m);
  });
});
