#!/bin/bash
# File: restart-ludo.sh
# Purpose: Rebuild and restart Ludo client and server services

set -e  # Exit immediately if a command exits with a non-zero status

echo "Stopping existing vite and tsx processes..."
pkill vite || echo "No vite process running."
pkill tsx || echo "No tsx process running."

echo "Building project..."
cd /opt/ludo || { echo "Directory /opt/ludo not found"; exit 1; }
npm run build

echo "Starting client..."
cd /opt/ludo/client || { echo "Client directory not found"; exit 1; }
nohup npx vite preview --host 127.0.0.1 --port 3000 > /var/log/ludo-client.log 2>&1 &
echo "Client started (PID: $!)"

echo "Starting server..."
cd /opt/ludo/server || { echo "Server directory not found"; exit 1; }
nohup npx tsx src/index.ts > /var/log/ludo-server.log 2>&1 &
echo "Server started (PID: $!)"

echo "All done. Logs available at:"
echo "  /var/log/ludo-client.log"
echo "  /var/log/ludo-server.log"

