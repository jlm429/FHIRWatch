import { defineConfig } from "vitest/config";
import policy from "./.coverage-thresholds.json" with { type: "json" };

export default defineConfig({
  test: {
    include: ["{apps,packages,tools}/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: [
        "apps/web/**/*.{ts,tsx}",
        "packages/*/src/**/*.ts",
        "tools/**/*.ts",
      ],
      exclude: [
        "**/.next/**",
        "**/*.d.ts",
        "**/*.{test,spec}.{ts,tsx}",
        "**/*.config.ts",
      ],
      thresholds: policy.thresholds,
    },
  },
});
