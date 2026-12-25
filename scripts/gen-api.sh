#!/bin/sh
# Regenerate the OpenAPI file and the TypeScript types after an API change.
set -e
cd "$(dirname "$0")/.."
.venv/bin/python backend/manage.py spectacular --file backend/openapi.yaml --validate --fail-on-warn
cd frontend && npm run -s gen:api
