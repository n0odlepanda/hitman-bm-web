import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import { gamedata } from "./vite-plugin-gamedata.ts";

export default defineConfig(({ mode }) => {
  // "" prefix: also load non-VITE_ vars. HBM_PATH stays server-side; it is never exposed to client code.
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [gamedata(env.HBM_PATH ?? process.env.HBM_PATH)],
    server: { host: "localhost" },
    // Tests on the real install read HBM_PATH; pass it through from .env.local (skipped if absent, e.g. in CI).
    test: { include: ["tests/**/*.test.ts"], env: env.HBM_PATH ? { HBM_PATH: env.HBM_PATH } : {} },
  };
});
