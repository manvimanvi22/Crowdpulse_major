<div align="center">

# C R O W D P U L S E

### From crowd signals to confident decisions.

An intelligent crowd analytics and decision-support platform for venue operations.
Turn CCTV and video into explainable risk insights, recommended actions, and a live digital twin.

<br />

`VISION` &nbsp; / &nbsp; `RISK` &nbsp; / &nbsp; `RESPONSE`

<br />

[Project](#the-project) &nbsp; · &nbsp;
[Run locally](#run-locally)

</div>

---

## The project

CrowdPulse is a crowd analytics and decision-support platform for venue operations. It turns CCTV or uploaded video into zone-level crowd insights, a Dynamic Crowd Risk Score (DCRS), explainable alerts, and recommended actions—so operators get more than a people count.

| OBSERVE | ASSESS | RESPOND |
|:--|:--|:--|
| Detect people in video and measure crowd conditions by zone | Calculate risk and explain alerts using crowd and venue signals | Recommend actions and support what-if exploration and incident reporting |

The dashboard brings the results together in a live venue digital twin. People detection uses YOLO, with dense-crowd counting support; action recommendations use Gradient Boosting.

### The decision loop

```mermaid
sequenceDiagram
    participant Video as CCTV or uploaded video
    participant Analytics as Crowd analytics
    participant Risk as Risk and recommendations
    participant Operator as Operations dashboard

    Video->>Analytics: Video frames
    Analytics->>Risk: Zone-level crowd metrics
    Risk->>Operator: Risk score, explanation, and suggested actions
    Operator->>Risk: Review or what-if scenario
```

## Run locally

### Requirements

Install Python, Node.js, and npm. The API uses SQLite by default, so PostgreSQL and Redis are not required for local startup.

### 1. Start the backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**Windows PowerShell:** activate the environment with `.\.venv\Scripts\Activate.ps1` instead.

The backend creates its local data directory automatically. Optional settings can go in `backend/.env`; see [`.env.example`](.env.example).

### 2. Start the frontend

Open a second terminal from the repository root:

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

**Windows PowerShell:** run `$env:NEXT_PUBLIC_API_URL = "http://localhost:8000"` before `npm run dev`.

The dashboard runs at `http://localhost:3000`; the sign-in page is at `http://localhost:3000/login`.

### Demo accounts

The backend seeds these accounts for local walkthroughs:

| Username | Password | Role |
|:--|:--|:--|
| `tsp.operator` | `Operator@TS2026` | Operator |
| `tsp.admin` | `Admin@TS2026` | Admin |
| `stadium.ops` | `Stadium@TS2026` | Operator |

These are demo credentials only. Change them before deploying or handing the system over to a real venue.

<div align="center">

---

**CrowdPulse** &nbsp; · &nbsp; FastAPI + Next.js &nbsp; · &nbsp; YOLO + Gradient Boosting

</div>
