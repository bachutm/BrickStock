import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Dopisuje windows-x86_64 do latest.json. Reszty platform nie rusza.
function merge(latest, version, url, signature) {
  if (latest.version !== version) {
    throw new Error(`latest.json ${latest.version}, build ${version}`);
  }
  if (!signature) throw new Error("pusty podpis");
  const platforms = { ...(latest.platforms ?? {}) };
  platforms["windows-x86_64"] = { url, signature };
  return { ...latest, platforms };
}

function run(latestPath, zipPath, version) {
  const latest = JSON.parse(fs.readFileSync(latestPath, "utf8"));
  const signature = fs.readFileSync(`${zipPath}.sig`, "utf8").trim();
  const name = path.basename(zipPath).replace(/ /g, ".");
  const url = `https://github.com/bachutm/BrickStock/releases/download/v${version}/${encodeURIComponent(name)}`;
  const next = merge(latest, version, url, signature);
  fs.writeFileSync(latestPath, JSON.stringify(next, null, 2) + "\n");
  if (!next.platforms["linux-x86_64"] || !next.platforms["windows-x86_64"]) {
    throw new Error("brak linux albo windows w platforms");
  }
}

if (process.argv[2] === "--self-check") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brickstock-win-"));
  const latestPath = path.join(dir, "latest.json");
  const zipPath = path.join(dir, "BrickStock_0.1.2_x64-setup.exe.nsis.zip");
  fs.writeFileSync(
    latestPath,
    JSON.stringify({
      version: "0.1.2",
      platforms: { "linux-x86_64": { url: "https://linux", signature: "lin" } },
    }),
  );
  fs.writeFileSync(zipPath, "zip");
  fs.writeFileSync(`${zipPath}.sig`, "win-sig\n");
  run(latestPath, zipPath, "0.1.2");
  const out = JSON.parse(fs.readFileSync(latestPath, "utf8"));
  if (out.platforms["linux-x86_64"].signature !== "lin") {
    throw new Error("linux nadpisany");
  }
  if (!out.platforms["windows-x86_64"].url.includes("BrickStock_0.1.2")) {
    throw new Error("zly url");
  }
  let rejected = false;
  try {
    merge(out, "9.9.9", "https://x", "sig");
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("zla wersja przeszla");
  console.log("ok");
} else {
  const [latestPath, zipPath, version] = process.argv.slice(2);
  if (!latestPath || !zipPath || !version) {
    console.error("uzycie: merge-windows-update.mjs <latest.json> <plik.nsis.zip> <wersja>");
    process.exit(1);
  }
  run(latestPath, zipPath, version);
}
