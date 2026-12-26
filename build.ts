// Bundles every folder of trackers/ and comments/ into a repository, which consists of an index.json and one .vtracker file per plugin.
//
//     bun build.ts                 builds dist/, which ships inside the app
//     bun build.ts new-key FILE    creates a signing key, which must stay secret
//     bun build.ts FOLDER [NAME]   builds a repository to publish. Older versions in the folder are kept.
//                                  SIGNING_KEY=FILE signs all plugins
import { build } from "bun";
import { Buffer } from "node:buffer";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import process from "node:process";
import { validateManifest } from "./manifest";
import { createZip } from "./zip";

const root = import.meta.dir;
const [command, argument] = process.argv.slice(2);
if (command === "new-key") {
  if (!argument) throw new Error("Usage: bun build.ts new-key FILE");
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(argument, pem, { mode: 0o600, flag: "wx" });
  process.exit();
}
const publishFolder = command;
const outputFolder = publishFolder ? resolve(publishFolder) : join(root, "dist");
const previousIndex = publishFolder && existsSync(join(outputFolder, "index.json"))
  ? JSON.parse(readFileSync(join(outputFolder, "index.json"), "utf8"))
  : { plugins: [] };

const signingKey = publishFolder && process.env.SIGNING_KEY ? createPrivateKey(readFileSync(process.env.SIGNING_KEY)) : undefined;
// The raw key is the last 32 bytes of the DER encoding.
const publicKey = signingKey && `ed25519:${createPublicKey(signingKey).export({ type: "spki", format: "der" }).subarray(-32).toString("base64")}`;
// Apps that already know the public key reject plugins without a signature.
if (previousIndex.publicKey && !signingKey) throw new Error(`${outputFolder} is signed. Set SIGNING_KEY=FILE`);
const signVersion = (id: string, v: { version: string; sha256: string }) =>
  signingKey && sign(null, Buffer.from(`vendetta-plugin\n${id}\n${v.version}\n${v.sha256}`), signingKey).toString("base64");

/** Plugins for sites whose API needs a registered app for every request. They are skipped until their manifest has a `clientId`. */
const NEEDS_CLIENT_ID = ["net.myanimelist"];

const plugins: any[] = [];
const outputFiles: [file: string, data: Uint8Array][] = [];
// Both kinds are in the same index, because the app looks for updates by id.
const pluginFolders = ([["trackers", "tracker"], ["comments", "comments"]] as const).flatMap(([group, kind]) => readdirSync(join(root, group)).map((name) => ({ kind, dir: join(root, group, name) })));
for (const { kind, dir } of pluginFolders.sort((a, b) => basename(a.dir).localeCompare(basename(b.dir)))) {
  if (!existsSync(join(dir, "manifest.json"))) continue;
  const manifestText = readFileSync(join(dir, "manifest.json"));
  const manifest = JSON.parse(manifestText.toString());
  const problems = validateManifest(manifest, kind);
  if (plugins.some((p) => p.id === manifest.id)) problems.push(`another plugin has the id ${manifest.id} too`);
  if (problems.length) throw new Error(`${join(dir, "manifest.json")}: ${problems.join("; ")}`);
  if (NEEDS_CLIENT_ID.includes(manifest.id) && !manifest.auth.clientId) {
    console.log(`Skipping ${manifest.name}, because its clientId is empty`);
    continue;
  }
  const bundle = await build({ entrypoints: [join(dir, "plugin.ts")], format: "esm", target: "browser", minify: { syntax: true, whitespace: true } });
  if (!bundle.success) throw new AggregateError(bundle.logs, `Building ${dir} failed`);
  const files: [string, Uint8Array][] = [
    ["manifest.json", manifestText],
    ["plugin.js", Buffer.from(await bundle.outputs[0]!.arrayBuffer())],
  ];
  const icon = join(dir, "icon.png");
  if (existsSync(icon)) files.push(["icon.png", readFileSync(icon)]);
  const data = createZip(files);
  const url = `${manifest.id}/${manifest.version}.vtracker`;
  const sha256 = createHash("sha256").update(data).digest("hex");
  const olderVersions = (previousIndex.plugins.find((p: any) => p.id === manifest.id)?.versions ?? []) as any[];
  const published = olderVersions.find((v) => v.version === manifest.version);
  // Apps that have this version installed wouldn't download the changed file.
  if (published && published.sha256 !== sha256) throw new Error(`${manifest.id} ${manifest.version} is already published. Raise the version`);
  outputFiles.push([url, data], ...(existsSync(icon) ? [[`${manifest.id}/icon.png`, readFileSync(icon)] as [string, Uint8Array]] : []));
  plugins.push({
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    kind: manifest.kind,
    icon: existsSync(icon) ? `${manifest.id}/icon.png` : undefined,
    versions: [{ version: manifest.version, minAppVersion: manifest.minAppVersion, url, sha256 }, ...olderVersions.filter((v) => v !== published)].map((v) => ({
      ...v,
      signature: signVersion(manifest.id, v),
    })),
  });
  console.log(`${url} ${(data.length / 1024).toFixed(1)} KB`);
}
// Files are only written if all plugins were built. The index comes last, so that it never refers to missing files.
if (!publishFolder) rmSync(outputFolder, { recursive: true, force: true });
for (const [file, data] of outputFiles) {
  mkdirSync(dirname(join(outputFolder, file)), { recursive: true });
  writeFileSync(join(outputFolder, file), data);
}
writeFileSync(
  join(outputFolder, "index.json"),
  JSON.stringify({ formatVersion: 1, name: argument ?? previousIndex.name ?? "Vendetta", publicKey, plugins }, null, 2),
);
