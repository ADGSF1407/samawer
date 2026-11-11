PYTHON := backend/.venv/bin/python
NPM := npm

.PHONY: help setup test lint test-e2e test-playwright dev-api dev-web build docker backup clean

help:
	@echo "setup    Install backend and frontend dependencies"
	@echo "test     Run backend and frontend tests"
	@echo "lint     Run ruff and the TypeScript type check"
	@echo "test-e2e Run the live recovery flow against a throwaway API"
	@echo "test-playwright Run browser E2E against a throwaway API (builds first)"
	@echo "dev-api  Run the Flask development server on port 5001"
	@echo "dev-web  Run the Vite development server on port 5173"
	@echo "build    Build the frontend into frontend/dist"
	@echo "docker   Build and start the Compose stack"
	@echo "backup   Snapshot the SQLite database into backups/"
	@echo "clean    Remove caches and build artifacts"

setup:
	python -m venv backend/.venv
	cd backend && .venv/bin/python -m pip install -e ".[dev]"
	cd frontend && $(NPM) install --no-audit --no-fund

test:
	cd backend && .venv/bin/python -m pytest
	cd frontend && $(NPM) test

lint:
	cd backend && .venv/bin/python -m ruff check .
	cd backend && .venv/bin/python -m ruff format --check .
	cd frontend && $(NPM) run typecheck

test-e2e:
	cd backend && SAMAWER_SECRET_KEY=e2e-secret SAMAWER_DATABASE=/tmp/samawer-e2e.db .venv/bin/python -m samawer & \
	api_pid=$$!; \
	trap "kill $$api_pid 2>/dev/null; rm -f /tmp/samawer-e2e.db*" EXIT; \
	for i in $$(seq 1 30); do \
		curl -fsS http://127.0.0.1:5001/health >/dev/null 2>&1 && break; \
		sleep 1; \
	done; \
	cd frontend && SAMAWER_API=http://127.0.0.1:5001 $(NPM) run test:e2e

test-playwright:
	cd frontend && $(NPM) run build && $(NPM) run test:playwright

dev-api:
	cd backend && .venv/bin/python -m samawer

dev-web:
	cd frontend && $(NPM) run dev

build:
	cd frontend && $(NPM) run build

docker:
	docker compose up --build

backup:
	mkdir -p backups && \
	id=$$(docker ps -q --filter "label=com.docker.compose.project=samawer" --filter "label=com.docker.compose.service=samawer") && \
	if [ -z "$$id" ]; then echo "samawer container is not running; run 'make docker' first" >&2; exit 1; fi && \
	docker exec $$id python -c "import sqlite3; src = sqlite3.connect('/data/samawer.db'); dst = sqlite3.connect('/tmp/samawer-backup.db'); src.backup(dst); dst.close(); src.close()" && \
	stamp=$$(date +%Y%m%d-%H%M%S) && \
	docker cp $$id:/tmp/samawer-backup.db backups/samawer-$$stamp.db && \
	docker exec $$id rm -f /tmp/samawer-backup.db && \
	$(PYTHON) -c "import sqlite3, sys; con = sqlite3.connect(sys.argv[1]); result = con.execute('PRAGMA integrity_check').fetchone()[0]; con.close(); sys.exit(0 if result == 'ok' else 1)" backups/samawer-$$stamp.db && \
	find backups -name 'samawer-*.db' -mtime +30 -delete

clean:
	find . -type d \( -name __pycache__ -o -name .pytest_cache -o -name .ruff_cache -o -name .vite \) -prune -exec rm -rf {} +
	rm -f backend/.coverage
	rm -rf frontend/dist
