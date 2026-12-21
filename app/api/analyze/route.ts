import { NextResponse } from "next/server";
import { analyze } from "@/lib/analyze";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { text?: string; lang?: string; prev?: string; next?: string };
    if (!body.text || !body.lang) {
      return NextResponse.json({ error: "Informe text e lang" }, { status: 400 });
    }
    const result = await analyze({
      text: body.text.slice(0, 4000),
      lang: body.lang,
      prev: body.prev?.slice(0, 600),
      next: body.next?.slice(0, 600),
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
