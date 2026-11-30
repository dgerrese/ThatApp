.DEFAULT_GOAL := help

# The dev containers run as this user so the SQLite database under ./data, and
# anything written into the bind-mounted tree, belong to whoever runs `make`
# rather than to root. Exported, so every recipe's compose call sees them.
export THAT_UID := $(shell id -u)
export THAT_GID := $(shell id -g)

COMPOSE := docker compose
# --build, for the same reason test-e2e uses it: `run` reuses a cached image, so
# a Dockerfile change silently does nothing until something forces a rebuild.
# That failure surfaces as an unrelated-looking permission error, because the
# stale image lacks the cache paths the `user:` mapping depends on. ~0.5s when
# the layers are cached; a confusing afternoon when they are not.
APP     := $(COMPOSE) run --build --rm --no-deps app
WEB     := $(COMPOSE) run --build --rm --no-deps web
# No `build:` key on this service — it runs a pulled image, so there is nothing
# to rebuild.
LINT    := $(COMPOSE) run --rm --no-deps lint

.PHONY: help up down install-web build-web image test-go test-race test-scripts test test-web test-e2e fmt lint-go lint-web lint tsc audit verify

help: ## Show this help
	@grep -E '^[a-z-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN{FS=":.*?## "}{printf "  %-12s %s\n", $$1, $$2}'

# --build for the reason above `APP :=`: a stale image has no air.
up: ## Start the dev stack
	$(COMPOSE) up --build

# -v drops the build and dependency caches, which is the point of it. It no
# longer takes the database: that lives in ./data on the host (CB#73).
down: ## Stop the dev stack and drop its caches (the database survives)
	$(COMPOSE) --profile e2e down -v

install-web: ## Install frontend dependencies into the web-node-modules volume
	$(WEB) npm ci

build-web: install-web ## Build the frontend into web/dist
	$(WEB) npm run build

# The stable release path, pushing to a throwaway registry
# inside the container instead of ghcr.io.
image: build-web ## Dry-run the release image build and push, stable path
	$(APP) sh scripts/release-image.sh 0000.01.1 localhost:5000/thatapp stable

test-go: ## Run the Go test suite
	$(APP) go test ./...

# Race-instrumented builds use their own cache keys, so this never evicts test-go's.
test-race: ## Run the Go test suite under the race detector
	$(COMPOSE) run --build --rm --no-deps app-race go test -race ./...

# The release workflow's shell scripts, under the container's busybox date and
# awk; the GitHub runner runs them under GNU's, which agree on everything used.
test-scripts: ## Test the release workflow's shell scripts
	$(APP) sh -c 'r=0; for t in scripts/*_test.sh; do sh "$$t" || r=1; done; exit $$r'

test: test-go test-race test-scripts test-web ## Run all tests

# Part of `verify`, through `test` above. Node runs the .ts directly under its
# own type stripping, so the suite carries no test dependency — the runner is
# the standard library. A test that needs `document` builds one from happy-dom
# (a dev dependency) inside its own file; node --test runs each file in its own
# process, so it reaches no other suite.
test-web: install-web ## Run the frontend unit tests
	$(WEB) node --test 'src/**/*.test.ts'

# --build, because `run` reuses a cached image: without it a bump to
# @playwright/test installs new packages into the node_modules volume while the
# image still carries the browsers the old version pinned.
#
# E2E_ARGS reaches `playwright test`, e.g. E2E_ARGS=--project=firefox. CI sets
# E2E_BUILD= to run the Playwright image it loaded instead of rebuilding it.
E2E_ARGS  ?=
E2E_BUILD ?= --build
test-e2e: ## Run the Playwright suite (starts its own disposable app, see CB#35)
	$(COMPOSE) --profile e2e rm --stop --force app-e2e
	$(COMPOSE) --profile e2e run $(E2E_BUILD) --rm playwright sh -c 'npm ci --no-audit --no-fund && npx playwright test $(E2E_ARGS)'; \
		status=$$?; $(COMPOSE) --profile e2e rm --stop --force app-e2e; exit $$status

fmt: install-web ## Format Go and frontend sources
	$(LINT) golangci-lint fmt
	$(WEB) npm run fmt

lint-go: ## Lint the Go sources
	$(LINT) golangci-lint run

lint-web: install-web ## Lint the frontend sources
	$(WEB) npm run lint

lint: lint-go lint-web ## Lint everything

tsc: install-web ## Type-check the frontend
	$(WEB) npx tsc --noEmit
	$(WEB) npx tsc --noEmit -p tsconfig.worker.json
	$(WEB) npx tsc --noEmit -p tsconfig.test.json

audit: ## npm audit in web/ and the e2e rig (not part of verify)
	$(WEB) npm audit
	$(COMPOSE) --profile e2e run --rm --no-deps playwright npm audit

verify: lint tsc test ## The full merge gate
	@echo "verify: OK"
