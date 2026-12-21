"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildUnits, tokenize } from "@/lib/segment";
import { getBook, getCachedAnalysis, getParagraphs, setCachedAnalysis, updateBook } from "@/lib/store";
import type { Analysis, BookMeta, Expression, ExpressionType, ReadMode, Unit } from "@/lib/types";

const TYPE_LABEL: Record<ExpressionType, string> = {
  phrasal_verb: "phrasal verb",
  idiom: "expressão idiomática",
  separable_verb: "verbo separável",
  collocation: "colocação / regência",
  fixed_expression: "expressão fixa",
  grammar: "estrutura gramatical",
};
const color = (t: ExpressionType) => `var(--c-${t})`;

// Requisições em andamento, para não pedir a mesma análise duas vezes.
const inflight = new Map<string, Promise<Analysis>>();

async function fetchAnalysis(lang: string, unit: Unit, prev?: string, next?: string): Promise<Analysis> {
  const cached = await getCachedAnalysis(lang, unit.text);
  if (cached) return cached;
  const key = `${lang}:${unit.text}`;
  if (!inflight.has(key)) {
    const p = fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: unit.text, lang, prev, next }),
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || `Erro ${r.status}`);
        // o modo básico não vai para o cache, para a IA tentar de novo depois
        if (data.provider !== "basico") await setCachedAnalysis(lang, unit.text, data);
        return data as Analysis;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return inflight.get(key)!;
}

function Sentence({
  text,
  lang,
  expressions,
  active,
  onPick,
}: {
  text: string;
  lang: string;
  expressions: Expression[];
  active: Expression | null;
  onPick: (e: Expression | null) => void;
}) {
  const tokens = useMemo(() => tokenize(text, lang), [text, lang]);
  const byWord = useMemo(() => {
    const m = new Map<number, Expression[]>();
    for (const e of expressions) for (const i of e.indices) m.set(i, [...(m.get(i) ?? []), e]);
    return m;
  }, [expressions]);

  const len = text.length;
  const size = len < 60 ? "2.3rem" : len < 140 ? "1.9rem" : len < 260 ? "1.55rem" : "1.3rem";

  return (
    <p className={`sentence ${len > 140 ? "long" : ""}`} style={{ fontSize: `clamp(1.15rem, 4.5vw, ${size})` }}>
      {tokens.map((t, k) => {
        let exps: Expression[] = [];
        if (t.wordIndex >= 0) exps = byWord.get(t.wordIndex) ?? [];
        else {
          // espaço/pontuação entre duas palavras da mesma expressão: linha contínua
          const prevW = tokens.slice(0, k).reverse().find((x) => x.wordIndex >= 0);
          const nextW = tokens.slice(k + 1).find((x) => x.wordIndex >= 0);
          if (prevW && nextW && nextW.wordIndex === prevW.wordIndex + 1) {
            const a = byWord.get(prevW.wordIndex) ?? [];
            const b = new Set(byWord.get(nextW.wordIndex) ?? []);
            exps = a.filter((e) => b.has(e));
          }
        }
        if (!exps.length) return <span key={k}>{t.text}</span>;
        const [e1, e2] = exps;
        const style = { "--uc1": color(e1.type), ...(e2 ? { "--uc2": color(e2.type) } : {}) } as React.CSSProperties;
        const hl = active && exps.includes(active);
        return (
          <span
            key={k}
            className={`w u1 ${e2 ? "u2" : ""} ${hl ? "hl" : ""}`}
            style={style}
            title={`${e1.label || TYPE_LABEL[e1.type]}: ${e1.meaning}`}
            onClick={() => {
              const idx = active ? exps.indexOf(active) : -1;
              onPick(idx === -1 ? exps[0] : idx + 1 < exps.length ? exps[idx + 1] : null);
            }}
          >
            {t.text}
          </span>
        );
      })}
    </p>
  );
}

function Reader() {
  const id = useSearchParams().get("id") ?? "";
  const [book, setBook] = useState<BookMeta | null>(null);
  const [paragraphs, setParagraphs] = useState<string[]>([]);
  const [mode, setMode] = useState<ReadMode>("frase");
  const [index, setIndex] = useState(0);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showT, setShowT] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [active, setActive] = useState<Expression | null>(null);
  const [notFound, setNotFound] = useState(false);
  const touch = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      const b = await getBook(id);
      if (!b) return setNotFound(true);
      setBook(b);
      setMode(b.mode);
      setParagraphs(await getParagraphs(id));
    })();
  }, [id]);

  const units = useMemo(() => (book ? buildUnits(paragraphs, book.lang, mode) : []), [paragraphs, book, mode]);

  // posiciona no ponto salvo quando as unidades mudam (abertura ou troca de modo)
  const restoreRef = useRef<{ p: number; s: number } | null>(null);
  useEffect(() => {
    if (!book || !units.length) return;
    const pos = restoreRef.current ?? book.pos;
    restoreRef.current = null;
    let i = units.findIndex((u) => u.p === pos.p && u.s === pos.s);
    if (i < 0) i = units.findIndex((u) => u.p >= pos.p);
    setIndex(Math.max(0, i));
  }, [units, book]);

  const unit = units[index];

  // salva progresso
  useEffect(() => {
    if (!book || !unit) return;
    const t = setTimeout(() => {
      updateBook(book.id, { pos: { p: unit.p, s: unit.s }, mode, unitIndex: index, totalUnits: units.length });
    }, 300);
    return () => clearTimeout(t);
  }, [book, unit, mode, index, units.length]);

  // carrega análise da frase atual e pré-carrega a próxima
  useEffect(() => {
    if (!book || !unit) return;
    let alive = true;
    setAnalysis(null);
    setError(null);
    setShowT(false);
    setShowTips(false);
    setActive(null);
    setLoading(true);
    // pequeno atraso: evita disparar dezenas de análises ao arrastar a barra de progresso
    const t1 = setTimeout(() => {
      fetchAnalysis(book.lang, unit, units[index - 1]?.text, units[index + 1]?.text)
        .then((a) => alive && setAnalysis(a))
        .catch((e) => alive && setError(e.message))
        .finally(() => alive && setLoading(false));
    }, 180);
    const nxt = units[index + 1];
    const t2 = nxt
      ? setTimeout(() => fetchAnalysis(book.lang, nxt, unit.text, units[index + 2]?.text).catch(() => {}), 1200)
      : undefined;
    return () => {
      alive = false;
      clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, [book, unit, units, index]);

  const go = useCallback((d: number) => setIndex((i) => Math.min(units.length - 1, Math.max(0, i + d))), [units.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") go(1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(-1);
      else if (e.key === "t" || e.key === "T" || e.key === "Enter") setShowT((v) => !v);
      else if (e.key === "d" || e.key === "D") setShowTips((v) => !v);
      else if (e.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  if (notFound)
    return (
      <main className="library">
        <p>Livro não encontrado neste navegador.</p>
        <Link className="btn" href="/">
          ← Biblioteca
        </Link>
      </main>
    );
  if (!book || !unit) return <main className="library"><p className="sub">Carregando…</p></main>;

  const presentTypes = [...new Set((analysis?.expressions ?? []).map((e) => e.type))];
  const hasTips = !!analysis && (analysis.tips.length || analysis.examples.length || analysis.vocabulary.length || analysis.expressions.length || analysis.note);

  return (
    <main
      className="reader"
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <header className="topbar">
        <Link className="btn ghost" href="/">
          ←<span className="hide-sm"> Biblioteca</span>
        </Link>
        <div className="book-title">{book.title}</div>
        <div className="seg" role="group" aria-label="Dividir por">
          {(["frase", "paragrafo"] as ReadMode[]).map((m) => (
            <button
              key={m}
              className={mode === m ? "on" : ""}
              onClick={() => {
                if (m === mode) return;
                restoreRef.current = { p: unit.p, s: 0 };
                setMode(m);
              }}
            >
              {m === "frase" ? "Frase" : "Parágrafo"}
            </button>
          ))}
        </div>
      </header>

      <section className="stage">
        <Sentence key={`${mode}-${index}`} text={unit.text} lang={book.lang} expressions={analysis?.expressions ?? []} active={active} onPick={setActive} />

        {active && (
          <div className="expr-card" style={{ "--uc1": color(active.type) } as React.CSSProperties}>
            <div className="lbl">{active.label || TYPE_LABEL[active.type]}</div>
            <div className="txt">{active.text}</div>
            <div>{active.meaning}</div>
          </div>
        )}

        <div className="status">
          {loading ? "Analisando a frase…" : error ? `Não foi possível analisar: ${error}` : ""}
        </div>

        <div className="actions">
          <button className="btn primary" onClick={() => setShowT((v) => !v)} disabled={!analysis}>
            {showT ? "Ocultar tradução" : "Revelar tradução"}
            <kbd className="hide-sm">T</kbd>
          </button>
          <button className="btn" onClick={() => setShowTips((v) => !v)} disabled={!hasTips}>
            {showTips ? "Ocultar dicas" : "Dicas"}
            <kbd className="hide-sm">D</kbd>
          </button>
        </div>

        {showT && analysis && <p className="translation">{analysis.translation || "(sem tradução)"}</p>}

        {showTips && analysis && (
          <div className="tips">
            {analysis.expressions.length > 0 && (
              <>
                <h3>Expressões</h3>
                <ul>
                  {analysis.expressions.map((e, i) => (
                    <li key={i}>
                      <b style={{ color: color(e.type) }}>{e.text}</b> <span className="ex-t">({e.label || TYPE_LABEL[e.type]})</span> — {e.meaning}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {analysis.tips.length > 0 && (
              <>
                <h3>Dicas</h3>
                <ul>
                  {analysis.tips.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </>
            )}
            {analysis.examples.length > 0 && (
              <>
                <h3>Em outros contextos</h3>
                <ul>
                  {analysis.examples.map((x, i) => (
                    <li key={i}>
                      <div className="ex">{x.text}</div>
                      <div className="ex-t">{x.translation}</div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {analysis.vocabulary.length > 0 && (
              <>
                <h3>Vocabulário</h3>
                <ul>
                  {analysis.vocabulary.map((v, i) => (
                    <li key={i}>
                      <b>{v.word}</b>
                      {v.lemma && v.lemma !== v.word ? <span className="ex-t"> ({v.lemma})</span> : null} — {v.meaning}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {analysis.note && <p className="note">{analysis.note}</p>}
          </div>
        )}

        {presentTypes.length > 0 && (
          <div className="legend">
            {presentTypes.map((t) => (
              <span key={t} style={{ "--lc": color(t) } as React.CSSProperties}>
                {TYPE_LABEL[t]}
              </span>
            ))}
          </div>
        )}
      </section>

      <footer className="bottombar">
        <button className="btn nav" onClick={() => go(-1)} disabled={index === 0} aria-label="Anterior">
          ‹
        </button>
        <div className="progress">
          <input
            type="range"
            min={0}
            max={Math.max(0, units.length - 1)}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
            aria-label="Posição no livro"
          />
          <span>
            {index + 1} / {units.length} · {Math.round((index / Math.max(1, units.length - 1)) * 100)}%
          </span>
        </div>
        <button className="btn nav" onClick={() => go(1)} disabled={index >= units.length - 1} aria-label="Próxima">
          ›
        </button>
      </footer>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<main className="library"><p className="sub">Carregando…</p></main>}>
      <Reader />
    </Suspense>
  );
}
