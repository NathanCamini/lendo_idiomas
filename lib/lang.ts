export const LANGUAGES: { code: string; name: string }[] = [
  { code: "en", name: "Inglês" },
  { code: "ru", name: "Russo" },
  { code: "de", name: "Alemão" },
  { code: "fr", name: "Francês" },
  { code: "es", name: "Espanhol" },
  { code: "it", name: "Italiano" },
  { code: "nl", name: "Holandês" },
  { code: "uk", name: "Ucraniano" },
  { code: "pl", name: "Polonês" },
  { code: "sv", name: "Sueco" },
  { code: "ja", name: "Japonês" },
  { code: "zh", name: "Chinês" },
];

export function langName(code: string) {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

const STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "of", "to", "is", "was", "that", "he", "she", "with", "it", "you", "for"],
  de: ["der", "die", "und", "das", "ist", "nicht", "ich", "sie", "mit", "auf", "ein", "zu", "war"],
  fr: ["le", "la", "les", "et", "des", "est", "une", "que", "il", "dans", "pas", "pour", "qui"],
  es: ["el", "la", "los", "y", "que", "es", "una", "en", "por", "con", "para", "del", "se"],
  it: ["il", "la", "che", "e", "di", "non", "una", "per", "sono", "della", "gli", "con", "ho"],
  nl: ["de", "het", "een", "en", "van", "is", "niet", "dat", "zijn", "ik", "op", "met", "voor"],
  sv: ["och", "att", "det", "som", "en", "är", "inte", "jag", "med", "för", "på", "var", "han"],
  pl: ["i", "w", "nie", "się", "na", "że", "to", "jest", "z", "do", "jak", "co", "jego"],
};

/** Detecção simples por alfabeto e palavras frequentes. */
export function detectLanguage(sample: string): string {
  const text = sample.slice(0, 20000);
  if (/[\u3040-\u30ff]/.test(text)) return "ja";
  if ((text.match(/[\u4e00-\u9fff]/g)?.length ?? 0) > 50) return "zh";
  const cyr = text.match(/[\u0400-\u04FF]/g)?.length ?? 0;
  if (cyr > 100) return /[іїєґ]/i.test(text) ? "uk" : "ru";
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1);
  let best = "en";
  let bestScore = -1;
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const score = list.reduce((acc, w) => acc + (freq.get(w) ?? 0), 0);
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return best;
}
