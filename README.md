<div align="center">

# CrowdPulse

### From crowd signals to confident decisions.

An intelligent crowd analytics and decision-support platform for venue operations.
Turn CCTV and video into explainable risk insights, recommended actions, and a live digital twin.

<br />

![Backend](https://img.shields.io/badge/API-FastAPI-009688?style=flat-square)
![Frontend](https://img.shields.io/badge/UI-Next.js-111827?style=flat-square)
![Vision](https://img.shields.io/badge/Vision-YOLO-7C3AED?style=flat-square)
![Decision support](https://img.shields.io/badge/Decision%20support-Gradient%20Boosting-2563EB?style=flat-square)

<br />

[Get started](#get-started) · [How it works](#how-it-works) · [Project map](#project-map) · [Documentation](#documentation)

</div>

---

## The idea

CrowdPulse is built for the moments when **counting people is not enough**. It combines crowd detection, zone-level analytics, and a Dynamic Crowd Risk Score (DCRS) to help control-room teams understand what is happening and what to do next.

| Observe | Understand | Respond |
|:--|:--|:--|
| Detect people in CCTV or video | Score risk by zone and explain alerts | Recommend actions and explore what-if scenarios |

The operations dashboard brings these signals together in a live venue digital twin, with incident reporting and video-analysis workflows.

## How it works

```mermaid
flowchart LR
    A[CCTV / video] --> B[People detection]
    B --> C[Zone analytics]
    C --> D[Dynamic Crowd Risk Score]
    D --> E[Explainable alerts]
    E --> F[Action recommendations]
    F --> G[Operations dashboard]
```

### Built around the workflow

- **Perception:** video-based people detection, with support for dense-crowd counting.
- **Risk:** zone metrics feed the Dynamic Crowd Risk Score and risk-level alerts.
- **Decision support:** recommendations pair suggested actions with explanations.
- **Operations:** a Next.js dashboard provides the digital twin, what-if simulation, and reports.
- **Access control:** JWT authentication supports operator and admin roles.

## Get started

### Requirements

- Python and Node.js
- npm

### 1. Start the API

From the repository root:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

On Windows PowerShell, activate the environment with:

```powershell
.\.venv\Scripts\Activate.ps1
```

The backend uses SQLite by default and creates its local data directory on startup. To customize settings, place a `.env` file in `backend/`; see the root [`.env.example`](.env.example).

### 2. Start the dashboard

In a second terminal, from the repository root:

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

In PowerShell, set the API URL before starting the dev server:

```powershell
$env:NEXT_PUBLIC_API_URL = "http://localhost:8000"
npm run dev
```

| Open | Address |
|:--|:--|
| Dashboard | [http://localhost:3000](http://localhost:3000) |
| Sign in | [http://localhost:3000/login](http://localhost:3000/login) |
| API docs | [http://localhost:8000/docs](http://localhost:8000/docs) |
| Health check | [http://localhost:8000/health](http://localhost:8000/health) |

### Demo access

The backend seeds demo control-room accounts for local walkthroughs:

| Username | Password | Role |
|:--|:--|:--|
| `tsp.operator` | `Operator@TS2026` | Operator |
| `tsp.admin` | `Admin@TS2026` | Admin |
| `stadium.ops` | `Stadium@TS2026` | Operator |

These are demo credentials only. Change them before deploying or handing the system over to a real venue.

## Project map

```text
CrowdPulse/
├── backend/   FastAPI API, analytics, and AI modules
├── frontend/  Next.js operations dashboard
├── edge/      Camera/video detection publisher
├── infra/     Docker Compose and Kubernetes resources
├── docs/      Architecture, algorithms, and demo guides
└── scripts/   Project document and presentation utilities
```

## Documentation

| Looking for | Start here |
|:--|:--|
| Project synopsis and viva preparation | [`docs/PANEL_PACK.md`](docs/PANEL_PACK.md) |
| Architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Demo walkthrough | [`docs/DEMO_CHECKLIST.md`](docs/DEMO_CHECKLIST.md) |
| Project plan | [`docs/LEVEL_A_25_DAY_PLAN.md`](docs/LEVEL_A_25_DAY_PLAN.md) |

## Technology

| Area | Tools |
|:--|:--|
| API | FastAPI, SQLAlchemy |
| Dashboard | Next.js, React |
| Computer vision | YOLO, OpenCV |
| Recommendations | Gradient Boosting |
| Data and messaging | SQLite by default; PostgreSQL and Redis supported in the Docker setup |

## License

MIT
