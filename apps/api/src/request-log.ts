/**
 * Logging without storing inputs (PLAN.md M4). Log events can only carry counts, durations and
 * values from fixed sets: the types below have no field for text, URLs, keys, headers or client
 * addresses, so there is nowhere to put them by accident.
 */

export type LogEvent =
  | { event: "request"; route: string; status: number; ms: number }
  | {
      event: "check";
      input: "text" | "url" | "image";
      outcome: "result" | "error" | "aborted";
      /** ProviderErrorKind or ingest problem, from a fixed set. */
      errorKind?: string;
      claims?: number;
      searches?: number;
      tokens?: number;
      usd?: number;
      ms: number;
    }
  | { event: "suggest"; action: "record" | "assess" | "accept" | "reject" | "block" | "denied" }
  | { event: "share"; action: "create" | "delete" }
  | { event: "limited"; route: string; scope: "rate" | "client" | "global" }
  | { event: "error"; route: string; name: string };

export type LogSink = (line: string) => void;

export type Logger = { log(e: LogEvent): void };

export function createLogger(sink: LogSink = (l) => console.log(l)): Logger {
  return {
    log(e) {
      sink(JSON.stringify({ ts: new Date().toISOString(), ...e }));
    },
  };
}

export const silentLogger: Logger = { log() {} };
