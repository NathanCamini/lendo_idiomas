import type { ReadMode, Unit } from "./types";

// Abreviações que não encerram frase (minúsculas, sem o ponto final).
const ABBREVIATIONS = new Set([
  // en
  "mr", "mrs", "ms", "dr", "st", "jr", "sr", "prof", "vs", "e.g", "i.e", "mt", "vol", "ch", "fig", "capt", "col", "gen", "lt", "sgt", "rev", "gov",
  // de
  "z.b", "u.a", "usw", "bzw", "ca", "evtl", "ggf", "hr", "fr", "nr", "vgl", "d.h", "sog",
  // fr / es / it
  "mme", "mlle", "sra", "dra", "sig", "pág",
  // ru
  "т.е", "т.д", "т.п", "г", "гг", "им", "ул", "стр", "см", "т.к", "др", "проф",
]);

function endsWithAbbreviation(sentence: string): boolean {
  const m = sentence.trim().match(/([\p{L}.]+)\.$/u);
  if (!m) return false;
  const token = m[1].toLowerCase();
  if (ABBREVIATIONS.has(token)) return true;
  // iniciais: "J." "R.R."
  if (/^(\p{Lu}\.)*\p{Lu}$/u.test(m[1])) return true;
  return false;
}

export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
}

export function splitSentences(paragraph: string, lang: string): string[] {
  let raw: string[];
  try {
    const seg = new Intl.Segmenter(lang, { granularity: "sentence" });
    raw = Array.from(seg.segment(paragraph), (s) => s.segment.trim()).filter(Boolean);
  } catch {
    raw = paragraph.split(/(?<=[.!?…])\s+(?=[\p{Lu}"“«„'(])/u).map((s) => s.trim()).filter(Boolean);
  }

  // 1) junta frases quebradas por abreviações/iniciais
  const merged: string[] = [];
  for (const s of raw) {
    const last = merged[merged.length - 1];
    if (last !== undefined && endsWithAbbreviation(last)) merged[merged.length - 1] = `${last} ${s}`;
    else merged.push(s);
  }

  // 2) junta fragmentos muito curtos (ex.: "Yes." / "Ja.") à frase seguinte
  const out: string[] = [];
  let carry = "";
  for (const s of merged) {
    const text = carry ? `${carry} ${s}` : s;
    if (wordCount(text) < 3) carry = text;
    else {
      out.push(text);
      carry = "";
    }
  }
  if (carry) {
    if (out.length) out[out.length - 1] = `${out[out.length - 1]} ${carry}`;
    else out.push(carry);
  }
  return out;
}

export function buildUnits(paragraphs: string[], lang: string, mode: ReadMode): Unit[] {
  const units: Unit[] = [];
  paragraphs.forEach((para, p) => {
    if (mode === "paragrafo") units.push({ text: para, p, s: 0 });
    else splitSentences(para, lang).forEach((text, s) => units.push({ text, p, s }));
  });
  return units;
}

export interface Token {
  text: string;
  wordIndex: number; // -1 para espaços/pontuação
}

/** Divide a frase em tokens; somente palavras recebem índice. */
export function tokenize(text: string, lang: string): Token[] {
  const tokens: Token[] = [];
  let wi = 0;
  try {
    const seg = new Intl.Segmenter(lang, { granularity: "word" });
    for (const s of seg.segment(text)) {
      if (s.isWordLike) tokens.push({ text: s.segment, wordIndex: wi++ });
      else tokens.push({ text: s.segment, wordIndex: -1 });
    }
  } catch {
    for (const part of text.split(/([\p{L}\p{N}'’-]+)/u)) {
      if (!part) continue;
      if (/[\p{L}\p{N}]/u.test(part)) tokens.push({ text: part, wordIndex: wi++ });
      else tokens.push({ text: part, wordIndex: -1 });
    }
  }
  return tokens;
}

export function words(text: string, lang: string): string[] {
  return tokenize(text, lang)
    .filter((t) => t.wordIndex >= 0)
    .map((t) => t.text);
}
