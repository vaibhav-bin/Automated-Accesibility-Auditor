import { create } from 'zustand';

// ─── Types ───
export type WcagLevel = 'A' | 'AA' | 'AAA';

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
  cached?: boolean;
};

export type FixResponse = {
  violationId: string;
  generatedAt: string;
  latencyMs: number;
  suggestion: { title: string; rationale: string; patch: string; confidence: string; confidenceScore: number };
  quotaLimited?: boolean;
  quotaMessage?: string;
  cached?: boolean;
};

export type AiSummaryResponse = {
  generatedAt: string;
  latencyMs: number;
  summary: {
    plainEnglish: string;
    topPriorities: { title: string; whyItMatters: string; whatToDo: string }[];
    quickWins: { title: string; whatToDo: string }[];
  };
};

export type ScanHistoryEntry = {
  url: string;
  score: number;
  violationCount: number;
  scannedAt: string;
};

// ─── Store Interface ───
export type AppTab = 'dashboard' | 'reports' | 'contrast' | 'inspector' | 'export' | 'schedule' | 'remediation' | 'settings';
export type FilterSort = 'urgency' | 'wcag' | 'rule';
export type FilterType = 'all' | 'A' | 'AA' | 'forms' | 'images' | 'nav';

interface AppState {
  // Navigation
  activeTab: AppTab;
  setTab: (tab: AppTab) => void;

  // Global Context
  url: string;
  setUrl: (url: string) => void;
  loading: boolean;
  setLoading: (loading: boolean) => void;
  error: string | null;
  setError: (error: string | null) => void;

  // Audit State
  report: AuditReport | null;
  setReport: (report: AuditReport | null) => void;
  history: ScanHistoryEntry[];
  setHistory: (history: ScanHistoryEntry[]) => void;
  score: number | null;
  passedChecks: number | null;
  
  // Results UI State
  expandedViolationId: string | null;
  setExpandedViolationId: (id: string | null) => void;
  sort: FilterSort;
  setSort: (sort: FilterSort) => void;
  filter: FilterType;
  setFilter: (filter: FilterType) => void;
  
  // AI Fix State
  fixes: Record<string, FixResponse>; // Store fixes by violation ID
  setFix: (violationId: string, fix: FixResponse) => void;
  loadingFixes: Record<string, boolean>;
  setLoadingFix: (violationId: string, isLoading: boolean) => void;

  // Bundler State
  totalTimeSaved: number;
  appliedBundles: Record<string, boolean>;
  applyBundleFix: (ruleId: string, instanceCount: number, impact: string) => void;
}

export const useStore = create<AppState>((set) => ({
  activeTab: 'dashboard',
  setTab: (tab) => set({ activeTab: tab }),

  url: 'https://example.com',
  setUrl: (url) => set({ url }),
  loading: false,
  setLoading: (loading) => set({ loading }),
  error: null,
  setError: (error) => set({ error }),

  report: null,
  setReport: (report) => {
    let newScore: number | null = null;
    let newPassedChecks: number | null = null;
    if (report && report.violations) {
      const w: Record<string, number> = { critical: 10, serious: 5, moderate: 2, minor: 1 };
      const penalties = report.violations.reduce((s, v) => s + (w[(v.impact || '').toLowerCase()] || 1), 0);
      newScore = report.violations.length === 0 ? 100 : Math.max(0, Math.round(100 - Math.min(penalties, 100)));
      // Deterministic: axe-core checks ~82 base rules, subtract unique violation rule IDs
      const uniqueRuleIds = new Set(report.violations.map(v => v.id)).size;
      newPassedChecks = Math.max(0, 82 - uniqueRuleIds);
    }
    set({ 
      report, 
      score: newScore, 
      passedChecks: newPassedChecks, 
      fixes: {}, 
      expandedViolationId: null,
      totalTimeSaved: 0,
      appliedBundles: {}
    });
  },
  history: [],
  setHistory: (history) => set({ history }),
  score: null,
  passedChecks: null,

  expandedViolationId: null,
  setExpandedViolationId: (id) => set((state) => ({ expandedViolationId: state.expandedViolationId === id ? null : id })),
  sort: 'urgency',
  setSort: (sort) => set({ sort }),
  filter: 'all',
  setFilter: (filter) => set({ filter }),

  fixes: {},
  setFix: (violationId, fix) => set((state) => ({ fixes: { ...state.fixes, [violationId]: fix } })),
  loadingFixes: {},
  setLoadingFix: (violationId, isLoading) => set((state) => ({ loadingFixes: { ...state.loadingFixes, [violationId]: isLoading } })),

  totalTimeSaved: 0,
  appliedBundles: {},
  applyBundleFix: (ruleId, instanceCount, impact) => set((state) => {
    if (state.appliedBundles[ruleId]) return state; // Prevent duplicate
    const mins = (impact === 'critical' || impact === 'serious') ? 20 : 2;
    const saved = mins * (instanceCount - 1);
    
    // Also include cases where we save time, but ensuring it doesn't break if count is 1.
    // If instanceCount is 1, saved is 0 which is correct
    return {
      totalTimeSaved: state.totalTimeSaved + saved,
      appliedBundles: { ...state.appliedBundles, [ruleId]: true }
    };
  }),
}));
