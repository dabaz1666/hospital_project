# VisitMe

VisitMe connects hospitalized patients and their families with verified paid companions. This repository contains the new development foundation; it does not reuse the prototype source code.

## Architecture

- `frontend`: React and Vite, served by Nginx in Docker.
- `backend`: FastAPI API that validates requests and accesses Supabase.
- `supabase`: SQL schema and seed data for the shared cloud database.
- `docker-compose.yml`: runs the frontend and backend together.

The browser calls `/api`. Nginx forwards those requests to FastAPI, and FastAPI accesses Supabase. When DEMO_MODE=true, the project starts in demo mode with temporary in-memory data.

## Prerequisites

1. Install Docker Desktop and start it.
2. Install Git and choose VS Code or another team IDE.
3. Create a shared Supabase project for the team.

## Set up every team member's workspace

A complete workspace means that every teammate has the repository, editor, Docker environment, private configuration, and permissions required to run and update VisitMe on their own computer.

### Project owner checklist

1. Invite every teammate to `dabaz1666/hospital_project` on GitHub with write access.
2. Add every teammate to the `hospital visitme` project in Azure DevOps.
3. Invite the teammates who need database access to the Supabase project. Each teammate should obtain the project URL and secret key directly from Supabase. Do not send the secret key in ordinary chat or email.

### Teammate setup

Each teammate performs these steps on their own computer:

1. Install and start Docker Desktop.
2. Install Git and VS Code.
3. Clone the repository and enter its directory:

```bash
git clone https://github.com/dabaz1666/hospital_project.git
cd hospital_project
```

4. Create the private environment file:

```bash
cp .env.example .env
```

5. Add the shared Supabase project URL and their server-side secret key to `.env`:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SECRET_KEY=sb_secret_YOUR_SERVER_ONLY_KEY
DEMO_MODE=false
```

6. Build and run the whole project:

```bash
docker compose up --build
```

7. Verify the workspace:

```bash
curl http://localhost:8000/api/health
curl http://localhost:8000/api/visitors
```

Then open <http://localhost:3000>. A working workspace shows the visitors loaded from Supabase and can submit a visit request.

The `.env` file is private to each computer and must never be committed. The shared source code and Docker configuration are stored in GitHub; Supabase stores the shared data.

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
3. Open Project Settings, then API Keys, and copy the project URL and server-side secret key.
4. Create `.env` from `.env.example` and set:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SECRET_KEY=sb_secret_YOUR_SERVER_ONLY_KEY
DEMO_MODE=false
```

5. Rebuild with `docker compose up --build`.

The secret key is used only by the backend. Never place it in frontend code and never commit `.env`.

## Sign-in and visit requests

Register as a visitor or patient. If email confirmation is enabled, follow the email link and return to the login page. Supabase Auth stores the account. The browser receives an HttpOnly cookie valid until the access token expires. Sign in again after expiry. Set COOKIE_SECURE=true for HTTPS deployments. Demo mode uses temporary accounts and requests cleared on backend restart.

The profile screen follows the account role. Only a trusted administrator should set app_metadata.role to admin in Supabase. Public registration cannot grant admin access. Only patient accounts can request visits. Administrators see schedule summaries without clinical or contact fields.

Run backend tests with `cd backend && python -m unittest -v` after installing the backend requirements. The tests use demo data and mocked Auth responses.

## Personal profiles (AB#120)

For existing installations, run `supabase/migrations/120_profiles.sql` in the Supabase SQL editor before starting the updated API. Fresh installations already include the migration in `supabase/schema.sql`.

Each account has at most one record per profile type. The API takes ownership from the authenticated session. Visitors edit their own visitor profile and patients edit their own patient details. Administrators can use either form for their own account only. The public visitor directory is separate. Direct access to account profiles is disabled for browser roles.

GET returns `details: null` for a new profile. PUT replaces the complete form. Changing a saved visitor's age or gender flags the profile for customer service review. Further edits keep the flag until staff clear it through a trusted administrative process. This feature does not publish profiles or provide a staff review screen. Demo data lasts until the API restarts.

## API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `PUT` | `/api/me/visitor` | Load or save visitor details and weekly availability |
| `GET`, `PUT` | `/api/me/patient` | Load or save patient details |
| `POST` | `/api/auth/register` | Register a visitor or patient |
| `POST` | `/api/auth/login` | Sign in with email and password |
| `GET` | `/api/auth/session` | Check current user |
| `POST` | `/api/auth/logout` | Clear session |
| `GET` | `/api/health` | Verify API and configuration status |
| `GET` | `/api/visitors?hospital=...` | Read available companions |
| `GET` | `/api/visit-requests` | Read redacted schedule (admin) |
| `POST` | `/api/visit-requests` | Create a request (patient), return schedule summary |
| `GET` | `/api/visit-requests/mine` | Own requests or assigned confirmed visits |
| `POST` | `/api/visit-requests/{id}/confirm` | Confirm pending request (admin) |
| `POST` | `/api/visit-requests/{id}/cancel` | Cancel pending or confirmed request (owner or admin) |
| `GET` | `/api/visit-requests/{id}/patient` | Read matching patient details (approved visitor only) |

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


## Profile regression tests (AB#121)

Run the following from the project root with Python 3.12 and Node 20 or later. Use a Python virtual environment for the backend.

```sh
cd backend
python -m pip install -r requirements.txt
python -m unittest -v
cd ../frontend
npm ci
npm test
npm run build
```

The backend suite exercises the API with in-memory accounts and checks outgoing Supabase requests with a mock HTTP transport. The frontend suite renders both forms in jsdom with simulated API responses. Neither suite needs a Supabase key or writes patient data to a live database.

For a manual check, use separate test accounts and fictional data in a test environment.

1. Save a patient record. Edit the room, sign out and back in, and check that the new room and original language are present.
2. Sign in as another patient. Verify that the first patient's details are absent.
3. Save a visitor profile. Change availability and the rate, reload, and verify both changes without a new review warning.
4. Change age or gender. Check that the review warning appears beside Save and persists after signing in again.
5. After loading a saved form, simulate an offline connection and edit a field. Verify that the form keeps the edit and shows an error. Reconnect, retry and reload to confirm the change.

## Visit privacy and scheduling (AB#122)

Existing installations should apply `supabase/migrations/122_visit_privacy.sql` before deploying the updated backend to all instances. The shared project already has the migration. New installations use `supabase/schema.sql`. Existing overlaps cause the migration to roll back. Resolve them with the account owners before retrying.

A trusted operator must verify the directory identity and set the unique `visitors.account_id` to the matching Auth UUID. Never infer it from a name, email or phone. Sample visitors and legacy requests remain unlinked. The API derives the patient ID from the login. Save a patient profile with a matching hospital before booking. Confirmation requires that profile and a linked, verified visitor. A change of patient name or hospital requires a new booking, even if the name is later restored. A room edit stays visible under the existing approval. Cancel obsolete bookings to release their slots. Visitors can only read the current patient profile for a confirmed visit at the matching hospital until the visit ends. Cancellation, removing verification or changing the directory link blocks access. Patients use their own profile endpoint. Registration no longer copies department into Auth metadata. Existing Auth metadata is unchanged.

Schedule times use local hospital wall time in Israel. Pending and confirmed requests reserve half-open intervals, including across midnight. Adjacent visits are allowed. Concurrent overlaps return HTTP 409. Cancellation releases the slot. Profile details and weekly availability are written in one upsert. No client-side availability check is required for enforcing exclusivity.

Run `sh supabase/tests/122_isolated.sh` with Docker for an isolated PostgreSQL 16 concurrency and access test. It runs on synthetic records without project credentials. Use `python -m unittest` in backend for role and validation checks.

## Medical privacy regression checks (AB#123)

From the backend directory run `python -m unittest -v test_visit_privacy test_visits`. Synthetic Auth and PostgREST responses exercise the API role checks, identity forwarding, restricted schedule fields, error handling and cache headers. The demo suite checks booking and profile changes.

From the repository root run `sh supabase/tests/122_isolated.sh`. This also runs `123_privacy.sql` in the disposable database. It checks direct client permissions, revocation, account reassignment and the exact end of the visit in Israel local time. Do not run the SQL fixtures on a shared database.

### Task 124 – ביקורות ודירוגים

- בסביבת Supabase קיימת יש להחיל את `supabase/migrations/124_reviews.sql` לאחר migrations 120 ו־122. בהקמה נקייה, `supabase/schema.sql` כבר כולל אותה.
- מנהל מסמן ביקור מאושר שהתקיים והסתיים כ״הושלם״ במסך השלמת ביקורים. אי אפשר לסמן ביקור עתידי, ממתין או מבוטל כהושלם.
- חשבון המטופל/משפחה שהזמין ביקור שהושלם יכול לשלוח דירוג של 1–5 כוכבים וביקורת טקסט אופציונלית (עד 1,000 תווים). ביקורת אחת בלבד לכל ביקור, גם בבקשות מקבילות.
- המטופל/משפחה יכולים לעיין בפרופיל הביקורות של מבקר מאומת, והמבקר רואה את ביקורותיו בפרופיל שלו. ממוצע מחושב מהביקורות בפועל; כאשר אין ביקורות מוצג שאין דירוגים. דירוגי הדוגמה הישנים ברשימת המבקרים נשמרים עד לביקורת האמיתית הראשונה כדי לא למחוק נתונים קיימים. אין להציג מזהי מטופלים או פרטי ביקור בביקורות.
- בדיקות אוטומטיות: בתיקיית backend הפקודה `python -m unittest discover -v`; בתיקיית frontend הפקודות `npm test` ו־`npm run build`. בדיקת SQL מבודדת: מהשורש `sh supabase/tests/122_isolated.sh` (Docker נדרש; לא להריץ את קובץ הבדיקות על מסד הייצור).

### Task 125 – דיווח על חריגות (AB#125)

- התקנה קיימת: יש להחיל את `supabase/migrations/125_incident_reports.sql` לאחר 124. התקנה חדשה: `supabase/schema.sql` כבר כולל את המיגרציה.
- מטופל/בן משפחה שהזמין ביקור מאושר או שהושלם, וכן מבקר המשויך ומאושר לאותו ביקור, יכולים לדווח על אי התאמה או התנהגות לא הולמת. הדיווח פרטי ולא מתפרסם כביקורת. ניתן לפתוח פנייה אחת פתוחה לכל מדווח וביקור; פניות קודמות נשמרות.
- כתיבת הדיווח פותחת כרטיס שירות ומפעילה חסימת שחרור כספי נאמנות במסד הנתונים באותה טרנזקציה. המנהל/שירות הלקוחות רואה את הפניות במסך ״פניות שירות״, ומסיים בירור עם סיכום. חסימה מוסרת רק כשאין אף פנייה פתוחה על הביקור; פתיחת פנייה חדשה מחזירה את החסימה.
- ממשק מנהל המערכת נפתח בפניות שירות וכולל השלמת ביקורים בלבד; מסכי הפרופיל, הזמינות והרשימה האישיים נשארים אצל התפקידים המתאימים.
- אין כיום ספק תשלומים, חיובים או כספים אמיתיים מוחזקים. `can_release_visit_escrow(visit)` הוא תנאי מקדים לשחרור עתידי בלבד, לא ביצוע העברה. כאשר יפותח מנגנון תשלום, הוא חייב לנעול את אותה רשומת ביקור ולבדוק את החסימה כחלק מהטרנזקציה של אישור השחרור. אסור לטעון שהתבצעה הקפאה או העברה אצל ספק תשלומים שטרם חובר.
- הגישה לנתוני הדיווח מוגבלת למדווח עצמו ולמנהל; הממשק לא מחזיר מזהי חשבון או פרטים רפואיים. בדיקה: `python -m unittest discover -s backend -v`, `npm test` ו־`npm run build` מתוך frontend; וכן `sh supabase/tests/122_isolated.sh` מהשורש על PostgreSQL מבודד ב־Docker. לא להריץ את קובץ נתוני הבדיקה על מסד משותף.
