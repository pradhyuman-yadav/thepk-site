# thepk.in

Personal site of Pradhyuman Yadav: daily AI news briefs, browser-based developer tools, an About page and a chat with a self-hosted language model. React 19 and Vite in the browser, a small Node server with no dependencies of its own in production.

The server (`server/`) serves the build, writes the title, description, share tags and readable text of each page into its HTML, and builds the sitemap, RSS feed and `llms.txt`. It is also the only part that talks to the Squidex CMS and the language model. The browser gets content from `/api/articles`, `/api/about` and `/api/chat/*` on the same site.

## Run

Needs Node 22 or newer.

```bash
npm ci
npm run dev      # http://localhost:3001, with /api requests sent to the live site
```

To run the production server locally:

```bash
npm run build
npm start        # http://localhost:3001
```

Without a CMS secret the server still starts. Pages made of articles then answer 503.

## Settings

All settings are read by the server when it starts. None are needed to build.

| Name | Purpose |
| --- | --- |
| `SQUIDEX_CLIENT_SECRET_FILE` | Path of the file that holds the CMS client secret |
| `SQUIDEX_CLIENT_ID`, `SQUIDEX_URL` | CMS client and address, if not the defaults |
| `LLM_API_URL` | Address of the language model backend. The chat is off without it |
| `LLM_API_KEY_FILE` | Path of the file that holds the backend's key |
| `PORT` | Port to listen on, 3001 by default |

Secrets are files on the server, mounted read-only into the container. Never put one in this repository, and never in a variable that starts with `VITE_`: Vite can copy those into the code every visitor downloads.

## Test

```bash
npm test         # Vitest: server, shared code and pages
npm run lint
```

Tests use fixtures and stand-in back ends, so they need no network and no secrets.

## Deploy

A push to `main` runs lint, tests and a build in GitHub Actions. If all pass, a webhook tells Portainer to rebuild the container from `docker-compose.yml`. The container listens on 3001 and is published on host port 3012 (`HOST_PORT` changes it). The folder with the secret files is `SECRETS_DIR`, and must contain `squidex_client_secret` and `llm_api_key`.
