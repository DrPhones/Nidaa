import "server-only";
import { cookies } from "next/headers";

// The «ابدأ من هنا» checklist ticks «اطبع الباركود» once the owner pressed
// «طباعة» on the QR page. There is no column for it (that would need a
// migration), so it is remembered per browser, per establishment, in a cookie
// that only says it happened. A different browser shows the step again.
const secure = process.env.NODE_ENV === "production";
const name = (establishmentId: string) => `qr_printed_${establishmentId}`;

export async function rememberQrPrinted(establishmentId: string): Promise<void> {
  (await cookies()).set(name(establishmentId), "1", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/dashboard",
    maxAge: 60 * 60 * 24 * 400,
  });
}

export async function qrPrinted(establishmentId: string): Promise<boolean> {
  return (await cookies()).get(name(establishmentId))?.value === "1";
}
