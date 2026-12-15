import { defineConfig } from "vitest/config"
import { resolve } from "node:path"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": resolve("src") } },
  test: { environment: "node", include: ["tests/database/*.test.ts"], hookTimeout: 30000, testTimeout: 15000 }
})
