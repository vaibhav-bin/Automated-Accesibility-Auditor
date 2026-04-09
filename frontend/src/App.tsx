import './styles/tokens.css';
import './styles/glass.css';
import './styles/animations.css';
import './App.css';

import { useMemo, useState, useCallback, useRef, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import AuroraBackground from './components/3d/AuroraBackground';
import NeuralNetScene from './components/3d/NeuralNetScene';
import ScoreGlobe from './components/3d/ScoreGlobe';

/* ─── Types (mirrored from backend) ─── */
type WcagLevel = 'A' | 'AA' | 'AAA';
type AuditViolation = {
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
type AuditReport = {
  reportVersion: string;
  generatedAt: string;
  targetUrl: string;
  viewport: { width: number; height: number };
  screenshotPngBase64?: string;
  violations: AuditViolation[];
  cached?: boolean;
};
type FixResponse = {
  violationId: string;
  generatedAt: string;
  latencyMs: number;
  suggestion: { title: string; rationale: string; patch: string; confidence: string };
  quotaLimited?: boolean;
  quotaMessage?: string;
  cached?: boolean;
};
type AiSummaryResponse = {
  generatedAt: string;
  latencyMs: number;
  summary: {
    plainEnglish: string;
    topPriorities: { title: string; whyItMatters: string; whatToDo: string }[];
    quickWins: { title: string; whatToDo: string }[];
  };
};

const API = 'http://localhost:8787';

/* ─── Helpers ─── */
function b64Src(b64?: string) { return b64 ? `data:image/png;base64,${b64}` : undefined; }

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const t = await r.text(); throw new Error(t || `${r.status}`); }
  return r.json() as T;
}

function calcScore(violations: AuditViolation[]): number {
  if (!violations.length) return 100;
  const w: Record<string, number> = { critical: 10, serious: 5, moderate: 2, minor: 1 };
  const p = violations.reduce((s, v) => s + (w[(v.impact || '').toLowerCase()] || 1), 0);
  return Math.max(0, Math.round(100 - Math.min(p, 100)));
}

/* ─── Animated Counter ─── */
function useCounter(target: number, ms = 1000) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const s = performance.now();
    let raf: number;
    const tick = (now: number) => {
      const p = Math.min((now - s) / ms, 1);
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/* ─── 3D Tilt ─── */
function useTilt() {
  const ref = useRef<HTMLDivElement>(null);
  const move = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.transform = `perspective(700px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg) scale(1.02)`;
  }, []);
  const leave = useCallback(() => { if (ref.current) ref.current.style.transform = 'none'; }, []);
  return { ref, move, leave };
}

/* ─── KPI Card ─── */
function KpiCard({ value, label, color }: { value: number; label: string; color: string }) {
  const t = useTilt();
  const v = useCounter(value);
  return (
    <div ref={t.ref} className="kpi-card glass" onMouseMove={t.move} onMouseLeave={t.leave} style={{ transition: 'transform .15s ease-out' }}>
      <div className="kpi-value" style={{ color }}>{v}</div>
      <div className="kpi-label">{label}</div>
    </div>
  );
}

/* ─── Impact Bar (FIXED: no fill when 0) ─── */
function ImpactBar({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  const pct = total ? (value / total) * 100 : 0;
  return (
    <div className="bar-row">
      <div className="bar-label">{label}</div>
      <div className="bar-track">
        {pct > 0 && (
          <motion.div className="bar-fill" style={{ background: color }}
            initial={{ width: 0 }} animate={{ width: `${pct}%` }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} />
        )}
      </div>
      <div className="bar-value">{value}</div>
    </div>
  );
}

function LoadingDots() {
  return <span className="loading-dots"><span /><span /><span /></span>;
}

/* ═══════════════════════════════ APP ═══════════════════════════════ */
export default function App() {
  const [url, setUrl] = useState('https://example.com');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fix, setFix] = useState<FixResponse | null>(null);
  const [fixLoading, setFixLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<'urgency' | 'wcag' | 'rule'>('urgency');
  const [tab, setTab] = useState<'dashboard' | 'violations' | 'ai' | 'export'>('dashboard');
  const [ai, setAi] = useState<AiSummaryResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [forceRescan, setForceRescan] = useState(false);
  const [scanPhase, setScanPhase] = useState('');

  // Screenshot natural dimensions for proportional overlay (FIX B1)
  const [natSize, setNatSize] = useState({ w: 1280, h: 720 });

  const selected = useMemo(() => report?.violations.find((v) => v.id === selectedId) ?? null, [report, selectedId]);
  const score = useMemo(() => report ? calcScore(report.violations) : null, [report]);

  const sortedViolations = useMemo(() => {
    if (!report) return [];
    const list = [...report.violations];
    const urgency = (v: AuditViolation) => {
      const i = (v.impact || '').toLowerCase();
      return (i === 'critical' ? 400 : i === 'serious' ? 300 : i === 'moderate' ? 200 : 100)
        + (v.wcagLevel === 'A' ? 30 : v.wcagLevel === 'AA' ? 20 : 10);
    };
    if (sort === 'urgency') list.sort((a, b) => urgency(b) - urgency(a));
    else if (sort === 'wcag') list.sort((a, b) => a.wcagLevel.localeCompare(b.wcagLevel));
    else list.sort((a, b) => a.help.localeCompare(b.help));
    return list;
  }, [report, sort]);

  const stats = useMemo(() => {
    const s = { total: 0, byImpact: { critical: 0, serious: 0, moderate: 0, minor: 0 } as Record<string, number>, byLevel: { A: 0, AA: 0, AAA: 0 } as Record<string, number> };
    if (!report) return s;
    s.total = report.violations.length;
    for (const v of report.violations) {
      const im = (v.impact || 'minor').toLowerCase();
      s.byImpact[im] = (s.byImpact[im] || 0) + 1;
      s.byLevel[v.wcagLevel] = (s.byLevel[v.wcagLevel] || 0) + 1;
    }
    return s;
  }, [report]);

  const shotUrl = b64Src(report?.screenshotPngBase64);

  async function run() {
    setError(null); setFix(null); setAi(null); setSelectedId(null); setLoading(true);
    setScanPhase('Launching browser...');
    try {
      setTimeout(() => setScanPhase('Navigating to page...'), 2000);
      setTimeout(() => setScanPhase('Running axe-core analysis...'), 5000);
      setTimeout(() => setScanPhase('Capturing screenshot...'), 9000);
      const r = await post<AuditReport>('/api/audit', { url, includeScreenshot: true, forceRescan });
      setReport(r);
      if (r.violations[0]) setSelectedId(r.violations[0].id);
      setTab('dashboard');
    } catch (e: any) { setError(String(e?.message || e)); }
    finally { setLoading(false); setScanPhase(''); }
  }

  async function getFix(v: AuditViolation) {
    setError(null); setFix(null); setFixLoading(true);
    try {
      const out = await post<FixResponse>('/api/fix', {
        violationId: v.id, pageUrl: v.pageUrl, selector: v.selector,
        snippet: v.snippet, description: v.description, help: v.help, wcagCriteria: v.wcagCriteria,
      });
      setFix(out);
    } catch (e: any) { setError(String(e?.message || e)); }
    finally { setFixLoading(false); }
  }

  async function exportPdf() {
    if (!report) return;
    try {
      const res = await fetch(`${API}/api/report/pdf`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ report }),
      });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `accessibility-audit-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    } catch (e: any) { setError(String(e?.message || e)); }
  }

  async function runAiSummary() {
    if (!report) return;
    setError(null); setAi(null); setAiLoading(true);
    try {
      const out = await post<AiSummaryResponse>('/api/ai/summary', { report });
      setAi(out);
    } catch (e: any) { setError(String(e?.message || e)); }
    finally { setAiLoading(false); }
  }

  const tabs = [
    { id: 'dashboard' as const, label: 'Dashboard', icon: '◉' },
    { id: 'violations' as const, label: 'Violations', icon: '⚠' },
    { id: 'ai' as const, label: 'AI Summary', icon: '✦' },
    { id: 'export' as const, label: 'Export', icon: '↓' },
  ];

  return (
    <div className="app-shell">
      <AuroraBackground />

      {/* ─── Sidebar ─── */}
      <aside className="sidebar glass-solid" aria-label="Navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <circle cx="14" cy="14" r="12" stroke="url(#g1)" strokeWidth="2.5" />
              <circle cx="14" cy="14" r="6" fill="url(#g1)" opacity="0.7" />
              <path d="M14 2C14 2 20 8 20 14C20 20 14 26 14 26C14 26 8 20 8 14C8 8 14 2 14 2Z" fill="url(#g1)" opacity="0.25" />
              <defs><linearGradient id="g1" x1="0" y1="0" x2="28" y2="28"><stop stopColor="#a855f7" /><stop offset="1" stopColor="#06b6d4" /></linearGradient></defs>
            </svg>
          </div>
          <div>
            <div className="brand-title">AccessAudit</div>
            <div className="brand-sub">WCAG 2.1 · AI-Powered</div>
          </div>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-label">Target URL</div>
          <input className="glass-input" value={url} onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…" onKeyDown={(e) => { if (e.key === 'Enter') run(); }} />
          <button className="glass-btn glass-btn-glow" onClick={run} disabled={loading}
            style={{ width: '100%', justifyContent: 'center' }}>
            {loading ? <><LoadingDots /> {scanPhase || 'Scanning…'}</> : '▶ Run Audit'}
          </button>
          <label className="force-rescan-label">
            <input type="checkbox" checked={forceRescan} onChange={(e) => setForceRescan(e.target.checked)} />
            <span>Force rescan (skip cache)</span>
          </label>
        </div>

        <nav className="nav">
          {tabs.map((t) => (
            <button key={t.id} className={`nav-item ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)} disabled={t.id !== 'dashboard' && !report}>
              <span className="nav-icon" aria-hidden="true">{t.icon}</span>
              {t.label}
              {t.id === 'violations' && report ? <span className="nav-badge">{report.violations.length}</span> : null}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          {report ? (
            <div className="footer-stats">
              {score !== null && <ScoreGlobe score={score} size={60} />}
              <div>
                <span className="footer-score" style={{
                  color: (score ?? 0) >= 80 ? 'var(--aurora-emerald)' : (score ?? 0) >= 50 ? 'var(--aurora-amber)' : 'var(--aurora-rose)'
                }}>{score}</span>
                <span className="footer-meta">
                  {stats.total} findings
                  {report.cached && <span className="cached-badge">⚡ Cached</span>}
                </span>
              </div>
            </div>
          ) : <span className="text-muted">Run an audit to begin</span>}
        </div>
      </aside>

      {/* ─── Main ─── */}
      <main className="content">
        <AnimatePresence mode="wait">
          <motion.div key={tab}
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="content-inner">

            {error && (
              <motion.div className="alert-error" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} role="alert">
                ⚠ {error}
                <button className="alert-dismiss" onClick={() => setError(null)}>✕</button>
              </motion.div>
            )}

            {/* ═══ Dashboard ═══ */}
            {tab === 'dashboard' && (
              <>
                <div className="page-header">
                  <h1 className="page-title">Dashboard</h1>
                  <p className="page-subtitle">
                    {report ? <>Audit of <strong>{report.targetUrl}</strong></> : 'Overview of accessibility health'}
                    {report?.cached && <span className="cached-badge" style={{ marginLeft: 8 }}>⚡ From cache</span>}
                  </p>
                </div>

                <div className="glass-panel neural-panel">
                  <NeuralNetScene isScanning={loading} scanScore={score} height={320} />
                  {score !== null && (
                    <div className="scene-score-overlay">
                      <div className="score-number">{score}</div>
                      <div className="score-label">Compliance Score</div>
                    </div>
                  )}
                  {loading && scanPhase && (
                    <div className="scan-phase-overlay">
                      <div className="scan-phase-text">{scanPhase}</div>
                      <div className="scan-progress-bar"><div className="scan-progress-fill" /></div>
                    </div>
                  )}
                </div>

                <div className="kpi-grid stagger-children">
                  <KpiCard value={stats.total} label="Total Findings" color="var(--text-primary)" />
                  <KpiCard value={stats.byImpact.critical + stats.byImpact.serious} label="High Impact" color="var(--aurora-rose)" />
                  <KpiCard value={stats.byLevel.AA + stats.byLevel.AAA} label="AA/AAA Issues" color="var(--aurora-violet)" />
                  <KpiCard value={score ?? 0} label="Score" color={
                    (score ?? 0) >= 80 ? 'var(--aurora-emerald)' : (score ?? 0) >= 50 ? 'var(--aurora-amber)' : 'var(--aurora-rose)'
                  } />
                </div>

                <div className="chart-grid">
                  <div className="glass-panel">
                    <div className="glass-panel-header"><h2>Impact Breakdown</h2></div>
                    <div className="glass-panel-body">
                      <ImpactBar label="Critical" value={stats.byImpact.critical} total={stats.total} color="var(--impact-critical)" />
                      <ImpactBar label="Serious" value={stats.byImpact.serious} total={stats.total} color="var(--impact-serious)" />
                      <ImpactBar label="Moderate" value={stats.byImpact.moderate} total={stats.total} color="var(--impact-moderate)" />
                      <ImpactBar label="Minor" value={stats.byImpact.minor} total={stats.total} color="var(--impact-minor)" />
                    </div>
                  </div>
                  <div className="glass-panel">
                    <div className="glass-panel-header"><h2>WCAG Level</h2></div>
                    <div className="glass-panel-body">
                      <ImpactBar label="Level A" value={stats.byLevel.A} total={stats.total} color="var(--level-a)" />
                      <ImpactBar label="Level AA" value={stats.byLevel.AA} total={stats.total} color="var(--level-aa)" />
                      <ImpactBar label="Level AAA" value={stats.byLevel.AAA} total={stats.total} color="var(--level-aaa)" />
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* ═══ Violations ═══ */}
            {tab === 'violations' && (
              <>
                <div className="page-header">
                  <h1 className="page-title">Violations & Visual Locator</h1>
                  <p className="page-subtitle">Inspect issues and generate AI-powered fixes</p>
                </div>

                <div className="violations-layout">
                  {/* Screenshot — FIXED: proportional overlay */}
                  <div className="glass-panel">
                    <div className="glass-panel-header">
                      <h2>Visual Locator</h2>
                      <span className="text-muted">{report ? `${report.violations.length} findings` : ''}</span>
                    </div>
                    <div className="glass-panel-body">
                      <div className="screenshot-wrap">
                        {shotUrl ? (
                          <div className="screenshot-container">
                            <img className="screenshot" src={shotUrl} alt="Page screenshot"
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                setNatSize({ w: img.naturalWidth, h: img.naturalHeight });
                              }} />
                            {selected?.boundingBox && <div className="screenshot-dim" />}
                            {report?.violations.map((v) => v.boundingBox ? (
                              <div key={v.id}
                                className={`violation-marker ${v.id === selectedId ? 'selected' : ''}`}
                                style={{
                                  left: `${(v.boundingBox.x / natSize.w) * 100}%`,
                                  top: `${(v.boundingBox.y / natSize.h) * 100}%`,
                                  width: `${(v.boundingBox.width / natSize.w) * 100}%`,
                                  height: `${(v.boundingBox.height / natSize.h) * 100}%`,
                                  borderColor: v.id === selectedId ? 'var(--aurora-rose)' :
                                    v.impact === 'critical' ? 'var(--impact-critical)' :
                                    v.impact === 'serious' ? 'var(--impact-serious)' :
                                    v.impact === 'moderate' ? 'var(--impact-moderate)' : 'var(--impact-minor)',
                                }}
                                onClick={() => { setSelectedId(v.id); setFix(null); }}
                              />
                            ) : null)}
                          </div>
                        ) : <div className="text-muted" style={{ padding: 24 }}>Run an audit to see screenshot.</div>}
                      </div>
                      {selected && (
                        <div className="locator-info">
                          <strong>Selected:</strong> <code className="glass-code-inline">{selected.selector}</code>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Violations List */}
                  <div className="glass-panel">
                    <div className="glass-panel-header">
                      <h2>Findings</h2>
                      <label className="text-muted">
                        Sort{' '}
                        <select className="glass-select" value={sort} onChange={(e) => setSort(e.target.value as any)}>
                          <option value="urgency">Urgency</option>
                          <option value="wcag">WCAG Level</option>
                          <option value="rule">Rule</option>
                        </select>
                      </label>
                    </div>
                    <div className="glass-panel-body">
                      {!report ? <div className="text-muted">No report yet.</div>
                      : report.violations.length === 0 ? <div className="empty-state">✓ No violations found — great job!</div>
                      : (
                        <div className="violations-list stagger-children">
                          {sortedViolations.map((v) => (
                            <div key={v.id} className={`glass-card ${v.id === selectedId ? 'active' : ''}`}
                              onClick={() => { setSelectedId(v.id); setFix(null); }}
                              role="button" tabIndex={0}
                              onKeyDown={(e) => { if (e.key === 'Enter') { setSelectedId(v.id); setFix(null); } }}>
                              <div className="card-title">{v.help}</div>
                              <div className="text-muted" style={{ marginTop: 4, fontSize: 12 }}>{v.description}</div>
                              <div className="pill-row">
                                <span className={`glass-pill pill-level-${v.wcagLevel.toLowerCase()}`}>WCAG {v.wcagLevel}</span>
                                <span className={`glass-pill pill-${(v.impact || 'minor').toLowerCase()}`}>{v.impact || 'unknown'}</span>
                              </div>
                              <div className="card-actions">
                                <button className="glass-btn" onClick={(e) => { e.stopPropagation(); getFix(v); }} disabled={fixLoading}>
                                  {fixLoading && selectedId === v.id ? <><LoadingDots /> Generating…</> : '✦ Fix with AI'}
                                </button>
                                {v.helpUrl && <a className="text-link" href={v.helpUrl} target="_blank" rel="noreferrer">Docs →</a>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {fix && (
                        <motion.div className="fix-panel glass" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                          <div className="fix-header">
                            <h3>✦ AI Fix Suggestion</h3>
                            <span className="text-muted">
                              {fix.latencyMs}ms · {fix.suggestion.confidence}
                              {fix.quotaLimited && <span className="cached-badge" style={{ marginLeft: 6 }}>Template fallback</span>}
                              {fix.cached && <span className="cached-badge" style={{ marginLeft: 6 }}>⚡ Cached</span>}
                            </span>
                          </div>
                          <div className="fix-title">{fix.suggestion.title}</div>
                          <div className="fix-rationale">{fix.suggestion.rationale}</div>
                          <pre className="glass-code">{fix.suggestion.patch}</pre>
                        </motion.div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* ═══ AI Summary ═══ */}
            {tab === 'ai' && (
              <>
                <div className="page-header">
                  <h1 className="page-title">AI Summary</h1>
                  <p className="page-subtitle">Plain English accessibility report powered by Gemini</p>
                </div>
                <div className="glass-panel">
                  <div className="glass-panel-body">
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 16 }}>
                      <button className="glass-btn glass-btn-glow" onClick={runAiSummary} disabled={!report || aiLoading}>
                        {aiLoading ? <><LoadingDots /> Analyzing…</> : '✦ Generate AI Summary'}
                      </button>
                    </div>
                    {ai && (
                      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="ai-results stagger-children">
                        <div className="glass ai-section" style={{ borderRadius: 'var(--radius-md)', padding: 'var(--space-lg)' }}>
                          <h3 className="ai-section-title">📋 Overview</h3>
                          <p className="ai-text">{ai.summary.plainEnglish}</p>
                        </div>
                        {ai.summary.topPriorities.length > 0 && (
                          <div className="glass ai-section" style={{ borderRadius: 'var(--radius-md)', padding: 'var(--space-lg)' }}>
                            <h3 className="ai-section-title">🎯 Top Priorities</h3>
                            {ai.summary.topPriorities.map((p, i) => (
                              <div key={i} className="ai-priority-card">
                                <div className="card-title">{p.title}</div>
                                <div className="text-muted"><strong>Why:</strong> {p.whyItMatters}</div>
                                <div className="text-muted"><strong>Fix:</strong> {p.whatToDo}</div>
                              </div>
                            ))}
                          </div>
                        )}
                        {ai.summary.quickWins.length > 0 && (
                          <div className="glass ai-section" style={{ borderRadius: 'var(--radius-md)', padding: 'var(--space-lg)' }}>
                            <h3 className="ai-section-title">⚡ Quick Wins</h3>
                            {ai.summary.quickWins.map((q, i) => (
                              <div key={i} className="ai-priority-card">
                                <div className="card-title">{q.title}</div>
                                <div className="text-muted"><strong>Action:</strong> {q.whatToDo}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* ═══ Export ═══ */}
            {tab === 'export' && (
              <>
                <div className="page-header">
                  <h1 className="page-title">Export</h1>
                  <p className="page-subtitle">Generate shareable reports</p>
                </div>
                <div className="glass-panel">
                  <div className="glass-panel-body" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <button className="glass-btn glass-btn-glow glass-btn-lg" onClick={exportPdf} disabled={!report}>↓ Export PDF Report</button>
                    <span className="text-muted">Downloads a branded PDF with all findings, severity breakdown, and screenshot</span>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
