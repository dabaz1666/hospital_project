# VisitMe

VisitMe connects hospitalized patients and their families with verified paid companions. This repository contains the new development foundation; it does not reuse the prototype source code.

## Architecture

- `frontend`: React and Vite, served by Nginx in Docker.
- `backend`: FastAPI API that validates requests and accesses Supabase.
- `supabase`: SQL schema and seed data for the shared cloud database.
- `docker-compose.yml`: runs the frontend and backend together.

The browser calls `/api`. Nginx forwards those requests to FastAPI, and FastAPI accesses Supabase. When Supabase credentials are not configured, the project starts in demo mode with temporary in-memory data.

## Prerequisites

1. Install Docker Desktop and start it.
2. Install Git and choose VS Code or another team IDE.
3. Create a shared Supabase project for the team.

## First run in demo mode

```bash
cp .env.example .env
docker compose up --build
```

Open <http://localhost:3000>. The API health endpoint is available at <http://localhost:8000/api/health>.

Stop the project with:

```bash
docker compose down
```

## Connect the shared Supabase database

1. In Supabase, open the SQL Editor.
2. Run `supabase/schema.sql`.
3. Open Project Settings, then API, and copy the project URL and the server-side service-role key.
4. Create `.env` from `.env.example` and set:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_KEY
DEMO_MODE=false
```

5. Rebuild with `docker compose up --build`.

The service-role key is used only by the backend. Never place it in frontend code and never commit `.env`.

## Initial end-to-end flow

The home screen reads companions from `GET /api/visitors`. A user can choose a companion and submit a visit request to `POST /api/visit-requests`; the backend writes the request to Supabase. `GET /api/visit-requests` returns the saved requests.

## API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Verify API and configuration status |
| `GET` | `/api/visitors?hospital=...` | Read available companions |
| `GET` | `/api/visit-requests` | Read visit requests |
| `POST` | `/api/visit-requests` | Create a visit request |

Interactive API documentation is available at <http://localhost:8000/docs>.

## Team workflow

Every team member works on a separate branch and opens a pull request. Do not push development work directly to `main`. The complete branch and review rules are in `CONTRIBUTING.md`.

Example:

```bash
git checkout -b feature/123-create-visit-request
git add .
git commit -m "Add visit request flow AB#123"
git push -u origin feature/123-create-visit-request
```

## Agile responsibilities

The team must fill these roles before the first sprint:

| Responsibility | Team member |
| --- | --- |
| Scrum Master | To be assigned by the team |
| Product Owner | To be assigned by the team |

The Scrum Master documents daily scrums and retrospectives. The Product Owner documents sprint planning, the sprint goal, sprint backlog, and sprint review.

