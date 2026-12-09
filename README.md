# SolveIQ: AI-Powered Mathematical Intelligence Canvas & Workspace

[![CI Pipeline](https://github.com/vaibhav-aryaaa/maths-notes/actions/workflows/ci.yml/badge.svg)](https://github.com/vaibhav-aryaaa/maths-notes/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![React](https://img.shields.io/badge/Frontend-React%2019-61DAFB.svg?style=flat&logo=React&logoColor=black)](https://reactjs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688.svg?style=flat&logo=FastAPI&logoColor=white)](https://fastapi.tiangolo.com/)
[![Gemini](https://img.shields.io/badge/AI-Gemini%203.5%20Flash--Lite%20%7C%20Flash-blue.svg)](https://deepmind.google/technologies/gemini/)
[![Supabase](https://img.shields.io/badge/Database-Supabase%20%7C%20Postgres-3ECF8E.svg?style=flat&logo=Supabase&logoColor=white)](https://supabase.com/)

[**🚀 Live Application**](https://solveiq-two.vercel.app)

---

## What is SolveIQ?

**SolveIQ** is a full-featured, AI-native mathematical workspace that bridges digital handwriting, vector canvas sketching, and Large Multimodal Models (LMMs).

Unlike single-shot camera calculators (Photomath, Mathway) that treat math as a one-off scan from a phone lens, SolveIQ is built as an **active, persistent digital whiteboard**:

1. **Persistent Multi-Canvas Notebooks**: Organize equations, proofs, and lecture notes in folders, rather than throwing everything onto an ephemeral scratchpad.
2. **Tiered AI Intelligence**: Fast, low-latency parsing via Groq (`qwen/qwen3.8-27b` default, with Gemini `gemini-3.5-flash-lite` fallback) for instant math solutions, paired with on-demand procedural explanations and verification (`gemini-3.5-flash`) that only load when you need them.
3. **Conversational Math Co-Pilot (Vector)**: A streaming conversational assistant that maintains full context of your canvas formulas, assigned variables, and previous derivations.
4. **Offline-First Resilience & Cloud Sync**: Draw freely offline with instant IndexedDB local caching, seamless background cloud synchronization, and automatic guest-to-account notebook migration.

---

## Key Features

### 📁 1. Notebooks & Organization
* **Library Views (`/library`)**: Dedicated routes for **Library** (`/library`), **Recent** (`/library/recent`), **Favourites** (`/library/favorites`), and **Trash** (`/library/trash`), plus folders, global search, Grid and List layouts, account-persisted favourites, and per-user limits (200 notebooks, 20 folders).
* **Folders**: One level of folders to organise notebooks, courses, and research topics.
* **Trash & Soft-Delete**: Safe deletion lifecycle with dedicated Trash management for instant restoration or permanent deletion.
* **Read-Only Share Links**: Generate public share links (`/share/:id`) via `/share` to snapshot solved canvas images and result cards.

### 2. Mathematical Canvas Engine
* **Infinite Viewport**: 12,000 × 12,000 coordinate workspace with smooth pan, trackpad pinch zoom, touch gestures, and grid toggling.
* **Vector Pen System**: Specialized inking tools including **Pen**, **Fountain Pen**, **Marker**, and blend-aware **Highlighter** with custom stroke widths and opacities.
* **Continuous Gradient Color Picker**: Dynamic gradient selector alongside an adaptive dark/light mode palette.
* **Geometric Shapes**: Interactive drawing of lines, rectangles, circles, and arrows.
* **Multi-Modal Content**: Rich text boxes and image insertion supporting drag-and-drop, clipboard paste, and on-demand HEIC decoding.
* **Object Selection & Manipulation**: Marquee/lasso selection, drag repositioning, resize handles, and full **Copy / Paste / Duplicate (`Ctrl+C`, `Ctrl+V`, `Ctrl+D`)** with single-step undo.
* **Clean State UX**: Derived undo/redo engine that prevents jarring onboarding popups during active sketching sessions.

### 3. AI Solving Engine
* **Two-Tiered Fast / Detailed Split**:
  * **Fast Path (`/calculate`)**: Uses Groq `qwen/qwen3.8-27b` by default (or `gemini-3.5-flash-lite` when `SOLVER_PROVIDER=gemini`) to identify handwritten math, evaluate expressions, solve equations, and render interactive LaTeX answer cards in typically a couple of seconds. If Groq fails (for example, a rate limit), it falls back to Gemini when `GEMINI_API_KEY` is set.
  * **On-Demand Explanation Path (`/calculate/explain`)**: When expanding "View Thought Process", `gemini-3.5-flash` (`EXPLAIN_PROVIDER=gemini` by default) lazily generates structured step-by-step procedural derivations without slowing down the initial solve.
* **Answer Verification**: When you open the steps, the explanation model independently checks the fast answer and corrects the card if it was wrong.
* **Variable Dependency Memory**: Client-side agentic memory that tracks assignments (e.g. $x = 10 \implies 2x + y = 30$) across multiple equations.
* **Targeted Region Solving**: Solve tool with Rectangle or Lasso modes to isolate specific calculations on a crowded canvas.
* **Zero-Waste Guards**: Aborts execution with friendly alerts on empty selections or blank canvases to save API compute.
* **Evaluation**: Benchmarked against a 79-case evaluation set (`maths-note-be/evals/`) in [docs/eval-baseline.md](./docs/eval-baseline.md) (**93.7%** accuracy before verification, **97.5%** after). Note: handwriting cases are simulated (14 simulated, 1 real user crop) and were measured with Gemini (`gemini-3.5-flash-lite`) as the fast solver rather than the Groq default.

### 4. Vector: Conversational Math Co-Pilot
* **Context-Aware Sidebar**: Streaming chat assistant powered by Groq (`openai/gpt-oss-120b`).
* **Grounding in Session State**: Vector receives the full context of all active canvas variables, solved formulas, and history entries to answer questions like *"Why did we use the substitution method in step 2?"*.

### 5. Accounts, Sync & Guest Mode
* **Guest Mode**: Try the app instantly without an account. Includes a 5-solve limit (enforced in the browser), isolated `sessionStorage` persistence, and zero backend writes.
* **Seamless Migration**: Mid-session sign-up or sign-in automatically migrates guest strokes, answer cards, and camera offsets into a new notebook in the user's permanent account.
* **Full Authentication**: Supabase Auth (Email/Password + Google OAuth), password recovery, and secure JWKS token verification.
* **Cross-Device Sync**: IndexedDB local caching (`SolveIQHistoryDB` v3 and `solveiq_thumbnail_cache`) with background synchronization to Supabase PostgreSQL.

### 6. Production Engineering
* **PWA Optimization**: Service Worker with lazy-loaded WASM HEIC chunk, reducing initial install precache size by ~1.32 MB.
* **Route Code Splitting**: `React.lazy()` chunking on `/library`, `/share`, and `/reset-password` routes.
* **Security & Rate Limiting**: Global request size limits (8 MB) and per-IP endpoint rate limiting via `slowapi`.
* **Telemetry & Monitoring**: Optional Sentry error tracking and privacy-focused PostHog event analytics.
* **Testing Suite**: 120+ frontend tests (Vitest) and 21 backend tests (plus 8 eval normalizer tests); CI ([ci.yml](./.github/workflows/ci.yml)) runs lint, tests, and build for the frontend, and `ruff` and `pytest` for the backend.

---

## Architecture

```mermaid
flowchart TD
    User([User / Stylus]) -->|Draw / Sketch / Select| FE[React 19 Canvas Frontend]

    subgraph Client [Client Storage & Cache]
        FE <-->|Instant Offline Cache| IDB[(IndexedDB)]
        FE <-->|Guest State| SS[(sessionStorage)]
    end

    subgraph AI_Engine [AI Solving Pipeline]
        FE -->|Cropped Base64 + Variables| API_Calc["/calculate (FastAPI)"]
        API_Calc -->|Low-Latency OCR & Solve| FastSolver["Groq qwen/qwen3.8-27b / Gemini Flash-Lite (set by SOLVER_PROVIDER)"]
        FastSolver -->|LaTeX + Result JSON| API_Calc
        API_Calc -->|Render Answer Card| FE

        FE -.->|On-Demand Expand 'View Steps'| API_Explain["/calculate/explain (FastAPI)"]
        API_Explain -->|Procedural Step Derivation| GeminiExplain["Gemini 3.5 Flash"]
        GeminiExplain -->|Step Breakdown| API_Explain
        API_Explain -.->|Lazy Loaded Steps| FE
        API_Explain -.->|verify / correct| FE
    end

    subgraph Copilot_Engine [Conversational Co-Pilot]
        FE -->|Chat Query + Canvas Context| API_Copilot["/copilot (FastAPI)"]
        API_Copilot -->|Streaming Reasoning| GroqCopilot["Groq · openai/gpt-oss-120b"]
        GroqCopilot -->|SSE Stream| FE
    end

    subgraph Cloud_Backend [Cloud & Database Layer]
        FE <-->|JWT Authenticated Sync| API_Canvases["/canvases & /folders"]
        API_Canvases <-->|Notebooks & Folders CRUD| Postgres[(Supabase PostgreSQL / SQLite)]
        FE <-->|User Auth & OAuth| SupabaseAuth[Supabase Auth Service]
    end
```

---

## Tech Stack

| Layer | Technology | Version / Model | Purpose |
| :--- | :--- | :--- | :--- |
| **Frontend** | React | 19.x (`^19.2.5`) | Component UI architecture |
| **Build Tool** | Vite | 8.x (`^8.0.10`) | High-speed bundling & HMR |
| **Language** | TypeScript | 6.x (`~6.0.2`) | Type safety across models & events |
| **UI & Styling** | Tailwind CSS + Mantine | v4 (`^4.2.4`) / Mantine v9 (`^9.1.0`) | Styling, dialogs, color picker, notifications |
| **Inking Engine** | HTML5 Canvas + Custom Splines | Custom | Multi-tool vector stroke engine with pinch/pan |
| **Local Storage** | IndexedDB | `SolveIQHistoryDB` v3 + thumbnail cache | Offline-first canvas persistence & thumbnail cache |
| **Backend API** | FastAPI | Python 3.10+ | High-performance async REST API |
| **Fast Math AI** | Groq / Google Gemini | `qwen/qwen3.8-27b` (default) / `gemini-3.5-flash-lite` | Instant multimodal math OCR and calculation |
| **Explain AI** | Google Gemini | `gemini-3.5-flash` | On-demand procedural explanations & answer verification |
| **Co-Pilot AI** | Groq | `openai/gpt-oss-120b` | Contextual conversational math assistant |
| **Database & Auth** | Supabase | PostgreSQL 15 | Cloud notebooks, folders, and JWT auth |
| **PWA & Offline** | Vite PWA / Workbox | 1.3.x (`^1.3.0`) | Service worker caching & installable web app |
| **Testing** | Vitest + React Testing Library | 4.x (`^4.1.10`) | Unit and component testing suite |

---

## Getting Started

### Prerequisites
* **Node.js**: 20.19 or newer
* **Python**: 3.10 or newer
* **Google Gemini API Key**: [Get a Gemini API key](https://aistudio.google.com/)
* *(Optional)* **Supabase Project**: [Create a free Supabase project](https://supabase.com/) for cloud accounts & sync (the app runs 100% in Guest Mode without Supabase).
* *(Optional)* **Groq API Key**: [Get a Groq API key](https://console.groq.com/) for the Co-Pilot.

---

### 1. Backend Setup (`maths-note-be`)

1. Navigate to the backend directory:
   ```bash
   cd maths-note-be
   ```
2. Create and activate a Python virtual environment:
   ```bash
   python -m venv venv
   source venv/bin/activate  # On Windows: venv\Scripts\activate
   ```
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
5. Start the FastAPI server:
   ```bash
   uvicorn main:app --host 0.0.0.0 --port 8900 --reload
   ```

---

### 2. Frontend Setup (`maths-note-fe`)

1. Navigate to the frontend directory:
   ```bash
   cd maths-note-fe
   ```
2. Install npm dependencies:
   ```bash
   npm install
   ```
3. Configure environment variables:
   ```bash
   cp .env.example .env.local
   ```
4. Start the Vite development server:
   ```bash
   npm run dev
   ```
5. Open your browser at `http://localhost:5173`.

---

## Environment Variables Reference

### Frontend (`maths-note-fe/.env.local`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `VITE_API_URL` | **Yes** | `http://localhost:8900` | URL of the running FastAPI backend |
| `VITE_APP_KEY` | **Yes** | — | Shared secret header (`X-App-Key`) matching backend `APP_SECRET` |
| `VITE_SUPABASE_URL` | No | — | Supabase project URL (enables account sign-in & cloud sync) |
| `VITE_SUPABASE_ANON_KEY` | No | — | Supabase public anonymous API key |
| `VITE_SENTRY_DSN` | No | — | Sentry DSN for frontend crash reporting |
| `VITE_POSTHOG_KEY` | No | — | PostHog public project key for anonymous telemetry |
| `VITE_POSTHOG_HOST` | No | `https://us.i.posthog.com` | PostHog telemetry ingestion host |

> 💡 **Note**: If `VITE_SUPABASE_URL` is omitted, SolveIQ automatically runs in **Guest Mode**, allowing full canvas usage and local problem solving without requiring a database.

---

### Backend (`maths-note-be/.env`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `SERVER_URL` | No | `0.0.0.0` | Host address for the FastAPI Uvicorn server |
| `PORT` | No | `8900` | Port for the FastAPI Uvicorn server |
| `ENV` | No | `dev` | Runtime environment (`dev`, `prod`, `production`). In `dev`, enables debug logs, auto-reload, and `DEV_BYPASS_TOKEN`. Only `prod` / `production` enables Sentry |
| `APP_SECRET` | **Yes** | — | Shared gateway secret key verified on API requests (must match `VITE_APP_KEY`) |
| `GEMINI_API_KEY` | **Yes** | — | Google Gemini API key for multimodal solving |
| `DATABASE_URL` | No | SQLite (`shares.db`) | PostgreSQL connection string (e.g. Supabase DB URL) |
| `DB_PATH` | No | `shares.db` | File path for local SQLite database fallback when `DATABASE_URL` is unset |
| `SUPABASE_URL` | No | — | Supabase project URL for JWT JWKS token decoding |
| `SUPABASE_ANON_KEY` | No | — | Supabase API key for public key verification |
| `SUPABASE_PROJECT_ID` | No | Auto-derived | Supabase project reference ID for JWKS verification (auto-extracted from `SUPABASE_URL` or `DATABASE_URL` if omitted) |
| `DEV_BYPASS_TOKEN` | No | — | Static bearer token for local auth bypass during testing (active only when `ENV=dev`) |
| `GROQ_API_KEY` | No | — | Groq API key for Vision solving and `openai/gpt-oss-120b` Co-Pilot chat |
| `ALLOWED_ORIGINS` | No | `https://solveiq-two.vercel.app,http://localhost:5173,http://localhost:5174` | Allowed CORS origins |
| `SOLVER_PROVIDER` | No | `groq` | Math AI solver engine (`groq` or `gemini`). Groq's free tier has a daily token limit, and the app falls back to Gemini if Groq fails when `GEMINI_API_KEY` is set |
| `EXPLAIN_PROVIDER` | No | `gemini` | Model engine for step-by-step explanation and verification (`gemini` or `groq`). Defaults to `gemini` for independent checking against the fast solver |
| `GROQ_VISION_MODEL` | No | `qwen/qwen3.8-27b` | Model identifier for Groq vision solving |
| `GEMINI_MODEL_FAST` | No | `gemini-3.5-flash-lite` | Model identifier for fast math recognition (when using Gemini) |
| `GEMINI_MODEL_EXPLAIN` | No | `gemini-3.5-flash` | Model identifier for step-by-step reasoning (when using Gemini) |
| `MAX_NOTEBOOKS_PER_USER` | No | `200` | Maximum active (non-trashed) notebooks per user |
| `MAX_FOLDERS_PER_USER` | No | `20` | Maximum active (non-trashed) folders per user |
| `SENTRY_DSN` | No | — | Sentry DSN for backend exception tracking (enabled only when `ENV` is `prod` or `production`) |

---

## Project Structure

```
math-note/
├── .github/workflows/ci.yml    # GitHub Actions CI (frontend lint/test/build, backend ruff/pytest)
├── docs/                       # Evaluation baseline and design notes
├── LICENSE                     # MIT License
├── README.md                   # Project documentation
├── future.md                   # Feature exploration & roadmap
├── docker-compose.yml          # Container configuration
│
├── maths-note-fe/              # React 19 Frontend
│   ├── src/
│   │   ├── components/         # Reusable UI (DraggableResultCard, CopilotPanel, ColorPicker)
│   │   ├── data/               # Preset math onboarding examples
│   │   ├── hooks/              # Custom hooks (useSolveHistory)
│   │   ├── lib/                # AuthProvider.tsx, LibraryDataContext.tsx, thumbnailCache.ts, supabase.ts, liveCanvasPersistence.ts, analytics.ts
│   │   ├── screens/
│   │   │   ├── home/           # Main whiteboard canvas & hook architecture
│   │   │   ├── landing/        # Interactive landing page curtain
│   │   │   ├── library/        # Multi-notebook & folder workspace
│   │   │   ├── reset-password/ # Password recovery screen
│   │   │   └── share/          # Read-only snapshot viewer
│   │   ├── App.tsx             # Root router with Suspense code splitting
│   │   └── main.tsx            # Entry point with Sentry & PostHog init
│   ├── vite.config.ts          # Vite & PWA Workbox configuration
│   └── package.json
│
└── maths-note-be/              # FastAPI Python Backend
    ├── apps/
    │   ├── calculator/         # Fast solve & lazy explanation endpoints
    │   ├── canvases/           # Notebooks & folders CRUD routes
    │   ├── copilot/            # Streaming conversational chat routes
    │   ├── history/            # Canvas solve history endpoints
    │   └── share/              # Public share snapshot generation
    ├── evals/                  # 79-case math solver evaluation suite
    ├── tests/                  # Pytest backend API & database tests
    ├── auth.py                 # JWT validation & JWKS key provider
    ├── db.py                   # PostgreSQL / SQLite connection layer
    ├── rate_limiter.py         # Slowapi rate limiting
    ├── main.py                 # FastAPI application root & middleware
    └── requirements.txt
```

---

## Roadmap & Current Focus

See [future.md](./future.md) for upcoming architecture plans and exploratory features:

- [x] **Notebooks & Folders Workspace**
- [x] **Library Redesign & Views** (Library, Recent, Favourites, Trash routes, metadata-only cache, lazy thumbnails)
- [x] **Answer Verification** (Independent verification and answer correction on step expansion)
- [x] **Evaluation Set** (79-case benchmark suite and baseline report)
- [x] **Guest Mode Rework & Account Migration**
- [x] **Skip AI Call on Empty Selection**
- [x] **Copy / Paste / Duplicate Canvas Elements**
- [x] **PWA Precache Reduction & Route Splitting**
- [ ] **Dynamic 2D/3D Function Plotting** (Interactive curves & graphs via Plotly / Desmos)
- [ ] **Multi-Page PDF Note Export** (Formatted export of canvas, formulas, and derivations)
- [ ] **Apple Pencil Pressure & Stylus Dynamics** (`PointerEvent.pressure` sensitivity)
- [ ] **Realtime Multiplayer Collaboration** (Live co-editing via WebSockets / Supabase Realtime)

---

## Known Limits

* **Cold Starts**: Free-tier hosting means the first API request after idle can be slow while the server wakes up.
* **Groq Daily Quota**: Groq's free tier enforces a daily token limit (~200,000 TPD, ~85 image solves/day), mitigated by automatic fallback to Gemini when `GEMINI_API_KEY` is configured.
* **Guest Solve Cap**: The 5-solve guest limit is enforced client-side in the browser.
* **Handwriting Evaluation**: 14 of the 15 handwritten benchmark cases in `maths-note-be/evals/` are simulated handwriting fonts rather than real user strokes.

---

## Privacy & Data Policy

SolveIQ is designed with data minimization:
* **Guest Mode**: Stores nothing server-side. Guest drawings and solves stay in `sessionStorage` in your browser.
* **Signed-In Users**: Notebooks (strokes), thumbnails, and solve history (including `canvas_image` and `canvas_thumbnail` synced via `/history/sync`) are stored in the Supabase Postgres database and protected by per-user row-level security (`auth.uid()::text = user_id`). You can delete a notebook (soft delete to Trash, then permanent delete from Trash).
* **AI Providers**: The cropped image of the selected area is sent to the AI provider (Groq by default, Gemini for explanation/verification) to solve it. The `/calculate` endpoint itself processes the image in memory and does not write it to disk.
* **Telemetry**: Stroke coordinates and drawings are never sent to PostHog or Sentry. PostHog is diagnostic only and is off if `VITE_POSTHOG_KEY` is omitted.

---

## 📄 License

This project is licensed under the MIT License — see the [LICENSE](./LICENSE) file for details.

<p align="center">
  Built with ❤️ by <a href="https://github.com/vaibhav-aryaaa">Vaibhav Arya</a>
</p>