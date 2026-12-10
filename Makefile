# Single verification entry point: lint + typecheck + tests + web build.
.PHONY: check lint typecheck test build dev
check: lint typecheck test build
lint:
	bunx biome check server web demo/board/update.ts demo/board/serve.ts
typecheck:
	bunx tsc --noEmit -p tsconfig.json
test:
	bun test server web
build:
	bunx vite build --config web/vite.config.ts --logLevel warn
