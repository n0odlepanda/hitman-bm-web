import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import { gamedata } from "./vite-plugin-gamedata.ts";

export default defineConfig(({ mode }) => {
  // "" prefix: also load non-VITE_ vars. HBM_PATH stays server-side; it is never exposed to client code.
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [gamedata(env.HBM_PATH ?? process.env.HBM_PATH)],
    server: { host: "localhost" },
    test: { include: ["tests/**/*.test.ts"] },
  };
});
