import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// Live build is served under rmkyc.aionioncapital.com/kycd/ (the parent Amplify
// app's rewrite). Local dev stays at the root so localhost links keep working.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/kycd/' : '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.PORT) || 5199,
    strictPort: false,
    proxy: {
      "/api": "http://localhost:3001",
      "/uploads": "http://localhost:3001",
    },
  },
}))
