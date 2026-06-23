# 2026-06-23 · Public Download Prep

## Summary

Prepared this repository as a clean public-download copy.

## Scope

- Included runnable app source under `app/`.
- Excluded internal task specs, handoff files, dispatch scripts, local logs, historical review artifacts, generated files, local env files, and runtime data.
- Updated public setup documentation.
- Updated environment template for clone-based usage.

## Verification

- Secret-shape scan: no matches.
- `pnpm test`: passed.
- `pnpm exec tsc --noEmit`: passed.
- `pnpm build`: passed with only the known Tailwind config module-type warning.
