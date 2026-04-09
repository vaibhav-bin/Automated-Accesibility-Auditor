import { GoogleGenerativeAI } from "@google/generative-ai";
import type { FixRequest, FixResponse } from "./types";

export function createGeminiClient(apiKey: string) {
  return new GoogleGenerativeAI(apiKey);
}

export async function generateFix(opts: {
  apiKey: string;
  request: FixRequest;
  timeoutMs: number;
}): Promise<FixResponse> {
  const started = Date.now();
  const { apiKey, request, timeoutMs } = opts;

  const genAI = createGeminiClient(apiKey);
  // Use a fast model; keep prompts small to hit <2s.
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const criteria = request.wcagCriteria?.length ? request.wcagCriteria.join(", ") : "AAA-referenced";

  const prompt = [
    "You are a senior web accessibility engineer.",
    "Given the WCAG violation below, provide a precise, production-ready fix.",
    "",
    "RESPOND ONLY WITH RAW JSON — no markdown fences, no explanation outside JSON:",
    '{ "title": "short fix title", "rationale": "why this fix works and which WCAG criterion it addresses", "patch": "the complete corrected HTML/CSS code snippet", "confidence": "low"|"medium"|"high", "confidenceScore": 85 }',
    "Note: confidenceScore should be a number from 0 to 100 denoting how confident you are in the fix.",
    "",
    `Page URL: ${request.pageUrl}`,
    `Violation: ${request.description}`,
    `Selector: ${request.selector}`,
    request.snippet ? `Current HTML:\n${request.snippet}` : "",
    `WCAG criteria: ${criteria}`,
    "",
    "The patch MUST be the complete corrected code, not a description of what to change.",
  ]
    .filter(Boolean)
    .join("\n");

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await model.generateContent({ contents: [{ role: "user", parts: [{ text: prompt }] }] }, { signal: ac.signal as any });
    const text = res.response.text().trim();

    // Best-effort JSON parse: strip leading/trailing junk if model slips.
    const jsonStart = text.indexOf("{");
    const jsonEnd = text.lastIndexOf("}");
    const jsonStr = jsonStart >= 0 && jsonEnd > jsonStart ? text.slice(jsonStart, jsonEnd + 1) : text;
    const parsed = JSON.parse(jsonStr) as FixResponse["suggestion"];

    return {
      violationId: request.violationId,
      generatedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      suggestion: parsed,
    };
  } finally {
    clearTimeout(timer);
  }
}

