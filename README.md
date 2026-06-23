# research-console

`research-console` is a local Next.js research workspace for finding product and technology signals across GitHub, Hugging Face, Hacker News, Product Hunt, and X-style sources.

It is designed for one-person local use: run it on your machine, enter a research query, review results in a dense feed, and save useful items to local files.

## What Works Without API Keys

- Daily discovery can fetch public GitHub / Hacker News / Hugging Face style sources, subject to public endpoint availability and rate limits.
- GitHub works without a token, but GitHub rate limits unauthenticated requests.

## What Needs API Keys

- Active natural-language research needs one model provider:
  - Anthropic: `MODEL_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`
  - OpenRouter: `MODEL_PROVIDER=openrouter` and `OPENROUTER_API_KEY`
- Product Hunt needs `PRODUCT_HUNT_TOKEN`.
- X / xAI integration needs `XAI_API_KEY` when enabled by the relevant source path.

## Requirements

- Node.js 20+
- pnpm 10+

If pnpm is not installed:

```bash
corepack enable
corepack prepare pnpm@10.29.3 --activate
```

## Quick Start

```bash
git clone https://github.com/QingMo-LoopX/research-console.git
cd research-console/app
cp ../.env.example .env.local
pnpm install
pnpm dev
```

Open:

```text
http://localhost:3107
```

For active research, edit `app/.env.local` and fill either Anthropic or OpenRouter credentials.

## Environment Variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MODEL_PROVIDER` | Optional | `anthropic` by default; set `openrouter` to use OpenRouter. |
| `ANTHROPIC_API_KEY` | Required for Anthropic active research | Anthropic API key. |
| `ANTHROPIC_MODEL` | Optional | Defaults to `claude-sonnet-4-6`. |
| `ANTHROPIC_BASE_URL` | Optional | Custom Anthropic-compatible endpoint. |
| `OPENROUTER_API_KEY` | Required for OpenRouter active research | OpenRouter API key. |
| `OPENROUTER_BASE_URL` | Optional | Defaults to `https://openrouter.ai/api/v1`. |
| `OPENROUTER_MODEL` | Optional | Defaults to `openai/gpt-4o-mini`. |
| `GITHUB_TOKEN` | Optional | Raises GitHub API rate limits. |
| `PRODUCT_HUNT_TOKEN` | Optional | Enables Product Hunt source. |
| `XAI_API_KEY` | Optional | Enables xAI/X source paths when used. |
| `ARCHIVE_DIR` | Optional | Overrides archive output directory. |
| `FAVORITES_DIR` | Optional | Overrides pinned-items storage directory. |

## Commands

Run from `app/`:

```bash
pnpm dev
pnpm test
pnpm exec tsc --noEmit
pnpm build
```

## Project Layout

```text
research-console/
├── app/                  # Next.js app
│   ├── app/              # App Router pages and API routes
│   ├── components/       # UI components
│   ├── lib/              # server-side research, archive, and source logic
│   └── package.json
├── docs/                 # public release notes
├── .env.example          # environment template
├── LICENSE               # MIT license
└── README.md
```

## Data And Privacy

- Local runtime data is ignored by git.
- Do not commit `app/.env.local`.
- Search archives and pinned items are stored in `data/` by default.
- This public copy intentionally excludes internal task specs, agent handoff files, local logs, and historical review artifacts.

## License

MIT License.

## Known Notes

- The app is optimized for local use, not hosted multi-user SaaS.
- Product Hunt and some public sources can fail or rate-limit independently; the UI is designed to degrade per source.
- `pnpm build` may show a Tailwind config module-type warning. It does not block the build.
