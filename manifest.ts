/**
 * Returns the problems of a manifest. The app does most of these checks too, but only when a plugin is installed (`Manifest::parse` in the core).
 * The tests of both use sdk/manifests.json, so that they accept the same manifests. build.test.ts covers the checks that only exist here.
 */
export function validateManifest(m: any, kind: "tracker" | "comments"): string[] {
  const problems: string[] = [];
  const check = (isValid: unknown, problem: string) => { if (!isValid) problems.push(problem); };
  const toList = (value: unknown): any[] => (Array.isArray(value) ? value : []);
  const isId = (id: unknown) => typeof id === "string" && /^[a-zA-Z0-9][\w.-]*$/.test(id);
  // Excludes hosts on the device or in the local network, and wildcards for a whole top-level domain such as `*.com`.
  const isPublicHost = (host: unknown) => typeof host === "string" && /^(\*\.)?([\w-]+\.)+(?!\d|localhost$|local$|internal$)[\w-]+$/i.test(host);
  const isVersion = (v: unknown) => typeof v === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\w.-]+)?(\+[\w.-]+)?$/.test(v);

  check(m.formatVersion === 1, "formatVersion must be 1");
  check(isId(m.id), "id may only contain letters, digits, dots, dashes and underscores");
  check(m.id !== "app.sources", "id is reserved for the app");
  check(toList(m.requires).every(isId), "requires may only contain ids");
  check((m.kind ?? "tracker") === kind, `kind is ${m.kind ?? "tracker"}, but the folder is for ${kind} plugins`);
  check(typeof m.name === "string" && m.name.trim(), "name is missing");
  for (const key of ["version", "minAppVersion"]) check(isVersion(m[key]), `${key} must look like 1.2.3`);
  check(
    toList(m.hosts).length && toList(m.hosts).every(isPublicHost),
    "hosts must be public host names without https:// or a path, such as api.site.example or *.site.example",
  );
  for (const l of toList(m.rateLimits)) check(
    l.host && l.requests > 0 && l.perSeconds > 0, `the rate limit of ${l.host || "a missing host"} must allow at least one request`,
  );
  for (const a of toList(m.seriesAddresses)) check(
    /^https:\/\/[^/]+\/.*\{(id|number)\}/.test(a), `${a} in seriesAddresses must start with https:// and contain {id} or {number}`,
  );

  if (m.auth) {
    const { type, authorizeUrl, tokenUrl, revokeUrl, pageUrl } = m.auth, attachTo = toList(m.auth.attachTo);
    check(["oauth2-pkce", "oauth2-implicit", "reference", "password", "token"].includes(type), `${type} isn't a type of auth`);
    const urls = [
      ...(["oauth2-pkce", "oauth2-implicit", "reference"].includes(type) ? [authorizeUrl ?? "a missing authorizeUrl"] : []),
      ...(["oauth2-pkce", "reference", "password"].includes(type) ? [tokenUrl ?? "a missing tokenUrl"] : []),
      ...[revokeUrl, pageUrl].filter((u) => u !== undefined && u !== null), ...attachTo,
    ];
    // The app compares prefixes. Without the slash, "https://example.com" would also match "https://example.com.evil".
    for (const u of urls) check(/^https:\/\/[^/]+\//.test(u), `auth: ${u} must start with https:// and have a path`);
    check(attachTo.every((u) => !String(u).split("/")[2]?.includes("*")), "the host in attachTo can't contain a *");
  }

  if (m.tracking) {
    check(toList(m.tracking.statuses).length, "tracking needs at least one status");
    const s = m.tracking.score;
    check(!s || (s.step > 0 && s.max > s.min && s.step <= s.max - s.min), "the score in tracking needs max above min and a step between them");
    const fields = ["startedAt", "finishedAt", "rereads", "note", "private", "lists", "priority"];
    for (const k of toList(m.tracking.keeps)) check(fields.includes(k), `${k} in keeps isn't a field of tracking`);
  }
  const rows = toList(m.settings).flatMap((g) => toList(g.rows));
  for (const r of rows) check(
    r.options?.length ? r.options.some((o: any) => o.id === r.usual) : typeof r.usual === "boolean", `the setting ${r.id} needs a valid usual value`,
  );
  check(new Set(rows.map((r) => r.id)).size === rows.length, "two settings have the same id");
  check(new Set(toList(m.tabs).map((t) => t.id)).size === toList(m.tabs).length, "two tabs have the same id");
  if (m.commentsOn !== undefined) check(
    kind === "comments" && toList(m.commentsOn).length && toList(m.commentsOn).every((p) => p === "series" || p === "chapters"),
    'commentsOn is only for comments plugins and may contain "series" and "chapters"',
  );
  check((m.theme?.coverAspect ?? 1) > 0 && (m.theme?.cornerRadius ?? 0) >= 0, "the theme has invalid sizes");
  if (kind === "tracker") for (const id of [m.theme?.light, m.theme?.dark]) check(
    toList(m.theme?.variants).some((v) => v.id === id), `there is no theme variant ${id}`,
  );
  return problems;
}
