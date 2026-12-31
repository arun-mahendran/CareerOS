# CareerOS

**AI-powered career management and job discovery platform**

CareerOS brings job discovery, resume analysis, skill development, interview preparation and application tracking into one workspace.

[Live application](https://mycareeros.in) · [API](https://api.mycareeros.in)

## Features

### Candidate workspace

- Discover and filter job listings from official company job boards.
- Save jobs and follow companies for new opportunities.
- Create and manage resumes, and analyze them against career goals.
- Identify skill gaps and follow personalized learning roadmaps.
- Track applications, interview sessions and reminders.
- Ask the AI career assistant for guidance.
- Manage account settings, notifications and Premium access.

### Admin workspace

- Manage job sources and run synchronization.
- Monitor platform activity and payment records.
- Manage platform settings, including maintenance mode.

## Job Board Integrations

CareerOS retrieves real job listings from official company
job-board APIs.

| Provider | Integration |
| --- | --- |
| Greenhouse | Official job board API |
| Lever | Public postings API |
| Ashby | Public job board API |

### Job Synchronization

- Admin-managed company job sources
- Scheduled and manual synchronization
- Duplicate prevention using external job identifiers
- Job discovery timestamps
- Expired listing handling
- Notifications for followed companies
- Server-side search, filtering and pagination

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, TanStack Start, Vite, Tailwind CSS |
| Backend | Python, FastAPI, SQLAlchemy, Alembic |
| Database | PostgreSQL |
| AI | Google Gemini |
| Authentication | JWT and Google OAuth |
| Payments | Razorpay |
| Hosting | Vercel and Neon PostgreSQL |

## Architecture

```mermaid
flowchart LR
    U[Candidate or admin] --> W[React frontend]
    W --> A[FastAPI API]
    A --> D[(PostgreSQL)]
    A --> G[Google Gemini]
    A --> R[Razorpay]
    A --> J[Official job boards]
```

The frontend communicates with the API for authenticated workspace data. The backend enforces authorization, handles provider credentials and persists data in PostgreSQL. Job synchronization uses official Greenhouse, Lever and Ashby board APIs.

## Repository structure

```text
CareerOS/
├── frontend/       React application and frontend tests
├── backend/        FastAPI application, migrations and tests
└── README.md       Project overview
```

See [frontend setup](frontend/README.md) and [backend setup](backend/README.md) for detailed instructions.

## Local development

### Prerequisites

- Node.js 22.14 or newer and npm 10.9.2 or newer
- Python and PostgreSQL
- Optional provider credentials for Google sign-in, Gemini, Razorpay and email

### 1. Set up the backend

Run these commands from the repository root in PowerShell.

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Create a local PostgreSQL database and configure `backend/.env` using the [backend guide](backend/README.md). Set a strong, unique JWT secret and your local database connection. Configure optional integrations only if you need them.

Then run

```powershell
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

API documentation is available at [http://localhost:8000/docs](http://localhost:8000/docs).

### 2. Set up the frontend

In a second PowerShell terminal, from the repository root

```powershell
cd frontend
npm ci
```

Set `VITE_API_URL` in the frontend's local environment file to

```dotenv
VITE_API_URL=http://localhost:8000/api/v1
```

Start the frontend

```powershell
npm run dev
```

Open the address printed in the terminal. The development setup may use port 8080.

### 3. Synchronize job listings

Sign in with an authorized admin account, open **Job Sources**, add an official company board and test it before syncing.

For a single synchronization pass, run from the backend environment

```powershell
python -m app.worker --once
```

The backend also supports a continuous worker. For production, choose one scheduling strategy and avoid overlapping runs. See the backend guide for details.

## Configuration

Keep secrets in the backend environment or your hosting provider's secret settings.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `JWT_SECRET_KEY` | Token signing secret |
| `FRONTEND_URL`, `CORS_ORIGINS` | Allowed frontend origin settings |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google OAuth |
| `GEMINI_API_KEY` | Server-side AI integration |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Payment integration |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook signature verification |
| `VITE_API_URL` | Public frontend API base URL |

Never commit `.env` files or expose secrets through `VITE_` variables. Provider features require their corresponding configuration.

## Testing

From the frontend directory

```powershell
npm test
npx tsc --noEmit
npm run build
```

From the backend directory, with the virtual environment activated

```powershell
pytest tests
```

Some integration tests may require additional configuration. See [backend/README.md](backend/README.md) for live job-board tests and setup details.

## Deployment

Deploy the frontend and backend as separate services. Configure production environment variables on the hosting platform, run the required database migrations through your release process and point the frontend's `VITE_API_URL` at the API base URL.

Configure the production Google OAuth redirect URI and Razorpay webhook URL when those integrations are enabled. Use separate test and live payment credentials and verify checkout server-side.

## Security and operations

- Keep database credentials, signing keys and provider secrets on the server.
- Enforce role and Premium access checks in the API.
- Keep job requests paginated and return only the fields needed by each screen.
- Review repeated maintenance checks, polling and synchronization jobs when changing data-fetching behavior.
- Monitor database network transfer and compute usage after deployments.

## Author

**Arun Mahendran B**

CareerOS is an ongoing full-stack project focused on practical career tools, reliable integrations and responsive user experiences.
