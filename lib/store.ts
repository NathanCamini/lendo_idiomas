"use client";

import { del, get, set } from "idb-keyval";
import type { Analysis, BookMeta } from "./types";

// Tudo fica no navegador (IndexedDB): sem login, sem servidor de dados.

export async function listBooks(): Promise<BookMeta[]> {
  return ((await get<BookMeta[]>("books")) ?? []).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getBook(id: string): Promise<BookMeta | undefined> {
  return (await listBooks()).find((b) => b.id === id);
}

export async function getParagraphs(id: string): Promise<string[]> {
  return (await get<string[]>(`book:${id}`)) ?? [];
}

export async function saveBook(meta: BookMeta, paragraphs: string[]) {
  await set(`book:${meta.id}`, paragraphs);
  const books = (await listBooks()).filter((b) => b.id !== meta.id);
  await set("books", [...books, meta]);
}

export async function updateBook(id: string, patch: Partial<BookMeta>) {
  const books = await listBooks();
  await set(
    "books",
    books.map((b) => (b.id === id ? { ...b, ...patch } : b)),
  );
}

export async function deleteBook(id: string) {
  await del(`book:${id}`);
  await set(
    "books",
    (await listBooks()).filter((b) => b.id !== id),
  );
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export async function getCachedAnalysis(lang: string, text: string) {
  return get<Analysis>(`an:${lang}:${hash(text)}`);
}

export async function setCachedAnalysis(lang: string, text: string, a: Analysis) {
  await set(`an:${lang}:${hash(text)}`, a);
}
