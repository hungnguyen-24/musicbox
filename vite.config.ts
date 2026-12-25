import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// @trace: REQ-010, REQ-013
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/three/examples/jsm/')) return 'three-addons';
          if (normalized.includes('/three/build/three.core')) return 'three-core';
          if (normalized.includes('/three/')) return 'three-vendor';
          if (
            normalized.includes('/react-dom/') ||
            normalized.includes('/react/') ||
            normalized.includes('/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (
            normalized.includes('/socket.io-client/') ||
            normalized.includes('/engine.io-client/')
          ) {
            return 'socket-vendor';
          }
          if (normalized.includes('/lucide-react/')) return 'ui-icons';
          if (normalized.includes('/qrcode/')) return 'qr-vendor';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
