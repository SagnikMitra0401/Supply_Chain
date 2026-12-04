import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The browser talks to the API through this proxy so requests stay same-origin
// (ADR 0008). A deployment uses a rewrite on the same origin for the same reason.
const API_TARGET = 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/ready': API_TARGET,
      '/api': API_TARGET,
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: ['test/**/*.test.js'],
          exclude: ['test/components/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'components',
          environment: 'jsdom',
          include: ['test/components/**/*.test.jsx'],
          setupFiles: ['./test/components/setup.js'],
        },
      },
    ],
  },
});
