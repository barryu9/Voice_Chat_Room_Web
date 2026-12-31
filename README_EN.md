# Voice Chat Room

[中文](./README.md)

A lightweight real-time voice chat room with no account registration. Users enter with a nickname, browse channels, and only appear in the room grid after they actually join voice. The project focuses on stable voice transport, practical microphone processing, theme-aware UI, and simple administration for small groups.

## Features

- No registration: users are identified by FingerprintJS, with a local random ID fallback.
- Channel lobby: supports system channels and user-created channels with capacity limits, passwords, announcements, and admin configuration.
- Real-time voice: Mediasoup SFU transport; users appear in the room grid only after joining voice.
- Microphone processing: RNNoise denoise, browser echo cancellation, custom AGC, manual gain, peak limiting, voice threshold, and mute.
- Optional Tone.js vocal EQ shares the microphone AudioContext.
- A peak limiter follows manual gain and the optional voice changer.
- Sound effects: preference modal supports toggling and previewing notification sounds.
- Playback includes automatic speaker balancing, master volume and individual volume controls.
- Speaking state: server-side AudioLevelObserver drives speaking status for every user, including yourself.
- Appearance system: appearance style and primary color are independent. Built-in appearances include Night, Sunlight, Doodle, Blackout, Neon, Paper, Sea Salt, and Comic.
- Theme-aware UI: buttons, alerts, switches, sliders, speaking glows, and current-appearance indicators adapt to the selected theme.
- Admin panel: channel management, announcements, bans, kicks, and site settings.
- Deployment ready: Docker Compose, Nginx, and MongoDB configuration included.

## Tech Stack

**Frontend**

- React 18 + TypeScript + Vite
- TailwindCSS
- Zustand
- Socket.io-client
- mediasoup-client
- Tone.js

**Backend**

- Node.js + Express
- Socket.io
- Mediasoup 3.x
- Mongoose
- mongodb-memory-server fallback for local development

**Deployment**

- Docker + Docker Compose
- MongoDB
- Nginx

## Quick Start

Use Node.js 24 or a supported version from 22.18 onward. The first backend installation downloads the native mediasoup worker and the development MongoDB binary.

```bash
git clone https://github.com/barryu9/Voice_Chat_Room_Web.git voice-chat-room
cd voice-chat-room
npm ci
npm --prefix backend ci
npm --prefix frontend ci
npm run dev
```

Open [the app](https://127.0.0.1:5173) and [the health check](http://127.0.0.1:3001/health). Development servers listen on loopback by default. Without `MONGODB_URI` the development database is temporary. The bundled word filters are empty. Private `frontend/src/utils/blockedWords.ts` and `backend/src/utils/blockedWords.js` files take precedence.

Keep the development password and certificate local. To test on a LAN, change the password, install a trusted HTTPS certificate, configure `HOST` and `MEDIASOUP_LISTEN_IP`, set `MEDIASOUP_ANNOUNCED_IP` to a reachable LAN address and pass the desired `--host` to Vite.

## Audio Pipeline

```text
Microphone → browser AEC → optional RNNoise → optional vocal EQ → 85 Hz high-pass
           → automatic gain and soft gate → manual gain and mute → optional effects
           → peak limiting → Opus → mediasoup SFU → native <audio> per speaker
```

- Browser echo cancellation and application gain control default to on. The app requests that the browser disable its own noise suppression and automatic gain. If words cut out on speakers, try keeping AEC on and disabling RNNoise first.
- The controller measures floating-point samples before gain and targets about −24 dBFS with corrections between −16 and +20 dB. A longer hold reduces additional gating during brief AEC dips.
- The speaker menu includes automatic balancing. The listener attenuates loud streams using recent receive levels while respecting master volume, individual volume and mute. Native playback is limited to 100%, so very weak inputs need attention at the microphone.
- The SFU forwards media and monitors speaking status. Local preview recordings stay in the browser.

## Speaking State

The backend uses Mediasoup `AudioLevelObserver` to detect active speakers and broadcasts that state to room clients. The frontend no longer uses a separate local-only rule for your own card, so what you see matches what other users see.

When a user is speaking, the card shows:

- Avatar ripple
- Theme-aware card glow
- Green speaker icon next to the nickname

The card no longer scales while speaking.

## Appearance And Preferences

Both the login page and the channel page use the preference modal for appearance, primary color, and sound settings. Appearance controls the visual style, while primary color controls the accent color.

Built-in appearances:

- Night
- Sunlight
- Doodle
- Blackout
- Neon
- Paper
- Sea Salt
- Comic

Built-in primary colors:

- Red, yellow, blue, green, cyan, purple, pink, orange
- Custom color for dark appearances
- Custom color for light appearances

## Admin Panel

Admins can:

- Create, edit, and delete channels
- Configure capacity, passwords, and feature switches
- Publish and manage announcements
- Kick users
- Ban users
- Update site settings

Admin operations use a request-ACK pattern: the frontend waits for the backend acknowledgement before showing success feedback.

## Production Deployment

Read [the deployment guide](DEPLOY.md), back up the database and release the client and server together. The production build defaults to a same-origin Socket.IO proxy. Set `VITE_SOCKET_URL` at build time for a separate backend. The deployment scripts read `deploy.conf`.

Production layout:

```text
Internet
  -> Your reverse proxy / TLS
  -> Nginx container
     -> frontend static files
     -> backend host.docker.internal:3001
        -> Mediasoup RTP UDP/TCP 40000-49999
        -> MongoDB
```

Notes:

- The backend image uses `node:22-slim` with a matching Linux x64 worker. The build checks the archive version and digest.
- The Docker backend uses host networking and listens on `0.0.0.0:3001` by default. Restrict external access to signaling.
- Nginx binds to `127.0.0.1:8080` by default.
- WebRTC prefers UDP ports `40000-49999`. Check TCP firewall rules separately if you need the fallback transport.
- Frontend and backend WebSocket/API domains must be configured correctly in environment variables.

## Project Structure

| Directory | Responsibility |
| --- | --- |
| `frontend/src/components/` | Lobby, room, audio controls and administration |
| `frontend/src/hooks/` | Devices, preflight, calls and previews |
| `frontend/src/services/` | Audio processing, playback, WebRTC and signaling |
| `frontend/src/stores/` | Zustand state |
| `backend/src/socket/handlers/` | Sessions, rooms, media and moderation |
| `backend/src/mediasoup/` | Worker, routers, transports, producers, consumers and speaking status |
| `backend/src/services/` and `models/` | Application logic and MongoDB records |
| `docker/` and `mediasoup_release/` | Container configuration, Nginx and the Linux worker |
| `tests/` | DSP, server, browser and production smoke tests |

## Common Checks

Run from the project root. The browser tests use local Chrome, Edge or Chromium, a simulated microphone and isolated loopback services. Set `CHROME_PATH` if needed. See the [health report in Chinese](docs/HEALTH_CHECK.md) for the test methodology and remaining hardware checks.

```bash
npm test
npm run build
npm run test:browser
npm run test:production
```

## License

MIT
