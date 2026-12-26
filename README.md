# Community issues

Residents post local problems, others support and discuss them, and whoever fixes one sends a photo.
Only the person who posted the issue can confirm that it is resolved.

## Run it on a Mac

You need Python 3.10 or newer and Node.js 22.12 or newer (`brew install python node`).
The Python that ships with macOS may be too old, so check `python3 --version`.

From this folder:

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
npm ci --prefix frontend
.venv/bin/python backend/manage.py migrate
.venv/bin/python backend/manage.py seed
```

Then start both servers, each in its own terminal:

```sh
.venv/bin/python backend/manage.py runserver
npm run dev --prefix frontend
```

Open http://localhost:5173.

## Demo accounts

Password for all of them: `demo-pass-2026`

| Username | Who they are |
|---|---|
| `asha`, `ravi`, `meera`, `imran` | residents |
| `greenward_party` | local party |
| `ward_officer` | government / public servant |

`ravi` owns the issue that is waiting for a decision (garbage near the market): log in as `ravi` to approve or decline it.

Demo accounts work only in development. With `DJANGO_DEBUG=0`, `seed` refuses to run and these accounts cannot log in.

Roles are chosen at sign-up and are not verified.

## The agent team

Tickets for this app are built by a team of agents in Claude Code. See `.claude/team/README.md`.

## Checks

```sh
.venv/bin/python backend/manage.py test backend
npm test --prefix frontend
npm run build --prefix frontend
scripts/check-api-types.sh
```

## Not ready for the internet

This version is for running on your own machine. `DEBUG` is on unless you set `DJANGO_DEBUG=0`, and there is no moderation. Before putting it online it needs at least a real `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0`, a server for uploaded photos, a shared cache for the request limits, and some way to moderate posts. Roles are chosen by each person and are not verified.

To start over, delete `backend/db.sqlite3` and `backend/media/`, then run `migrate` and `seed` again.
