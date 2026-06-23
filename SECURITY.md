# Security

## Secrets

Never commit real API keys. Keep secrets only in `app/.env.local`.

The repository ignores:

- `.env`
- `.env.local`
- `.env.*.local`
- `data/`
- `.next/`
- `node_modules/`

## Before Publishing

Run a secret scanner before publishing. At minimum, search for:

- populated environment assignments such as API-key variables with non-empty values
- private key headers
- bearer tokens
- provider token prefixes
- long opaque token-like strings

No output should indicate a real secret. If a test fixture intentionally constructs a token shape, build it from smaller string parts so push-protection tools do not mistake it for a live credential.
