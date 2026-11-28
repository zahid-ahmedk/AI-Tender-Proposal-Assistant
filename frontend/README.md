# TenderIQ Frontend

React + TypeScript + Vite + Tailwind CSS 4 interface for the AI Tender & Proposal Assistant.

## Run locally

```
npm install
npm run dev      # http://localhost:3000
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the dev server on port 3000 |
| `npm run build` | Production build into `dist/` |
| `npm run lint` | Type-check with strict TypeScript |
| `npm test` | Run the unit tests |

## Configuration

Copy `.env.example` to `.env.local`. The frontend holds no AI provider keys;
all LLM calls happen in the FastAPI backend.

Design reference: `docs/design-system.md`.
