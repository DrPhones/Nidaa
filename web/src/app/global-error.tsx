"use client";

// Replaces the root layout when the layout itself fails, so it carries its own
// document and plain inline styles (global CSS is not loaded here).
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, fontFamily: "system-ui, Tahoma, sans-serif", background: "#fafafa", color: "#18181b" }}>
        <title>تعذّر عرض الصفحة</title>
        <main style={{ maxWidth: 420, margin: "0 auto", padding: "64px 24px" }}>
          <h1 style={{ fontSize: 22 }}>تعذّر عرض الصفحة</h1>
          <p style={{ lineHeight: 1.7 }}>حدث خطأ غير متوقع. جرّب مرة أخرى بعد قليل.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ minHeight: 44, padding: "0 20px", borderRadius: 8, border: 0, background: "#18181b", color: "#fff", fontSize: 16 }}
          >
            حاول مرة أخرى
          </button>
        </main>
      </body>
    </html>
  );
}
