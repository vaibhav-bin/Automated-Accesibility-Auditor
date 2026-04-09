import type { FixRequest, FixResponse } from "./types";

function nowIso() {
  return new Date().toISOString();
}

export function fallbackFix(request: FixRequest): FixResponse {
  const started = Date.now();
  const d = request.description.toLowerCase();

  // Very fast, template-based suggestions. Not perfect, but keeps demo functional if Gemini is rate-limited.
  const mk = (suggestion: FixResponse["suggestion"]): FixResponse => ({
    violationId: request.violationId,
    generatedAt: nowIso(),
    latencyMs: Date.now() - started,
    suggestion,
  });

  if (d.includes("image") && d.includes("alt")) {
    return mk({
      title: "Add meaningful alt text to images",
      rationale: "Screen readers rely on alt text to describe images. Decorative images should have empty alt.",
      patch: `<img src="..." alt="Describe what the image conveys" />\n\n<!-- If decorative -->\n<img src="..." alt="" role="presentation" />`,
      confidence: "high",
      confidenceScore: 95,
    });
  }

  if (d.includes("form") && (d.includes("label") || d.includes("accessible name"))) {
    return mk({
      title: "Ensure form fields have labels (accessible names)",
      rationale: "Inputs need a programmatic label so assistive tech can announce purpose and state.",
      patch: `<label for="field">Field label</label>\n<input id="field" name="field" />\n\n<!-- OR -->\n<input aria-label="Field label" />`,
      confidence: "high",
      confidenceScore: 90,
    });
  }

  if (d.includes("color contrast") || d.includes("contrast")) {
    return mk({
      title: "Increase text/background contrast",
      rationale: "Low contrast makes content hard to read, especially for low-vision users.",
      patch: `/* Example: darken text or lighten background */\n.text { color: #111827; }\n.bg { background: #ffffff; }\n\n/* Verify contrast ratios with a contrast checker */`,
      confidence: "medium",
      confidenceScore: 70,
    });
  }

  if (d.includes("aria") && d.includes("prohibited")) {
    return mk({
      title: "Remove invalid ARIA attributes for the element role",
      rationale: "Some ARIA attributes are not allowed on certain roles and can confuse assistive technologies.",
      patch: `<!-- Remove prohibited aria-* attributes from the element -->\n<div /* remove invalid aria-* here */>\n  ...\n</div>`,
      confidence: "medium",
      confidenceScore: 65,
    });
  }

  return mk({
    title: "Review and remediate this accessibility issue",
    rationale:
      "Gemini is currently unavailable (rate limited/quota). Use the rule description and affected element to apply the recommended fix.",
    patch: `Affected selector:\n${request.selector}\n\nSuggested approach:\n- Read the rule docs\n- Apply the minimal change that gives the element an accessible name/role/state\n- Re-run the audit to confirm`,
    confidence: "low",
    confidenceScore: 30,
  });
}

