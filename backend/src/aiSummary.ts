import { GoogleGenerativeAI } from "@google/generative-ai";
import type { AuditReport } from "./types";

export type AiSummaryResponse = {
  generatedAt: string;
  latencyMs: number;
  summary: {
    plainEnglish: string;
    topPriorities: Array<{ title: string; whyItMatters: string; whatToDo: string }>;
    quickWins: Array<{ title: string; whatToDo: string }>;
  };
};

export async function summarizeReport(opts: { apiKey: string; report: AuditReport; timeoutMs: number }): Promise<AiSummaryResponse> {
  const started = Date.now();

  const genAI = new GoogleGenerativeAI(opts.apiKey);
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  // Build a compact view of violations (keep payload small)
  const compact = {
    targetUrl: opts.report.targetUrl,
    generatedAt: opts.report.generatedAt,
    totalViolations: opts.report.violations.length,
    counts: opts.report.violations.reduce(
      (acc, v) => {
        const impact = (v.impact || "unknown").toLowerCase();
        acc.byImpact[impact] = (acc.byImpact[impact] || 0) + 1;
        acc.byLevel[v.wcagLevel] = (acc.byLevel[v.wcagLevel] || 0) + 1;
        return acc;
      },
      { byImpact: {} as Record<string, number>, byLevel: {} as Record<string, number> },
    ),
    violations: opts.report.violations.slice(0, 30).map((v) => ({
      help: v.help,
      description: v.description,
      wcagLevel: v.wcagLevel,
      wcagCriteria: v.wcagCriteria,
      impact: v.impact,
      selector: v.selector,
    })),
  };

  const prompt = [
    "You are an accessibility expert writing a report for a non-technical audience.",
    "Analyze the audit data below and provide a clear, actionable summary.",
    "",
    "RESPOND ONLY WITH RAW JSON — no markdown fences, no text outside the JSON object:",
    '{',
    '  "plainEnglish": "A 2-4 sentence overview of the accessibility state of this website, written for someone who knows nothing about WCAG",',
    '  "topPriorities": [',
    '    { "title": "Issue name", "whyItMatters": "Impact on real users", "whatToDo": "Specific action to fix it" }',
    '  ],',
    '  "quickWins": [',
    '    { "title": "Easy fix name", "whatToDo": "How to fix it in under 5 minutes" }',
    '  ]',
    '}',
    "",
    "Include 2-4 top priorities (most impactful issues) and 2-3 quick wins (easiest fixes).",
    "",
    "Audit data:",
    JSON.stringify(compact, null, 2),
  ].join("\n");

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts.timeoutMs);

  try {
    const res = await model.generateContent(
      { contents: [{ role: "user", parts: [{ text: prompt }] }] },
      { signal: ac.signal as any },
    );
    const text = res.response.text().trim();

    // Parse JSON from response — strip markdown fences if model adds them
    let jsonStr = text;
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) {
      jsonStr = fenceMatch[1].trim();
    } else {
      const jsonStart = text.indexOf("{");
      const jsonEnd = text.lastIndexOf("}");
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        jsonStr = text.slice(jsonStart, jsonEnd + 1);
      }
    }

    const parsed = JSON.parse(jsonStr);

    return {
      generatedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      summary: {
        plainEnglish: String(parsed.plainEnglish || ""),
        topPriorities: Array.isArray(parsed.topPriorities) ? parsed.topPriorities : [],
        quickWins: Array.isArray(parsed.quickWins) ? parsed.quickWins : [],
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
