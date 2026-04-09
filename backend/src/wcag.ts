import type { WcagLevel } from "./types";

function levelFromTags(tags: string[]): WcagLevel {
  // axe tags often include: wcag2a, wcag2aa, wcag21aa, wcag2aaa, wcag21aaa
  const t = new Set(tags.map((x) => x.toLowerCase()));
  if ([...t].some((x) => x.includes("wcag2aaa") || x.includes("wcag21aaa"))) return "AAA";
  if ([...t].some((x) => x.includes("wcag2aa") || x.includes("wcag21aa"))) return "AA";
  return "A";
}

function criteriaFromTags(tags: string[]): string[] | undefined {
  const out: string[] = [];
  for (const tag of tags) {
    const m = tag.match(/^wcag(\d)(\d)(\d)$/i);
    if (m) out.push(`${m[1]}.${m[2]}.${m[3]}`);
  }
  return out.length ? out : undefined;
}

export function classifyWcag(tags: string[]): { wcagLevel: WcagLevel; wcagCriteria?: string[] } {
  return { wcagLevel: levelFromTags(tags), wcagCriteria: criteriaFromTags(tags) };
}

