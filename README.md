# AccessAudit — AI-Powered WCAG Accessibility Auditing Platform

> **Enterprise-grade accessibility intelligence.** Scan any public URL, detect WCAG 2.1/2.2 violations with axe-core and Playwright, simulate user disabilities, bundle remediation tasks, and export polished PDF reports — all in one cinematic interface.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Tech Stack](#2-tech-stack)
3. [Project Structure](#3-project-structure)
4. [Backend — Deep Dive](#4-backend--deep-dive)
   - [API Routes](#api-routes)
   - [Audit Engine](#audit-engine-audits)
   - [AI Fix Generator](#ai-fix-generator-geminits)
   - [Caching Strategy](#caching-strategy)
   - [PDF Export](#pdf-export-pdfts)
   - [Database Layer (MongoDB)](#database-layer-dbts)
   - [Retry & Fallback](#retry--fallback)
   - [Scheduling](#scheduling-cron)
5. [Frontend — Deep Dive](#5-frontend--deep-dive)
   - [Cinematic Landing Page](#cinematic-landing-page)
   - [State Management (Zustand)](#state-management-storets)
   - [Dashboard Tabs](#dashboard-tabs)
   - [Contrast Checker](#contrast-checker)
   - [Element Inspector](#element-inspector)
   - [Empathy Simulator](#empathy-simulator)
   - [Smart Remediation Bundler](#smart-remediation-bundler)
   - [Schedule & Alerts](#schedule--alerts)
   - [Export Center](#export-center)
6. [Data Flow — End-to-End](#6-data-flow--end-to-end)
7. [Environment Variables](#7-environment-variables)
8. [Running Locally](#8-running-locally)
9. [MongoDB Collections](#9-mongodb-collections)
10. [Scoring Algorithm](#10-scoring-algorithm)
11. [Known Limitations & Notes](#11-known-limitations--notes)

---

## 1. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        BROWSER (React SPA)                          │
│  LandingHero  →  [scroll]  →  Dashboard (Tabs)                      │
│  Framer Motion cinematic transition                                  │
└─────────────────────┬───────────────────────────────────────────────┘
                      │ HTTP (REST JSON)
                      ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   BACKEND (Express / Node.js :8787)                 │
│                                                                      │
│  POST /api/audit   ──► Playwright + axe-core ──► AuditReport JSON  │
│  POST /api/fix     ──► Gemini 2.5 Flash      ──► Patch + rationale  │
│  POST /api/report/pdf ► Playwright PDF render ──► Binary blob        │
│  POST /api/share   ──► nanoid + MongoDB       ──► Share URL          │
│  GET  /api/shared/:id ► MongoDB lookup        ──► Report JSON        │
│  GET  /api/history ──► MongoDB scanHistory    ──► Score trend data   │
│  POST /api/ai/summary ► Gemini summarize      ──► Plain English      │
└────────────┬────────────────────────────────────────────────────────┘
             │
             ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    MONGODB ATLAS                                     │
│  audits        (24h TTL — full scan report cache)                   │
│  fixes         (7d  TTL — AI-generated fix cache)                   │
│  scanHistory   (no TTL — trend sparkline data)                      │
│  sharedReports (30d TTL — public share links)                       │
└─────────────────────────────────────────────────────────────────────┘
```

The frontend and backend are completely independent processes. The React SPA talks to the Express API over plain HTTP on `localhost:8787`. The entire API surface is stateless: any persistence is handled by MongoDB Atlas.

---

## 2. Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend framework** | React 18 + Vite 8 | Component SPA with HMR |
| **Frontend language** | TypeScript | Type safety |
| **State management** | Zustand | Lightweight global store |
| **Animation** | Framer Motion | Cinematic scroll transitions |
| **Styling** | Vanilla CSS + design tokens | No build-time CSS framework |
| **Backend framework** | Express.js | Minimal HTTP server |
| **Backend language** | TypeScript (ts-node-dev) | Full type coverage |
| **Accessibility engine** | axe-core + @axe-core/playwright | WCAG rule evaluation |
| **Browser automation** | Playwright (Chromium) | Headless page rendering |
| **AI integration** | Google Gemini 2.5 Flash | Code fix generation |
| **Database** | MongoDB Atlas | Caching, history, sharing |
| **PDF generation** | Playwright | HTML → PDF rendering |
| **ID generation** | nanoid | Short collision-resistant share IDs |
| **Scheduling** | node-cron | Automated pipeline hooks |
| **Validation** | Zod | Request body schema enforcement |

---

## 3. Project Structure

```
accessibility-auditor2.0-main/
│
├── backend/
│   ├── src/
│   │   ├── index.ts        # Express server + all route handlers
│   │   ├── audit.ts        # Playwright → axe-core scan engine
│   │   ├── gemini.ts       # Gemini API client + prompt builder
│   │   ├── aiSummary.ts    # AI plain-English report summarizer
│   │   ├── fallbackFix.ts  # Template-based fix when Gemini is down
│   │   ├── pdf.ts          # HTML template builder + Playwright PDF export
│   │   ├── db.ts           # MongoDB connection + CRUD helpers
│   │   ├── cache.ts        # In-memory TTL cache class
│   │   ├── retry.ts        # withRetry() exponential backoff utility
│   │   ├── wcag.ts         # axe tag → WCAG level + criteria classifier
│   │   └── types.ts        # Shared TypeScript types
│   ├── package.json
│   └── tsconfig.json
│
└── frontend/
    ├── src/
    │   ├── App.tsx          # All components (1400+ lines, self-contained)
    │   ├── store.ts         # Zustand global state store
    │   ├── main.tsx         # React root + StrictMode mount
    │   ├── App.css          # Component styles
    │   ├── index.css        # Root base styles
    │   ├── types.ts         # Frontend-specific types
    │   └── styles/
    │       ├── hero.css     # Landing hero animation styles
    │       ├── tokens.css   # CSS custom property design tokens
    │       ├── glass.css    # Glassmorphism + panel styles
    │       └── animations.css  # Keyframe animation library
    ├── LandingPAGE.html     # Standalone landing prototype (vanilla JS)
    ├── vite.config.ts
    └── package.json
```

---

## 4. Backend — Deep Dive

### API Routes

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness check → `{ ok: true }` |
| `GET` | `/api/config` | Returns `{ hasGeminiKey: boolean }` |
| `POST` | `/api/audit` | Full WCAG scan + screenshot |
| `POST` | `/api/fix` | AI remediation for one violation |
| `POST` | `/api/ai/summary` | Plain-English AI summary of full report |
| `POST` | `/api/report/pdf` | Render PDF from report, stream binary |
| `POST` | `/api/share` | Save report → return short link ID |
| `GET` | `/api/shared/:id` | Retrieve shared report by ID |
| `GET` | `/api/history` | Score trend history (filterable by URL) |

All request bodies are validated with **Zod schemas** before any business logic executes. Invalid payloads return `400` with `error.flatten()` details.

---

### Audit Engine (`audit.ts`)

The core of the platform. Called by `POST /api/audit`.

**Process flow:**

```
1. chromium.launch({ headless: true })
2. context.newPage() with viewport 1280×720
3. page.goto(url, { waitUntil: 'domcontentloaded' })
   + waitForTimeout(750ms)          ← settle dynamic content
   + waitForLoadState('networkidle') ← best-effort (5s timeout, then continue)
4. new AxeBuilder({ page }).analyze()
5. For each axe violation node:
   a. Extract CSS selector from node.target[0]
   b. classifyWcag(tags) → { wcagLevel, wcagCriteria }
   c. safeBoundingBox(page, selector) → pixel coordinates
   d. Push enriched AuditViolation into array
6. page.screenshot({ fullPage: true, type: 'png' }) → base64 string
7. Return AuditReport JSON
8. (Non-blocking) storeAudit() + storeScanHistory() in MongoDB
```

**Why `domcontentloaded` + settle time?**  
Many modern sites keep analytics WebSockets and long-poll requests open indefinitely. Using `networkidle` as the `waitUntil` strategy causes the browser to hang forever on these pages. The 750ms settle + 5s best-effort `networkidle` balances speed against dynamic content readiness.

---

### AI Fix Generator (`gemini.ts`)

Called by `POST /api/fix` for every individual violation remediation request.

**Prompt strategy:**
- Uses `gemini-2.5-flash` (low latency, cost-efficient)
- System context: "senior web accessibility engineer"
- Includes: page URL, violation description, CSS selector, current HTML snippet, WCAG criteria
- Requires **raw JSON only** — no markdown fences — to avoid post-processing failures
- Best-effort JSON extraction: finds `{...}` bounds to tolerate occasional model preamble
- Hard 30-second `AbortController` timeout

**Response schema:**
```json
{
  "title": "Short, actionable fix title",
  "rationale": "Why this fix addresses the WCAG criterion",
  "patch": "Complete corrected HTML/CSS/ARIA snippet",
  "confidence": "low" | "medium" | "high"
}
```

---

### Caching Strategy

AccessAudit uses **two layers** of caching:

#### Layer 1 — In-Memory TTL Cache (`cache.ts`)
```
TtlCache<T>(ttlMs)
  .get(key) → T | undefined
  .set(key, value)
```
- AI fix responses: **30 minutes** in-memory
- AI summary responses: **15 minutes** in-memory
- Checked **before** MongoDB to avoid DB round-trips for hot keys

#### Layer 2 — MongoDB (persistent, TTL indexed)

| Collection | TTL | Purpose |
|---|---|---|
| `audits` | 24 hours | Full scan report, keyed by URL |
| `fixes` | 7 days | AI fix response, keyed by selector+description+criteria hash |
| `scanHistory` | Permanent | Score data points for trend charts |
| `sharedReports` | 30 days | Public shared report lookup by nanoid |

**Cache hit flow for `/api/audit`:**
```
Request → Check MongoDB audits → Hit? Return cached report
                               → Miss? Run Playwright scan → Store in MongoDB → Return
```
`forceRescan: true` in the request body bypasses the MongoDB cache and always runs a fresh scan.

---

### PDF Export (`pdf.ts`)

`POST /api/report/pdf` accepts a full `AuditReport` JSON object and returns a binary PDF.

**How it works:**
1. `reportToHtml(report)` builds a styled A4 HTML document string with:
   - Score ring (SVG-based)
   - Breakdown by impact level and WCAG level
   - Per-violation cards with selector, snippet, and criteria
2. `renderPdfFromReport()` opens a **headless Chromium instance via Playwright**, loads the HTML via `page.setContent()`, then calls `page.pdf({ format: 'A4' })` to render the binary PDF
3. The binary buffer is streamed back to the client with `Content-Disposition: attachment`

---

### Database Layer (`db.ts`)

All MongoDB operations are exported as named async functions:

```typescript
getDb()                              // Singleton connection + index setup
getCachedAudit(url)                  // Lookup unexpired audit by URL
storeAudit(url, report)              // Upsert audit with 24h TTL
getCachedFix(key)                    // Lookup unexpired fix by composite key
storeFix(key, fix)                   // Upsert fix with 7d TTL
storeScanHistory(url, score, count)  // Append score data point
getScanHistory(url?, limit)          // Paginated history, sorted desc
storeSharedReport(id, url, report)   // Insert shared report with 30d TTL
getSharedReport(id)                  // Find by nanoid share ID
```

All MongoDB calls from the audit route are **non-blocking** (`.catch(() => undefined)`) — if the database is unavailable, the scan result is still returned to the user immediately.

---

### Retry & Fallback

**`withRetry<T>(fn, opts)`** (`retry.ts`):
- Generic utility wrapping any async operation
- Retries on: `429`, `503`, `service unavailable`, `high demand`, `quota`, `ECONNRESET`, `timeout`
- AI fix: 2 retries, delays `[1500ms, 4000ms]`
- AI summary: 2 retries, delays `[2000ms, 5000ms]`

**`fallbackFix(request)`** (`fallbackFix.ts`):
- Template-based fix generator (no AI required)
- Triggered when Gemini returns a quota/availability error after all retries
- Returns a deterministic HTML/ARIA patch based on the violation type
- Response includes `quotaLimited: true` so the frontend can show a warning banner

---

### Scheduling (Cron)

```typescript
cron.schedule('0 0 * * *', () => {
  console.log('[CRON] Executing scheduled automated pipeline checks...');
});
```

A `node-cron` job fires at midnight UTC daily. Currently logs to console as a hook for future automated re-scan pipeline integration. Can be extended with BullMQ or similar for production-grade queue management.

---

## 5. Frontend — Deep Dive

The entire frontend is a **single-file React application** (`App.tsx`) with ~1,400 lines, backed by a lightweight Zustand store and modular CSS files.

---

### Cinematic Landing Page

On first load, the app renders a full-screen `LandingHero` component pinned `position: fixed` with `z-index: 1`. As the user scrolls:

```
scrollY: 0   → heroScale: 1.0,  heroOpacity: 1.0, dashY: 60px
scrollY: 600 → heroScale: 0.85, heroOpacity: 0.4, dashY: 0px
```

Framer Motion `useScroll` + `useTransform` drive all three simultaneously. The Dashboard section (`z-index: 10`) translates upward from below while the hero compresses and fades — creating a _physical sheet sliding over a fixed background_ metaphor.

**The canvas animation** (`LandingHero`):
- `<canvas id="gc">` fills the full hero
- `requestAnimationFrame` loop draws a responsive dot-grid
- Grid origin shifts based on `mousemove` events creating a parallax effect
- Automated sequence simulates: URL typing → Playwright launch → axe-core scan → violation discovery → AI fix generation → score reveal (17.5s loop)

---

### State Management (`store.ts`)

Global Zustand store with the following shape:

```typescript
{
  // Navigation
  activeTab: AppTab           // 'dashboard' | 'contrast' | 'inspector' | 'export' | 'schedule' | 'remediation'
  
  // Audit state
  report: AuditReport | null  // Full scan result from /api/audit
  score: number | null        // Computed penalty score (0–100)
  passedChecks: number | null // 82 − unique rule violations (stable, computed once)
  
  // URL input
  url: string
  loading: boolean
  error: string | null
  
  // UI interaction (does NOT affect metrics)
  expandedViolationId: string | null
  sort: 'urgency' | 'wcag' | 'rule'
  filter: 'all' | 'A' | 'AA' | 'forms' | 'images' | 'nav'
  
  // AI fix cache (keyed by violation ID)
  fixes: Record<string, FixResponse>
  loadingFixes: Record<string, boolean>
  
  // Scan history
  history: ScanHistoryEntry[]
}
```

**Key design**: `passedChecks` is computed once inside `setReport` and stored as immutable state. This means clicking on violations, expanding panels, or switching tabs **never triggers a re-computation** — fixing the "flickering passed checks" bug from the original design.

---

### Dashboard Tabs

#### Main Dashboard
- **KPI Strip**: WCAG Compliance %, Critical Issues, Moderate Issues, Passed Checks (stable), Time Saved (from bundled remediation)
- **Violation List**: Deduplicated by `id::selector` composite key. Identical rule+selector pairs are collapsed with an `×N instances` badge. Violations are sorted by urgency (weighted impact + WCAG level). Each violation expands inline with `ViolationInlineFix` — calling `POST /api/fix` on demand.

#### Contrast Checker
Fully interactive WCAG contrast lab:
- `useState` hooks for `bg` and `fg` hex color values
- Bidirectional sync: color picker ↔ hex text field
- Live text preview (`The quick brown fox…`) styled with actual chosen colors
- `luminance()` → `getContrastRatio()` using the official WCAG 2.1 relative luminance formula
- Real-time PASS/FAIL for: Normal Text (AA ≥ 4.5:1), Large Text (AA ≥ 3.0:1), UI Components

---

### Element Inspector

A full-featured violation DOM inspector:

- **Left panel** (independently scrollable): Lists all unique violations (deduplicated by rule ID). Each row is clickable — selecting a violation highlights it and populates the right panel. Screenshot from the audit is rendered at the top.
- **Right panel**: Shows selected violation snippet, description, WCAG level badge, and a live **"✦ Suggest Fix"** button that calls `POST /api/fix` with real violation data. The AI response renders inline with copy-to-clipboard.
- `maxHeight: calc(100vh - 300px); overflow-y: auto` ensures only the DOM tree scrolls, not the full dashboard.

---

### Empathy Simulator

Accessible dropdown toggled from within the Element Inspector:

| Mode | Implementation |
|---|---|
| **Normal Vision** | No filter |
| **Protanopia** | SVG `<feColorMatrix>` — red channel collapse matrix |
| **Deuteranopia** | SVG `<feColorMatrix>` — green channel collapse matrix |
| **Low Vision** | `filter: blur(2.5px) contrast(0.65) brightness(0.9)` |
| **Cognitive Overload** | CSS flicker animation `cogflicker 0.15s infinite` + hyper-saturation |

The SVG filter defs are rendered as a hidden `0×0` SVG element. Filters are applied **only to the screenshot `<img>` element** — the dashboard UI is never affected. Each mode shows a contextual guidance message explaining the WCAG implications.

---

### Smart Remediation Bundler

New `⚡ Remediation Bundler` sidebar tab. Groups all violations by **rule ID** into actionable bundles:

**Effort model:**
```
critical / serious violations: 20 min per instance
moderate / minor violations:   2 min per instance

Total Time (individual): Σ(timePerFix × instanceCount) for each rule
Total Time (bundled):    Σ(timePerFix × 1) for each rule
Time Saved:              Total Individual − Total Bundled
```

Each bundle card shows:
- Instance count (`×N`)
- WCAG level + impact badge
- Estimated time cost
- **"⚡ Batch Fix with AI"** button → calls `POST /api/fix` with the representative violation → renders consolidated fix inline with copy support

The "Time Saved" figure also propagates upward to the KPI strip on the Dashboard tab.

---

### Schedule & Alerts

Controlled via React `useState` — new pipelines **prepend** to the list:

```typescript
setPipelines([{ url: newUrl, frequency, active: true }, ...pipelines]);
```

Supports Daily / Weekly / Monthly scheduling frequencies. In the current release, the frontend is a persistent UI layer; the backend cron stub at `0 0 * * *` would execute the actual scans in production.

---

### Export Center

**PDF Export**: Posts the current `report` object to `POST /api/report/pdf`. The backend renders a styled A4 PDF via Playwright and streams the binary back. The frontend creates an object URL and triggers a download.

**CSV Export**: Pure client-side. Maps `report.violations` to CSV rows (`ID, Rule, Severity, WCAG`) and triggers a data-URI download. No backend required.

---

## 6. Data Flow — End-to-End

```
User enters URL → clicks ▶ Run Audit
         │
         ▼
POST /api/audit { url, includeScreenshot: true, forceRescan: true }
         │
         ├─ MongoDB cache hit? → Return cached AuditReport
         │
         └─ Cache miss:
              │
              ├─ Playwright: launch Chromium → goto(url) → settle
              ├─ axe-core: inject + analyze → violations[]
              ├─ classifyWcag(tags) → wcagLevel + wcagCriteria
              ├─ safeBoundingBox(selector) → pixel coordinates
              ├─ page.screenshot() → base64 PNG
              │
              ├─ (async) storeAudit() → MongoDB audits
              ├─ (async) storeScanHistory() → MongoDB scanHistory
              │
              └─ Return AuditReport JSON
                       │
                       ▼
              setReport(report) in Zustand
                       │
                       ├─ score computed from violation weights
                       ├─ passedChecks = 82 − uniqueRuleIds.size
                       └─ KPI strip, violation list, inspector all re-render

User clicks "✦ Generate AI Fix" on a violation
         │
         ▼
POST /api/fix { violationId, selector, snippet, description, wcagCriteria, ... }
         │
         ├─ in-memory TtlCache hit? → Return immediately
         ├─ MongoDB fixes cache hit? → Return (+ populate memory cache)
         │
         └─ Cache miss:
              │
              ├─ withRetry(generateFix, { retries: 2 })
              │     └─ Gemini 2.5 Flash → raw JSON response
              │
              ├─ On quota error: fallbackFix() → template patch
              │
              ├─ (async) storeFix() → MongoDB fixes
              └─ Return FixResponse { suggestion: { title, rationale, patch, confidence } }
```

---

## 7. Environment Variables

**Backend** (`backend/.env`):

```env
# Required
GEMINI_API_KEY=your_google_gemini_api_key

# Optional overrides
PORT=8787
MONGO_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/accessibilityAuditor
```

Without `GEMINI_API_KEY`, AI fix and summary endpoints return a `500` with a descriptive error hint. All audit and PDF endpoints continue to work.

Without `MONGO_URI` (or when MongoDB is offline), the app **degrades gracefully** — audits still run, AI fixes still generate, but results are not persisted between sessions.

---

## 8. Running Locally

### Prerequisites

| Requirement | Version |
|---|---|
| Node.js | ≥ 18 |
| npm | ≥ 9 |
| Playwright Chromium | Auto-installed |
| MongoDB Atlas | Free tier cluster (optional) |

### Step 1 — Backend

```bash
cd backend
npm install

# Install Playwright Chromium binary
npx playwright install chromium

# Create environment file
echo "GEMINI_API_KEY=your_key_here" > .env
echo "MONGO_URI=your_mongodb_uri" >> .env

# Start development server (hot-reload)
npm run dev
# → Backend listening on http://localhost:8787
```

### Step 2 — Frontend

```bash
cd frontend
npm install

# Start Vite dev server
npm run dev
# → http://localhost:5173
```

### Step 3 — Open the app

Navigate to `http://localhost:5173`. The cinematic landing animates on load. Scroll or wait for the hero to reveal the dashboard. Enter any public URL in the topbar and click **▶ Run Audit**.

---

## 9. MongoDB Collections

| Collection | Key Fields | TTL | Notes |
|---|---|---|---|
| `audits` | `url`, `report`, `expiresAt` | 24 hours | Prevents duplicate Playwright scans for the same URL within one day |
| `fixes` | `key` (hash), `fix`, `expiresAt` | 7 days | Avoids burning Gemini quota on identical violation patterns |
| `scanHistory` | `url`, `score`, `violationCount`, `scannedAt` | Permanent | Powers historical trend sparklines |
| `sharedReports` | `id` (nanoid), `url`, `report`, `expiresAt` | 30 days | Auto-deletes via MongoDB TTL index |

All collections are created on first connection in `db.ts → getDb()`. Indexes are set up idempotently (`.catch(() => undefined)` prevents crashes on re-creation).

---

## 10. Scoring Algorithm

The compliance score (0–100) is computed identically in both the backend (`index.ts`, `pdf.ts`) and the frontend (`store.ts`):

```typescript
const weights = { critical: 10, serious: 5, moderate: 2, minor: 1 };
const penalty = violations.reduce((sum, v) => sum + (weights[v.impact] ?? 1), 0);
const score = violations.length === 0 ? 100 : Math.max(0, Math.round(100 - Math.min(penalty, 100)));
```

**Passed Checks** uses a separate formula based on unique rule violations:

```typescript
const uniqueRuleCount = new Set(violations.map(v => v.id)).size;
const passedChecks = Math.max(0, 82 - uniqueRuleCount);
// 82 is the approximate number of auditable axe-core rules
```

This value is computed **once** in `setReport()` and stored as immutable state. It never changes until the next scan runs.

---

## 11. Known Limitations & Notes

### MongoDB Connection
The `MONGO_URI` in `db.ts` contains a default Atlas URI for development. For production, **always override with your own cluster via the environment variable**. The default URI is rate-limited and may be rotated.

The `querySrv ECONNREFUSED` error in the terminal output is expected when MongoDB is not reachable — the backend degrades gracefully and all features continue working without persistence.

### Playwright / Chromium Memory
Playwright spawns a full Chromium process per request. Under heavy load, this consumes significant RAM (200–500MB per concurrent scan). For production, implement a browser pool or use a remote Playwright service.

### Gemini Rate Limits
Free-tier Gemini APIs have per-minute rate limits. The `withRetry` + `fallbackFix` chain handles transient quota errors gracefully, but sustained heavy usage will hit the fallback frequently. Consider upgrading to a paid Gemini API tier or caching aggressively.

### Empathy Simulator — SVG Filter Scope
The SVG `<feColorMatrix>` filters are applied via CSS `filter: url(#id)` on the screenshot `<img>` only. They do **not** affect the actual webpage in any iframe — the frontend shows a static screenshot, not a live embed. Navigate to the target website yourself and use a browser extension for live simulation.

### Schedule & Alerts — Persistence
The frontend pipeline list is in-memory React state. Refreshing the page resets it. For production, persist pipelines to MongoDB via the `POST /api/pipelines` backend route (stub available in the scheduling system) and fetch them on mount.
