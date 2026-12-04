import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API_TARGET = process.env.API_PROXY_TARGET ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Same-origin in dev: the browser only talks to Vite, which forwards /api to Express.
    // No CORS needed, and the session cookie is first-party.
    proxy: {
      "/api": { target: API_TARGET, changeOrigin: false },
    },
  },
});
