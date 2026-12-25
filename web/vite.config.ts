import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const server = 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': server, '/sdk': server } },
  test: { environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}'] },
});
