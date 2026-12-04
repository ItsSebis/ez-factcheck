import { gradeLetter, type Result } from "@ez-factcheck/core";
import type { T } from "./export";

const W = 1200;
const H = 630;

/** Cut `text` until `text …` fits. */
function fitWithEllipsis(measure: (s: string) => number, text: string, maxWidth: number): string {
  let cut = text.replace(/[\s.,;:]+$/, "");
  while (cut && measure(`${cut} …`) > maxWidth) cut = cut.slice(0, -1).trimEnd();
  return `${cut} …`;
}

/** Greedy word wrap with an ellipsis when the text does not fit. `measure` is injected for tests. */
export function wrapLines(
  measure: (s: string) => number,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next) <= maxWidth) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines && lines.every((l) => measure(l) <= maxWidth)) return lines;
  // Too long (or a single word wider than the line): keep the first lines, shorten the last.
  const kept = lines.slice(0, maxLines);
  const last = kept.pop() ?? "";
  const lastIsOverflow = lines.length > maxLines;
  return [
    ...kept,
    lastIsOverflow || measure(last) > maxWidth ? fitWithEllipsis(measure, last, maxWidth) : last,
  ];
}

const VERDICT_COLOR: Record<string, string> = {
  true: "#166534",
  false: "#991b1b",
  misleading: "#9a3412",
  unverifiable: "#404040",
  vague_guess: "#854d0e",
};
const VERDICT_ICON: Record<string, string> = {
  true: "✓",
  false: "✗",
  misleading: "⚠",
  unverifiable: "?",
  vague_guess: "≈",
};

/**
 * A 1200x630 share card: summary, the three grades and up to four claims with their verdicts.
 * Drawn from the result only; no network, nothing from outside the page.
 */
export function drawCard(canvas: HTMLCanvasElement, result: Result, t: T): void {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const font = (px: number, weight = 400) =>
    `${weight} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const measure = (px: number, weight: number) => (s: string) => {
    ctx.font = font(px, weight);
    return ctx.measureText(s).width;
  };

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#1d4ed8";
  ctx.fillRect(0, 0, W, 14);

  const pad = 56;
  ctx.fillStyle = "#171717";
  ctx.textBaseline = "top";
  ctx.font = font(30, 700);
  ctx.fillText(t("app.name"), pad, 44);

  ctx.font = font(30, 400);
  const summary = wrapLines(measure(30, 400), result.summary, W - 2 * pad, 3);
  summary.forEach((l, i) => ctx.fillText(l, pad, 100 + i * 40));

  // Grades
  const g = result.grades;
  const tiles: [string, string][] = [
    [
      t("grade.factfulness"),
      g.factfulness.score === null
        ? "–"
        : `${g.factfulness.score}${gradeLetter(g.factfulness.score) ? ` · ${gradeLetter(g.factfulness.score)}` : ""}`,
    ],
    [
      t("grade.neutrality"),
      g.neutrality.score === null
        ? "–"
        : `${g.neutrality.score}${gradeLetter(g.neutrality.score) ? ` · ${gradeLetter(g.neutrality.score)}` : ""}`,
    ],
    [t("grade.opinionShare"), g.opinionShare.score === null ? "–" : `${g.opinionShare.score} %`],
  ];
  const tw = (W - 2 * pad - 2 * 24) / 3;
  tiles.forEach(([label, value], i) => {
    const x = pad + i * (tw + 24);
    ctx.strokeStyle = "#d4d4d4";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 236, tw, 96);
    ctx.fillStyle = "#525252";
    ctx.font = font(22, 600);
    ctx.fillText(label, x + 18, 248);
    ctx.fillStyle = "#171717";
    ctx.font = font(44, 700);
    ctx.fillText(value, x + 18, 278);
  });

  // Claims
  let y = 356;
  const shown = result.claims.slice(0, 4);
  for (const c of shown) {
    const color = VERDICT_COLOR[c.verdict] ?? "#404040";
    ctx.fillStyle = color;
    ctx.font = font(24, 700);
    const badge = `${VERDICT_ICON[c.verdict] ?? ""} ${t(`verdict.${c.verdict}`)}`;
    ctx.fillText(badge, pad, y);
    ctx.fillStyle = "#171717";
    ctx.font = font(24, 400);
    const [line] = wrapLines(measure(24, 400), c.text, W - 2 * pad - 230, 1);
    ctx.fillText(line ?? "", pad + 230, y);
    y += 42;
  }
  if (result.claims.length > shown.length) {
    ctx.fillStyle = "#525252";
    ctx.font = font(22, 400);
    ctx.fillText(`+ ${result.claims.length - shown.length}`, pad, y);
  }

  ctx.fillStyle = "#525252";
  ctx.font = font(20, 400);
  const note = wrapLines(measure(20, 400), t("disclaimer.short"), W - 2 * pad, 2);
  note.forEach((line, i) => ctx.fillText(line, pad, H - 70 + i * 26));
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png"),
  );
}
