# Starlink Jewels - Sales Broadcast Dashboard

A React + Vite frontend dashboard for managing and broadcasting jewellery products to Telegram channels.

## Project Overview

**Starlink Jewels - Sales Broadcast Dashboard**

Allows users to:
- Add/edit/delete products (with images, prices, details)
- Manage Telegram channels
- Send products to channels in bulk
- Schedule auto-send intervals
- Manage subscriber phone numbers per channel

## Architecture

- **Frontend**: React 18 + Vite, served on port 5000
- **Backend**: External API hosted at `https://telligrambot.onrender.com/api` (not in this repo)
- **API communication**: Via `src/api.js` — uses `VITE_API_BASE_URL` env var or falls back to the Render URL

## Development

```bash
npm run dev    # Start dev server on 0.0.0.0:5000
npm run build  # Build for production (outputs to dist/)
```

## Configuration

- `vite.config.js`: Configured for Replit (host: 0.0.0.0, port: 5000, allowedHosts: true)
- Backend URL: Set `VITE_API_BASE_URL` env var to override the default API endpoint

## Deployment

Configured as a static site deployment:
- Build command: `npm run build`
- Public directory: `dist`
