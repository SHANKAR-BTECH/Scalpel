import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: { environment: "jsdom", setupFiles: ["./test/setup.ts"], testTimeout: 30_000, include: ["lib/**/*.test.ts", "components/**/*.test.tsx", "app/**/*.test.tsx", "test/**/*.test.ts"],
    // `pnpm coverage`: how much of the server code the unit tests run (lines, branches), as text and an HTML report.
    coverage: { provider: "v8", include: ["lib/**/*.ts", "app/**/*.ts"], exclude: ["lib/policies.generated.ts", "**/*.test.ts"], reporter: ["text-summary", "html"], reportsDirectory: "coverage" } },
});
