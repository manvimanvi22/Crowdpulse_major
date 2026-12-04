<div align="center">

# C R O W D P U L S E

### THE CONTROL ROOM, BEFORE THE CROWD

**See pressure building. Understand the signal. Choose what happens next.**

CrowdPulse turns venue video into a shared operational picture: zone-level crowd insight,
explainable risk, and recommended next steps.

<br />

`VISION` &nbsp; / &nbsp; `RISK` &nbsp; / &nbsp; `RESPONSE`

<br />

[01 — System brief](#01--system-brief) &nbsp; · &nbsp;
[02 — Decision loop](#02--decision-loop) &nbsp; · &nbsp;
[03 — Launch locally](#03--launch-locally) &nbsp; · &nbsp;
[04 — Inside the repo](#04--inside-the-repo)

</div>

---

## 01 / System brief

> **The problem:** a crowd count on its own does not tell an operator whether a zone is becoming risky or what action could help.
>
> **The response:** CrowdPulse connects detection, zone analytics, a Dynamic Crowd Risk Score (DCRS), and action recommendations in one venue operations dashboard.

| INPUT | SIGNAL PROCESSING | CONTROL-ROOM VIEW |
|:--|:--|:--|
| CCTV or uploaded video | People detection and zone-level analytics | Live digital twin and crowd metrics |
| Venue and camera context | DCRS, forecasts, and alert explanations | Risk alerts, recommended actions, and reports |
| Operator questions | What-if simulation | A clearer basis for decisions |

### The system at a glance

| `01` Observe | `02` Assess | `03` Act |
|:--|:--|:--|
| YOLO-based people detection; dense-crowd counting support | Zone metrics feed risk scoring and explainable alerts | Gradient Boosting recommendations, what-if tools, and incident reporting |

## 02 / Decision loop

The product is designed around the operator's loop—not just the model's output:

```mermaid
sequenceDiagram
    participant V as Video / venue
    participant P as Perception
    participant R as Risk engine
    participant D as Decision support
    participant O as Operator dashboard

    V->>P: Frames and venue context
    P->>R: Crowd observations by zone
    R->>D: Risk level and alert explanation
    D->>O: Suggested actions
    O-->>D: What-if question or operator review
    D-->>O: Recommendation and report context
```

**What the operator gets:** a digital twin view of the venue, zone-level crowd conditions, risk alerts with explanations, suggested actions, and tools to explore scenarios and document incidents.

## 03 / Launch locally

### You will need

Python, Node.js, and npm installed. The API uses SQLite by default; local startup does not require PostgreSQL or Redis.

### Terminal A — API

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**Windows PowerShell:** activate the environment with `.\.venv\Scripts\Activate.ps1` instead.

The backend creates its local data directory when settings load. Optional settings are read from `backend/.env`; use the root [`.env.example`](.env.example) as a reference.

### Terminal B — dashboard

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

**Windows PowerShell:** run `$env:NEXT_PUBLIC_API_URL = "http://localhost:8000"` before `npm run dev`.

| OPEN THE CONSOLE | ADDRESS |
|:--|:--|
| Dashboard | [localhost:3000](http://localhost:3000) |
| Sign-in screen | [localhost:3000/login](http://localhost:3000/login) |
| Interactive API docs | [localhost:8000/docs](http://localhost:8000/docs) |
| API health | [localhost:8000/health](http://localhost:8000/health) |

<details>
<summary><strong>Local demo sign-in accounts</strong></summary>

The backend seeds these accounts for local walkthroughs:

| Username | Password | Role |
|:--|:--|:--|
| `tsp.operator` | `Operator@TS2026` | Operator |
| `tsp.admin` | `Admin@TS2026` | Admin |
| `stadium.ops` | `Stadium@TS2026` | Operator |

Demo credentials are not for deployment. Change them before any real venue handover.

</details>

## 04 / Inside the repo

| AREA | WHAT LIVES HERE |
|:--|:--|
| [`backend/`](backend/) | FastAPI application, APIs, persistence, analytics, and AI modules |
| [`frontend/`](frontend/) | Next.js operator dashboard |
| [`edge/`](edge/) | Camera/video detection publisher |
| [`infra/`](infra/) | Docker Compose and Kubernetes resources |
| [`docs/`](docs/) | Architecture, algorithms, project plans, and demo guides |
| [`scripts/`](scripts/) | Verification, benchmarking, and project-document utilities |

### Reference shelf

| NEED A... | OPEN |
|:--|:--|
| Project synopsis and presentation pack | [`docs/PANEL_PACK.md`](docs/PANEL_PACK.md) |
| System architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Demo run-through | [`docs/DEMO_CHECKLIST.md`](docs/DEMO_CHECKLIST.md) |
| Project schedule | [`docs/LEVEL_A_25_DAY_PLAN.md`](docs/LEVEL_A_25_DAY_PLAN.md) |

<div align="center">

---

**CrowdPulse** &nbsp; · &nbsp; FastAPI + Next.js &nbsp; · &nbsp; YOLO + Gradient Boosting

</div>
