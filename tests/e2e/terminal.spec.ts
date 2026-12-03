import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const hosting = JSON.parse(readFileSync("staticwebapp.config.json", "utf8"));

test.use({ launchOptions: { ignoreDefaultArgs: ["--disable-popup-blocking"] } });

test.beforeEach(async ({ baseURL, context }) => {
  await context.route("https://www.googletagmanager.com/**", (route) =>
    route.fulfill({ status: 204 })
  );
  await context.route(baseURL + "/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    const terminal = pathname.startsWith("/terminal/") && /\.(mjs|html)$/.test(pathname);
    if (pathname !== "/" && !terminal) return route.continue();
    const response = await route.fetch();
    const headers = { ...hosting.globalHeaders, ...(terminal ? hosting.routes[0].headers : {}) };
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        ...Object.fromEntries(
          Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
        ),
      },
    });
  });
});

test("the homepage boots the terminal under its Azure browser policies", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  const hero = page.locator(".hero");
  const copy = hero.locator(".hero-inner");
  await expect(copy).toHaveCSS("opacity", "1");
  await expect(copy).toHaveCSS("transition-duration", "3s, 3s");
  await expect(hero).toHaveAttribute("data-terminal", "ready", { timeout: 60_000 });
  await expect(copy).toHaveCSS("opacity", "0", { timeout: 10_000 });
  await expect(hero.locator(".hero-image")).toHaveCSS("filter", "blur(12px)", { timeout: 10_000 });
  await expect(hero.locator(".hero-image")).toHaveCSS("opacity", "0.7", { timeout: 10_000 });
  await expect(page.locator("body")).toBeFocused();

  const terminal = page.frameLocator('iframe[title="Linux terminal"]');
  const screen = terminal.locator(".xterm-accessibility-tree");
  const input = terminal.locator(".xterm-helper-textarea");
  await expect(screen).toContainText("visitor@adrianpadilla.net");
  await expect(screen).toContainText("Some commands to try: cd, ls, cat, open, man, help.");
  await expect(screen).toContainText(
    /\uE0B6visitor\s\uE0B0\s~\s\uE0B0{4}\s+\uE0B2\s+INSERT\s+\uE0B2\s+\d{2}:\d{2}\s+\uE0B4/
  );
  const fonts = await terminal
    .locator("html")
    .evaluate((root) =>
      Array.from(root.ownerDocument.fonts).map(({ family, status }) => ({ family, status }))
    );
  expect(fonts).toContainEqual({ family: "Powerline", status: "loaded" });
  await expect(terminal.locator(".xterm-cursor-outline")).toHaveCSS("animation-duration", "1s");
  await expect(terminal.locator("#terminal")).toHaveCSS("animation-duration", "3s");
  const hint = terminal.getByRole("button", { name: "Click to type" });
  await expect(hint).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(terminal.locator("#terminal")).toHaveCSS("animation-name", "none");
  await expect(hint).toBeVisible();
  await hint.click();
  await expect(input).toBeFocused();
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(screen.getByText(/NORMAL/).last()).toBeVisible();
  await expect(input).toBeFocused();
  await page.keyboard.press("i");
  await expect(screen.getByText(/INSERT/).last()).toBeVisible();
  await expect(input).toBeFocused();
  await page.keyboard.press("Shift+Escape");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home" })
  ).toBeFocused();
  await input.focus();
  await page.keyboard.type("ls -1");
  await page.keyboard.press("Enter");
  for (const name of ["README", "about", "links", "resume"]) {
    await expect(screen.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(screen).not.toContainText(".md");
  await page.keyboard.type("cat about/me | grep 'I am'");
  await page.keyboard.press("Enter");
  await expect(screen).toContainText("I am Adrian Padilla Vega.");
  const newTab = page.context().waitForEvent("page");
  await page.keyboard.type("cd about; open me");
  await page.keyboard.press("Enter");
  const opened = await newTab;
  await expect(opened).toHaveURL("/about/me/");
  expect(await opened.evaluate(() => window.opener)).toBeNull();
  await expect(page).toHaveURL("/");
  await opened.close();
  await input.focus();
  await page.keyboard.type("pwd");
  await page.keyboard.press("Enter");
  await expect(screen).toContainText("/home/visitor/about");

  await page.keyboard.type("print -l row-{1..100}");
  await page.keyboard.press("Enter");
  await expect(screen.getByText("row-100", { exact: true })).toBeVisible();
  await terminal.locator(".xterm-screen").hover();
  await page.mouse.wheel(0, -1000);
  await expect(screen.getByText("row-100", { exact: true })).toHaveCount(0);
  await expect(terminal.locator(".xterm-scrollable-element > .scrollbar.vertical")).toHaveCSS(
    "display",
    "none"
  );
});

test("the mobile homepage starts automatically and reloads to a fresh prompt", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/");
  const hero = page.locator(".hero");
  await expect(hero).toHaveAttribute("data-terminal", "ready", { timeout: 60_000 });
  await page.reload();
  await expect(hero).toHaveAttribute("data-terminal", "ready", { timeout: 60_000 });
  await expect(page.locator("body")).toBeFocused();
  const terminal = page.frameLocator('iframe[title="Linux terminal"]');
  await expect(terminal.locator(".xterm-cursor-outline")).toBeVisible();
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  const hint = terminal.getByRole("button", { name: touch ? "Tap to type" : "Click to type" });
  await expect(hint).toBeVisible();
  if (touch) await hint.tap();
  else await hint.click();
  await expect(terminal.locator(".xterm-helper-textarea")).toBeFocused();
  await expect(hint).toHaveCount(0);
});

test("the hero keeps its colors in both themes before and after boot", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/");
  const hero = page.locator(".hero");
  const toggle = page.locator("#theme-toggle");
  await expect(hero).toHaveAttribute("data-terminal", "preview");
  const bounds = await hero.boundingBox();
  if (!bounds) throw new Error("The hero must be visible");
  // Sample the photo away from the terminal text, cursor, and controls.
  const capture = () =>
    page.screenshot({
      clip: {
        x: bounds.x + bounds.width * 0.75,
        y: bounds.y + bounds.height - 32,
        width: 16,
        height: 16,
      },
    });

  const lightPreview = await capture();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect((await capture()).equals(lightPreview), "The preview photo keeps its colors").toBe(true);

  const frame = page.frameLocator('iframe[title="Linux terminal"]');
  await frame.getByRole("button", { name: "Start session" }).click();
  await expect(hero).toHaveAttribute("data-terminal", "ready", { timeout: 60_000 });
  await expect(hero.locator(".hero-inner")).toHaveCSS("opacity", "0");
  await expect(frame.locator("#terminal")).toHaveCSS("animation-name", "none");
  const darkTerminal = await capture();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect((await capture()).equals(darkTerminal), "The blurred photo keeps its colors").toBe(true);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the original banner and site navigation remain available", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Adrian Padilla" })).toBeVisible();
    await expect(page.locator(".hero-image")).toBeVisible();
    await expect(page.getByTitle("Linux terminal")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  });
});
