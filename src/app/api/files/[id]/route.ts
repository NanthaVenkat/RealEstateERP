import { NextResponse } from "next/server";
import { getDocumentForDownload } from "@/lib/services/documents";
import { readStored } from "@/lib/storage";
import { AppError } from "@/lib/errors";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const doc = await getDocumentForDownload(id);
    const buf = await readStored(doc.storageKey);
    const inline = new URL(req.url).searchParams.get("inline") === "1" && (doc.mimeType.startsWith("image/") || doc.mimeType === "application/pdf");
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Length": String(buf.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status });
  }
}
