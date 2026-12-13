<div align="center">

<img src="docs/assets/banner.svg" alt="CrowdPulse: from crowd signals to confident decisions" width="100%" />

<br />

**A crowd count tells you what is happening. CrowdPulse tells you what to do about it.**

Turn CCTV and video into explainable risk scores, recommended actions, and a live digital twin.

<br />

![FastAPI](https://img.shields.io/badge/FastAPI-111111?style=flat-square&logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-111111?style=flat-square&logo=nextdotjs&logoColor=white)
![YOLOv8](https://img.shields.io/badge/YOLOv8-111111?style=flat-square)
![DM-Count](https://img.shields.io/badge/DM--Count-111111?style=flat-square)
![SQLite](https://img.shields.io/badge/SQLite-111111?style=flat-square&logo=sqlite&logoColor=white)

[The idea](#the-idea) · [Features](#features) · [Counting](#how-it-counts-people) · [Risk](#how-risk-is-scored) · [Run locally](#run-locally)

</div>

---

## The idea

Most crowd tools stop at a number. An operator still has to decide what it means.

CrowdPulse watches a video, measures each zone of the venue, scores the risk, explains the score in plain words, and suggests what to do next.

| Observe | Assess | Respond |
|:--|:--|:--|
| Count people and measure density and movement by zone | Score the risk and show what drove it | Recommend actions, test them, and write the report |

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

---

## Features

| Page | What it does |
|:--|:--|
| **Overview** | The whole venue on one screen, with a zone map that changes colour with risk |
| **Detection Proof** | The annotated video and the evidence behind every count |
| **Live Digital Twin** | Crowd, density and risk for each zone as they change |
| **Risk and Decisions** | Alerts with a recommended action for each |
| **Video Upload** | Analyse a recording, a live CCTV camera (RTSP), or a computer's webcam |
| **What-If Simulation** | Try a change, such as closing a gate, before doing it |
| **Analytics and Hotspots** | Trends, and the zones that keep getting crowded |
| **Incident Reports** | After-action reports, written by a local language model when one is available |

A notification tells you when a clip has finished, so you can work elsewhere while a long video runs.

---

## How it counts people

No single method suits every camera angle, so CrowdPulse uses two.

| Method | Best for |
|:--|:--|
| **Person detector** (YOLOv8) | Ordinary camera views and small to medium crowds. It also tracks movement. |
| **Density counter** (DM-Count) | Dense crowds, and wide or top-down shots where people are tiny |

In **auto** mode, the app samples a few frames and chooses. It uses the density counter for large crowds. For medium crowds, it also runs the person detector, and switches to the density counter if the detector finds far fewer people.

> Density counts are estimates, and that method does not follow individual people between frames.

---

## How risk is scored

Each zone gets a score from 0 to 100 from density against safe capacity, walking-speed drop, opposing movement, dense groups, exit pressure, and the event phase. The score is rule-based, so it can always be explained.

| Score | Band |
|:--|:--|
| Under 40 | **Low** |
| 40 to 59 | **Elevated** |
| 60 to 79 | **High**, an alert is raised |
| 80 and above | **Critical** |

Each alert lists the factors that pushed the score up. A Gradient Boosting model suggests the action.

---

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

For the best counting, also install the detector and the dense-crowd counter. They are optional in `requirements.txt`:

```bash
pip install ultralytics torch
```

Without them, the app still runs with a simpler built-in person detector.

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

| Username | Password | Role |
|:--|:--|:--|
| `tsp.operator` | `Operator@TS2026` | Operator |
| `tsp.admin` | `Admin@TS2026` | Admin |
| `stadium.ops` | `Stadium@TS2026` | Operator |

These are demo credentials only. Change them before deploying or handing the system over to a real venue.

### Optional settings

Put these in `backend/.env`.

| Setting | Default | What it does |
|:--|:--|:--|
| `COUNT_MODE` | `auto` | `auto`, `detect` (person detector only), or `density` (density counter only) |
| `DEMO_FRAME_STRIDE` | `4` | Analyse every Nth frame |
| `DEMO_MAX_FRAMES` | `90` | The most frames analysed per clip. Lower it for faster runs. |

Long 4K clips are heavy for a laptop. Shorter or 1080p clips run much faster. Browser notifications and the browser webcam need `localhost` or an `https` address.

---

More in [`docs/`](docs): [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Authentication](docs/AUTH.md) · [Database](docs/DATABASE.md) · [Dataset](docs/DATASET.md)

<div align="center">

**CrowdPulse** · FastAPI + Next.js · YOLO + DM-Count + Gradient Boosting

</div>
