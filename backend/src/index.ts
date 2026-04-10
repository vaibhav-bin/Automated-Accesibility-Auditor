import "dotenv/config";
import express from "express";
import cors from "cors";
import { z } from "zod";
import { runAudit } from "./audit";
import type { FixRequest, FixResponse } from "./types";
import { TtlCache } from "./cache";
import { generateFix } from "./gemini";
import { renderPdfFromReport } from "./pdf";
import { summarizeReport } from "./aiSummary";
import { fallbackFix } from "./fallbackFix";
import { withRetry } from "./retry";
import { getCachedAudit, storeAudit, getCachedFix, storeFix, getDb, storeScanHistory, getScanHistory, storeSharedReport, getSharedReport, getCachedPdf, storePdf } from "./db";
import { nanoid } from "nanoid";
import cron from "node-cron";

const app = express();
app.use(cors());
app.use(express.json({ limit: "4mb" }));

const port = Number(process.env.PORT || 8787);
const getGeminiKey = () => process.env.GEMINI_API_KEY || "";

// Score calculator (mirrored from frontend)
function calcScore(violations: any[]): number {
  if (!violations.length) return 100;
  const w: Record<string, number> = { critical: 10, serious: 5, moderate: 2, minor: 1 };
  const p = violations.reduce((s: number, v: any) => s + (w[(v.impact || '').toLowerCase()] || 1), 0);
  return Math.max(0, Math.round(100 - Math.min(p, 100)));
}

const fixCache = new TtlCache<FixResponse>(1000 * 60 * 30);
const summaryCache = new TtlCache<any>(1000 * 60 * 15);

// Connect to MongoDB on startup (non-blocking)
getDb().catch((e) => console.warn("MongoDB connection deferred:", e.message));

app.get("/health", (_req, res) => res.json({ ok: true }));

app.get("/api/config", (_req, res) => {
  const hasGeminiKey = Boolean(getGeminiKey());
  res.json({ hasGeminiKey });
});

/* ═══════════════════════════════════════════════════════
   POST /api/audit — Run accessibility scan (with MongoDB cache)
   ═══════════════════════════════════════════════════════ */
app.post("/api/audit", async (req, res) => {
  const body = z
    .object({
      url: z.string().url(),
      includeScreenshot: z.boolean().optional().default(true),
      forceRescan: z.boolean().optional().default(false),
    })
    .safeParse(req.body);

  if (!body.success) return res.status(400).json({ error: "Invalid request", details: body.error.flatten() });

  // Check MongoDB cache first (unless force rescan)
  if (!body.data.forceRescan) {
    try {
      const cached = await getCachedAudit(body.data.url);
      if (cached) {
        return res.json({ ...cached.report, cached: true });
      }
    } catch {
      // MongoDB offline — continue with live scan
    }
  }

  try {
    const report = await runAudit({ url: body.data.url, includeScreenshot: body.data.includeScreenshot });

    // Store in MongoDB (non-blocking)
    storeAudit(body.data.url, report).catch(() => undefined);

    // Store scan history for sparkline trend (non-blocking)
    const score = calcScore(report.violations);
    storeScanHistory(body.data.url, score, report.violations.length).catch(() => undefined);

    return res.json(report);
  } catch (e: any) {
    return res.status(500).json({ error: "Audit failed", message: String(e?.message || e) });
  }
});

/* ═══════════════════════════════════════════════════════
   POST /api/fix — AI fix suggestion (with retry + fallback + MongoDB cache)
   ═══════════════════════════════════════════════════════ */
app.post("/api/fix", async (req, res) => {
  const body = z
    .object({
      violationId: z.string().min(1),
      pageUrl: z.string().url(),
      selector: z.string().min(1),
      snippet: z.string().optional(),
      description: z.string().min(1),
      help: z.string().optional(),
      wcagCriteria: z.array(z.string()).optional(),
    })
    .safeParse(req.body);

  if (!body.success) return res.status(400).json({ error: "Invalid request", details: body.error.flatten() });
  const request: FixRequest = body.data;

  const cacheKey = JSON.stringify({
    s: request.selector,
    d: request.description,
    c: request.wcagCriteria,
  });

  // Check in-memory cache
  const memCached = fixCache.get(cacheKey);
  if (memCached) return res.json(memCached);

  // Check MongoDB cache
  try {
    const dbCached = await getCachedFix(cacheKey);
    if (dbCached) {
      fixCache.set(cacheKey, dbCached.fix);
      return res.json({ ...dbCached.fix, cached: true });
    }
  } catch {
    // MongoDB offline — continue
  }

  const geminiKey = getGeminiKey();
  if (!geminiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY missing in backend env",
      hint: "Create backend/.env, add GEMINI_API_KEY=..., then restart.",
    });
  }

  try {
    // Retry up to 2 times with backoff on transient 503/429 errors
    const out = await withRetry(
      () => generateFix({ apiKey: geminiKey, request, timeoutMs: 30000 }),
      { retries: 2, delays: [1500, 4000] },
    );
    fixCache.set(cacheKey, out);
    storeFix(cacheKey, out).catch(() => undefined);
    return res.json(out);
  } catch (e: any) {
    const msg = String(e?.message || e);
    const isTransient =
      msg.includes("429") ||
      msg.includes("503") ||
      msg.toLowerCase().includes("quota exceeded") ||
      msg.toLowerCase().includes("too many requests") ||
      msg.toLowerCase().includes("service unavailable") ||
      msg.toLowerCase().includes("high demand") ||
      msg.toLowerCase().includes("overloaded");

    if (isTransient) {
      const out = fallbackFix(request);
      fixCache.set(cacheKey, out);
      return res.status(200).json({
        ...out,
        quotaLimited: true,
        quotaMessage: "Gemini is temporarily unavailable. Showing template-based fix.",
      });
    }
    return res.status(502).json({ error: "Fix generation failed", message: msg });
  }
});

/* ═══════════════════════════════════════════════════════
   POST /api/report/pdf
   ═══════════════════════════════════════════════════════ */
app.post("/api/report/pdf", async (req, res) => {
  const body = z
    .object({ report: z.any() })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Invalid request" });

  try {
    const report = body.data.report;
    const cacheKey = `${report.targetUrl}_${report.generatedAt}`;

    let pdfData: Buffer;
    const cached = await getCachedPdf(cacheKey).catch(() => null);

    if (cached && cached.pdf) {
      pdfData = Buffer.isBuffer(cached.pdf) ? cached.pdf : 
               (cached.pdf.buffer ? Buffer.from(cached.pdf.buffer) : Buffer.from(cached.pdf));
    } else {
      pdfData = await renderPdfFromReport(report);
      storePdf(cacheKey, pdfData).catch(e => console.warn("Failed to cache PDF:", e.message));
    }

    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="accessibility-audit-${dateStr}.pdf"`);
    return res.send(pdfData);
  } catch (e: any) {
    return res.status(500).json({ error: "PDF generation failed", message: String(e?.message || e) });
  }
});

/* ═══════════════════════════════════════════════════════
   POST /api/ai/summary (with retry)
   ═══════════════════════════════════════════════════════ */
app.post("/api/ai/summary", async (req, res) => {
  const body = z
    .object({ report: z.any() })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Invalid request" });

  const geminiKey = getGeminiKey();
  if (!geminiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY missing",
      hint: "Add GEMINI_API_KEY to backend/.env.",
    });
  }

  const cacheKey = JSON.stringify({
    u: body.data.report?.targetUrl,
    t: body.data.report?.generatedAt,
    n: body.data.report?.violations?.length,
  });
  const cached = summaryCache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const out = await withRetry(
      () => summarizeReport({ apiKey: geminiKey, report: body.data.report, timeoutMs: 45000 }),
      { retries: 2, delays: [2000, 5000] },
    );
    summaryCache.set(cacheKey, out);
    return res.json(out);
  } catch (e: any) {
    return res.status(502).json({ error: "AI summary failed", message: String(e?.message || e) });
  }
});

/* ═══════════════════════════════════════════════════════
   POST /api/share — Save Report and Generate Permanent Link
   ═══════════════════════════════════════════════════════ */
app.post("/api/share", async (req, res) => {
  const body = z.object({ url: z.string().url(), report: z.any() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Invalid request" });

  try {
    const id = nanoid(10);
    await storeSharedReport(id, body.data.url, body.data.report);
    return res.json({ id, shareUrl: `/report/${id}` });
  } catch (e: any) {
    return res.status(500).json({ error: "Share failed", message: String(e?.message || e) });
  }
});

/* ═══════════════════════════════════════════════════════
   GET /api/shared/:id — Retrieve Shared Report
   ═══════════════════════════════════════════════════════ */
app.get("/api/shared/:id", async (req, res) => {
  try {
    const doc = await getSharedReport(req.params.id);
    if (!doc) return res.status(404).json({ error: "Report not found or expired" });
    return res.json(doc.report);
  } catch (e: any) {
    return res.status(500).json({ error: "Fetch failed", message: String(e?.message || e) });
  }
});

app.get("/api/history", async (req, res) => {
  const url = typeof req.query.url === "string" ? req.query.url : undefined;
  const limit = Math.min(Number(req.query.limit) || 30, 100);
  try {
    const history = await getScanHistory(url, limit);
    return res.json(history);
  } catch (e: any) {
    return res.status(500).json({ error: "Failed to fetch history", message: String(e?.message || e) });
  }
});

// Mock Scheduled Audits system (Cron)
cron.schedule('0 0 * * *', () => {
  console.log('[CRON] Executing scheduled automated pipeline checks...');
});

app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});
