"use client";

interface Line {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

const TERMINAL = /[.!?…:;»"”’)\]]$/u;

const words = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Junta duas linhas, removendo hifenização de fim de linha. */
function joinLines(a: string, b: string): string {
  const m = a.match(/(\p{L})[-¬\u00AD]$/u);
  if (m && /^\p{Ll}/u.test(b) && !/^(und|oder|and|or|и|или|et|ou|y|o|e)\b/u.test(b)) {
    return a.slice(0, -1) + b;
  }
  return `${a} ${b}`;
}

/** Extrai parágrafos limpos de um PDF (roda no navegador). */
export async function extractParagraphs(
  file: File,
  onProgress?: (page: number, total: number) => void,
): Promise<{ paragraphs: string[]; title?: string }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  let title: string | undefined;
  try {
    const meta = await doc.getMetadata();
    const t = (meta.info as Record<string, unknown>)?.Title;
    if (typeof t === "string" && t.trim().length > 2) title = t.trim();
  } catch {}

  const paragraphs: string[] = [];
  let open = ""; // parágrafo em construção (pode atravessar páginas)

  const flush = () => {
    const t = open.replace(/\s+/g, " ").trim();
    if (t) paragraphs.push(t);
    open = "";
  };

  for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
    onProgress?.(pageNo, doc.numPages);
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();

    // agrupa itens em linhas pela coordenada Y
    const lines: Line[] = [];
    for (const raw of content.items as Array<Record<string, unknown>>) {
      const str = raw.str as string | undefined;
      if (str === undefined) continue;
      const tr = raw.transform as number[];
      const x = tr[4];
      const y = tr[5];
      const size = Math.abs(tr[3]) || Math.abs(tr[0]) || 10;
      const w = (raw.width as number) || 0;
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - y) < size * 0.5) {
        const gap = x - (last.x + last.width);
        const needSpace = gap > size * 0.15 && !last.text.endsWith(" ") && !str.startsWith(" ");
        last.text += (needSpace ? " " : "") + str;
        last.width = Math.max(last.width, x + w - last.x);
        last.size = Math.max(last.size, size);
      } else if (str.trim()) {
        lines.push({ text: str, x, y, width: w, size });
      }
    }

    const clean = lines
      .map((l) => ({ ...l, text: l.text.replace(/\s+/g, " ").trim() }))
      .filter((l) => l.text && !/^[\divxlcIVXLC\s\-–—]+$/.test(l.text)); // remove números de página
    if (!clean.length) continue;

    const gaps: number[] = [];
    for (let i = 1; i < clean.length; i++) {
      const g = clean[i - 1].y - clean[i].y;
      if (g > 0) gaps.push(g);
    }
    const lineGap = median(gaps) || 14;
    const minX = Math.min(...clean.map((l) => l.x));
    const maxRight = Math.max(...clean.map((l) => l.x + l.width));

    clean.forEach((line, i) => {
      if (i === 0) {
        // início de página: continua o parágrafo anterior se ele não terminou
        const startsNew = /^\p{Lu}|^["“«„—–-]/u.test(line.text);
        if (open && startsNew && (TERMINAL.test(open.trim()) || words(open) <= 8)) flush();
        open = open ? joinLines(open, line.text) : line.text;
        return;
      }
      const prev = clean[i - 1];
      const gap = prev.y - line.y;
      const bigGap = gap > lineGap * 1.45 || gap < 0;
      const indented = line.x - minX > line.size * 1.2 && TERMINAL.test(prev.text);
      const prevShort = prev.x + prev.width < maxRight - line.size * 4 && TERMINAL.test(prev.text);
      const sizeChange = Math.abs(prev.size - line.size) > 1.5;
      // título/cabeçalho: linha curta, sem pontuação final, seguida de linha com maiúscula
      const heading =
        !TERMINAL.test(prev.text) &&
        words(prev.text) <= 8 &&
        prev.x + prev.width < maxRight - line.size * 4 &&
        /^\p{Lu}|^["“«„—–-]/u.test(line.text);
      if (bigGap || indented || prevShort || sizeChange || heading) {
        flush();
        open = line.text;
      } else {
        open = joinLines(open, line.text);
      }
    });
    page.cleanup();
  }
  flush();
  await task.destroy();

  return { paragraphs: paragraphs.filter((p) => /\p{L}/u.test(p)), title };
}
