# FlashDrop — Client

React + Vite frontend for FlashDrop.

## Setup

```bash
npm install
cp .env.example .env   # point VITE_SIGNALING_URL at your signaling server
npm run dev
```

Runs at http://localhost:5173 by default. The dev server proxies nothing —
it talks directly to the signaling server over Socket.io using
`VITE_SIGNALING_URL`.

## Build

```bash
npm run build
npm run preview   # serve the production build locally
```

Deploy the `dist/` folder to Vercel (or any static host). Set
`VITE_SIGNALING_URL` as an environment variable at build time to point to
your deployed signaling server.

## Notes

- Camera QR scanning (`html5-qrcode`) requires HTTPS in production (or
  `localhost` while developing) — browsers block camera access on plain
  HTTP.
- File transfer is fully peer-to-peer over WebRTC; the signaling server
  only relays connection setup messages, never file bytes.
