import "server-only";
import QRCode from "qrcode";
import { appUrl } from "./http";
import type { ScreenView } from "./tickets";

/** What a screen's browser receives: the counter screen gets the new order's link as a ready QR image. */
export type PublicScreenView = Omit<ScreenView, "counter"> & {
  counter: { number: string; qrDataUrl: string } | null;
};

export async function toPublicScreenView(view: ScreenView): Promise<PublicScreenView> {
  if (!view.counter) return { ...view, counter: null };
  const url = `${appUrl()}/t/${view.counter.publicToken}`;
  const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 480, errorCorrectionLevel: "M" });
  return { ...view, counter: { number: view.counter.number, qrDataUrl } };
}
