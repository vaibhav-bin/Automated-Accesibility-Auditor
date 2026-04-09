import { chromium } from "playwright";
import type { AuditReport } from "./types";

function esc(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function calcScore(violations: AuditReport["violations"]): number {
  if (!violations.length) return 100;
  const w: Record<string, number> = { critical: 10, serious: 5, moderate: 2, minor: 1 };
  const p = violations.reduce((s, v) => s + (w[(v.impact || "").toLowerCase()] || 1), 0);
  return Math.max(0, Math.round(100 - Math.min(p, 100)));
}

function impactColor(impact: string) {
  const i = impact.toLowerCase();
  if (i === "critical") return "#ef4444";
  if (i === "serious") return "#f97316";
  if (i === "moderate") return "#eab308";
  return "#3b82f6";
}

function scoreColor(score: number) {
  if (score >= 80) return "#10b981";
  if (score >= 50) return "#f59e0b";
  return "#ef4444";
}

export function reportToHtml(report: AuditReport) {
  const score = calcScore(report.violations);
  const sc = scoreColor(score);
  const byImpact: Record<string, number> = {};
  const byLevel: Record<string, number> = {};
  for (const v of report.violations) {
    const im = (v.impact || "minor").toLowerCase();
    byImpact[im] = (byImpact[im] || 0) + 1;
    byLevel[v.wcagLevel] = (byLevel[v.wcagLevel] || 0) + 1;
  }

  const rows = report.violations
    .map((v) => {
      const ic = impactColor(v.impact || "minor");
      const criteria = v.wcagCriteria?.length ? v.wcagCriteria.join(", ") : "n/a";
      return `
        <div class="card">
          <div class="card-head">
            <span class="card-title">${esc(v.help)}</span>
            <span class="pill" style="background:${ic}22;color:${ic};border:1px solid ${ic}55">${esc(v.impact || "unknown")}</span>
            <span class="pill" style="background:#6366f122;color:#818cf8;border:1px solid #6366f155">WCAG ${esc(v.wcagLevel)}</span>
          </div>
          <div class="card-desc">${esc(v.description)}</div>
          <div class="card-meta"><b>Selector:</b> <code>${esc(v.selector)}</code></div>
          ${v.wcagCriteria?.length ? `<div class="card-meta"><b>Criteria:</b> ${esc(criteria)}</div>` : ""}
        </div>`;
    })
    .join("\n");

  const img = report.screenshotPngBase64
    ? `<img class="shot" src="data:image/png;base64,${report.screenshotPngBase64}" />`
    : "";

  const statBar = (label: string, val: number, color: string) => {
    const pct = report.violations.length ? Math.round((val / report.violations.length) * 100) : 0;
    return `
      <div class="stat-row">
        <span class="stat-label">${label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${pct}%;background:${color}"></div></div>
        <span class="stat-val">${val}</span>
      </div>`;
  };

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Accessibility Audit Report — ${esc(report.targetUrl)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; }
    body { font-family: 'Inter', system-ui, sans-serif; color: #1e293b; background: #fff; padding: 0; }
    
    .header {
      background: linear-gradient(135deg, #0f172a, #1e1b4b);
      color: white; padding: 28px 32px; display: flex; justify-content: space-between; align-items: center;
    }
    .header-left h1 { font-size: 20px; font-weight: 800; letter-spacing: -0.5px; }
    .header-left p { font-size: 11px; opacity: 0.7; margin-top: 4px; }
    .header-right { text-align: right; }
    .header-right .score-num { font-size: 42px; font-weight: 900; letter-spacing: -2px; }
    .header-right .score-lbl { font-size: 10px; text-transform: uppercase; letter-spacing: 1.5px; opacity: 0.7; }

    .meta-bar {
      background: #f8fafc; padding: 12px 32px; border-bottom: 1px solid #e2e8f0;
      display: flex; justify-content: space-between; font-size: 11px; color: #64748b;
    }

    .body { padding: 24px 32px; }

    .stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
    .stats-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; }
    .stats-box h3 { font-size: 12px; font-weight: 700; color: #334155; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.5px; }
    .stat-row { display: grid; grid-template-columns: 60px 1fr 28px; gap: 8px; align-items: center; margin-bottom: 6px; }
    .stat-label { font-size: 11px; color: #64748b; text-transform: capitalize; }
    .stat-track { height: 6px; background: #e2e8f0; border-radius: 6px; overflow: hidden; }
    .stat-fill { height: 100%; border-radius: 6px; }
    .stat-val { font-size: 11px; font-weight: 700; text-align: right; color: #334155; }

    .shot { width: 100%; border: 1px solid #e2e8f0; border-radius: 8px; margin: 16px 0; }

    .section-title { font-size: 14px; font-weight: 800; color: #0f172a; margin: 20px 0 12px; letter-spacing: -0.3px; }

    .card {
      border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin-bottom: 10px;
      page-break-inside: avoid;
    }
    .card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
    .card-title { font-weight: 700; font-size: 12px; color: #0f172a; }
    .pill {
      font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 99px;
      text-transform: uppercase; letter-spacing: 0.3px;
    }
    .card-desc { font-size: 11px; color: #475569; line-height: 1.5; margin-bottom: 6px; }
    .card-meta { font-size: 10px; color: #64748b; margin-bottom: 3px; }
    code { font-family: ui-monospace, Menlo, monospace; font-size: 10px; background: #f1f5f9; padding: 1px 4px; border-radius: 3px; }

    .footer {
      margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0;
      text-align: center; font-size: 10px; color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      <h1>♿ AccessAudit — Accessibility Report</h1>
      <p>WCAG 2.1 Compliance Analysis · Powered by axe-core + Gemini AI</p>
    </div>
    <div class="header-right">
      <div class="score-num" style="color:${sc}">${score}</div>
      <div class="score-lbl">Compliance Score</div>
    </div>
  </div>

  <div class="meta-bar">
    <span><b>URL:</b> ${esc(report.targetUrl)}</span>
    <span><b>Generated:</b> ${new Date(report.generatedAt).toLocaleString()}</span>
    <span><b>Findings:</b> ${report.violations.length}</span>
  </div>

  <div class="body">
    <div class="stats-grid">
      <div class="stats-box">
        <h3>Impact Breakdown</h3>
        ${statBar("Critical", byImpact.critical || 0, "#ef4444")}
        ${statBar("Serious", byImpact.serious || 0, "#f97316")}
        ${statBar("Moderate", byImpact.moderate || 0, "#eab308")}
        ${statBar("Minor", byImpact.minor || 0, "#3b82f6")}
      </div>
      <div class="stats-box">
        <h3>WCAG Level</h3>
        ${statBar("Level A", byLevel.A || 0, "#10b981")}
        ${statBar("Level AA", byLevel.AA || 0, "#6366f1")}
        ${statBar("Level AAA", byLevel.AAA || 0, "#ec4899")}
      </div>
    </div>

    ${img}

    <div class="section-title">Violations (${report.violations.length})</div>
    ${rows || '<div style="color:#64748b;padding:12px">No violations found — great job!</div>'}

    <div class="footer">
      Generated by AccessAudit · WCAG 2.1 AAA Compliance Scanner<br/>
      This report was auto-generated. Verify fixes manually before deploying.
    </div>
  </div>
</body>
</html>`;
}

export async function renderPdfFromReport(report: AuditReport): Promise<Buffer> {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: report.viewport });
  try {
    await page.setContent(reportToHtml(report), { waitUntil: "load" });
    return await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "0mm", bottom: "10mm", left: "0mm", right: "0mm" },
    });
  } finally {
    await page.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}
