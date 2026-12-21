export type ReadMode = "frase" | "paragrafo";

export interface BookMeta {
  id: string;
  title: string;
  lang: string; // código ISO, ex.: "en", "ru", "de"
  createdAt: number;
  paragraphCount: number;
  mode: ReadMode;
  // posição salva: parágrafo + índice da frase dentro do parágrafo
  pos: { p: number; s: number };
  totalUnits?: number;
  unitIndex?: number;
}

export interface Unit {
  text: string;
  p: number; // índice do parágrafo de origem
  s: number; // índice da frase dentro do parágrafo (0 no modo parágrafo)
}

export type ExpressionType =
  | "idiom"
  | "phrasal_verb"
  | "separable_verb"
  | "collocation"
  | "fixed_expression"
  | "grammar";

export interface Expression {
  indices: number[]; // índices das palavras (tokens com letras) na frase
  text: string;
  type: ExpressionType;
  label: string; // rótulo curto em português
  meaning: string; // explicação em português
}

export interface Analysis {
  translation: string;
  expressions: Expression[];
  tips: string[];
  examples: { text: string; translation: string }[];
  vocabulary: { word: string; lemma?: string; meaning: string }[];
  provider: string;
  note?: string;
}
