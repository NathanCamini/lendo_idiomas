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

## Tradução e dicas (IA) — dá para usar de graça

O app tenta as IAs configuradas em ordem. Se uma falhar (por exemplo, porque a cota grátis do dia acabou), ele passa para a próxima. Se todas falharem, cai no modo básico. Cada frase analisada fica guardada no navegador, então a mesma frase não gasta cota de novo.

| Opção | Custo | Como ativar |
|---|---|---|
| **Cloudflare Workers AI** (Gemma 4) | Grátis: 10.000 neurons/dia, cerca de 300 a 400 frases | No deploy do Cloudflare funciona **sozinho**, sem chave. No Docker: `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` |
| **Google Gemini** (Flash-Lite) | Plano grátis, sem cartão | `GEMINI_API_KEY`, criada em https://aistudio.google.com/apikey |
| **Groq** (Llama 3.3 70B) | Plano grátis, sem cartão | `GROQ_API_KEY`, criada em https://console.groq.com/keys |
| Claude / OpenAI / Ollama | Pagos ou locais | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENAI_BASE_URL` |
| nenhuma | Grátis | **Modo básico**: tradução automática e só phrasal verbs comuns (inglês) e verbos separáveis (alemão) |

Dica: configure o Gemini e mantenha o Workers AI como reserva. Assim, quando uma das cotas acabar, a outra continua funcionando.

No Cloudflare, as chaves ficam em **Workers & Pages → lendooutrosidiomas → Settings → Variables and Secrets**.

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
