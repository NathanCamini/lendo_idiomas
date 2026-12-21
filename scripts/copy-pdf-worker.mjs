// Copia o worker do pdf.js para /public, para funcionar offline e no Cloudflare.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
try {
  const pkgDir = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const src = path.join(pkgDir, "build", "pdf.worker.min.mjs");
  if (!existsSync("public")) mkdirSync("public");
  copyFileSync(src, path.join("public", "pdf.worker.min.mjs"));
  console.log("pdf.worker.min.mjs copiado para /public");
} catch (e) {
  console.warn("Não foi possível copiar o worker do pdf.js:", e.message);
}
