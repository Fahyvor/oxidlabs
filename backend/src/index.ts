import express, { type Request } from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { env } from "./config/env.js";
import urlRoutes from "./routes/urlRoutes.js";
import videoRoutes from "./routes/videoRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import phoneRoutes from "./routes/phoneRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const publicPath = path.resolve(__dirname, "../public");

app.use(cors());

// Preserve rawBody for Bachs webhook signature verification
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString("utf8");
    },
  })
);

// Render / uptime health alias + nub-stack /api/health
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", mode: env.nodeEnv });
});

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    status: "online",
    message: "OxidLabs nub-stack backend is healthy",
    server: "Node.js + Express + TypeScript",
    timestamp: new Date().toISOString(),
  });
});

// Unified /api routes (proxied in dev by Vite, served directly in prod)
app.use("/api/url", urlRoutes);
app.use("/api/video", videoRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/numbers", phoneRoutes);
app.use("/api/payments", paymentRoutes);

// Dual-mode production static file serving & SPA fallback
if (env.isProd) {
  if (fs.existsSync(publicPath)) {
    app.use(express.static(publicPath));

    app.use((req, res) => {
      if (req.path.startsWith("/api")) {
        res.status(404).json({ error: "API route not found" });
        return;
      }
      res.sendFile(path.join(publicPath, "index.html"));
    });
  } else {
    console.warn(
      `Public directory not found at ${publicPath}. Run 'npm run build' from project root first.`
    );
  }
}

app.listen(env.port, () => {
  console.log(
    `OxidLabs nub-stack server running on http://localhost:${env.port} (${env.nodeEnv})`
  );
  if (env.isProd) {
    console.log(`Serving static frontend from: ${publicPath}`);
  }
});

export default app;
