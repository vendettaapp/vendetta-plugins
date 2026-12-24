/** For parts of a page that it can do without. */
export async function optional<T>(work: Promise<T>, otherwise: T): Promise<T> {
  try {
    return await work;
  } catch (e) {
    console.warn(`left something out: ${e}`);
    return otherwise;
  }
}

/** Null for what the site doesn't have, such as a series that isn't in someone's list. Everything else that goes wrong still does. */
export async function unlessMissing<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}
