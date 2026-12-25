#!/bin/sh
# Fails when the OpenAPI file or the generated TypeScript types are out of date.
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(.venv/bin/python backend/manage.py spectacular --file "$tmp/openapi.yaml" --validate --fail-on-warn)
diff -u backend/openapi.yaml "$tmp/openapi.yaml"
(cd frontend && npx openapi-typescript "$tmp/openapi.yaml" -o "$tmp/schema.d.ts" >/dev/null)
diff -u frontend/src/api/schema.d.ts "$tmp/schema.d.ts"
