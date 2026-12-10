import { test, expect } from "@playwright/test";

test.describe("Navigation", () => {
  test("homepage loads successfully", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Adrian Padilla Vega/);
  });

  test("homepage has main content area", async ({ page }) => {
    await page.goto("/");
    const main = page.locator("main#content");
    await expect(main).toBeVisible();
  });

  test("navigation links are present", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator("nav");
    await expect(nav).toBeVisible();
    const links = nav.locator("a");
    expect(await links.count()).toBeGreaterThan(0);
  });

  test("navigation links work", async ({ page }) => {
    await page.goto("/");
    const aboutLink = page.locator('nav a[href="/about/"]');
    if ((await aboutLink.count()) > 0) {
      await aboutLink.click();
      await expect(page).toHaveURL(/\/about\//);
      const response = await page.goto("/about/");
      expect(response?.status()).toBe(200);
    }
  });

  test("resume link opens the resume with its logos", async ({ page }) => {
    await page.goto("/");
    await page.locator('nav a[href="/resume/"]').click();
    await expect(page).toHaveURL(/\/resume\/$/);
    await expect(page.locator("h1")).toHaveText("Resume");

    // A fingerprinted path that failed to resolve would leave a broken image.
    const logos = page.locator("img.resume-logo");
    expect(await logos.count()).toBeGreaterThan(0);
    for (const logo of await logos.all()) {
      await logo.scrollIntoViewIfNeeded();
      await expect
        .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
    }
  });

  test("links page lists every destination", async ({ page }) => {
    await page.goto("/");
    await page.locator('nav a[href="/links/"]').click();
    await expect(page).toHaveURL(/\/links\/$/);

    const hrefs = await page
      .locator(".link-list a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(hrefs).toEqual([
      "https://www.linkedin.com/in/adrianpadillavega/",
      "https://github.com/mxwlf/",
      "https://www.instagram.com/_mxwolf_/",
      "https://cal.com/adrian/",
    ]);

    for (const link of await page.locator(".link-list a").all()) {
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAccessibleName(/\(opens in a new tab\)$/);
    }
  });

  test("missing URLs return the branded 404 page", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist/");
    // serve supplies 404.html locally. The deployed smoke test covers SWA routing.
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("404 — Page Not Found");
  });

  test("skip link is present", async ({ page }) => {
    await page.goto("/");
    const skipLink = page.locator('a.skip-link[href="#content"]');
    await expect(skipLink).toBeAttached();
  });
});
