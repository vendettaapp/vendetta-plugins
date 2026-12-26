/** Returns the fallback when an optional part of a page fails to load. */
export async function withFallback<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch (e) {
    console.warn(`Optional content failed to load: ${e}`);
    return fallback;
  }
}

/** Turns an HTTP 404 into null, for example for a series that isn't in the user's list. Other errors are thrown. */
export async function nullIfNotFound<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}
