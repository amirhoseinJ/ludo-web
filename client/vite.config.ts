import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const allowedHosts = ['ludo.amirhoseinj.ir', 'localhost', '127.0.0.1'];

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000,
    allowedHosts,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true
      }
    }
  },
  preview: {
    host: true,
    port: 3000,
    allowedHosts
  }
});
