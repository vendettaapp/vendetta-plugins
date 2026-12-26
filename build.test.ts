import { spawnSync } from "bun";
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { check, zip } from "./packing";

const good = JSON.parse(readFileSync(join(import.meta.dir, "trackers/comick/manifest.json"), "utf8"));

test("what the app would refuse is found while building", () => {
  const { base, fine, wrong } = JSON.parse(readFileSync(join(import.meta.dir, "sdk/manifests.json"), "utf8"));
  for (const change of fine) expect([change, check({ ...base, ...change }, "tracker")]).toEqual([change, []]);
  for (const change of wrong) expect([change, check({ ...base, ...change }, "tracker").length > 0]).toEqual([change, true]);
});

test("a manifest with mistakes says which", () => {
  expect(check(good, "tracker")).toEqual([]);
  const wrong = (change: object, kind: "tracker" | "comments" = "tracker") => check({ ...good, ...change }, kind).join("; ");
  expect(wrong({}, "comments")).toContain("the folder is for comments");
  expect(wrong({ formatVersion: 2 })).toContain("formatVersion");
  expect(wrong({ id: "../evil" })).toContain("id may only");
  expect(wrong({ version: "1.0" })).toContain("version has to be");
  expect(wrong({ hosts: ["https://site.example"] })).toContain("hosts");
  expect(wrong({ seriesAddresses: ["https://site.example/1"] })).toContain("{id}");
  expect(wrong({ auth: { type: "oauth2-implicit", authorizeUrl: "https://site.example", attachTo: [] } })).toContain("have a path");
  expect(wrong({ auth: { type: "token", attachTo: ["https://*.example/api/"] } })).toContain("can't have a *");
  expect(wrong({ auth: { type: "oauth2-pkce", authorizeUrl: "https://site.example/a", attachTo: [] } })).toContain("no tokenUrl");
  expect(wrong({ tracking: { statuses: [] } })).toContain("at least one status");
  expect(wrong({ settings: [{ title: "", rows: [{ id: "a", title: "", usual: "x", options: [{ id: "y", title: "" }] }] }] })).toContain("the setting a");
  expect(wrong({ theme: { ...good.theme, dark: "none" } })).toContain("no theme variant none");
});

test("names in a zip are counted in bytes, and marked as UTF-8", () => {
  const it = zip([["a.js", new Uint8Array([1])], ["ї.js", new Uint8Array([2])]]);
  const second = it.toString("latin1").indexOf("PK\x03\x04", 4);
  expect([it.readUInt16LE(6), it.readUInt16LE(26)]).toEqual([0, 4]);
  expect([it.readUInt16LE(second + 6), it.readUInt16LE(second + 26)]).toEqual([0x800, 5]);
});

test("a signed repository stays signed", () => {
  const folder = mkdtempSync(join(tmpdir(), "vendetta-build-"));
  const run = (args: string[], key?: string) => spawnSync(["bun", join(import.meta.dir, "build.ts"), ...args], { env: { ...process.env, SIGNING_KEY: key } });
  const index = () => readFileSync(join(folder, "index.json"), "utf8");
  try {
    const key = join(folder, "key.pem");
    expect(run(["new-key", key]).exitCode).toBe(0);
    expect(run([folder, "Mine"], key).exitCode).toBe(0);
    const signed = index();
    expect(JSON.parse(signed).publicKey).toStartWith("ed25519:");
    // Nothing works on that site before the app is registered there.
    const { clientId } = JSON.parse(readFileSync(join(import.meta.dir, "trackers/myanimelist/manifest.json"), "utf8")).auth;
    expect(JSON.parse(signed).plugins.some((p: any) => p.id === "net.myanimelist")).toBe(clientId !== "");
    const without = run([folder]);
    expect([without.exitCode, without.stderr.toString().includes("is signed")]).toEqual([1, true]);
    expect(index()).toBe(signed);
    // An older version keeps its place, and gets a signature like the rest.
    const older = JSON.parse(signed);
    older.plugins[0].versions[0].version = "0.0.1";
    writeFileSync(join(folder, "index.json"), JSON.stringify(older));
    expect(run([folder], key).exitCode).toBe(0);
    const versions = JSON.parse(index()).plugins[0].versions;
    expect([versions.length, versions.every((v: any) => v.signature)]).toEqual([2, true]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);
