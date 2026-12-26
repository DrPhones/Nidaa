import type { Metadata } from "next";
import Link from "next/link";
import { apiPoints, contact, faqs, features, pains, privacyPoints, screens, whatsappUrl } from "./_marketing/content";
import { MarketingIcon } from "./_marketing/icons";
import { ReadyDemo } from "./_marketing/ready-demo";
import { ScreenSketch } from "./_marketing/screen-sketch";

// Design rules: web/DESIGN.md. No product name anywhere on this page: the final
// name is not chosen yet (docs/phase-1-plan.md section 11). No prices either:
// pricing is still an open owner decision (section 10.1).
const description =
  "منيو إلكتروني، وطلب من الجوال والطاولة، ونداء على جوال العميل لما يجهز طلبه، للمطاعم والكافيهات وكل محل يجهّز طلبات. بدون تطبيق وبدون أجهزة نداء.";

export const metadata: Metadata = {
  title: "منيو وطلب من الجوال ونداء العميل لكل محل يجهّز طلبات",
  description,
  openGraph: {
    type: "website",
    locale: "ar_SA",
    title: "عميلك يعرف إن طلبه جاهز، بدون جهاز نداء",
    description,
  },
};

const nav = [
  { href: "#demo", label: "التجربة" },
  { href: "#features", label: "المزايا" },
  { href: "#screens", label: "الشاشات" },
  { href: "#integration", label: "الربط بالكاشير" },
  { href: "#faq", label: "الأسئلة" },
] as const;

// The POS API call that creates an order. Field names match src/server/openapi.ts.
const apiExample = `POST /api/v1/tickets
Authorization: Bearer <branch-key>
Idempotency-Key: order-8812

{
  "number": "124",
  "external_ref": "8812"
}`;

function SectionHeading({ id, title, intro }: { id: string; title: string; intro?: string }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 text-center">
      <h2 id={id} className="text-3xl font-bold text-balance sm:text-4xl">
        {title}
      </h2>
      {intro && <p className="text-lg text-pretty text-zinc-600">{intro}</p>}
    </div>
  );
}

export default function Home() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-white focus:px-4 focus:shadow"
      >
        تخطَّ إلى المحتوى
      </a>

      <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="inline-flex min-h-11 items-center font-semibold">
            منيو ونداء وأختام
          </Link>
          <nav aria-label="أقسام الصفحة" className="hidden md:block">
            <ul className="flex items-center gap-2 text-sm font-medium text-zinc-700 lg:gap-4">
              {nav.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    className="inline-flex min-h-11 items-center rounded-lg px-2 transition-colors hover:text-brand"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
            >
              دخول
            </Link>
            <Link href="/login" className="btn-primary inline-flex min-h-11 items-center text-sm">
              سجّل محلك
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* Opening: the offer and the next step, in words only. */}
        <section aria-labelledby="hero-title" className="bg-gradient-to-b from-brand/10 to-zinc-50">
          <div className="mx-auto flex max-w-4xl flex-col items-center gap-7 px-4 pb-16 pt-16 text-center sm:px-6 lg:pb-20 lg:pt-24">
            <h1 id="hero-title" className="text-4xl font-bold leading-tight text-balance sm:text-6xl">
              عميلك يعرف إن <span className="whitespace-nowrap">طلبه جاهز،</span> بدون جهاز نداء
            </h1>
            <p className="max-w-2xl text-lg text-pretty text-zinc-700 sm:text-xl">
              للمطاعم والكافيهات وكل محل يجهّز طلبات: العميل يطلب من طاولته أو سيارته أو الكاشير، ويتابع طلبه من جواله،
              ولما يجهز يوصله تنبيه إذا فعّله. بدون تطبيق وبدون أجهزة نداء.
            </p>
            <div className="flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
              <Link href="/login" className="btn-primary px-7 py-3 text-center text-lg">
                سجّل محلك
              </Link>
              <Link href="/demo" className="btn-secondary px-7 py-3 text-center text-lg">
                جرّب مطعم أو كوفي كامل
              </Link>
            </div>
          </div>
        </section>

        {/* The one change of scale: a working example, full width. */}
        <section id="demo" aria-labelledby="demo-title" className="bg-zinc-100 py-16 lg:py-24">
          <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 sm:px-6">
            <SectionHeading
              id="demo-title"
              title="جرّب النداء بنفسك"
              intro="أنت الكاشير: اضغط «جاهز» وشوف وش يصير على جوال العميل. وجرّب قبلها تفعّل التنبيه من جواله."
            />
            <ReadyDemo />
          </div>
        </section>

        {/* Why it matters. */}
        <section aria-labelledby="pains-title" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <h2 id="pains-title" className="text-3xl font-bold text-balance sm:text-4xl">
              ثلاث مشاكل يومية عند الكاونتر
            </h2>
            <dl className="flex flex-col gap-6">
              {pains.map((p) => (
                <div key={p.title} className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:gap-6">
                  <dt className="text-lg font-semibold">{p.title}</dt>
                  <dd className="text-zinc-600">{p.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* What else is in the dashboard. */}
        <section id="features" aria-labelledby="features-title" className="bg-white py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeading
              id="features-title"
              title="وش تلقى في لوحة التحكم"
              intro="يشتغل جنب نظام الكاشير اللي عندك، وما يستبدله ولا يستقبل مدفوعات."
            />
            <ul className="mt-12 grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4 lg:gap-x-10 lg:gap-y-10">
              {features.map((f) => (
                <li key={f.title} className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <MarketingIcon name={f.icon} className="size-5 shrink-0 text-brand" />
                    {f.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-zinc-600">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Where: any screen in the shop. */}
        <section id="screens" aria-labelledby="screens-title" className="bg-zinc-900 py-16 text-white lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto flex max-w-2xl flex-col gap-3 text-center">
              <h2 id="screens-title" className="text-3xl font-bold text-balance sm:text-4xl">
                أي شاشة عندك تصير شاشة طلبات
              </h2>
              <p className="text-lg text-pretty text-zinc-300">
                كل شاشة تفتح برابط سري من المتصفح بدون تسجيل دخول، وتلغي رابطها من لوحة التحكم متى ما تبي.
              </p>
            </div>
            <ul className="mt-12 grid gap-10 md:grid-cols-3 md:gap-12">
              {screens.map((s) => (
                <li key={s.title} className="flex flex-col gap-4">
                  <ScreenSketch kind={s.kind} />
                  <h3 className="text-lg font-semibold">{s.title}</h3>
                  <p className="text-zinc-300">{s.text}</p>
                </li>
              ))}
            </ul>
            <p className="mt-8 text-center text-sm text-zinc-400">الرسومات أمثلة توضيحية، والأرقام فيها افتراضية.</p>
          </div>
        </section>

        {/* For the shop and its POS developer. */}
        <section id="integration" aria-labelledby="integration-title" className="py-16 lg:py-20">
          <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:items-center">
            <div className="flex min-w-0 flex-col gap-4">
              <h2 id="integration-title" className="text-3xl font-bold text-balance sm:text-4xl">
                بربط أو بدونه
              </h2>
              <p className="text-lg text-pretty text-zinc-600">
                <strong className="font-semibold text-zinc-900">بدون ربط:</strong> الكاشير يكتب رقم كل طلب في شاشة
                الطلبات فيطلع باركوده للعميل، ولما يجهز يضغط «جاهز» عليه.
              </p>
              <p className="text-lg text-pretty text-zinc-600">
                <strong className="font-semibold text-zinc-900">مع ربط:</strong> مبرمج نظام الكاشير يربطه بالواجهة
                البرمجية، فيوصل كل طلب تلقائياً، ونظامك يستلم رابط صفحة الطلب ويطبعه باركود على الفاتورة. ما فيه حالياً
                ربط جاهز مع أنظمة كاشير معيّنة.
              </p>
              <ul className="flex flex-col gap-2">
                {apiPoints.map((p) => (
                  <li key={p} className="flex items-start gap-3 text-zinc-700">
                    <MarketingIcon name="check" className="mt-1 size-4 shrink-0 text-brand" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
              <a href="/api/v1/openapi.json" className="btn-link inline-flex min-h-11 w-fit items-center text-base">
                ملف OpenAPI للمطورين
              </a>
            </div>
            <figure className="flex min-w-0 flex-col gap-2">
              <pre
                dir="ltr"
                tabIndex={0}
                aria-label="مثال طلب من نظام الكاشير"
                className="overflow-x-auto rounded-2xl bg-zinc-900 p-5 text-start font-mono text-sm leading-relaxed text-zinc-100"
              >
                <code>{apiExample}</code>
              </pre>
              <figcaption className="text-sm text-zinc-600">مثال: إنشاء طلب من نظام الكاشير.</figcaption>
            </figure>
          </div>
        </section>

        {/* Trust: customer data. */}
        <section aria-labelledby="privacy-title" className="bg-white py-16 lg:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <h2 id="privacy-title" className="text-3xl font-bold text-balance sm:text-4xl">
                نجمع أقل قدر من بيانات عملائك
              </h2>
              <p className="text-lg text-pretty text-zinc-600">
                اللي تحتاجه الخدمة فقط، ولكل نوع مدة محددة. ما نبيع البيانات ولا نستخدمها للإعلانات.
              </p>
              <Link href="/privacy" className="btn-link inline-flex min-h-11 w-fit items-center text-base">
                اقرأ صفحة الخصوصية
              </Link>
            </div>
            <ul className="flex flex-col gap-4">
              {privacyPoints.map((p) => (
                <li key={p} className="flex items-start gap-3">
                  <MarketingIcon name="check" className="mt-0.5 size-5 shrink-0 text-brand" />
                  <span className="text-zinc-700">{p}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Remaining doubts. */}
        <section id="faq" aria-labelledby="faq-title" className="py-16 lg:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionHeading id="faq-title" title="أسئلة وأجوبة" />
            <div className="mt-10 flex flex-col gap-3">
              {faqs.map((f) => (
                <details key={f.q} className="group rounded-2xl border border-zinc-200 bg-white open:border-brand">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl p-5 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span
                      aria-hidden="true"
                      className="text-2xl leading-none text-brand transition-transform group-open:rotate-45 motion-reduce:transition-none"
                    >
                      +
                    </span>
                  </summary>
                  <p className="px-5 pb-5 leading-relaxed text-zinc-600">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Next step. */}
        <section aria-labelledby="cta-title" className="px-4 pb-16 sm:px-6 lg:pb-24">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 rounded-3xl bg-brand px-6 py-14 text-center text-white">
            <h2 id="cta-title" className="text-3xl font-bold text-balance sm:text-4xl">
              سجّل محلك وجرّب النداء على طلباتك
            </h2>
            <p className="max-w-xl text-lg text-pretty text-white/90">
              سجّل ببريدك، وأضف فرعك ومنيوك، واطبع باركود المنيو لطاولاتك.
            </p>
            <Link
              href="/login"
              className="inline-flex min-h-12 items-center rounded-lg bg-white px-8 text-lg font-semibold text-brand-dark transition-colors hover:bg-zinc-100 focus-visible:outline-white"
            >
              سجّل محلك
            </Link>
            <div className="mt-6 flex flex-col items-center gap-3">
              <p className="text-white/90">عندك سؤال قبل التسجيل؟</p>
              <div className="flex flex-col items-center gap-3 sm:flex-row">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg px-5 font-semibold ring-1 ring-white/60 transition-colors hover:bg-white/10 focus-visible:outline-white"
                >
                  <MarketingIcon name="chat" className="size-5" />
                  راسلنا على واتساب
                  <span dir="ltr" className="font-normal text-white/90">
                    {contact.whatsappDisplay}
                  </span>
                </a>
                <a
                  href={`mailto:${contact.email}`}
                  className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg px-5 font-semibold ring-1 ring-white/60 transition-colors hover:bg-white/10 focus-visible:outline-white"
                >
                  <MarketingIcon name="mail" className="size-5" />
                  راسلنا بالبريد
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-zinc-600 sm:flex-row sm:px-6">
          <p>منيو وطلب من الجوال ونداء العميل لكل محل يجهّز طلبات.</p>
          <nav aria-label="روابط التذييل">
            <ul className="flex flex-wrap items-center justify-center gap-x-5">
              {[
                { href: "/pricing", label: "الأسعار" },
                { href: "/terms", label: "الشروط" },
                { href: "/en", label: "English" },
              ].map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-brand">
                    {l.label}
                  </Link>
                </li>
              ))}
              <li>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-brand"
                >
                  واتساب
                </a>
              </li>
              <li>
                <a href={`mailto:${contact.email}`} className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-brand">
                  البريد
                </a>
              </li>
              <li>
                <Link href="/privacy" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-brand">
                  الخصوصية
                </Link>
              </li>
              <li>
                <a href="/api/v1/openapi.json" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-brand">
                  للمطورين
                </a>
              </li>
              <li>
                <Link href="/login" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-brand">
                  دخول
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </footer>
    </>
  );
}
