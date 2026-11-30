#!/usr/bin/env node
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TEXT_EXTENSIONS = new Set([".html", ".js", ".mjs", ".css", ".json", ".webmanifest", ".txt"]);
const CACHE_MARKER = "holocron-static-__HOLOCRON_BUILD_ID__";
const VERSIONED_LOCAL_URL = /(["'])([^"'()\s?#]+)\?v=([^"'()\s&#)]+)/g;

async function listFiles(root) {
  const entries = await readdir(root, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(absolute));
    else if (entry.isFile() && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(absolute);
  }
  return files;
}

export async function stampBuildAssets(root, buildId) {
  if (!/^[a-f0-9]{40}$/i.test(String(buildId || ""))) {
    throw new Error("L'identifiant de build doit être le SHA Git complet sur 40 caractères.");
  }
  const files = await listFiles(root);
  let cacheMarkerCount = 0;
  let versionedReferences = 0;
  for (const file of files) {
    const original = await readFile(file, "utf8");
    let content = original;
    if (file === path.join(root, "sw.js") && content.includes(CACHE_MARKER)) {
      cacheMarkerCount += content.split(CACHE_MARKER).length - 1;
      content = content.replaceAll(CACHE_MARKER, "holocron-static-" + buildId);
    }
    content = content.replace(VERSIONED_LOCAL_URL, (match, quote, resource) => {
      if (/^(?:https?:)?\/\//i.test(resource) || /^(?:data:|blob:)/i.test(resource)) return match;
      versionedReferences += 1;
      return quote + resource + "?v=" + buildId;
    });
    if (content !== original) await writeFile(file, content, "utf8");
  }
  if (cacheMarkerCount !== 1) {
    throw new Error("Le marqueur du cache Service Worker doit apparaître exactement une fois (trouvé : " + cacheMarkerCount + ").");
  }
  if (versionedReferences === 0) {
    throw new Error("Aucune ressource locale versionnée n'a été trouvée : impossible de garantir l'identité du cache.");
  }
  return { buildId, filesScanned: files.length, versionedReferences, cacheName: "holocron-static-" + buildId };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [root, buildId] = process.argv.slice(2);
  if (!root || !buildId) {
    console.error("Usage: node scripts/stamp-build-assets.mjs <site-directory> <full-git-sha>");
    process.exitCode = 2;
  } else {
    try {
      const result = await stampBuildAssets(root, buildId);
      console.log("Build identity " + result.buildId + ": " + result.versionedReferences + " références locales harmonisées dans " + result.filesScanned + " fichiers.");
    } catch (error) {
      console.error(error?.stack || error);
      process.exitCode = 1;
    }
  }
}
