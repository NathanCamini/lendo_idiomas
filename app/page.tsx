"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LANGUAGES, detectLanguage, langName } from "@/lib/lang";
import { extractParagraphs } from "@/lib/pdf";
import { deleteBook, listBooks, saveBook } from "@/lib/store";
import type { BookMeta } from "@/lib/types";

export default function Library() {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<string>("auto");
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => listBooks().then(setBooks), []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleFile(file: File) {
    setError(null);
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Envie um arquivo PDF.");
      return;
    }
    try {
      setBusy("Lendo o PDF…");
      const { paragraphs, title } = await extractParagraphs(file, (p, t) => setBusy(`Extraindo texto: página ${p} de ${t}`));
      if (!paragraphs.length) {
        setError("Não encontrei texto neste PDF. Se ele for escaneado (imagem), é preciso passar por OCR antes.");
        return;
      }
      const detected = lang === "auto" ? detectLanguage(paragraphs.slice(0, 80).join(" ")) : lang;
      const meta: BookMeta = {
        id: crypto.randomUUID(),
        title: title || file.name.replace(/\.pdf$/i, ""),
        lang: detected,
        createdAt: Date.now(),
        paragraphCount: paragraphs.length,
        mode: "frase",
        pos: { p: 0, s: 0 },
      };
      await saveBook(meta, paragraphs);
      await refresh();
    } catch (e) {
      setError(`Falha ao ler o PDF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="library">
      <h1>Lendo outros idiomas</h1>
      <p className="sub">Envie um livro em PDF e leia uma frase por vez, com tradução para o português, dicas e expressões marcadas.</p>

      <div
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) handleFile(f);
        }}
      >
        {busy ? (
          <p>{busy}</p>
        ) : (
          <>
            <p>Arraste o PDF aqui</p>
            <p className="hint">ou</p>
            <div className="form-row">
              <label className="hint">
                Idioma do livro{" "}
                <select value={lang} onChange={(e) => setLang(e.target.value)}>
                  <option value="auto">Detectar automaticamente</option>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn primary" onClick={() => inputRef.current?.click()}>
                Escolher PDF
              </button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = "";
              }}
            />
            <p className="hint" style={{ marginTop: "1rem" }}>
              O livro fica salvo só neste navegador.
            </p>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}

      {books.length > 0 && (
        <ul className="books">
          {books.map((b) => {
            const pct = b.totalUnits ? Math.round(((b.unitIndex ?? 0) / Math.max(1, b.totalUnits - 1)) * 100) : 0;
            return (
              <li key={b.id} className="book">
                <div className="info">
                  <div className="title">{b.title}</div>
                  <div className="meta">
                    {langName(b.lang)} · {b.paragraphCount} parágrafos{b.totalUnits ? ` · ${pct}% lido` : ""}
                  </div>
                  <div className="bar">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <Link className="btn primary" href={`/ler?id=${b.id}`}>
                  {b.unitIndex ? "Continuar" : "Ler"}
                </Link>
                <button
                  className="btn ghost"
                  title="Remover livro"
                  onClick={async () => {
                    if (confirm(`Remover “${b.title}” deste navegador?`)) {
                      await deleteBook(b.id);
                      refresh();
                    }
                  }}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
