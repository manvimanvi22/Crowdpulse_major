<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/crowdpulse-logo-dark.png">
  <img src="docs/assets/crowdpulse-logo-light.png" alt="CrowdPulse" width="400">
</picture>

<br />

**From crowd signals to confident decisions.**

Crowd analytics and decision support for venue control rooms.<br />
Turn CCTV and video into explainable risk scores, recommended actions and a live digital twin.

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/stack-dark.svg">
  <img src="docs/assets/stack-light.svg" alt="Python, FastAPI, Next.js, YOLO, Gradient Boosting" width="680">
</picture>

[Overview](#overview) &nbsp;·&nbsp; [How it works](#how-it-works) &nbsp;·&nbsp; [Features](#features) &nbsp;·&nbsp; [Quick start](#quick-start) &nbsp;·&nbsp; [Documentation](#documentation)

</div>

<br />

## Overview

Most crowd tools stop at a head count. CrowdPulse goes further: it reads video from a camera or an upload, works out what is happening **in each zone of the venue**, scores the risk, explains why, and suggests what the operator should do next.

| Observe | Assess | Respond |
|:--|:--|:--|
| Detect and track people, count dense crowds, and measure each zone | Score risk from density, speed, flow and venue signals, and explain every alert | Recommend actions, test what-if scenarios and write incident reports |

## How it works

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#e8f5ee','primaryBorderColor':'#127785','primaryTextColor':'#17444a','lineColor':'#127785','fontFamily':'ui-sans-serif, system-ui'}}}%%
flowchart LR
    A[CCTV or video] --> B[Detect and track people]
    B --> C[Zone analytics]
    C --> D[Risk score and explanation]
    D --> E[Recommended actions]
    E --> F[Digital twin, alerts and reports]
```

<details>
<summary><b>What each step does</b></summary>

<br />

| Step | What happens |
|:--|:--|
| Detect and track | YOLO finds people in each frame. A tracker follows them, and an ID clean-up step merges broken tracks so each person is counted once. Very dense scenes use a density-map counter (DM-Count). |
| Zone analytics | People are assigned to venue zones. Density, speed and flow direction are measured per zone. |
| DCRS risk score | The Dynamic Crowd Risk Score (0 to 100) combines density, speed drop, opposing flow, exit pressure, forecast and more. |
| Explanation | Each score shows which signals pushed it up, so an alert is never a black box. |
| Recommended actions | A Gradient Boosting model suggests actions with a confidence value. A safety layer blocks unsafe ones, such as closing the last exit. |
| Twin, alerts, reports | Results appear on a live venue map, in alerts, and in after-action incident reports. |

</details>

## Features

| Feature | What it does |
|:--|:--|
| **Detection proof** | See the video with detections drawn on it, as evidence behind every count. |
| **Live digital twin** | A zone-by-zone venue view with crowd, density and risk. |
| **Risk and decisions** | Why each zone scores what it does, and what to do about it. |
| **What-if simulation** | Try exit closures, weather and VIP movement before they happen. |
| **Live cameras** | Connect CCTV streams, or use a laptop webcam from the browser. |
| **Analytics and hotspots** | Density, risk and people-count trends, with hotspot ranking. |
| **Incident reports** | After-action reports built from real analysis runs. |
| **Secure access** | Sign-in with roles for operators and admins. |

<details>
<summary><b>Risk bands</b></summary>

<br />

| DCRS | Band | Meaning |
|:--|:--|:--|
| 0 to 39 | Green | Normal |
| 40 to 59 | Yellow | Watch |
| 60 to 79 | Orange | Act soon |
| 80 to 100 | Red | Act now |

The score is built from eleven signals. See the [DCRS algorithm](docs/DCRS_ALGORITHM.md) for the full list.

</details>

## Quick start

You need Python, Node.js and npm. The API uses SQLite by default, so no database setup is needed.

**1. Start the backend**

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**2. Start the frontend** (in a second terminal)

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

Then open **http://localhost:3000**. The API docs are at http://localhost:8000/docs.

<details>
<summary><b>Windows (PowerShell)</b></summary>

<br />

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```powershell
cd frontend
npm install
$env:NEXT_PUBLIC_API_URL = "http://localhost:8000"
npm run dev
```

</details>

<details>
<summary><b>Demo accounts</b></summary>

<br />

The backend creates these accounts for local walkthroughs.

| Username | Password | Role |
|:--|:--|:--|
| `tsp.operator` | `Operator@TS2026` | Operator |
| `tsp.admin` | `Admin@TS2026` | Admin |
| `stadium.ops` | `Stadium@TS2026` | Operator |

These are demo credentials only. Change them before deploying or handing the system to a real venue.

</details>

<details>
<summary><b>Settings</b></summary>

<br />

Optional settings go in `backend/.env`. See [`.env.example`](.env.example) for the list.

</details>

## Tech stack

| Layer | Tools |
|:--|:--|
| Frontend | Next.js, React, TypeScript |
| Backend | FastAPI, SQLAlchemy, SQLite (PostgreSQL ready) |
| Vision | YOLO, OpenCV, DM-Count |
| Decisions | DCRS risk engine, Gradient Boosting (scikit-learn) |

<details>
<summary><b>Project structure</b></summary>

<br />

```text
backend/    FastAPI app: API routes, vision, risk, decisions, simulation, reports
frontend/   Next.js control room console
edge/       Edge detector container
infra/      Docker Compose and Kubernetes files
docs/       Architecture, API, algorithm notes and project documents
```

</details>

## Documentation

| | |
|:--|:--|
| [Architecture](docs/ARCHITECTURE.md) | Layers, components and data flow |
| [API](docs/API.md) | REST and WebSocket endpoints |
| [DCRS algorithm](docs/DCRS_ALGORITHM.md) | How the risk score is calculated |
| [Action recommender](docs/ML_RECOMMENDER.md) | Why Gradient Boosting was chosen |
| [Authentication](docs/AUTH.md) | Sign-in and roles |
| [Database](docs/DATABASE.md) | Tables and storage |
| [Future scope](docs/FUTURE_SCOPE.md) | What comes next |

<br />

<div align="center">

<sub>CrowdPulse &nbsp;·&nbsp; FastAPI + Next.js &nbsp;·&nbsp; YOLO + Gradient Boosting</sub>

</div>
