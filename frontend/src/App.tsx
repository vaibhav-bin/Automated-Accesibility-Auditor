import './styles/tokens.css';
import './styles/glass.css';
import './styles/animations.css';
import './styles/hero.css';
import './App.css';

import { useMemo, useEffect, useState } from 'react';
import { AnimatePresence, motion, useScroll, useTransform } from 'framer-motion';
import { useStore } from './store';
import type { AuditViolation, AuditReport, FixResponse, ScanHistoryEntry } from './store';

const API = 'https://automated-accesibility-auditor-1.onrender.com';

/* ─── API Helpers ─── */
async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const t = await r.text(); throw new Error(t || `${r.status}`); }
  return r.json() as T;
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`);
  if (!r.ok) { const t = await r.text(); throw new Error(t || `${r.status}`); }
  return r.json() as T;
}

function getConfidenceColor(score?: number) {
  if (score === undefined) return 'var(--ink3)';
  if (score >= 80) return '#00D4AA';
  if (score >= 50) return '#FFB300';
  return 'var(--danger)';
}

/* ─── Components ─── */

function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  return (
    <div className="score-ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 56 56">
        <circle className="score-ring-bg" cx="28" cy="28" r={radius} />
        <circle
          className="score-ring-fill"
          cx="28" cy="28" r={radius}
          style={{ strokeDasharray: circumference, '--ring-circumference': circumference, '--ring-offset': offset } as any}
        />
      </svg>
      <div className="score-ring-text">{score}</div>
    </div>
  );
}

function KpiStrip() {
  const { report, score, passedChecks } = useStore();

  const stats = useMemo(() => {
    let critical = 0, moderate = 0;
    if (report) {
      report.violations.forEach(v => {
        if (v.impact === 'critical' || v.impact === 'serious') critical++;
        else moderate++;
      });
    }
    return { critical, moderate, total: report?.violations.length || 0 };
  }, [report]);

  return (
    <div className="metrics-row stagger">
      <div className="metric-card" style={{ '--card-accent': 'var(--accent)' } as any}>
        <div className="metric-label">WCAG COMPLIANCE</div>
        <div className="metric-value" style={{ color: 'var(--accent)' }}>{score ?? '--'}%</div>
        <div className="metric-sub">Overall accessibility health</div>
      </div>
      <div className="metric-card" style={{ '--card-accent': 'var(--danger)' } as any}>
        <div className="metric-label">CRITICAL ISSUES</div>
        <div className="metric-value" style={{ color: 'var(--danger)' }}>{stats.critical}</div>
        <div className="metric-sub">Blockers requiring immediate fix</div>
      </div>
      <div className="metric-card" style={{ '--card-accent': 'var(--warn)' } as any}>
        <div className="metric-label">MODERATE ISSUES</div>
        <div className="metric-value" style={{ color: 'var(--warn)' }}>{stats.moderate}</div>
        <div className="metric-sub">Warnings to be addressed</div>
      </div>
      <div className="metric-card" style={{ '--card-accent': 'var(--info)' } as any}>
        <div className="metric-label">PASSED CHECKS</div>
        <div className="metric-value" style={{ color: 'var(--info)' }}>{passedChecks ?? '--'}</div>
        <div className="metric-sub">Automated valid validations</div>
      </div>
    </div>
  );
}

function ViolationInlineFix({ violation }: { violation: AuditViolation }) {
  const { fixes, loadingFixes, setFix, setLoadingFix, setError } = useStore();
  const fix = fixes[violation.id];
  const isLoading = loadingFixes[violation.id];

  const generateFix = async () => {
    setError(null);
    setLoadingFix(violation.id, true);
    try {
      const out = await post<FixResponse>('/api/fix', {
        violationId: violation.id, pageUrl: violation.pageUrl, selector: violation.selector,
        snippet: violation.snippet, description: violation.description, help: violation.help, wcagCriteria: violation.wcagCriteria,
      });
      setFix(violation.id, out);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setLoadingFix(violation.id, false);
    }
  };

  return (
    <div className="violation-expanded animate-fade-in">
      <div className="violation-description">{violation.description}</div>
      <pre className="code-block">{violation.snippet}</pre>

      {!fix ? (
        <div className="violation-actions">
          <button className="btn btn-solid btn-sm" onClick={generateFix} disabled={isLoading}>
            {isLoading ? <span className="loading-dots"><span></span><span></span><span></span></span> : '✦ Generate AI Fix'}
          </button>
          {violation.helpUrl && <a href={violation.helpUrl} target="_blank" className="text-link" rel="noreferrer">Documentation →</a>}
        </div>
      ) : (
        <div className="fix-panel animate-fade-in">
          <div className="fix-header">
            <h3>✦ AI FIX SUGGESTION</h3>
            <div className="mono-label" style={{ color: getConfidenceColor(fix.suggestion.confidenceScore) }}>
              CONFIDENCE {fix.suggestion.confidenceScore ?? '--'}%
            </div>
          </div>
          <div className="fix-title">{fix.suggestion.title}</div>
          <div className="fix-rationale">{fix.suggestion.rationale}</div>
          <div style={{ position: 'relative' }}>
            <pre className="code-block" style={{ color: 'var(--accent2)', position: 'relative' }}>{fix.suggestion.patch}</pre>
            <button className="btn btn-ghost btn-sm" style={{ position: 'absolute', top: 8, right: 8, background: 'var(--ink)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }} onClick={() => navigator.clipboard.writeText(fix.suggestion.patch)}>Copy</button>
          </div>
          <div className="violation-actions" style={{ marginTop: 16 }}>
            {violation.helpUrl && <a href={violation.helpUrl} target="_blank" className="text-link" rel="noreferrer">Read Documentation →</a>}
          </div>
        </div>
      )}
    </div>
  );
}

function ViolationList() {
  const { report, expandedViolationId, setExpandedViolationId, sort, filter } = useStore();

  const dedupedViolations = useMemo(() => {
    if (!report) return [];
    // Deduplicate by rule id + selector composite
    const seen = new Map<string, AuditViolation & { count: number }>();
    report.violations.forEach(v => {
      const key = `${v.id}::${v.selector}`;
      if (!seen.has(key)) {
        seen.set(key, { ...v, count: 1 });
      } else {
        seen.get(key)!.count++;
      }
    });
    return Array.from(seen.values());
  }, [report]);

  const sortedViolations = useMemo(() => {
    let list = [...dedupedViolations];

    if (filter === 'A') list = list.filter(v => v.wcagLevel === 'A');
    if (filter === 'AA') list = list.filter(v => v.wcagLevel === 'AA');
    if (filter === 'forms') list = list.filter(v => v.tags.includes('cat.forms'));
    if (filter === 'images') list = list.filter(v => v.tags.includes('cat.images') || v.tags.includes('cat.text-alternatives'));
    if (filter === 'nav') list = list.filter(v => v.tags.includes('cat.keyboard') || v.tags.includes('cat.navigation'));

    const urgency = (v: AuditViolation) => {
      const i = (v.impact || '').toLowerCase();
      return (i === 'critical' ? 400 : i === 'serious' ? 300 : i === 'moderate' ? 200 : 100) + (v.wcagLevel === 'A' ? 30 : v.wcagLevel === 'AA' ? 20 : 10);
    };

    if (sort === 'urgency') list.sort((a, b) => urgency(b) - urgency(a));
    else if (sort === 'wcag') list.sort((a, b) => a.wcagLevel.localeCompare(b.wcagLevel));
    else list.sort((a, b) => a.help.localeCompare(b.help));
    return list;
  }, [dedupedViolations, sort, filter]);

  if (!report) return null;

  return (
    <div className="violations-panel">
      <div className="violations-list">
        {sortedViolations.length > 0 ? (
          sortedViolations.map((v) => (
            <div key={`${v.id}::${v.selector}`} className="violation-wrapper">
              <div className={`violation-item ${expandedViolationId === v.id ? 'active' : ''}`} onClick={() => setExpandedViolationId(v.id)}>
                <div className="violation-row">
                  <div className={`severity-dot severity-${(v.impact || 'minor').toLowerCase()}`} />
                  <div className="violation-meta">
                    <div className="violation-code">{v.tags[0]?.toUpperCase() || 'GENERAL'}</div>
                    <div className="violation-title">{v.help}</div>
                    <div className="violation-chips">
                      <span className="chip chip-wcag">WCAG {v.wcagLevel}</span>
                      <span className="chip chip-impact">{(v.impact || 'minor').toLowerCase()}</span>
                      {v.count > 1 && <span className="chip" style={{ background: '#1e293b', color: '#94a3b8', fontFamily: 'var(--font-mono)' }}>×{v.count} instances</span>}
                    </div>
                  </div>
                  <div className="violation-action">
                    <button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setExpandedViolationId(v.id); }}>View Fix ✦</button>
                  </div>
                </div>
              </div>
              {expandedViolationId === v.id && <ViolationInlineFix violation={v} />}
            </div>
          ))
        ) : (
          <div className="empty-state">No violations match the filter.</div>
        )}
      </div>
    </div>
  );
}

function Topbar() {
  const { url, setUrl, loading, setLoading, setError, setReport, report } = useStore();
  const [forceRescan, setForceRescan] = useState(false);

  const runAudit = async () => {
    setError(null); setLoading(true); setReport(null);
    try {
      const r = await post<AuditReport>('/api/audit', { url, includeScreenshot: true, forceRescan });
      setReport(r);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  };

  const shareReport = async () => {
    if (!report) return alert('Run an audit first to share reports.');
    setLoading(true);
    try {
      const res = await post<{ shareUrl: string }>('/api/share', { url, report });
      const fullLink = `${window.location.origin}${res.shareUrl}`;
      navigator.clipboard.writeText(fullLink);
      alert(`Public share link generated and copied to clipboard:\n${fullLink}`);
    } catch (e: any) {
      alert(`Failed to share: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-left" style={{ flex: 1, maxWidth: 600 }}>
        <div className="url-row" style={{ width: '100%', display: 'flex', gap: '12px', alignItems: 'center' }}>
          <input
            className="url-input"
            style={{ flex: 1, padding: '12px 16px', background: 'var(--paper2)', color: 'var(--ink)', borderColor: 'var(--border)' }}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            onKeyDown={(e) => { if (e.key === 'Enter') runAudit(); }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--ink3)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
            <input 
              type="checkbox" 
              checked={forceRescan} 
              onChange={(e) => setForceRescan(e.target.checked)} 
              style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
            />
            Force Re-Audit
          </label>
        </div>
      </div>
      <div className="topbar-right">
        <button className="btn btn-ghost btn-sm" onClick={shareReport}>↗ Share</button>
        <button className="btn btn-accent" onClick={runAudit} disabled={loading}>
          {loading ? <span className="loading-dots"><span></span><span></span><span></span></span> : '▶ Run Audit'}
        </button>
      </div>
    </header>
  );
}

/* ═══════════════════════════════ APP ═══════════════════════════════ */

// ─── Mathematical Utility Functions ───
function luminance(r: number, g: number, b: number) {
  const a = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
}

function hexToRgb(hex: string) {
  if (!/^#?[0-9A-Fa-f]{6}$/.test(hex)) return [0, 0, 0];
  const bigint = parseInt(hex.replace('#', ''), 16);
  return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
}

function getContrastRatio(hex1: string, hex2: string) {
  const [r1, g1, b1] = hexToRgb(hex1);
  const [r2, g2, b2] = hexToRgb(hex2);
  const l1 = luminance(r1, g1, b1);
  const l2 = luminance(r2, g2, b2);
  return ((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
}

function ContrastChecker() {
  const [bg, setBg] = useState('#f5f3ef');
  const [fg, setFg] = useState('#0a0a0a');

  const ratio = parseFloat(getContrastRatio(bg, fg));
  const normalAA = ratio >= 4.5;
  const largeAA = ratio >= 3.0;

  return (
    <div className="stagger">
      <div className="hero-bar">
        <div className="hero-eyebrow">ADVANCED TOOL</div>
        <h1 className="hero-headline">Live Contrast <em>Laboratory</em></h1>
      </div>
      <div className="content-grid" style={{ marginTop: 24, gridTemplateColumns: '1fr 340px' }}>
        <div className="glass-panel" style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-2xl)' }}>
          <div style={{ display: 'flex', gap: 24, marginBottom: 32 }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink3)' }}>BACKGROUND COLOR</label>
              <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} style={{ width: 40, height: 40, padding: 0, border: 'none', borderRadius: 4 }} />
                <input type="text" className="url-input" value={bg} onChange={(e) => setBg(e.target.value)} style={{ flex: 1, background: 'var(--paper)', color: 'var(--ink)', borderColor: 'var(--border)' }} />
              </div>
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink3)' }}>FOREGROUND COLOR</label>
              <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} style={{ width: 40, height: 40, padding: 0, border: 'none', borderRadius: 4 }} />
                <input type="text" className="url-input" value={fg} onChange={(e) => setFg(e.target.value)} style={{ flex: 1, background: 'var(--paper)', color: 'var(--ink)', borderColor: 'var(--border)' }} />
              </div>
            </div>
          </div>
          <div style={{ background: bg, borderRadius: 'var(--radius-lg)', padding: 'var(--space-3xl)', border: '1px solid var(--border)' }}>
            <h2 style={{ color: fg, fontSize: 32, marginBottom: 16 }}>The quick brown fox jumps over the lazy dog.</h2>
            <p style={{ color: fg, fontSize: 14 }}>Regular text should have a contrast ratio of at least 4.5:1. Large text should have a contrast ratio of at least 3.0:1.</p>
          </div>
        </div>
        <aside className="info-panel">
          <div className="metric-card" style={{ background: '#fff' }}>
            <div className="metric-label">CONTRAST RATIO</div>
            <div className="metric-value" style={{ color: ratio >= 4.5 ? 'var(--safe)' : 'var(--danger)', fontSize: 48, marginBottom: 16 }}>{ratio}:1</div>

            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>Normal Text (AA)</span>
              <span className="chip chip-element" style={{ background: normalAA ? '#dcfce7' : '#fee2e2', color: normalAA ? '#166534' : '#991b1b' }}>{normalAA ? 'PASS' : 'FAIL'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>Large Text (AA)</span>
              <span className="chip chip-element" style={{ background: largeAA ? '#dcfce7' : '#fee2e2', color: largeAA ? '#166534' : '#991b1b' }}>{largeAA ? 'PASS' : 'FAIL'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>UI Components</span>
              <span className="chip chip-element" style={{ background: largeAA ? '#dcfce7' : '#fee2e2', color: largeAA ? '#166534' : '#991b1b' }}>{largeAA ? 'PASS' : 'FAIL'}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ScheduleAlerts() {
  const [pipelines, setPipelines] = useState<{ url: string, frequency: string, active: boolean }[]>([
    { url: 'https://example.com', frequency: 'Daily', active: true }
  ]);
  const [newUrl, setNewUrl] = useState('');
  const [frequency, setFrequency] = useState('Daily');

  const addPipeline = () => {
    if (!newUrl) return;
    setPipelines([{ url: newUrl, frequency, active: true }, ...pipelines]);
    setNewUrl('');
  };

  return (
    <div className="stagger">
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 24 }}>Schedule & Alerts</h1>
      </div>
      <div className="content-grid" style={{ gridTemplateColumns: '1fr 340px' }}>
        <div className="glass-panel" style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)' }}>
          <div className="violations-toolbar" style={{ borderBottom: '1px solid var(--border2)' }}>
            <span style={{ fontWeight: 700 }}>Active Pipelines</span>
          </div>
          <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {pipelines.map((p, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{p.url}</div>
                  <div className="text-muted" style={{ marginTop: 4 }}>{p.frequency} at 00:00 UTC · Email + Slack Alerts</div>
                </div>
                <span className="chip chip-element" style={{ background: p.active ? '#dcfce7' : '#f3f4f6', color: p.active ? '#166534' : '#374151' }}>
                  {p.active ? 'ACTIVE' : 'PAUSED'}
                </span>
              </div>
            ))}
          </div>
        </div>
        <aside className="info-panel">
          <div className="metric-card" style={{ background: '#fff' }}>
            <h2>New Pipeline</h2>
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input type="text" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} className="url-input" placeholder="Target URL" style={{ background: 'var(--paper)', color: 'var(--ink)', borderColor: 'var(--border)' }} />
              <select value={frequency} onChange={(e) => setFrequency(e.target.value)} className="url-input" style={{ background: 'var(--paper)', color: 'var(--ink)', borderColor: 'var(--border)' }}>
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
                <option value="Monthly">Monthly</option>
              </select>
              <button className="btn btn-solid btn-sm" style={{ marginTop: 8 }} onClick={addPipeline}>+ Add Pipeline</button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ─── Empathy Simulator ─── */
type SimMode = 'normal' | 'protanopia' | 'deuteranopia' | 'low-vision' | 'cognitive';

const SIM_MODES: { value: SimMode; label: string }[] = [
  { value: 'normal', label: 'Normal Vision' },
  { value: 'protanopia', label: 'Protanopia (Red-Blind)' },
  { value: 'deuteranopia', label: 'Deuteranopia (Green-Blind)' },
  { value: 'low-vision', label: 'Low Vision (Cataracts)' },
  { value: 'cognitive', label: 'Cognitive Overload' },
];

function getSimFilter(mode: SimMode): string {
  switch (mode) {
    case 'protanopia': return 'url(#protanopia)';
    case 'deuteranopia': return 'url(#deuteranopia)';
    case 'low-vision': return 'blur(2.5px) contrast(0.65) brightness(0.9)';
    case 'cognitive': return 'contrast(1.6) saturate(3) hue-rotate(20deg)';
    default: return 'none';
  }
}

function EmpathySimulator({ screenshotBase64 }: { screenshotBase64?: string }) {
  const [mode, setMode] = useState<SimMode>('normal');
  const filter = getSimFilter(mode);

  return (
    <div style={{ marginTop: 24 }}>
      {/* SVG filter defs for color-blindness matrices */}
      <svg width={0} height={0} style={{ position: 'absolute' }}>
        <defs>
          <filter id="protanopia">
            <feColorMatrix type="matrix" values="0.567,0.433,0,0,0 0.558,0.442,0,0,0 0,0.242,0.758,0,0 0,0,0,1,0" />
          </filter>
          <filter id="deuteranopia">
            <feColorMatrix type="matrix" values="0.625,0.375,0,0,0 0.7,0.3,0,0,0 0,0.3,0.7,0,0 0,0,0,1,0" />
          </filter>
        </defs>
      </svg>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink3)', fontFamily: 'var(--font-mono)', letterSpacing: 1, flexShrink: 0 }}>SIMULATE USER EXPERIENCE</label>
        <select
          value={mode}
          onChange={e => setMode(e.target.value as SimMode)}
          aria-label="Simulate User Experience"
          style={{ background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 10px', fontFamily: 'var(--font-mono)', fontSize: 11, cursor: 'pointer' }}
        >
          {SIM_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
        {mode !== 'normal' && (
          <span className="chip" style={{ background: '#c8ff001a', color: 'var(--accent)', border: '1px solid #c8ff0040', fontFamily: 'var(--font-mono)', fontSize: 10 }}>
            FILTER ACTIVE
          </span>
        )}
      </div>

      <div style={{
        borderRadius: 'var(--radius-lg)',
        overflow: 'hidden',
        border: '1px solid var(--border)',
        background: '#111',
        position: 'relative',
        minHeight: 220,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}>
        {mode === 'cognitive' && (
          <style>{`
            @keyframes cogflicker { 0%,100%{opacity:1;} 25%{opacity:0.85;} 50%{opacity:0.92;} 75%{opacity:0.78;} }
            .cog-overlay { animation: cogflicker 0.15s infinite; }
          `}</style>
        )}
        {screenshotBase64 ? (
          <div className={mode === 'cognitive' ? 'cog-overlay' : ''} style={{ width: '100%' }}>
            <img
              src={`data:image/png;base64,${screenshotBase64}`}
              alt="Simulated accessibility experience"
              style={{ width: '100%', display: 'block', filter }}
            />
          </div>
        ) : (
          <div style={{ padding: 32, textAlign: 'center', color: '#555', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            Run an audit to enable the Empathy Simulator.
          </div>
        )}
      </div>
      {mode !== 'normal' && (
        <div style={{ marginTop: 12, padding: '10px 14px', background: 'rgba(200,255,0,0.06)', border: '1px solid rgba(200,255,0,0.2)', borderRadius: 8, fontSize: 12, color: 'var(--ink2)', fontFamily: 'var(--font-mono)' }}>
          {{
            protanopia: '🔴 Simulating Protanopia: Red channel suppressed. Content relying on red/green contrast may be indistinguishable.',
            deuteranopia: '🟢 Simulating Deuteranopia: Green channel suppressed. Be sure information is not conveyed by color alone.',
            'low-vision': '👁 Simulating Low Vision: Blurred contrast simulates cataracts. Check text sizing and leading.',
            cognitive: '🧠 Simulating Cognitive Overload: Excessive contrast simulates visual noise. Reduce animated and distracting elements.',
          }[mode]}
        </div>
      )}
    </div>
  );
}

/* ─── Element Inspector (Fix 3: independent scrolling, Fix 4: wired AI fix) ─── */
function ElementInspector() {
  const { report, fixes, loadingFixes, setFix, setLoadingFix, setError } = useStore();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [simOpen, setSimOpen] = useState(false);
  const [sortOrder, setSortOrder] = useState<'default' | 'urgency' | 'wcag' | 'time'>('default');

  const violations = useMemo(() => {
    if (!report) return [];
    const seen = new Map<string, AuditViolation>();
    report.violations.forEach(v => { if (!seen.has(v.id)) seen.set(v.id, v); });
    let arr = Array.from(seen.values());

    if (sortOrder === 'urgency') {
      const w = { critical: 4, serious: 3, moderate: 2, minor: 1 };
      arr.sort((a, b) => (w[b.impact as keyof typeof w] || 0) - (w[a.impact as keyof typeof w] || 0));
    } else if (sortOrder === 'wcag') {
      // Prioritize A (base level, most severe) before AA, then AAA
      const w = { 'A': 3, 'AA': 2, 'AAA': 1 };
      arr.sort((a, b) => (w[b.wcagLevel as keyof typeof w] || 0) - (w[a.wcagLevel as keyof typeof w] || 0));
    } else if (sortOrder === 'time') {
      // Sort by quick wins (lowest time first)
      const t = (v: AuditViolation) => (v.impact === 'critical' || v.impact === 'serious') ? 20 : 2;
      arr.sort((a, b) => t(a) - t(b));
    }

    return arr;
  }, [report, sortOrder]);

  const selected = violations[selectedIdx] ?? null;

  const suggestFix = async () => {
    if (!selected) return;
    setError(null);
    setLoadingFix(selected.id, true);
    try {
      const out = await post<FixResponse>('/api/fix', {
        violationId: selected.id, pageUrl: selected.pageUrl, selector: selected.selector,
        snippet: selected.snippet, description: selected.description, help: selected.help, wcagCriteria: selected.wcagCriteria,
      });
      setFix(selected.id, out);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setLoadingFix(selected.id, false);
    }
  };

  const selectedFix = selected ? fixes[selected.id] : null;
  const isLoading = selected ? loadingFixes[selected.id] : false;

  return (
    <div className="stagger">
      <div className="hero-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 className="hero-headline">DOM Element <em>Inspector</em></h1>
        <button
          className={`btn btn-ghost btn-sm`}
          onClick={() => setSimOpen(s => !s)}
          aria-expanded={simOpen}
          style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
        >
          👁 {simOpen ? 'Hide' : 'Empathy Simulator'}
        </button>
      </div>

      {simOpen && <EmpathySimulator screenshotBase64={report?.screenshotPngBase64} />}

      <div className="content-grid" style={{ marginTop: 24, gridTemplateColumns: '1fr 360px' }}>
        {/* Left: scrollable DOM tree */}
        <div className="glass-panel" style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column' }}>
          <div className="violations-toolbar" style={{ borderBottom: '1px solid var(--border2)', position: 'sticky', top: 0, zIndex: 2, background: '#fff', borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700 }}>DOM Tree — {violations.length} unique violations</span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as any)}
              style={{
                fontFamily: 'var(--font-mono)', fontSize: 11, padding: '4px 8px', borderRadius: 4,
                background: 'var(--paper)', border: '1px solid var(--border)', color: 'var(--ink)'
              }}
            >
              <option value="default">Sort: Default Sequence</option>
              <option value="urgency">Sort by Urgency (High to Low)</option>
              <option value="wcag">Sort by WCAG Level (A top)</option>
              <option value="time">Sort by Time to Fix (Quick Wins)</option>
            </select>
          </div>
          {/* Fix 3: independently scrolling container */}
          <div style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 300px)', padding: 20, fontFamily: 'var(--font-mono)', fontSize: 12, lineHeight: 2, background: 'var(--ink)', color: '#a8c7fa', borderBottomLeftRadius: 'var(--radius-lg)', borderBottomRightRadius: 'var(--radius-lg)' }}>
            {report?.screenshotPngBase64 && (
              <div style={{ marginBottom: 20 }}>
                <img
                  src={`data:image/png;base64,${report.screenshotPngBase64}`}
                  alt="Audit screenshot"
                  style={{ width: '100%', borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)' }}
                />
              </div>
            )}
            {violations.length > 0 ? (
              violations.map((v, i) => (
                <div
                  key={v.id}
                  onClick={() => setSelectedIdx(i)}
                  style={{
                    padding: '6px 10px', marginBottom: 6, borderRadius: 6, cursor: 'pointer',
                    background: i === selectedIdx ? 'rgba(200,255,0,0.1)' : 'rgba(255,255,255,0.04)',
                    border: i === selectedIdx ? '1px solid rgba(200,255,0,0.35)' : '1px solid rgba(255,255,255,0.06)',
                    transition: 'all 0.15s',
                  }}
                >
                  <span style={{ color: (v.impact === 'critical' || v.impact === 'serious') ? '#ff3b5c' : '#ffb347', marginRight: 8 }}>●</span>
                  <span style={{ color: '#a8c7fa' }}>{v.help}</span>
                  <span style={{ color: '#555', marginLeft: 10, fontSize: 10 }}>{v.selector?.slice(0, 40)}</span>
                </div>
              ))
            ) : (
              <>
                <div style={{ paddingLeft: 0 }}>{`<html lang="en">`}</div>
                <div style={{ paddingLeft: 16 }}>{`<body> — run an audit to populate violations`}</div>
              </>
            )}
          </div>
        </div>

        {/* Right: detail + AI fix panel */}
        <aside className="info-panel">
          <div className="metric-card" style={{ background: '#fff' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 16px 0' }}>Selected Element</h3>
            {selected ? (
              <>
                <pre className="code-block" style={{ marginBottom: 12, fontSize: 11 }}>{selected.snippet || `<${selected.selector}>`}</pre>
                <div style={{ fontSize: 12, color: 'var(--ink2)', marginBottom: 16 }}>{selected.description}</div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 20, flexWrap: 'wrap' }}>
                  <span className="chip chip-wcag">WCAG {selected.wcagLevel}</span>
                  <span className="chip chip-impact">{selected.impact || 'minor'}</span>
                </div>

                {/* Fix 4: Suggest Fix wired to AI */}
                {!selectedFix ? (
                  <button className="btn btn-solid btn-sm" style={{ width: '100%' }} onClick={suggestFix} disabled={isLoading}>
                    {isLoading ? <span className="loading-dots"><span /><span /><span /></span> : '✦ Suggest Fix'}
                  </button>
                ) : (
                  <div className="fix-panel animate-fade-in" style={{ marginTop: 0 }}>
                    <div className="fix-header">
                      <h3>✦ AI FIX</h3>
                      <span style={{ fontSize: 10, color: getConfidenceColor(selectedFix.suggestion.confidenceScore), fontFamily: 'var(--font-mono)' }}>
                        {selectedFix.suggestion.confidenceScore ?? '--'}%
                      </span>
                    </div>
                    <div className="fix-title" style={{ marginBottom: 8 }}>{selectedFix.suggestion.title}</div>
                    <div style={{ position: 'relative' }}>
                      <pre className="code-block" style={{ fontSize: 10, color: 'var(--accent2)' }}>{selectedFix.suggestion.patch}</pre>
                      <button
                        className="btn btn-ghost btn-sm"
                        style={{ position: 'absolute', top: 6, right: 6, background: 'var(--ink)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)', fontSize: 10 }}
                        onClick={() => navigator.clipboard.writeText(selectedFix.suggestion.patch)}
                      >Copy</button>
                    </div>
                    <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 8 }} onClick={suggestFix}>↻ Regenerate</button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--ink3)' }}>Select a violation in the DOM tree to inspect it.</div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ─── Smart Remediation Bundler ─── */
type RemBundle = {
  ruleId: string;
  help: string;
  impact: string;
  wcagLevel: string;
  count: number;
  timePerFix: number;
  representative: AuditViolation;
};

function RemediationBundler() {
  const { report } = useStore();
  const [batchFixes, setBatchFixes] = useState<Record<string, FixResponse>>({});
  const [loadingBatch, setLoadingBatch] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const bundles: RemBundle[] = useMemo(() => {
    if (!report) return [];
    const map = new Map<string, RemBundle>();
    report.violations.forEach(v => {
      if (!map.has(v.id)) {
        const isHigh = v.impact === 'critical' || v.impact === 'serious';
        map.set(v.id, {
          ruleId: v.id,
          help: v.help,
          impact: v.impact || 'minor',
          wcagLevel: v.wcagLevel,
          count: 1,
          timePerFix: isHigh ? 20 : 2,
          representative: v,
        });
      } else {
        map.get(v.id)!.count++;
      }
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [report]);

  const totalTime = bundles.reduce((s, b) => s + b.timePerFix * b.count, 0);
  const timeSaved = Math.round(totalTime * 0.4);
  const bundledTime = totalTime - timeSaved;

  const batchFix = async (bundle: RemBundle) => {
    setLoadingBatch(l => ({ ...l, [bundle.ruleId]: true }));
    setError(null);
    try {
      const v = bundle.representative;
      const out = await post<FixResponse>('/api/fix', {
        violationId: v.id, pageUrl: v.pageUrl, selector: v.selector,
        snippet: v.snippet, description: v.description, help: v.help, wcagCriteria: v.wcagCriteria,
      });
      setBatchFixes(f => ({ ...f, [bundle.ruleId]: out }));
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setLoadingBatch(l => ({ ...l, [bundle.ruleId]: false }));
    }
  };

  return (
    <div className="stagger">
      <div className="hero-bar">
        <div className="hero-eyebrow">AI TOOL</div>
        <h1 className="hero-headline">Smart Remediation <em>Bundler</em></h1>
      </div>

      {report ? (
        <>
          {/* Summary metrics */}
          <div style={{ display: 'flex', gap: 16, marginBottom: 32, flexWrap: 'wrap' }}>
            <div className="metric-card" style={{ flex: 1, minWidth: 150 }}>
              <div className="metric-label">UNIQUE RULES</div>
              <div className="metric-value" style={{ color: 'var(--danger)' }}>{bundles.length}</div>
              <div className="metric-sub">Bundled from {report.violations.length} violations</div>
            </div>
            <div className="metric-card" style={{ flex: 1, minWidth: 150 }}>
              <div className="metric-label">TIME WITHOUT BUNDLING</div>
              <div className="metric-value" style={{ color: 'var(--warn)' }}>{totalTime}m</div>
              <div className="metric-sub">Individual fix time</div>
            </div>
            <div className="metric-card" style={{ flex: 1, minWidth: 150 }}>
              <div className="metric-label">TIME WITH BUNDLING</div>
              <div className="metric-value" style={{ color: '#00D4AA' }}>{bundledTime}m</div>
              <div className="metric-sub">One fix per rule type</div>
            </div>
            <div className="metric-card" style={{ flex: 1, minWidth: 150, border: '1px solid rgba(200,255,0,0.3)' }}>
              <div className="metric-label">TOTAL TIME SAVED</div>
              <div className="metric-value" style={{ color: 'var(--accent)' }}>{timeSaved}m</div>
              <div className="metric-sub">Developer time reclaimed</div>
            </div>
          </div>

          {error && <div className="alert-error" style={{ marginBottom: 16 }}>{error}</div>}

          {/* Bundle cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {bundles.map(bundle => (
              <div key={bundle.ruleId} className="glass-panel" style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="chip chip-impact" style={{ background: bundle.impact === 'critical' || bundle.impact === 'serious' ? 'var(--danger)' : 'var(--warn)', color: '#fff' }}>{bundle.impact}</span>
                      <span className="chip chip-wcag">WCAG {bundle.wcagLevel}</span>
                      <span className="chip" style={{ background: '#1e293b', color: '#94a3b8', fontFamily: 'var(--font-mono)' }}>×{bundle.count} instances</span>
                      <span className="chip" style={{ background: '#0f172a', color: '#64748b', fontFamily: 'var(--font-mono)' }}>~{bundle.timePerFix * bundle.count}m to fix</span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{bundle.help}</div>
                    <div style={{ fontSize: 12, color: 'var(--ink3)', fontFamily: 'var(--font-mono)' }}>{bundle.ruleId}</div>
                  </div>
                  <button
                    className="btn btn-solid btn-sm"
                    disabled={loadingBatch[bundle.ruleId]}
                    onClick={() => batchFix(bundle)}
                    style={{ flexShrink: 0 }}
                  >
                    {loadingBatch[bundle.ruleId] ? <span className="loading-dots"><span /><span /><span /></span> : '⚡ Batch Fix with AI'}
                  </button>
                </div>

                {/* Inline batch fix result */}
                {batchFixes[bundle.ruleId] && (
                  <div className="fix-panel animate-fade-in" style={{ marginTop: 16 }}>
                    <div className="fix-header">
                      <h3>✦ CONSOLIDATED FIX</h3>
                      <span style={{ fontSize: 10, color: 'var(--ink3)', fontFamily: 'var(--font-mono)' }}>
                        Applies to all {bundle.count} instances
                      </span>
                    </div>
                    <div className="fix-title">{batchFixes[bundle.ruleId].suggestion.title}</div>
                    <div className="fix-rationale" style={{ marginBottom: 10 }}>{batchFixes[bundle.ruleId].suggestion.rationale}</div>
                    <div style={{ position: 'relative' }}>
                      <pre className="code-block" style={{ color: 'var(--accent2)', fontSize: 12 }}>{batchFixes[bundle.ruleId].suggestion.patch}</pre>
                      <button
                        className="btn btn-ghost btn-sm"
                        style={{ position: 'absolute', top: 8, right: 8, background: 'var(--ink)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}
                        onClick={() => navigator.clipboard.writeText(batchFixes[bundle.ruleId].suggestion.patch)}
                      >Copy</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="empty-state" style={{ background: '#fff', border: '1px dashed var(--border)', borderRadius: 'var(--radius-lg)' }}>
          <div style={{ fontSize: 40, marginBottom: 16 }}>⚡</div>
          <h2 style={{ fontFamily: 'var(--font-heading)', color: 'var(--ink)' }}>Run an Audit First</h2>
          <p style={{ color: 'var(--ink3)' }}>The Remediation Bundler will intelligently group violations and estimate time savings.</p>
        </div>
      )}
    </div>
  );
}

function Dashboard() {
  const { activeTab, setTab, error, setError, report, url, setHistory, score, setReport, setLoading, setUrl } = useStore();

  useEffect(() => {
    // Check for shared report deep link
    const path = window.location.pathname;
    if (path.startsWith('/report/')) {
      const id = path.split('/')[2];
      if (id) {
        setLoading(true);
        get<AuditReport>(`/api/shared/${id}`)
          .then(r => {
            setReport(r);
            setUrl(r.targetUrl);
          })
          .catch(e => setError("Failed to load shared report: " + e.message))
          .finally(() => setLoading(false));
      }
    }

    get<ScanHistoryEntry[]>(`/api/history?url=${encodeURIComponent(url)}&limit=30`)
      .then(setHistory)
      .catch(() => { });
  }, []);

  return (
    <div className="app-shell">
      {/* ─── Sidebar ─── */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-monogram">V2</div>
          <div className="brand-text">
            <div className="brand-title">AccessAudit</div>
            <div className="brand-sub">ENTERPRISE PLATFORM</div>
          </div>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-label">CORE TOOLS</div>
          <nav className="nav">
            <button className={`nav-item ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}>
              <span className="nav-icon">◉</span> Dashboard
            </button>
            <button className={`nav-item ${activeTab === 'contrast' ? 'active' : ''}`} onClick={() => setTab('contrast')}>
              <span className="nav-icon">◐</span> Contrast Checker
            </button>
            <button className={`nav-item ${activeTab === 'inspector' ? 'active' : ''}`} onClick={() => setTab('inspector')}>
              <span className="nav-icon">⌘</span> Element Inspector
            </button>
          </nav>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-label">AUTOMATION</div>
          <nav className="nav">
            <button className={`nav-item ${activeTab === 'export' ? 'active' : ''}`} onClick={() => setTab('export')}>
              <span className="nav-icon">↓</span> Export Center
            </button>
            <button className={`nav-item ${activeTab === 'schedule' ? 'active' : ''}`} onClick={() => setTab('schedule')}>
              <span className="nav-icon">◎</span> Schedule & Alerts
            </button>
          </nav>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-label">AI TOOLS</div>
          <nav className="nav">
            <button className={`nav-item ${activeTab === 'remediation' ? 'active' : ''}`} onClick={() => setTab('remediation')}>
              <span className="nav-icon">⚡</span> Remediation Bundler
            </button>
          </nav>
        </div>

        <div className="sidebar-footer" style={{ borderTop: '1px solid var(--border-sidebar)' }}>
          {score !== null ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <ScoreRing score={score} size={48} />
              <div className="sidebar-score-meta">
                <div className="sidebar-score-label">LATEST SCORE</div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>{report?.targetUrl.replace('https://', '')}</div>
              </div>
            </div>
          ) : (
            <div className="sidebar-placeholder" style={{ opacity: 0.5 }}>Idle</div>
          )}
        </div>
      </aside>

      {/* ─── Main Area ─── */}
      <div className="main-area">
        <Topbar />

        <main className="content">
          {error && (
            <div className="alert-error animate-fade-up" style={{ marginBottom: 24 }}>
              <span>⚠ <strong>Error</strong> {error}</span>
              <button className="alert-dismiss" onClick={() => setError(null)}>✕</button>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              {/* Dashboard Content */}
              {activeTab === 'dashboard' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
                  <KpiStrip />

                  {report ? (
                    <div className="stagger">
                      <div className="violations-toolbar" style={{ background: '#fff', borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0', border: '1px solid var(--border)' }}>
                        <div style={{ padding: '0 8px', fontWeight: 'bold' }}>All Findings ({report.violations.length})</div>
                      </div>
                      <ViolationList />
                    </div>
                  ) : (
                    <div className="empty-state" style={{ background: '#fff', border: '1px dashed var(--border)', borderRadius: 'var(--radius-lg)' }}>
                      <div style={{ fontSize: 40, marginBottom: 16 }}>📊</div>
                      <h2 style={{ fontFamily: 'var(--font-heading)', color: 'var(--ink)' }}>Awaiting Audit</h2>
                      <p style={{ color: 'var(--ink3)' }}>Enter a URL above to process a full accessibility suite run.</p>
                    </div>
                  )}
                </div>
              )}

              {/* Contrast Checker (Live Text Synchronization & WCAG Test) */}
              {activeTab === 'contrast' && <ContrastChecker />}

              {/* Element Inspector */}
              {activeTab === 'inspector' && <ElementInspector />}

              {/* Export Center */}
              {activeTab === 'export' && (
                <div className="stagger">
                  <div style={{ marginBottom: 24 }}>
                    <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 24 }}>Export Center</h1>
                    <p className="text-muted">Generate cross-functional reports for your team.</p>
                  </div>
                  <div className="export-grid">
                    <div className="export-item" onClick={async () => {
                      if (!report) return alert('No report available to export.');
                      try {
                        const r = await fetch(`${API}/api/report/pdf`, {
                          method: 'POST', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ report })
                        });
                        if (!r.ok) throw new Error('PDF Export failed');
                        const blob = await r.blob();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `audit-report-${new Date().toISOString().slice(0, 10)}.pdf`;
                        a.click();
                        URL.revokeObjectURL(url);
                      } catch (e: any) { alert(e.message); }
                    }}>
                      <div className="export-icon export-icon-pdf">↓</div>
                      <div className="export-title">FULL PDF REPORT</div>
                      <div className="export-desc">Executive summary, screenshots, and line-item fixes.</div>
                    </div>
                    <div className="export-item" onClick={() => {
                      if (!report) return alert('No report available to export.');
                      const csvContent = "data:text/csv;charset=utf-8,ID,Rule,Severity,WCAG\n"
                        + report.violations.map(e => `${e.id},"${e.help}",${e.impact},${e.wcagLevel}`).join("\n");
                      const link = document.createElement("a");
                      link.setAttribute("href", encodeURI(csvContent));
                      link.setAttribute("download", "audit_data.csv");
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                    }}>
                      <div className="export-icon export-icon-json">📋</div>
                      <div className="export-title">DOWNLOAD CSV</div>
                      <div className="export-desc">Raw tabular data for developer ingestion.</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Schedule and Alerts */}
              {activeTab === 'schedule' && <ScheduleAlerts />}

              {/* Remediation Bundler */}
              {activeTab === 'remediation' && <RemediationBundler />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

function LandingHero() {
  useEffect(() => {
    const hero = document.getElementById('hs');
    const canvas = document.getElementById('gc') as HTMLCanvasElement;
    if (!hero || !canvas) return;

    let mx = 0, my = 0, ox = 0, oy = 0;
    let animFrame: number;

    const resize = () => { if (canvas && hero) { canvas.width = hero.offsetWidth; canvas.height = hero.offsetHeight; } };
    window.addEventListener('resize', resize);
    resize();

    const drawGrid = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ox += (mx * 10 - ox) * 0.05;
      oy += (my * 10 - oy) * 0.05;
      const sp = 30, r = 1.4;
      ctx.fillStyle = 'rgba(10,10,10,0.15)';
      for (let x = (ox % sp) - sp; x < canvas.width + sp; x += sp) {
        for (let y = (oy % sp) - sp; y < canvas.height + sp; y += sp) {
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
      }
      animFrame = requestAnimationFrame(drawGrid);
    };

    const mouseMove = (e: MouseEvent) => {
      const r = hero.getBoundingClientRect();
      mx = (e.clientX - r.left) / r.width - 0.5;
      my = (e.clientY - r.top) / r.height - 0.5;
    };
    hero.addEventListener('mousemove', mouseMove);
    drawGrid();

    // Sequence variables
    const TARGET_URL = 'https://example-store.com';
    let timers: ReturnType<typeof setTimeout>[] = [];
    const T = (fn: Function, ms: number) => { timers.push(setTimeout(fn, ms)); };
    let countVal = 0;

    const setSt = (txt: string, mode: string) => {
      const st = document.getElementById('st');
      const sd = document.getElementById('sd');
      if (st) st.textContent = txt;
      if (sd) sd.className = 'sdot' + (mode ? ' ' + mode : '');
    };

    const setProg = (p: number) => {
      const pf = document.getElementById('pf');
      if (pf) pf.style.width = p + '%';
    };

    const showV = (id: string) => {
      const e = document.getElementById(id);
      if (e) e.classList.add('show');
    };

    const fixV = (id: string) => {
      const e = document.getElementById(id);
      if (e) e.className = 'vtag fix show';
    };

    const tickCount = (target: number, delay: number) => {
      if (countVal < target) {
        countVal++;
        const cn = document.getElementById('cn');
        if (cn) cn.textContent = String(countVal);
        T(() => tickCount(target, delay), delay);
      }
    };

    const reset = () => {
      const byId = (id: string) => document.getElementById(id);
      const setCls = (id: string, cls: string) => { const el = byId(id); if (el) el.className = cls; };

      if (byId('ut')) byId('ut')!.textContent = '';
      setCls('sb', 'sbtn');
      setCls('bw', 'bwin');
      if (byId('ba')) byId('ba')!.textContent = 'about:blank';
      setCls('sl', 'sline');
      if (byId('pf')) byId('pf')!.style.width = '0%';
      setCls('mi', 'mimg');
      setCls('shb', 'shimmer-bar');
      setCls('mn', 'mnav');

      ['v1', 'v2', 'v3', 'v4'].forEach(id => { setCls(id, 'vtag err'); });
      setCls('vc', 'vctr');
      setCls('sc', 'score');

      const cn = byId('cn');
      if (cn) { cn.textContent = '0'; cn.className = 'cnum'; }
      if (byId('sd')) byId('sd')!.style.background = '';

      countVal = 0;
      setSt('Ready to scan', '');
    };

    const typeUrl = (i: number) => {
      const ut = document.getElementById('ut');
      if (ut) {
        ut.textContent = TARGET_URL.slice(0, i);
        if (i < TARGET_URL.length) T(() => typeUrl(i + 1), 55 + Math.random() * 35);
      }
    };

    const run = () => {
      reset();
      T(() => typeUrl(0), 500);
      T(() => {
        document.getElementById('sb')?.classList.add('go');
        setSt('Initiating scan...', 'pulse');
      }, 3100);
      T(() => {
        document.getElementById('bw')?.classList.add('show');
        const ba = document.getElementById('ba'); if (ba) ba.textContent = TARGET_URL;
        document.getElementById('shb')?.classList.add('on');
        setSt('Playwright › Launching headless browser', 'pulse');
      }, 3700);
      T(() => {
        document.getElementById('shb')?.classList.remove('on');
        setSt('axe-core › Injecting & auditing...', 'pulse');
      }, 5300);
      T(() => { document.getElementById('sl')?.classList.add('on'); setProg(8); }, 5900);
      T(() => setProg(32), 6500);
      T(() => {
        document.getElementById('mn')?.classList.add('violated');
        document.getElementById('vc')?.classList.add('show');
        showV('v1'); tickCount(3, 90);
        setProg(52);
      }, 7100);
      T(() => { document.getElementById('mi')?.classList.add('violated'); showV('v2'); tickCount(7, 70); setProg(70); }, 7600);
      T(() => { showV('v3'); tickCount(10, 60); setProg(86); }, 8100);
      T(() => { showV('v4'); setProg(100); }, 8500);
      T(() => {
        countVal = 14;
        const cn = document.getElementById('cn'); if (cn) cn.textContent = '14';
        setSt('14 violations found · WCAG 2.1 AA', '');
        const sd = document.getElementById('sd');
        if (sd) { sd.style.background = '#ff3b5c'; sd.className = 'sdot'; }
      }, 9000);
      T(() => {
        setSt('Claude API › Generating fixes...', 'ai');
        const sb = document.getElementById('sb'); if (sb) sb.className = 'sbtn';
      }, 10200);
      T(() => fixV('v1'), 11000);
      T(() => { fixV('v2'); const mn = document.getElementById('mn'); if (mn) mn.className = 'mnav okline'; }, 11500);
      T(() => fixV('v3'), 11900);
      T(() => { fixV('v4'); const mi = document.getElementById('mi'); if (mi) mi.className = 'mimg okline'; }, 12300);
      T(() => {
        document.getElementById('cn')?.classList.add('ok');
        setSt('14 fixes generated · Deploy ready', 'done');
        document.getElementById('sc')?.classList.add('show');
      }, 12700);
      T(run, 17500);
    };

    T(run, 900);

    return () => {
      cancelAnimationFrame(animFrame);
      window.removeEventListener('resize', resize);
      hero.removeEventListener('mousemove', mouseMove);
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div style={{ height: '100vh', width: '100vw', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F5F3EF', overflow: 'hidden' }}>
      <div id="hs" className="hero" style={{ width: '100%', height: '100%', margin: 0, borderRadius: 0, border: 'none' }}>
        <canvas id="gc"></canvas>
        <div className="hl">
          <p className="eyebrow">Automated · WCAG 2.1 · AI-Powered</p>
          <h1 className="htitle">Audit smarter.<br /><em>Fix faster.</em></h1>
          <div className="pills">
            <span className="pill">Playwright</span>
            <span className="pill">axe-core</span>
            <span className="pill">Claude API</span>
          </div>
          <p className="hsub">WCAG 2.1 AA · Real-time remediation</p>
        </div>
        <div className="hr">
          <div className="ubar">
            <div className="utext"><span id="ut"></span><span className="ucursor"></span></div>
            <button className="sbtn" id="sb">Scan</button>
          </div>
          <div className="bwin" id="bw">
            <div className="bchrome">
              <div className="bdots">
                <div className="bd" style={{ background: '#ff3b5c', opacity: 0.75 }}></div>
                <div className="bd" style={{ background: '#ff6b35', opacity: 0.75 }}></div>
                <div className="bd" style={{ background: '#c8c5be' }}></div>
              </div>
              <div className="baddr" id="ba">about:blank</div>
            </div>
            <div className="wpage" id="wp">
              <div className="sline" id="sl"></div>
              <div className="mnav" id="mn">
                <div className="nd" style={{ width: 26 }}></div>
                <div className="nd" style={{ width: 18 }}></div>
                <div className="nd" style={{ width: 16 }}></div>
                <div className="nd" style={{ width: 14, marginLeft: 'auto' }}></div>
              </div>
              <div className="mimg" id="mi">
                <div className="shimmer-bar" id="shb"></div>
              </div>
              <div className="mtr" style={{ width: '88%' }}></div>
              <div className="mtr" style={{ width: '72%' }}></div>
              <div className="mtr" style={{ width: '56%' }}></div>
              <div className="mbtn"></div>
              <div className="vtag err" id="v1" style={{ top: 30, left: 6 }}>
                <div className="vdot"></div>Missing alt="" <span className="wcid">1.1.1</span>
              </div>
              <div className="vtag err" id="v2" style={{ top: 62, right: 6 }}>
                <div className="vdot"></div>Low contrast <span className="wcid">1.4.3</span>
              </div>
              <div className="vtag err" id="v3" style={{ top: 118, left: 6 }}>
                <div className="vdot"></div>No ARIA label <span className="wcid">4.1.2</span>
              </div>
              <div className="vtag err" id="v4" style={{ top: 146, right: 6 }}>
                <div className="vdot"></div>Missing lang="" <span className="wcid">3.1.1</span>
              </div>
            </div>
            <div className="ptrack">
              <div className="pfill" id="pf"></div>
            </div>
          </div>
          <div className="srow">
            <div className="slabel">
              <div className="sdot" id="sd"></div><span className="sltext" id="st">Ready to scan</span>
            </div>
            <div className="vctr" id="vc">
              <div className="cnum" id="cn">0</div>
              <div className="clbl">violations</div>
            </div>
            <div className="score" id="sc">
              <div className="snum">98</div>
              <div className="clbl">/100</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { scrollY } = useScroll();

  // Phase 1 -> 2
  const heroScale = useTransform(scrollY, [0, 600], [1, 0.85]);
  const heroY = useTransform(scrollY, [0, 600], [0, -120]);
  const heroOpacity = useTransform(scrollY, [0, 600], [1, 0.4]);

  // Dashboard reveal
  const dashY = useTransform(scrollY, [0, 600], [60, 0]);

  return (
    <div style={{ background: '#000', minHeight: '100vh', overflowX: 'clip' }}>
      {/* Landing Section */}
      <motion.section
        className="landing-section"
        style={{
          position: 'fixed',
          top: 0, left: 0, right: 0,
          scale: heroScale,
          y: heroY,
          opacity: heroOpacity,
          pointerEvents: 'none',
          zIndex: 1,
          willChange: 'transform, opacity',
          transformStyle: 'preserve-3d',
          backfaceVisibility: 'hidden'
        }}
      >
        <LandingHero />
      </motion.section>

      {/* Spacer to push content down and create scrollable height */}
      <div style={{ height: 600 }} />

      {/* Dashboard Section */}
      <motion.section
        className="dashboard-section"
        style={{
          position: 'relative',
          y: dashY,
          background: '#ffffff',
          minHeight: '100vh',
          zIndex: 10,
          opacity: 1,
          willChange: 'transform',
          transformStyle: 'preserve-3d',
          backfaceVisibility: 'hidden',
          boxShadow: '0 -30px 60px rgba(0,0,0,0.8)'
        }}
      >
        <Dashboard />
      </motion.section>
    </div>
  );
}
