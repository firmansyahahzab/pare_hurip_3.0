import { NextResponse } from "next/server";
import { guarded, jsonBody, RequestError, rpc } from "@/lib/land/server";

export async function GET(req: Request) {
  return guarded(req, async () => NextResponse.json(await rpc("ph_lahan_validation_ack_list")));
}

export async function POST(req: Request) {
  return guarded(req, async () => {
    const body = await jsonBody(req);
    const code = typeof body.kode_wilayah === "string" ? body.kode_wilayah.trim() : "";
    const year = Number(body.tahun);
    const fingerprint = typeof body.fingerprint === "string" ? body.fingerprint : "";
    if (!code || code.length > 20 || !Number.isInteger(year) || year < 1900 || year > 9999 || !fingerprint || fingerprint.length > 4096) {
      throw new RequestError("Data konfirmasi validasi tidak valid.");
    }
    const saved = await rpc("ph_lahan_validation_ack_save", { p_code: code, p_year: year, p_fingerprint: fingerprint });
    return NextResponse.json(saved);
  });
}

export async function DELETE(req: Request) {
  return guarded(req, async () => {
    const body = await jsonBody(req);
    const code = typeof body.kode_wilayah === "string" ? body.kode_wilayah.trim() : "";
    const year = Number(body.tahun);
    if (!code || code.length > 20 || !Number.isInteger(year) || year < 1900 || year > 9999) {
      throw new RequestError("Data konfirmasi validasi tidak valid.");
    }
    await rpc("ph_lahan_validation_ack_delete", { p_code: code, p_year: year });
    return NextResponse.json({ success: true });
  });
}
