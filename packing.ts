// What build.ts does with a plugin before it is put online: looking its manifest over, and putting its files into one.
import { Buffer } from "node:buffer";
import { crc32, deflateRawSync } from "node:zlib";

/**
 * What is wrong with a manifest. The app refuses most of it, but only once somebody installs the plugin: see `Manifest::parse` in the core.
 * sdk/manifests.json keeps the two in step. What only this one minds comes after it in build.test.ts.
 */
export function check(m: any, kind: "tracker" | "comments"): string[] {
  const problems: string[] = [];
  const need = (isFine: unknown, problem: string) => { if (!isFine) problems.push(problem); };
  const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
  const isId = (id: unknown) => typeof id === "string" && /^[a-zA-Z0-9][\w.-]*$/.test(id);
  // Nothing on the phone or in the network at home, and no whole ending such as `*.com`.
  const isWebsite = (host: unknown) => typeof host === "string" && /^(\*\.)?([\w-]+\.)+(?!\d|localhost$|local$|internal$)[\w-]+$/i.test(host);
  const isVersion = (v: unknown) => typeof v === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\w.-]+)?(\+[\w.-]+)?$/.test(v);

  need(m.formatVersion === 1, "formatVersion has to be 1");
  need(isId(m.id), "id may only contain letters, digits, dots, dashes and underscores");
  need(m.id !== "app.sources", "the app itself has this id");
  need(list(m.requires).every(isId), "requires has something that isn't an id");
  need((m.kind ?? "tracker") === kind, `kind is ${m.kind ?? "tracker"}, but the folder is for ${kind}`);
  need(typeof m.name === "string" && m.name.trim(), "name is missing");
  for (const key of ["version", "minAppVersion"]) need(isVersion(m[key]), `${key} has to be like 1.2.3`);
  need(list(m.hosts).length && list(m.hosts).every(isWebsite), "hosts has to be whole names of websites, without https:// or a path. *. in front is for what is below one");
  for (const l of list(m.rateLimits)) need(l.host && l.requests > 0 && l.perSeconds > 0, `the rate limit of ${l.host || "no host"} lets nothing through`);
  for (const a of list(m.seriesAddresses)) need(/^https:\/\/[^/]+\/.*\{(id|number)\}/.test(a), `${a} in seriesAddresses needs https:// and {id} or {number}`);

  if (m.auth) {
    const { type, authorizeUrl, tokenUrl, revokeUrl, pageUrl } = m.auth, attachTo = list(m.auth.attachTo);
    need(["oauth2-pkce", "oauth2-implicit", "reference", "password", "token"].includes(type), `auth can't be ${type}`);
    const urls = [
      ...(["oauth2-pkce", "oauth2-implicit", "reference"].includes(type) ? [authorizeUrl ?? "no authorizeUrl"] : []),
      ...(["oauth2-pkce", "reference", "password"].includes(type) ? [tokenUrl ?? "no tokenUrl"] : []),
      ...[revokeUrl, pageUrl].filter((u) => u !== undefined && u !== null), ...attachTo,
    ];
    // Without the slash, "https://example.com" would also stand for "https://example.com.evil".
    for (const u of urls) need(/^https:\/\/[^/]+\//.test(u), `auth: ${u} has to be https and have a path`);
    need(attachTo.every((u) => !String(u).split("/")[2]?.includes("*")), "the host in attachTo can't have a *");
  }

  if (m.tracking) {
    need(list(m.tracking.statuses).length, "tracking needs at least one status");
    const s = m.tracking.score;
    need(!s || (s.step > 0 && s.max > s.min && s.step <= s.max - s.min), "the scores in tracking go from min to max in steps");
    const fields = ["startedAt", "finishedAt", "rereads", "note", "private", "lists", "priority"];
    for (const k of list(m.tracking.keeps)) need(fields.includes(k), `tracking can't keep ${k}`);
  }
  const rows = list(m.settings).flatMap((g) => list(g.rows));
  for (const r of rows) need(r.options?.length ? r.options.some((o: any) => o.id === r.usual) : typeof r.usual === "boolean", `the setting ${r.id} has no fitting usual value`);
  need(new Set(rows.map((r) => r.id)).size === rows.length, "two settings have the same id");
  need(new Set(list(m.tabs).map((t) => t.id)).size === list(m.tabs).length, "two tabs have the same id");
  if (m.commentsOn !== undefined) need(kind === "comments" && list(m.commentsOn).length && list(m.commentsOn).every((p) => p === "series" || p === "chapters"), 'commentsOn is for comments, and has "series", "chapters" or both');
  need((m.theme?.coverAspect ?? 1) > 0 && (m.theme?.cornerRadius ?? 0) >= 0, "the theme has impossible sizes");
  if (kind === "tracker") for (const id of [m.theme?.light, m.theme?.dark]) need(list(m.theme?.variants).some((v) => v.id === id), `there is no theme variant ${id}`);
  return problems;
}

/** A plain zip with fixed dates, so equal input gives equal checksums. */
export function zip(files: [name: string, data: Uint8Array][]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [text, data] of files) {
    const name = Buffer.from(text);
    const packed = deflateRawSync(data, { level: 9 });
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    // Says that the name is UTF-8. Names in ASCII do without, which keeps the checksums of what is already online.
    if (name.length !== text.length) common.writeUInt16LE(0x800, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(0x21, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, name]));
    parts.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}
