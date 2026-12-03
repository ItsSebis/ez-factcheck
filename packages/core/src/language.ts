/**
 * A cheap, deterministic cross-check of the model's language call. Very short texts ("Hallo,
 * schön dass ihr da seid!") get the wrong language from a small model about one time in ten, and
 * the language decides the language of every explanation. Stopword and letter counts are
 * reliable for German against English, so they overrule the model, but only when they are
 * clearly one-sided. Anything unclear returns undefined and the model's answer stands.
 */
const DE = new Set(
  (
    "der die das den dem des ein eine einen einem einer und oder aber nicht kein keine ich du er sie es wir ihr " +
    "mein dein sein unser euer ist sind bin bist seid war waren wird werden wurde hat haben hatte mit von zu zum zur " +
    "für auf aus bei nach über unter vor durch gegen ohne um dass da wenn weil wie was wer wo wann warum auch noch " +
    "schon nur sehr mehr hier dort heute morgen hallo danke bitte guten tag abend nacht tschüss ja nein doch " +
    "im am ins vom beim seinen seine seiner seinem ihren ihre ihrer ihrem eines einer dieser diese dieses diesem " +
    "jede jeder jedes alle allen vielen viele manche kann können muss müssen soll sollen will wollen darf sehr gibt"
  ).split(" "),
);
const EN = new Set(
  (
    "the a an and or but not no i you he she it we they my your his her its our their is are am was were be been " +
    "has have had do does did will would can could should with of to in on at by for from as that this these those " +
    "there here if because how what who where when why also still just very more today tomorrow hello hi thanks " +
    "which than then them his her been being each every some many most other into over under between after before since " +
    "thank please good morning evening night bye yes nice see all"
  ).split(" "),
);
// Words that exist in both languages carry no signal.
const SHARED = new Set([
  "die",
  "was",
  "war",
  "hat",
  "bin",
  "in",
  "an",
  "am",
  "so",
  "are",
  "be",
  "come",
]);
const UMLAUT = /[äöüß]/i;

export type DetectedLanguage = "de" | "en";

export function detectLanguage(text: string): DetectedLanguage | undefined {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let de = 0;
  let en = 0;
  for (const w of words) {
    if (UMLAUT.test(w)) de += 1;
    if (SHARED.has(w)) continue;
    if (DE.has(w)) de += 1;
    if (EN.has(w)) en += 1;
  }
  const total = de + en;
  if (total < 2) return undefined;
  // Clearly one-sided: at least three times as many hits, and at least two.
  if (de >= 2 && de >= 3 * en) return "de";
  if (en >= 2 && en >= 3 * de) return "en";
  return undefined;
}
