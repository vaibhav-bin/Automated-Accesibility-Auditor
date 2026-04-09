export type WcagLevel = "A" | "AA" | "AAA";

export type AuditViolation = {
  id: string;
  impact?: string | null;
  description: string;
  help: string;
  helpUrl?: string;
  tags: string[];
  wcagLevel: WcagLevel;
  wcagCriteria?: string[];
  pageUrl: string;
  selector: string;
  snippet?: string;
  boundingBox?: { x: number; y: number; width: number; height: number } | null;
};

export type AuditReport = {
  reportVersion: string;
  generatedAt: string;
  targetUrl: string;
  viewport: { width: number; height: number };
  screenshotPngBase64?: string;
  violations: AuditViolation[];
};

export type FixRequest = {
  violationId: string;
  pageUrl: string;
  selector: string;
  snippet?: string;
  description: string;
  wcagCriteria?: string[];
};

export type FixResponse = {
  violationId: string;
  generatedAt: string;
  latencyMs: number;
  suggestion: {
    title: string;
    rationale: string;
    patch: string;
    confidence: "low" | "medium" | "high";
    confidenceScore: number;
  };
};

