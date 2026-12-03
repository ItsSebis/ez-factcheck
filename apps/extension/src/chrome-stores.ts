import type { Stores } from "@ez-factcheck/ui";

type Store = Stores["local"];

/**
 * The shared settings code is synchronous (it was written for localStorage). chrome.storage is
 * asynchronous, so everything is read once at start into memory, and every write goes through to
 * chrome.storage.local. Keys live in chrome.storage.local only: never `sync`, so they are not
 * uploaded to a Google account.
 */
export class WriteThroughStore implements Store {
  constructor(
    private readonly data: Map<string, string>,
    private readonly write: (key: string, value: string | undefined) => void,
  ) {}
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
    this.write(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
    this.write(key, undefined);
  }
}

export async function createChromeStores(
  area: Pick<chrome.storage.LocalStorageArea, "get" | "set" | "remove">,
): Promise<{
  stores: Stores;
  get: (key: string) => string | undefined;
  set: (k: string, v: string) => void;
}> {
  const all = await area.get(null);
  const data = new Map<string, string>();
  for (const [k, v] of Object.entries(all)) if (typeof v === "string") data.set(k, v);
  const store = new WriteThroughStore(data, (k, v) => {
    if (v === undefined) void area.remove(k);
    else void area.set({ [k]: v });
  });
  // The extension always keeps keys on this device (it has no "this tab only"), so settings are saved
  // with remember = true and the keys go to `local`. `session` must be a different object: the shared
  // code clears "the other place" after writing the keys, which would erase them if it were the same.
  const unused = new WriteThroughStore(new Map(), () => undefined);
  return {
    stores: { local: store, session: unused },
    get: (k) => data.get(k),
    set: (k, v) => store.setItem(k, v),
  };
}
