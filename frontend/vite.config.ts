import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser's Host is kept, so Django's CSRF origin check also passes when Vite runs on another port.
    proxy: Object.fromEntries(
      ["/api", "/media"].map((path) => [path, { target: process.env.API_URL ?? "http://127.0.0.1:8000", changeOrigin: false }]),
    ),
  },
  test: { environment: "jsdom", globals: true },
});
