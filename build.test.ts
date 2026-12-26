import { spawnSync } from "bun";
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { validateManifest } from "./manifest";
import { createZip } from "./zip";

const validManifest = JSON.parse(readFileSync(join(import.meta.dir, "trackers/comick/manifest.json"), "utf8"));

test("manifests are accepted and rejected as in the app", () => {
  const { base, fine, wrong } = JSON.parse(readFileSync(join(import.meta.dir, "sdk/manifests.json"), "utf8"));
  for (const change of fine) expect([change, validateManifest({ ...base, ...change }, "tracker")]).toEqual([change, []]);
  for (const change of wrong) expect([change, validateManifest({ ...base, ...change }, "tracker").length > 0]).toEqual([change, true]);
});

test("validateManifest names each problem", () => {
  expect(validateManifest(validManifest, "tracker")).toEqual([]);
  const problemsWith = (change: object, kind: "tracker" | "comments" = "tracker") => validateManifest({ ...validManifest, ...change }, kind).join("; ");
  expect(problemsWith({}, "comments")).toContain("the folder is for comments");
  expect(problemsWith({ formatVersion: 2 })).toContain("formatVersion");
  expect(problemsWith({ id: "../evil" })).toContain("id may only");
  expect(problemsWith({ version: "1.0" })).toContain("version must look like");
  expect(problemsWith({ hosts: ["https://site.example"] })).toContain("hosts");
  expect(problemsWith({ seriesAddresses: ["https://site.example/1"] })).toContain("{id}");
  expect(problemsWith({ auth: { type: "oauth2-implicit", authorizeUrl: "https://site.example", attachTo: [] } })).toContain("have a path");
  expect(problemsWith({ auth: { type: "token", attachTo: ["https://*.example/api/"] } })).toContain("can't contain a *");
  expect(problemsWith({ auth: { type: "oauth2-pkce", authorizeUrl: "https://site.example/a", attachTo: [] } })).toContain("missing tokenUrl");
  expect(problemsWith({ tracking: { statuses: [] } })).toContain("at least one status");
  expect(problemsWith({ settings: [{ title: "", rows: [{ id: "a", title: "", usual: "x", options: [{ id: "y", title: "" }] }] }] })).toContain("the setting a");
  expect(problemsWith({ theme: { ...validManifest.theme, dark: "none" } })).toContain("no theme variant none");
});

test("zip entries store the name length in bytes and mark non-ASCII names as UTF-8", () => {
  const archive = createZip([["a.js", new Uint8Array([1])], ["ї.js", new Uint8Array([2])]]);
  const secondEntry = archive.toString("latin1").indexOf("PK\x03\x04", 4);
  expect([archive.readUInt16LE(6), archive.readUInt16LE(26)]).toEqual([0, 4]);
  expect([archive.readUInt16LE(secondEntry + 6), archive.readUInt16LE(secondEntry + 26)]).toEqual([0x800, 5]);
});

test("a signed repository can only be rebuilt with the key", () => {
  const folder = mkdtempSync(join(tmpdir(), "vendetta-build-"));
  const runBuild = (args: string[], key?: string) => spawnSync(["bun", join(import.meta.dir, "build.ts"), ...args], { env: { ...process.env, SIGNING_KEY: key } });
  const readIndex = () => readFileSync(join(folder, "index.json"), "utf8");
  try {
    const key = join(folder, "key.pem");
    expect(runBuild(["new-key", key]).exitCode).toBe(0);
    expect(runBuild([folder, "My Plugins"], key).exitCode).toBe(0);
    const signedIndex = readIndex();
    expect(JSON.parse(signedIndex).publicKey).toStartWith("ed25519:");
    // MyAnimeList is skipped until its manifest has a client ID.
    const { clientId } = JSON.parse(readFileSync(join(import.meta.dir, "trackers/myanimelist/manifest.json"), "utf8")).auth;
    expect(JSON.parse(signedIndex).plugins.some((p: any) => p.id === "net.myanimelist")).toBe(clientId !== "");
    const unsignedBuild = runBuild([folder]);
    expect([unsignedBuild.exitCode, unsignedBuild.stderr.toString().includes("is signed")]).toEqual([1, true]);
    expect(readIndex()).toBe(signedIndex);
    // Older versions stay in the index and are signed too.
    const oldIndex = JSON.parse(signedIndex);
    oldIndex.plugins[0].versions[0].version = "0.0.1";
    writeFileSync(join(folder, "index.json"), JSON.stringify(oldIndex));
    expect(runBuild([folder], key).exitCode).toBe(0);
    const versions = JSON.parse(readIndex()).plugins[0].versions;
    expect([versions.length, versions.every((v: any) => v.signature)]).toEqual([2, true]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);
