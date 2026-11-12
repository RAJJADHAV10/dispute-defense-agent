import express, { type Express } from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Root health checks for cloud deployment probes
app.get("/healthz", (_req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/api/healthz", (_req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use("/api", router);

// Serve frontend static assets if built in monorepo
const staticCandidates = [
  path.resolve(process.cwd(), "artifacts/dispute-defense-agent/dist/public"),
  path.resolve(import.meta.dirname, "../../dispute-defense-agent/dist/public"),
];

let activeStaticDir: string | null = null;
for (const staticDir of staticCandidates) {
  if (fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    activeStaticDir = staticDir;
    break;
  }
}

if (activeStaticDir) {
  const resolvedStaticDir = activeStaticDir;
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      return res.sendFile(path.join(resolvedStaticDir, "index.html"));
    }
    next();
  });
} else {
  app.get("/", (_req, res) => {
    res.status(200).json({
      name: "Dispute Defense Agent API",
      status: "ok",
      version: "1.0.0",
      docs: "/api/health",
    });
  });
}

export default app;
