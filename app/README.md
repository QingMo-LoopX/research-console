# research-console app

This directory contains the Next.js application.

## Local Development

```bash
cp ../.env.example .env.local
pnpm install
pnpm dev
```

Open `http://localhost:3107`.

## Useful Commands

```bash
pnpm test
pnpm exec tsc --noEmit
pnpm build
```

Runtime data is written outside the app source by default:

- `../data/调研存档/`
- `../data/收藏/`

Both are ignored by git.

