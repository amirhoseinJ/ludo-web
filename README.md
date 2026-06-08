# Ludo Web

Real-time multiplayer Ludo built with React, TypeScript, Express, and Socket.IO. Players can create private rooms, add AI opponents, customize match rules, and reconnect to ongoing games.

## Features

- Private room creation and join-by-code flow
- Live multiplayer gameplay over Socket.IO
- Optional AI players
- Configurable rules for safe squares, stacking, exits, extra turns, chat, timers, and simulation mode
- Theme, sound effects, and music controls
- Session restore plus away/disconnect handling

## Tech Stack

- Client: React, TypeScript, Vite, Tailwind CSS, Zustand, Socket.IO client
- Server: Node.js, Express, Socket.IO, TypeScript

## Getting Started

### Prerequisites

- Node.js 18+ and npm

### Install dependencies

```bash
npm run install:all
```

### Run locally

```bash
npm run dev
```

- Client: `http://localhost:3000`
- Server: `http://localhost:3001`

### Build

```bash
npm run build
```

## Notes

- No environment variables are required for local development.
- For split frontend/backend deployments, set `VITE_SOCKET_URL` for the client.
- `ludostart.sh` is a deployment helper script that assumes the project lives at `/opt/ludo`.

## Project Structure

```text
client/   React + Vite frontend
server/   Express + Socket.IO backend
```

## Screenshots

### Gameplay board

![Gameplay board](./shot1.png)

### Home screen

![Home screen](./shot2.png)

### Game configuration

![Game configuration](./shot3.png)
