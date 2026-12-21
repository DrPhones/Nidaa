import { CopyButton } from "@/components/copy-button";

/**
 * A screen's link, right after it is made: open it on the screen device by
 * scanning the code, or copy it. Only a hash is stored, so this is the one time
 * it can be shown; a lost link is replaced with «رابط جديد».
 */
export function ScreenLinkBox({ link, qrDataUrl, name }: { link: string; qrDataUrl?: string; name?: string }) {
  return (
    <div className="flex flex-wrap items-start gap-4 rounded-lg bg-amber-50 p-3 text-sm">
      {qrDataUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise
        <img src={qrDataUrl} alt={`رمز QR لرابط ${name ?? "الشاشة"}`} className="h-36 w-36 bg-white" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="font-medium text-zinc-900">
          امسح الرمز بكاميرا جهاز الشاشة، أو انسخ الرابط وافتحه عليه. لن يظهر الرابط مرة أخرى؛ إن ضاع فاطلب «رابط جديد» من
          القائمة.
        </p>
        <a href={link} target="_blank" dir="ltr" className="break-all text-start text-brand underline underline-offset-4">
          {link}
        </a>
        <CopyButton text={link} />
      </div>
    </div>
  );
}
