import { useCallback, useState } from "react";
import {
  clearKeys,
  loadSettings,
  saveSettings,
  type Settings,
  type Stores,
} from "@ez-factcheck/ui";

const stores = (): Stores => ({ local: window.localStorage, session: window.sessionStorage });

/** Settings in React state, persisted per the "remember on this device" choice. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings(stores()));
  const update = useCallback((next: Settings) => {
    setSettings(next);
    saveSettings(stores(), next);
  }, []);
  const forgetKeys = useCallback(() => {
    clearKeys(stores());
    setSettings((s) => ({ ...s, llmKey: "", searchKey: "" }));
  }, []);
  return { settings, update, forgetKeys };
}
