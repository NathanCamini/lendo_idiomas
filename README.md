# Lendo outros idiomas

App local em Next.js para estudar idiomas lendo livros: você envia um PDF (inglês, russo, alemão…) e lê **uma frase por vez**, centralizada na tela, com:

- botão **Revelar tradução** (sempre para português);
- **Dicas** da frase: gramática, vocabulário e exemplos de uso em outros contextos;
- **linha pontilhada** sob expressões: phrasal verbs, expressões idiomáticas, verbos separáveis (alemão), regência/aspecto (russo), colocações. Cada tipo tem uma cor, e a linha segue contínua quando a expressão tem várias palavras. Clique para ver o significado.

Sem login, sem banco de dados: livros, progresso e análises ficam salvos no próprio navegador (IndexedDB).

## Rodar com Docker

```bash
cp .env.example .env      # opcional: coloque sua chave de IA
docker compose up --build
```

Abra http://localhost:3000

## Rodar sem Docker

```bash
npm install
npm run dev
```

## Tradução e dicas (IA)

| Configuração (.env) | O que você ganha |
|---|---|
| nenhuma | **Modo básico**: tradução gratuita (Google Tradutor público), phrasal verbs comuns (inglês) e partículas de verbos separáveis (alemão) |
| `ANTHROPIC_API_KEY` | Tradução, dicas, exemplos, vocabulário e marcação completa de expressões com Claude |
| `OPENAI_API_KEY` | O mesmo, via OpenAI |
| `OPENAI_BASE_URL` + `OPENAI_MODEL` | Qualquer API compatível, inclusive **Ollama** local (`http://host.docker.internal:11434/v1`) |

As análises ficam em cache no navegador, então cada frase só é analisada uma vez.

## Atalhos

- `→` / `←`: próxima / anterior (no celular, deslize para os lados)
- `T` ou `Enter`: revelar tradução
- `D`: dicas
- Botões **Frase / Parágrafo**: escolhe como o texto é dividido

## Publicar no Cloudflare (Workers)

```bash
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY   # opcional
npm run deploy
```

Também dá para conectar este repositório em **Cloudflare → Workers & Pages → Create → Import a repository**, com o comando de build `npx opennextjs-cloudflare build` e o de deploy `npx opennextjs-cloudflare deploy`.

## Observações

- PDFs escaneados (só imagem) precisam de OCR antes de serem enviados.
- A divisão de frases usa `Intl.Segmenter`, com ajustes para abreviações (Mr., Dr., z.B., т.е.…) e iniciais; fragmentos muito curtos (“Yes.”) são unidos à frase seguinte.
