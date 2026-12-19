import type { Request, Response } from "express";
import YTDlpWrapModule from "yt-dlp-wrap";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";
import { env } from "../config/env.js";

// Handle ESM/CJS interop for yt-dlp-wrap
type YTDlpWrapCtor = typeof import("yt-dlp-wrap").default;
const YTDlpWrap = ((YTDlpWrapModule as unknown as { default?: YTDlpWrapCtor }).default ||
  YTDlpWrapModule) as YTDlpWrapCtor;

function setupEnvironmentPath(): void {
  const homeDir = os.homedir();
  const commonDirs = [
    process.cwd(),
    path.join(homeDir, ".local", "bin"),
    "/home/render/.local/bin",
    "/opt/render/.local/bin",
    "/root/.local/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/Library/Frameworks/Python.framework/Versions/3.14/bin",
    "/Library/Frameworks/Python.framework/Versions/Current/bin",
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    path.join(homeDir, "Library", "Python", "3.14", "bin"),
  ];

  try {
    const pyScripts = execSync(
      'python3 -c "import sysconfig; print(sysconfig.get_path(\'scripts\'))"',
      {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 5000,
      }
    ).trim();
    if (pyScripts && fs.existsSync(pyScripts)) {
      commonDirs.unshift(pyScripts);
    }
  } catch {
    // ignore python lookup errors
  }

  try {
    const pyUserBase = execSync(
      'python3 -c "import site; print(site.getuserbase() + \'/bin\')"',
      {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 5000,
      }
    ).trim();
    if (pyUserBase && fs.existsSync(pyUserBase)) {
      commonDirs.unshift(pyUserBase);
    }
  } catch {
    // ignore python lookup errors
  }

  const currentPath = process.env.PATH || "";
  const existingDirs = currentPath.split(":");
  const toAdd = commonDirs.filter(
    (d) => d && fs.existsSync(d) && !existingDirs.includes(d)
  );

  if (toAdd.length > 0) {
    process.env.PATH = [...toAdd, currentPath].join(":");
  }
}

setupEnvironmentPath();

function resolveYtDlpBinary(): string {
  if (env.ytDlpPath && fs.existsSync(env.ytDlpPath)) {
    return env.ytDlpPath;
  }

  try {
    const pyWhich = execSync(
      'python3 -c "import shutil; print(shutil.which(\'yt-dlp\') or \'\')"',
      {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 5000,
      }
    ).trim();
    if (pyWhich && fs.existsSync(pyWhich)) return pyWhich;
  } catch {
    // ignore
  }

  try {
    const whichOut = execSync("which yt-dlp", {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 5000,
    }).trim();
    if (whichOut && fs.existsSync(whichOut)) return whichOut;
  } catch {
    // ignore
  }

  const homeDir = os.homedir();
  const candidatePaths = [
    path.join(process.cwd(), "yt-dlp"),
    path.join(homeDir, ".local", "bin", "yt-dlp"),
    "/home/render/.local/bin/yt-dlp",
    "/opt/render/.local/bin/yt-dlp",
    "/root/.local/bin/yt-dlp",
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
    "/opt/homebrew/bin/yt-dlp",
    "/Library/Frameworks/Python.framework/Versions/Current/bin/yt-dlp",
    "/Library/Frameworks/Python.framework/Versions/3.14/bin/yt-dlp",
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      try {
        fs.chmodSync(candidate, "755");
      } catch {
        // ignore chmod errors
      }
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        // ignore non-executable candidate
      }
    }
  }

  return "yt-dlp";
}

const cookiesPath = path.join(process.cwd(), "cookies.txt");
const ytDlpBinary = resolveYtDlpBinary();
const ytDlp = new YTDlpWrap(ytDlpBinary);

let ytReady = false;
let lastUpdated = 0;
const UPDATE_INTERVAL_MS = 1000 * 60 * 60 * 6;

function writeCookies(): void {
  if (env.youtubeCookies) {
    const content = env.youtubeCookies.replace(/\\n/g, "\n");
    fs.writeFileSync(cookiesPath, content, { encoding: "utf-8", flag: "w" });
  }
}

async function ensureYtDlp(): Promise<void> {
  setupEnvironmentPath();
  const now = Date.now();
  const shouldUpdate = !ytReady || now - lastUpdated > UPDATE_INTERVAL_MS;

  if (shouldUpdate) {
    try {
      console.log("[yt-dlp] Upgrading via pip...");
      execSync("pip3 install --break-system-packages --upgrade 'yt-dlp[default]'", {
        stdio: "pipe",
        timeout: 60000,
      });
      lastUpdated = now;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[yt-dlp] pip upgrade skipped:", msg.substring(0, 80));
    }

    setupEnvironmentPath();
    const resolved = resolveYtDlpBinary();
    ytDlp.setBinaryPath(resolved);

    let isWorking = false;
    try {
      const ver = await ytDlp.getVersion();
      console.log("[yt-dlp] Version verified:", ver);
      isWorking = true;
    } catch (err) {
      console.warn(
        "[yt-dlp] Binary verification failed:",
        err instanceof Error ? err.message : String(err)
      );
    }

    if (!isWorking) {
      const localBinary = path.join(process.cwd(), "yt-dlp");
      try {
        console.log("[yt-dlp] Attempting download from GitHub releases to:", localBinary);
        await YTDlpWrap.downloadFromGithub(localBinary);
        fs.chmodSync(localBinary, "755");
        ytDlp.setBinaryPath(localBinary);
        await ytDlp.getVersion();
      } catch (dlErr) {
        console.error(
          "[yt-dlp] GitHub download fallback failed:",
          dlErr instanceof Error ? dlErr.message : String(dlErr)
        );
      }
    }

    writeCookies();
    ytReady = true;
  }
}

function detectPlatform(url?: string): string {
  if (!url) return "unknown";
  if (url.includes("youtube.com") || url.includes("youtu.be")) return "youtube";
  if (url.includes("x.com") || url.includes("twitter.com")) return "twitter";
  if (url.includes("tiktok.com")) return "tiktok";
  if (url.includes("instagram.com")) return "instagram";
  return "unknown";
}

function baseArgs(platform: string): string[] {
  const args = [
    "--no-playlist",
    "--user-agent",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "--add-header",
    "Accept-Language: en-US,en;q=0.9",
    "--socket-timeout",
    "30",
    "--merge-output-format",
    "mp4",
    "--max-filesize",
    "50M",
    "--verbose",
  ];

  if (platform === "youtube") {
    args.push("--extractor-args", "youtube:player_client=web,mweb,android");
  }

  return args;
}

interface YtDlpFormat {
  format_id: string;
  ext: string;
  height?: number;
  filesize?: number;
  vcodec?: string;
  acodec?: string;
  fps?: number;
}

interface YtDlpMetadata {
  title?: string;
  thumbnail?: string;
  duration?: number;
  uploader?: string;
  formats?: YtDlpFormat[];
}

function safeJSONParse(data: string): YtDlpMetadata {
  if (!data || typeof data !== "string") {
    throw new Error("Invalid data for JSON parsing");
  }
  const jsonMatch = data.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error(`No JSON in response: ${data.substring(0, 200)}`);
  }
  return JSON.parse(jsonMatch[0]) as YtDlpMetadata;
}

async function rawExec(args: string[]): Promise<string> {
  try {
    return await ytDlp.execPromise(args);
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string };
    console.error("[yt-dlp] FULL ERROR OUTPUT:\n", e.stderr || e.message);
    throw err;
  }
}

async function execWithFallback(url: string, args: string[]): Promise<string> {
  writeCookies();
  const hasCookies = Boolean(env.youtubeCookies && fs.existsSync(cookiesPath));

  try {
    return await rawExec(args);
  } catch {
    console.warn("[yt-dlp] Attempt 1 failed.");
  }

  if (hasCookies) {
    try {
      console.log("[yt-dlp] Retrying with cookies...");
      return await rawExec([...args, "--cookies", cookiesPath]);
    } catch {
      console.warn("[yt-dlp] Attempt 2 (cookies) failed.");
    }
  }

  const minArgs = [
    url,
    "-f",
    "worst",
    "--no-playlist",
    "--socket-timeout",
    "30",
    "--verbose",
    "--extractor-args",
    "youtube:player_client=web,mweb,android",
  ];
  if (hasCookies) minArgs.push("--cookies", cookiesPath);
  return await rawExec(minArgs);
}

export const getVideoInfo = async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureYtDlp();

    const url = typeof req.query.url === "string" ? req.query.url : "";
    if (!url) {
      res.status(400).json({ error: "url is required" });
      return;
    }

    const platform = detectPlatform(url);
    const args = [url, "--dump-json", ...baseArgs(platform)];
    const data = await execWithFallback(url, args);
    const metadata = safeJSONParse(data);

    interface MappedFormat {
      formatId: string;
      ext: string;
      resolution: string | null;
      height: number | undefined;
      filesize: number | null;
      hasAudio: boolean;
      fps: number | null;
    }

    const formats = metadata.formats
      ?.filter((f) => f.vcodec !== "none")
      ?.map((f): MappedFormat => ({
        formatId: f.format_id,
        ext: f.ext,
        resolution: f.height ? `${f.height}p` : null,
        height: f.height,
        filesize: f.filesize || null,
        hasAudio: f.acodec !== "none",
        fps: f.fps || null,
      }))
      ?.reduce<MappedFormat[]>((acc, curr) => {
        if (!acc.find((f) => f.height === curr.height)) acc.push(curr);
        return acc;
      }, [])
      ?.sort((a, b) => (b.height || 0) - (a.height || 0));

    res.json({
      title: metadata.title,
      thumbnail: metadata.thumbnail,
      duration: metadata.duration,
      uploader: metadata.uploader,
      platform,
      formats,
    });
  } catch (error: unknown) {
    const err = error as { stderr?: string; message?: string };
    console.error("INFO ERROR:", err.stderr || err.message);
    res.status(500).json({
      error: "Failed to fetch video info",
      details: err.stderr || err.message,
    });
  }
};

export const downloadVideo = async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureYtDlp();

    const url = typeof req.query.url === "string" ? req.query.url : "";
    let format = typeof req.query.format === "string" ? req.query.format : "best";
    if (!url) {
      res.status(400).json({ error: "url is required" });
      return;
    }

    const platform = detectPlatform(url);
    format = format || "best";

    const isAudio = format === "bestaudio";
    const ext = isAudio ? "mp3" : "mp4";

    const ytFormat = isAudio
      ? "bestaudio"
      : /^\d+$/.test(format)
      ? `${format}+bestaudio/best`
      : "bestvideo+bestaudio/best";

    const outputPath = path.join(os.tmpdir(), `video_${Date.now()}.${ext}`);

    const metaRaw = await execWithFallback(url, [
      url,
      "--dump-json",
      ...baseArgs(platform),
    ]);
    const metadata = safeJSONParse(metaRaw);
    const safeTitle = (metadata.title || "video")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 80);
    const filename = `${safeTitle}.${ext}`;

    const args = [url, "-f", ytFormat, "-o", outputPath, ...baseArgs(platform)];
    if (isAudio) args.push("--extract-audio", "--audio-format", "mp3");

    await execWithFallback(url, args);

    if (!fs.existsSync(outputPath)) {
      const altPath = outputPath.replace(`.${ext}`, ".mkv");
      const altPath2 = outputPath.replace(`.${ext}`, ".webm");

      if (fs.existsSync(altPath)) {
        res.download(altPath, filename.replace(`.${ext}`, ".mkv"), () => {
          fs.unlink(altPath, () => {});
        });
        return;
      } else if (fs.existsSync(altPath2)) {
        res.download(altPath2, filename.replace(`.${ext}`, ".webm"), () => {
          fs.unlink(altPath2, () => {});
        });
        return;
      }

      throw new Error("File not created after download");
    }

    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", isAudio ? "audio/mpeg" : "video/mp4");

    res.download(outputPath, filename, () => {
      fs.unlink(outputPath, () => {});
    });
  } catch (error: unknown) {
    const err = error as { stderr?: string; message?: string };
    console.error("DOWNLOAD ERROR:", err.stderr || err.message);
    res.status(500).json({
      error: "Download failed",
      details: err.stderr || err.message,
    });
  }
};
