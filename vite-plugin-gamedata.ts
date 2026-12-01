import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * DEV ONLY. Serves the developer's own Hitman: Blood Money install under /gamedata/,
 * read-only, from the folder in HBM_PATH. Never active in `vite build`, so no game
 * data can end up in a production bundle.
 *
 *   GET /gamedata/__status          -> { ok, root }
 *   GET /gamedata/__list?dir=a/b     -> DirEntry[]
 *   GET /gamedata/<relative path>   -> raw file bytes
 */
export function gamedata(hbmPath: string | undefined): Plugin {
  return {
    name: "hbm-gamedata",
    apply: "serve",
    configureServer(server) {
      const root = hbmPath ? path.resolve(hbmPath) : undefined;
      const rootOk = !!root && fs.existsSync(root) && fs.statSync(root).isDirectory();
      if (!rootOk) {
        server.config.logger.warn(`[hbm-gamedata] HBM_PATH not set or not a directory; /gamedata disabled.`);
      }

      /** Resolve a client path inside root, or null if it escapes / is invalid. */
      const safeResolve = (rel: string): string | null => {
        if (!root || rel.includes("\0")) return null;
        const full = path.resolve(root, "." + path.sep + rel.replace(/[\\/]+/g, path.sep));
        const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
        if (full !== root && !full.toLowerCase().startsWith(rootWithSep.toLowerCase())) return null;
        return full;
      };

      const json = (res: import("node:http").ServerResponse, code: number, body: unknown) => {
        res.statusCode = code;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
      };

      server.middlewares.use("/gamedata", (req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        const url = new URL(req.url ?? "/", "http://localhost");
        let rel: string;
        try {
          rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
        } catch {
          return json(res, 400, { error: "bad path" });
        }

        if (rel === "__status") return json(res, 200, { ok: rootOk, root: rootOk ? path.basename(root!) : null });
        if (!rootOk) return json(res, 404, { error: "HBM_PATH not configured" });

        if (rel === "__list") {
          const dir = (url.searchParams.get("dir") ?? "").replace(/\\/g, "/");
          const full = safeResolve(dir);
          if (!full) return json(res, 403, { error: "forbidden" });
          try {
            const entries = fs.readdirSync(full, { withFileTypes: true }).map((d) => {
              const p = dir ? `${dir.replace(/\/+$/, "")}/${d.name}` : d.name;
              const isDir = d.isDirectory();
              return isDir
                ? { name: d.name, path: p, isDir }
                : { name: d.name, path: p, isDir, size: fs.statSync(path.join(full, d.name)).size };
            });
            return json(res, 200, entries);
          } catch {
            return json(res, 404, { error: "not found" });
          }
        }

        const full = safeResolve(rel);
        if (!full) return json(res, 403, { error: "forbidden" });
        fs.stat(full, (err, st) => {
          if (err || !st.isFile()) return json(res, 404, { error: "not found" });
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Content-Length", st.size);
          res.setHeader("Cache-Control", "no-store");
          if (req.method === "HEAD") return res.end();
          fs.createReadStream(full).pipe(res);
        });
      });
    },
  };
}
