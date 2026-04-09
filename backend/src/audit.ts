import { chromium, type Browser, type Page } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import type { AuditReport, AuditViolation } from "./types";
import { classifyWcag } from "./wcag";

const DEFAULT_VIEWPORT = { width: 1280, height: 720 };

async function safeBoundingBox(page: Page, selector: string) {
  try {
    const handle = await page.$(selector);
    if (!handle) return null;
    const box = await handle.boundingBox();
    await handle.dispose();
    if (!box) return null;
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  } catch {
    return null;
  }
}

export async function runAudit(opts: { url: string; includeScreenshot: boolean }): Promise<AuditReport> {
  const browser: Browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: DEFAULT_VIEWPORT, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  try {
    const { nanoid } = await import("nanoid");

    page.setDefaultTimeout(45000);
    page.setDefaultNavigationTimeout(45000);

    // Many modern pages keep network requests open (analytics, websockets),
    // so "networkidle" can hang. Use domcontentloaded + a short settle period.
    await page.goto(opts.url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(750);
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);

    const results = await new AxeBuilder({ page }).analyze();

    // Map axe-core nodes into our violation list; choose the first target selector.
    const violations: AuditViolation[] = [];

    for (const v of results.violations ?? []) {
      for (const node of v.nodes ?? []) {
        const selector = Array.isArray(node.target) && node.target.length ? String(node.target[0]) : "";
        if (!selector) continue;

        const { wcagLevel, wcagCriteria } = classifyWcag(v.tags ?? []);

        const boundingBox = await safeBoundingBox(page, selector);

        violations.push({
          id: nanoid(),
          impact: v.impact ?? null,
          description: v.description,
          help: v.help,
          helpUrl: v.helpUrl,
          tags: v.tags ?? [],
          wcagLevel,
          wcagCriteria,
          pageUrl: opts.url,
          selector,
          snippet: node.html,
          boundingBox,
        });
      }
    }

    const screenshotPngBase64 = opts.includeScreenshot
      ? (await page.screenshot({ fullPage: true, type: "png" })).toString("base64")
      : undefined;

    return {
      reportVersion: "0.1",
      generatedAt: new Date().toISOString(),
      targetUrl: opts.url,
      viewport: DEFAULT_VIEWPORT,
      screenshotPngBase64,
      violations,
    };
  } finally {
    await page.close().catch(() => undefined);
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}

