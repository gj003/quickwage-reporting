#!/usr/bin/env sh
# Start HRMS + the reporting service for local development.
#   ./scripts/dev-hrms.sh          start (idempotent; fast after the first run)
#   ./scripts/dev-hrms.sh test     run the reporting unit tests in the container
#   ./scripts/dev-hrms.sh logs     follow reporting logs
# HRMS_DIR overrides where the HRMS repo lives (default: ../HRMS-nestjs).
set -eu

cd "$(dirname "$0")/.."
HRMS_DIR="${HRMS_DIR:-../HRMS-nestjs}"
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.hrms.yml"

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and retry." >&2
  exit 1
fi

[ -f .env ] || cp .env.example .env

case "${1:-up}" in
  up)
    (cd "$HRMS_DIR" && docker compose up -d)
    $COMPOSE up -d report_and_analysis
    echo "HRMS API:      http://localhost:3000/swagger"
    echo "Reporting API: http://localhost:3001/swagger  (Authorize with an HRMS access token)"
    ;;
  test)
    $COMPOSE exec -T report_and_analysis yarn test
    ;;
  logs)
    $COMPOSE logs -f report_and_analysis
    ;;
  *)
    echo "usage: $0 [up|test|logs]" >&2
    exit 2
    ;;
esac
