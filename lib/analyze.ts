// Lógica do servidor: chama uma IA (Anthropic ou compatível com OpenAI/Ollama)
// ou, sem chave configurada, usa um modo básico gratuito.
import { langName } from "./lang";
import { PHRASAL_VERBS, lemmatizeVerb } from "./phrasal";
import { tokenize } from "./segment";
import type { Analysis, Expression, ExpressionType } from "./types";

export interface AnalyzeInput {
  text: string;
  lang: string;
  prev?: string;
  next?: string;
}

const TYPES: ExpressionType[] = ["idiom", "phrasal_verb", "separable_verb", "collocation", "fixed_expression", "grammar"];

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

function buildPrompt(input: AnalyzeInput, wordList: string[]) {
  const language = langName(input.lang);
  const indexed = wordList.map((w, i) => `${i}:${w}`).join(" ");
  const system = `Você é um professor de idiomas que ajuda um falante de português do Brasil a ler livros em ${language}.
Responda SOMENTE com um objeto JSON válido, sem markdown, neste formato:
{
  "translation": "tradução natural e fiel da frase para português do Brasil",
  "expressions": [
    {"indices": [números das palavras], "text": "trecho original", "type": "idiom|phrasal_verb|separable_verb|collocation|fixed_expression|grammar", "label": "rótulo curto em português (ex.: phrasal verb, expressão idiomática, verbo separável, regência verbal, aspecto verbal, colocação)", "meaning": "o que significa e como funciona, em português, 1-2 frases"}
  ],
  "tips": ["2 a 4 dicas curtas em português sobre gramática, vocabulário ou uso desta frase"],
  "examples": [{"text": "outra frase em ${language} usando a principal expressão/estrutura num contexto diferente", "translation": "tradução"}],
  "vocabulary": [{"word": "palavra como aparece", "lemma": "forma de dicionário", "meaning": "significado neste contexto"}]
}
Regras:
- "indices" usa a numeração das palavras fornecida (formato índice:palavra). Inclua TODAS as palavras da expressão, mesmo separadas (ex.: "pick it up" => índices de pick e up; em alemão "rief ... an" => rief e an).
- Marque apenas o que tem valor didático: expressões idiomáticas, phrasal verbs, verbos separáveis (alemão), verbos com preposição/regência, colocações fixas, construções gramaticais típicas (ex.: aspecto perfectivo/imperfectivo em russo, casos regidos). Não marque palavras isoladas comuns.
- Dê 1 a 3 exemplos e de 2 a 6 itens de vocabulário (as palavras menos comuns).
- Se a frase for um título ou fragmento, ainda assim traduza.`;
  const user = `${input.prev ? `Contexto anterior: ${input.prev}\n` : ""}${input.next ? `Contexto seguinte: ${input.next}\n` : ""}
Frase para analisar (${language}):
${input.text}

Palavras numeradas:
${indexed}`;
  return { system, user };
}

function parseJson(raw: string): Record<string, unknown> {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("A IA não retornou JSON");
  return JSON.parse(raw.slice(start, end + 1));
}

function sanitize(obj: Record<string, unknown>, wordCount: number, provider: string): Analysis {
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const expressions: Expression[] = arr(obj.expressions)
    .map((e: Record<string, unknown>) => {
      const indices = arr(e.indices)
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n < wordCount);
      const type = TYPES.includes(e.type as ExpressionType) ? (e.type as ExpressionType) : "fixed_expression";
      return { indices: [...new Set(indices)].sort((a, b) => a - b), text: str(e.text), type, label: str(e.label) || type, meaning: str(e.meaning) };
    })
    .filter((e) => e.indices.length > 0);
  return {
    translation: str(obj.translation),
    expressions,
    tips: arr(obj.tips).map(str).filter(Boolean),
    examples: arr(obj.examples)
      .map((x: Record<string, unknown>) => ({ text: str(x.text), translation: str(x.translation) }))
      .filter((x) => x.text),
    vocabulary: arr(obj.vocabulary)
      .map((x: Record<string, unknown>) => ({ word: str(x.word), lemma: str(x.lemma) || undefined, meaning: str(x.meaning) }))
      .filter((x) => x.word),
    provider,
  };
}

async function callAnthropic(system: string, user: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env("ANTHROPIC_API_KEY")!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: env("ANTHROPIC_MODEL") ?? "claude-haiku-5-5",
      max_tokens: 2000,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  return data.content.map((c) => c.text ?? "").join("");
}

async function callOpenAICompatible(
  system: string,
  user: string,
  base: string,
  model: string,
  key?: string,
  label = "OpenAI",
): Promise<string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${key}`;
  const res = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 2000,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`${label} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return data.choices[0]?.message?.content ?? "";
}

const CF_DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** Workers AI pelo binding "AI" (só existe quando o app roda no Cloudflare). Gratuito: 10.000 neurons/dia. */
async function callWorkersAIBinding(system: string, user: string): Promise<string> {
  const ctx = (globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] as
    | { env?: { AI?: { run: (model: string, input: unknown) => Promise<unknown> } } }
    | undefined;
  const ai = ctx?.env?.AI;
  if (!ai) throw new Error("sem binding AI");
  const out = (await ai.run(env("CF_AI_MODEL") ?? CF_DEFAULT_MODEL, {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    max_tokens: 2000,
    temperature: 0.2,
  })) as { response?: unknown; choices?: { message: { content: string } }[] };
  if (out.choices?.[0]) return out.choices[0].message.content;
  return typeof out.response === "string" ? out.response : JSON.stringify(out.response ?? out);
}

type Provider = { name: string; available: () => boolean; run: (system: string, user: string) => Promise<string> };

// Ordem de tentativa. Se um falhar (ex.: cota gratuita do dia acabou), passa para o próximo.
const PROVIDERS: Provider[] = [
  { name: "anthropic", available: () => !!env("ANTHROPIC_API_KEY"), run: callAnthropic },
  {
    name: "gemini",
    available: () => !!env("GEMINI_API_KEY"),
    run: (s, u) =>
      callOpenAICompatible(s, u, "https://generativelanguage.googleapis.com/v1beta/openai", env("GEMINI_MODEL") ?? "gemini-flash-lite-latest", env("GEMINI_API_KEY"), "Gemini"),
  },
  {
    name: "groq",
    available: () => !!env("GROQ_API_KEY"),
    run: (s, u) =>
      callOpenAICompatible(s, u, "https://api.groq.com/openai/v1", env("GROQ_MODEL") ?? "llama-3.3-70b-versatile", env("GROQ_API_KEY"), "Groq"),
  },
  {
    name: "openai",
    available: () => !!(env("OPENAI_API_KEY") || env("OPENAI_BASE_URL")),
    run: (s, u) =>
      callOpenAICompatible(s, u, env("OPENAI_BASE_URL") ?? "https://api.openai.com/v1", env("OPENAI_MODEL") ?? "gpt-4o-mini", env("OPENAI_API_KEY")),
  },
  {
    name: "cloudflare",
    available: () => !!(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")],
    run: callWorkersAIBinding,
  },
  {
    // Workers AI via API REST: permite usar a cota gratuita do Cloudflare também no Docker.
    name: "cloudflare-api",
    available: () => !!(env("CLOUDFLARE_ACCOUNT_ID") && env("CLOUDFLARE_API_TOKEN")),
    run: (s, u) =>
      callOpenAICompatible(s, u, `https://api.cloudflare.com/client/v4/accounts/${env("CLOUDFLARE_ACCOUNT_ID")}/ai/v1`, env("CF_AI_MODEL") ?? CF_DEFAULT_MODEL, env("CLOUDFLARE_API_TOKEN"), "Workers AI"),
  },
];

/** Tradução gratuita (sem chave) — endpoint público do Google Tradutor, com MyMemory de reserva. */
export async function freeTranslate(text: string, from: string): Promise<string> {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=pt&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as [Array<[string]>];
      const out = data[0].map((p) => p[0]).join("");
      if (out) return out;
    }
  } catch {}
  const res = await fetch(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${from}|pt-BR`,
  );
  const data = (await res.json()) as { responseData?: { translatedText?: string } };
  return data.responseData?.translatedText ?? "";
}

const DE_PARTICLES = new Set(["an", "auf", "aus", "ab", "mit", "zu", "ein", "vor", "nach", "zurück", "weg", "los", "fest", "hin", "her", "um", "bei", "weiter", "fort", "heim", "zusammen", "vorbei", "herein", "hinaus", "heraus"]);
const EN_PARTICLES = new Set(["up", "down", "out", "off", "on", "in", "away", "back", "over", "through", "around", "about", "along", "across", "after", "into", "for", "forward", "ahead", "by"]);

function basicExpressions(text: string, lang: string): Expression[] {
  const tokens = tokenize(text, lang);
  const ws = tokens.filter((t) => t.wordIndex >= 0).map((t) => t.text);
  const found: Expression[] = [];
  if (lang === "en") {
    for (let i = 0; i < ws.length; i++) {
      const lemma = lemmatizeVerb(ws[i]);
      if (!lemma) continue;
      for (let j = i + 1; j <= Math.min(i + 3, ws.length - 1); j++) {
        const part = ws[j].toLowerCase();
        if (!EN_PARTICLES.has(part)) continue;
        const key = `${lemma} ${part}`;
        if (PHRASAL_VERBS[key]) {
          found.push({ indices: [i, j], text: `${ws[i]} … ${ws[j]}`, type: "phrasal_verb", label: "phrasal verb", meaning: `${key}: ${PHRASAL_VERBS[key]}` });
          break;
        }
      }
    }
  }
  if (lang === "de") {
    tokens.forEach((t, k) => {
      if (t.wordIndex < 0 || !DE_PARTICLES.has(t.text)) return;
      const rest = tokens.slice(k + 1).find((x) => x.text.trim());
      if (!rest || /[.,;:!?…»"”]/.test(rest.text)) {
        found.push({ indices: [t.wordIndex], text: t.text, type: "separable_verb", label: "verbo separável", meaning: `“${t.text}” no fim da oração costuma ser o prefixo de um verbo separável: junte-o ao verbo conjugado da oração para achar o significado.` });
      }
    });
  }
  return found;
}

export async function analyze(input: AnalyzeInput): Promise<Analysis> {
  const wordList = tokenize(input.text, input.lang)
    .filter((t) => t.wordIndex >= 0)
    .map((t) => t.text);
  const { system, user } = buildPrompt(input, wordList);

  const errors: string[] = [];
  for (const p of PROVIDERS) {
    if (!p.available()) continue;
    try {
      const result = sanitize(parseJson(await p.run(system, user)), wordList.length, p.name);
      if (result.translation) return result;
      errors.push(`${p.name}: resposta vazia`);
    } catch (e) {
      errors.push(`${p.name}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
  }

  let translation = "";
  try {
    translation = await freeTranslate(input.text, input.lang);
  } catch {
    translation = "(tradução gratuita indisponível no momento — verifique a conexão com a internet)";
  }
  return {
    translation,
    expressions: basicExpressions(input.text, input.lang),
    tips: [],
    examples: [],
    vocabulary: [],
    provider: "basico",
    note: errors.length
      ? `Modo básico (a IA não respondeu: ${errors.join(" | ")}). Se a cota gratuita do dia acabou, ela volta amanhã.`
      : "Modo básico: tradução automática gratuita e detecção simples de expressões. Configure uma IA gratuita (veja o README: GEMINI_API_KEY, GROQ_API_KEY ou Workers AI do Cloudflare) para dicas, exemplos e marcação completa.",
  };
}
