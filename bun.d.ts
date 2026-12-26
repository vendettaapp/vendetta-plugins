// Types for the parts of Bun and Node that build.ts and the tests use, so that type checking needs no packages.
// They are only available through imports, because plugins run without them.

interface ImportMeta { dir: string }

declare module "bun:test" {
  interface Matchers { not: Matchers; rejects: Matchers; resolves: Matchers; [matcher: string]: any }
  export const expect: { (value?: unknown): Matchers; [matcher: string]: any };
  export function test(name: string, run: () => unknown, timeout?: number): void;
}
declare module "bun" {
  import type { Buffer } from "node:buffer";
  export function build(options: { entrypoints: string[]; format: "esm"; target: "browser"; minify: { syntax: boolean; whitespace: boolean } }): Promise<{ success: boolean; logs: unknown[]; outputs: { arrayBuffer(): Promise<ArrayBuffer> }[] }>;
  export function spawnSync(command: string[], options?: { cwd?: string; env?: Record<string, string | undefined> }): { exitCode: number; stdout: Buffer; stderr: Buffer };
}
declare module "node:buffer" {
  export interface Buffer extends Uint8Array {
    toString(encoding?: "utf8" | "base64" | "latin1"): string;
    subarray(start?: number, end?: number): Buffer;
    write(text: string, encoding: "latin1"): number;
    writeUInt16LE(value: number, offset: number): number;
    writeUInt32LE(value: number, offset: number): number;
    readUInt16LE(offset: number): number;
  }
  export const Buffer: { from(data: string | ArrayBuffer, encoding?: "latin1" | "base64"): Buffer; alloc(size: number): Buffer; concat(parts: Uint8Array[]): Buffer };
}
declare module "node:crypto" {
  import type { Buffer } from "node:buffer";
  interface Key { export(options: { type: "pkcs8"; format: "pem" }): string; export(options: { type: "spki"; format: "der" }): Buffer }
  export function createHash(kind: "sha256"): { update(data: Uint8Array): { digest(encoding: "hex"): string } };
  export function createPrivateKey(pem: Uint8Array): Key;
  export function createPublicKey(key: Key): Key;
  export function generateKeyPairSync(kind: "ed25519"): { privateKey: Key; publicKey: Key };
  export function sign(kind: null, data: Uint8Array, key: Key): Buffer;
}
declare module "node:fs" {
  import type { Buffer } from "node:buffer";
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options: { recursive: boolean }): void;
  export function mkdtempSync(prefix: string): string;
  export function readFileSync(path: string): Buffer;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function readdirSync(path: string): string[];
  export function rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
  export function writeFileSync(path: string, data: string | Uint8Array, options?: { mode?: number; flag?: string }): void;
}
declare module "node:os" { export function tmpdir(): string }
declare module "node:path" {
  export function basename(path: string): string;
  export function dirname(path: string): string;
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
}
declare module "node:process" {
  const process: { argv: string[]; env: Record<string, string | undefined>; exit(code?: number): never };
  export default process;
}
declare module "node:zlib" {
  import type { Buffer } from "node:buffer";
  export function crc32(data: Uint8Array): number;
  export function deflateRawSync(data: Uint8Array, options: { level: number }): Buffer;
}
