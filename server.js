import express from "express";
import multer from "multer";
import sharp from "sharp";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const MAX_VIDEO_BYTES = Number(process.env.MAX_VIDEO_MB || 300) * 1024 * 1024;
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 2 }
});

const template = path.resolve("android-template");
const packagePattern = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

function run(command, args, cwd, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const collect = chunk => {
      output += chunk.toString();
      if (output.length > 25000) output = output.slice(-25000);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Build timeout. Periksa kapasitas server."));
    }, timeoutMs);
    child.on("error", err => { clearTimeout(timer); reject(err); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else reject(new Error("Gradle gagal:\n" + output.slice(-9000)));
    });
  });
}

async function copyTree(source, destination) {
  await fs.cp(source, destination, { recursive: true });
}
function safeName(value) {
  return String(value || "").trim().slice(0, 40);
}
function xmlEscape(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "\\'");
}
async function makeIcons(iconPath, resDir) {
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(sizes)) {
    const dir = path.join(resDir, `mipmap-${density}`);
    await fs.mkdir(dir, { recursive: true });
    await sharp(iconPath).resize(size, size, { fit: "cover" }).png()
      .toFile(path.join(dir, "ic_launcher.png"));
  }
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "Video APK Builder" }));

app.post("/api/build-apk", upload.fields([
  { name: "icon", maxCount: 1 },
  { name: "video", maxCount: 1 }
]), async (req, res) => {
  const work = path.join(os.tmpdir(), "video-apk-" + randomUUID());
  let sent = false;
  try {
    const appName = safeName(req.body.appName);
    const packageName = String(req.body.packageName || "").trim();
    const icon = req.files?.icon?.[0];
    const video = req.files?.video?.[0];

    if (!appName) return res.status(400).json({ message: "Nama aplikasi wajib diisi." });
    if (!packagePattern.test(packageName)) return res.status(400).json({ message: "Package name tidak valid." });
    if (!icon || !video) return res.status(400).json({ message: "Icon dan video wajib diunggah." });
    if (!video.mimetype.startsWith("video/")) return res.status(400).json({ message: "File yang diunggah bukan video." });

    await fs.mkdir(work, { recursive: true });
    await copyTree(template, work);

    const appDir = path.join(work, "app");
    const javaPackagePath = path.join(appDir, "src", "main", "java", ...packageName.split("."));
    await fs.mkdir(javaPackagePath, { recursive: true });
    const oldJava = path.join(appDir, "src", "main", "java", "com", "example", "videoplayer", "MainActivity.java");
    const javaSource = await fs.readFile(oldJava, "utf8");
    await fs.writeFile(path.join(javaPackagePath, "MainActivity.java"), javaSource.replaceAll("com.example.videoplayer", packageName));
    await fs.rm(path.join(appDir, "src", "main", "java", "com"), { recursive: true, force: true });

    const manifestPath = path.join(appDir, "src", "main", "AndroidManifest.xml");
    let manifest = await fs.readFile(manifestPath, "utf8");
    manifest = manifest.replaceAll("com.example.videoplayer", packageName);
    await fs.writeFile(manifestPath, manifest);

    const stringsPath = path.join(appDir, "src", "main", "res", "values", "strings.xml");
    await fs.writeFile(stringsPath, `<?xml version="1.0" encoding="utf-8"?><resources><string name="app_name">${xmlEscape(appName)}</string></resources>`);

    const assets = path.join(appDir, "src", "main", "assets");
    await fs.mkdir(assets, { recursive: true });
    await fs.copyFile(video.path, path.join(assets, "video.mp4"));
    await makeIcons(icon.path, path.join(appDir, "src", "main", "res"));

    await run("gradle", ["--no-daemon", "--stacktrace", "assembleDebug"], work);
    const apkPath = path.join(appDir, "build", "outputs", "apk", "debug", "app-debug.apk");
    await fs.access(apkPath);
    res.setHeader("Content-Type", "application/vnd.android.package-archive");
    res.setHeader("Content-Disposition", `attachment; filename="${appName.replace(/[^a-z0-9_-]/gi, "_")}.apk"`);
    res.setHeader("Content-Length", String((await fs.stat(apkPath)).size));
    sent = true;
    res.sendFile(apkPath, async err => {
      await fs.rm(work, { recursive: true, force: true }).catch(() => {});
      if (err && !res.headersSent) res.status(500).end("Gagal mengirim APK.");
    });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.status(500).json({ message: error.message || "Build APK gagal." });
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
  } finally {
    for (const file of Object.values(req.files || {}).flat()) {
      await fs.rm(file.path, { force: true }).catch(() => {});
    }
  }
});

app.listen(PORT, "0.0.0.0", () => console.log(`Video APK Builder listening on ${PORT}`));
