const KEY = "legs-open-scoring-device";

/**
 * A random id for this phone, kept in localStorage, so the score-change log can tell two phones
 * apart even when both say the same name. Not tied to the person or the device in any other way.
 */
export function getDeviceId(): string | undefined {
  try {
    let id = window.localStorage.getItem(KEY);
    if (!id) {
      id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // Private browsing can refuse storage. The log then just shows no phone id.
    return undefined;
  }
}
