// Bundles every folder of trackers/ and comments/ into a repository: an index.json and one .vtracker per plugin.
//
//     bun build.ts                 dist/, which ships inside the app
//     bun build.ts new-key FILE    makes a signing key; keep it secret and safe
//     bun build.ts FOLDER [NAME]   a folder to put online. Older versions in it are kept, and
//                                          SIGNING_KEY=FILE signs everything
import { build } from "bun";
import { Buffer } from "node:buffer";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import process from "node:process";
import { check, zip } from "./packing";

const root = import.meta.dir;
const [folder, extra] = process.argv.slice(2);
if (folder === "new-key") {
  if (!extra) throw new Error("Where should the key go? bun build.ts new-key FILE");
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(extra, pem, { mode: 0o600, flag: "wx" });
  process.exit();
}
const out = folder ? resolve(folder) : join(root, "dist");
const before = folder && existsSync(join(out, "index.json")) ? JSON.parse(readFileSync(join(out, "index.json"), "utf8")) : { plugins: [] };

const key = folder && process.env.SIGNING_KEY ? createPrivateKey(readFileSync(process.env.SIGNING_KEY)) : undefined;
// The last 32 bytes of the standard encoding are the key itself.
const publicKey = key && `ed25519:${createPublicKey(key).export({ type: "spki", format: "der" }).subarray(-32).toString("base64")}`;
// Apps that know the key would refuse everything without a signature.
if (before.publicKey && !key) throw new Error(`${out} is signed. Run this with SIGNING_KEY=FILE`);
const signature = (id: string, v: { version: string; sha256: string }) =>
  key && sign(null, Buffer.from(`vendetta-plugin\n${id}\n${v.version}\n${v.sha256}`), key).toString("base64");

/** Sites that answer nothing at all before the app is registered there. Left out until their manifest has a `clientId`. */
const NEEDS_CLIENT_ID = ["net.myanimelist"];

const plugins: any[] = [];
const made: [file: string, data: Uint8Array][] = [];
// Both kinds go into one flat repository, where installed apps look for updates by id.
const folders = ([["trackers", "tracker"], ["comments", "comments"]] as const).flatMap(([group, kind]) => readdirSync(join(root, group)).map((name) => ({ kind, dir: join(root, group, name) })));
for (const { kind, dir } of folders.sort((a, b) => basename(a.dir).localeCompare(basename(b.dir)))) {
  if (!existsSync(join(dir, "manifest.json"))) continue;
  const manifestText = readFileSync(join(dir, "manifest.json"));
  const m = JSON.parse(manifestText.toString());
  const problems = check(m, kind);
  if (plugins.some((p) => p.id === m.id)) problems.push(`another plugin is called ${m.id} as well`);
  if (problems.length) throw new Error(`${join(dir, "manifest.json")}: ${problems.join("; ")}`);
  if (NEEDS_CLIENT_ID.includes(m.id) && !m.auth.clientId) {
    console.log(`${m.name} is left out: its clientId is still empty`);
    continue;
  }
  const built = await build({ entrypoints: [join(dir, "plugin.ts")], format: "esm", target: "browser", minify: { syntax: true, whitespace: true } });
  if (!built.success) throw new AggregateError(built.logs, `${dir} did not build`);
  const files: [string, Uint8Array][] = [
    ["manifest.json", manifestText],
    ["plugin.js", Buffer.from(await built.outputs[0]!.arrayBuffer())],
  ];
  const icon = join(dir, "icon.png");
  if (existsSync(icon)) files.push(["icon.png", readFileSync(icon)]);
  const data = zip(files);
  const url = `${m.id}/${m.version}.vtracker`;
  const sha256 = createHash("sha256").update(data).digest("hex");
  const older = (before.plugins.find((p: any) => p.id === m.id)?.versions ?? []) as any[];
  const published = older.find((v) => v.version === m.version);
  // Apps that have this version would never get the new file.
  if (published && published.sha256 !== sha256) throw new Error(`${m.id} ${m.version} is already published; raise its version`);
  made.push([url, data], ...(existsSync(icon) ? [[`${m.id}/icon.png`, readFileSync(icon)] as [string, Uint8Array]] : []));
  plugins.push({
    id: m.id,
    name: m.name,
    description: m.description,
    kind: m.kind,
    icon: existsSync(icon) ? `${m.id}/icon.png` : undefined,
    versions: [{ version: m.version, minAppVersion: m.minAppVersion, url, sha256 }, ...older.filter((v) => v !== published)].map((v) => ({
      ...v,
      signature: signature(m.id, v),
    })),
  });
  console.log(`${url} ${(data.length / 1024).toFixed(1)} KB`);
}
// Only once everything is fine, and the index last, so it never speaks of a file that isn't there.
if (!folder) rmSync(out, { recursive: true, force: true });
for (const [file, data] of made) {
  mkdirSync(dirname(join(out, file)), { recursive: true });
  writeFileSync(join(out, file), data);
}
writeFileSync(join(out, "index.json"), JSON.stringify({ formatVersion: 1, name: extra ?? before.name ?? "Vendetta", publicKey, plugins }, null, 2));
