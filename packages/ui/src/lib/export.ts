import { gradeLetter, type Result } from "@ez-factcheck/core";
import { safeHref as rawHref } from "./safe-url";

/** Parentheses would end a Markdown link early. */
const safeHref = (u: string | undefined): string | undefined =>
  rawHref(u)?.replace(/\(/g, "%28").replace(/\)/g, "%29");

/** Translator signature shared with i18next's `t`. */
export type T = (key: string, opts?: Record<string, unknown>) => string;

/** Markdown specials in text that comes from the checked input or from a model. */
function esc(s: string): string {
  return s
    .replace(/([\\`*_[\]()<>])/g, "\\$1")
    .replace(/\s+/g, " ")
    .trim();
}

function gradeLine(t: T, name: string, score: number | null, letter: boolean, why: string): string {
  if (score === null) return `- **${name}:** ${t("grade.none")}. ${esc(why)}`;
  const l = letter ? gradeLetter(score) : null;
  return `- **${name}:** ${score}${letter ? " / 100" : " %"}${l ? ` (${l})` : ""}. ${esc(why)}`;
}

/** The whole result as Markdown, in the result's own language. Links are http(s) only. */
export function toMarkdown(result: Result, t: T, pageUrl?: string): string {
  const out: string[] = [];
  out.push(`# ${t("app.name")}`, "", esc(result.summary), "");
  const src = result.meta.source;
  if (src && (src.title || src.publisher || src.url)) {
    const href = src.url ? safeHref(src.url) : undefined;
    const label = esc(src.title ?? src.publisher ?? src.url ?? "");
    out.push(`${t("source.label")}: ${href ? `[${label}](${href})` : label}`, "");
  }
  out.push(`## ${t("section.grades")}`, "");
  const g = result.grades;
  out.push(
    gradeLine(t, t("grade.factfulness"), g.factfulness.score, true, g.factfulness.why),
    gradeLine(t, t("grade.neutrality"), g.neutrality.score, true, g.neutrality.why),
    gradeLine(t, t("grade.opinionShare"), g.opinionShare.score, false, g.opinionShare.why),
    "",
  );
  if (result.claims.length > 0) {
    out.push(`## ${t("section.facts")}`, "");
    for (const c of result.claims) {
      out.push(
        `### ${t(`verdict.${c.verdict}`)}: ${esc(c.text)}`,
        "",
        `${t(`confidence.${c.confidence}`)}. ${esc(c.explanation)}`,
        "",
      );
      for (const s of c.sources) {
        const href = safeHref(s.url);
        const label = `${esc(s.publisher)}: ${esc(s.title)}`;
        out.push(
          `- ${href ? `[${label}](${href})` : label} (${t("source.tier", { tier: s.tier })}, ${t(`stance.${s.stance}`)})`,
          `  > ${esc(s.passage)}`,
        );
      }
      if (c.sources.length > 0) out.push("");
    }
  }
  if (result.opinions.length > 0) {
    out.push(`## ${t("section.opinions")}`, "");
    for (const o of result.opinions) {
      out.push(`### ${t(`opinionKind.${o.kind}`)}: ${esc(o.text)}`, "");
      out.push(`**${t("opinion.assumption")}:** ${esc(o.underlyingAssumption)}`, "");
      const list = (title: string, items: string[]) => {
        if (items.length === 0) return;
        out.push(`**${title}:**`, ...items.map((i) => `- ${esc(i)}`), "");
      };
      list(t("opinion.weigh"), o.howToWeigh);
      list(t("opinion.criticise"), o.howToCriticise);
      list(t("opinion.questions"), o.questionsToAsk);
    }
  }
  if (result.limitations.length > 0) {
    out.push(
      `## ${t("section.limitations")}`,
      "",
      ...result.limitations.map((l) => `- ${esc(l)}`),
      "",
    );
  }
  out.push(`_${t("limits.notOracle")} ${t("disclaimer.short")}_`);
  if (pageUrl) out.push("", `${pageUrl}`);
  return out.join("\n") + "\n";
}

/** A file name that is safe on every system: date plus a fixed word, never text from the input. */
export function exportFileName(result: Result, ext: "json" | "png" | "md"): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(result.meta.createdAt)?.[0] ?? "result";
  return `ez-factcheck-${day}.${ext}`;
}

export function toJson(result: Result): string {
  return JSON.stringify(result, null, 2) + "\n";
}

/** Trigger a browser download of text or a blob. */
export function download(name: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
