import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const [siteUrl, environment] = process.argv.slice(2);
const waitSeconds = Number(process.env.CONFIG_WAIT_SECONDS ?? 0);
if (
  !siteUrl ||
  !["test", "prod"].includes(environment) ||
  !Number.isFinite(waitSeconds) ||
  waitSeconds < 0
) {
  console.error("usage: node eng/scripts/check-missing-page.mjs SITE_URL test|prod");
  process.exit(2);
}

const baseConfig = JSON.parse(
  readFileSync(new URL("../../staticwebapp.config.json", import.meta.url), "utf8")
);
const options = () => ({ redirect: "manual", signal: AbortSignal.timeout(10_000) });
const missingUrl = new URL("/does-not-exist", siteUrl);
const heading = /<h1>404 (?:&mdash;|—) Page Not Found<\/h1>/;
const deadline = Date.now() + waitSeconds * 1000;

async function checkBrandedPage() {
  while (true) {
    let failure;
    try {
      const response = await fetch(missingUrl, options());
      const branded = heading.test(await response.text());
      if (response.status === 404 && branded) return response.headers;
      failure = `HTTP ${response.status}, branded heading ${branded ? "present" : "absent"}`;
    } catch (error) {
      failure = error.message;
    }

    if (Date.now() >= deadline) throw new Error(failure);
    console.log(`${missingUrl}: ${failure}, waiting for host config`);
    await delay(Math.min(10_000, deadline - Date.now()));
  }
}

// #124 needs an observation on Azure before these checks become gates.
async function reportHeaders(headers) {
  try {
    const root = await fetch(new URL("/", siteUrl), options());
    await root.body?.cancel();
    if (root.status !== 200) throw new Error(`homepage returned HTTP ${root.status}`);

    for (const name of Object.keys(baseConfig.globalHeaders)) {
      if (!headers.get(name) || headers.get(name) !== root.headers.get(name)) {
        console.log(
          `::notice::404 response is missing ${name} or differs from the homepage (#124)`
        );
      } else {
        console.log(`404 response matches homepage ${name}`);
      }
    }
  } catch (error) {
    console.log(
      `::notice::Could not compare the 404 headers to the homepage (#124): ${error.message}`
    );
  }

  const robots = environment === "test" ? "noindex, nofollow" : null;
  if (headers.get("X-Robots-Tag") !== robots) {
    console.log(`::notice::Unexpected X-Robots-Tag on the ${environment} 404 response (#124)`);
  } else {
    console.log(`404 response X-Robots-Tag: ${robots ?? "(absent)"}`);
  }
}

try {
  const headers = await checkBrandedPage();
  console.log(`${missingUrl}: HTTP 404 with the branded heading`);
  await reportHeaders(headers);
} catch (error) {
  console.error(`::error::${missingUrl}: ${error.message}`);
  process.exitCode = 1;
}
