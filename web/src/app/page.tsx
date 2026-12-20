import type { Metadata } from "next";
import Link from "next/link";
import { apiPoints, faqs, features, pains, privacyPoints, screens, steps } from "./_marketing/content";
import { MarketingIcon } from "./_marketing/icons";
import { PhoneMockup } from "./_marketing/phone-mockup";

// No product name anywhere on this page: the final name is not chosen yet
// (docs/phase-1-plan.md section 11). No prices either: pricing is still an
// open owner decision (section 10.1).
const description =
  "منيو إلكتروني، ونداء على جوال العميل لما يجهز طلبه، وبطاقة أختام، للمطاعم والمقاهي. بدون تطبيق للعميل وبدون أجهزة نداء.";

export const metadata: Metadata = {
  title: "منيو إلكتروني ونداء العميل وبطاقة أختام لمطعمك",
  description,
  openGraph: {
    type: "website",
    locale: "ar_SA",
    title: "عميلك يعرف إن طلبه جاهز، بدون جهاز نداء",
    description,
  },
};

const nav = [
  { href: "#how", label: "طريقة العمل" },
  { href: "#features", label: "المزايا" },
  { href: "#screens", label: "الشاشات" },
  { href: "#integration", label: "الربط" },
  { href: "#faq", label: "الأسئلة" },
] as const;

function SectionHeading({ id, eyebrow, title, intro }: { id: string; eyebrow: string; title: string; intro?: string }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 text-center">
      <p className="text-sm font-semibold text-brand">{eyebrow}</p>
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
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        تخطَّ إلى المحتوى
      </a>

      <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex min-h-11 items-center gap-2 font-bold">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand text-white">
              <MarketingIcon name="bell" className="size-5" />
            </span>
            <span>منيو ونداء وولاء</span>
          </Link>
          <nav aria-label="أقسام الصفحة" className="hidden lg:block">
            <ul className="flex items-center gap-6 text-sm font-medium text-zinc-700">
              {nav.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="rounded py-2 transition-colors hover:text-brand">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100">
              دخول
            </Link>
            <Link href="/login" className="btn-primary text-sm">
              ابدأ الآن
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* Hero */}
        <section aria-labelledby="hero-title" className="overflow-hidden bg-gradient-to-b from-brand/10 to-zinc-50">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 py-16 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:py-24">
            <div className="flex flex-col gap-6 text-center lg:text-start">
              <p className="mx-auto w-fit rounded-full bg-white px-3 py-1 text-sm font-medium text-brand ring-1 ring-brand/20 lg:mx-0">
                للمطاعم والمقاهي في السعودية
              </p>
              <h1 id="hero-title" className="text-4xl font-bold leading-tight text-balance sm:text-5xl">
                عميلك يعرف إن طلبه جاهز، بدون جهاز نداء
              </h1>
              <p className="text-lg text-pretty text-zinc-700 sm:text-xl">
                منيو إلكتروني، ونداء على جوال العميل، وبطاقة أختام، في مكان واحد. بدون تطبيق للعميل وبدون أجهزة
                إضافية: أي جوال أو تابلت أو تلفزيون عندك يكفي.
              </p>
              <div className="flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
                <Link href="/login" className="btn-primary px-6 py-3 text-center text-lg">
                  ابدأ الآن
                </Link>
                <a href="#how" className="btn-secondary px-6 py-3 text-center text-lg">
                  شوف كيف يشتغل
                </a>
              </div>
              <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-zinc-600 lg:justify-start">
                {["بدون تطبيق", "بدون أجهزة نداء", "منيو بالعربي والإنجليزي"].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <MarketingIcon name="check" className="size-4 text-brand" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="pt-6">
              <PhoneMockup />
            </div>
          </div>
        </section>

        {/* Problem */}
        <section aria-labelledby="pains-title" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <SectionHeading
            id="pains-title"
            eyebrow="المشكلة"
            title="وقت الذروة ما يرحم"
            intro="ثلاث أشياء تأخذ من وقت موظفينك وراحة عملائك كل يوم."
          />
          <ul className="mt-10 grid gap-4 sm:grid-cols-3">
            {pains.map((p) => (
              <li key={p.title} className="rounded-2xl border border-zinc-200 bg-white p-6">
                <h3 className="text-lg font-semibold">{p.title}</h3>
                <p className="mt-2 text-zinc-600">{p.text}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* How it works */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-20 bg-white py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeading
              id="how-title"
              eyebrow="طريقة العمل"
              title="ثلاث خطوات، وضغطة واحدة للموظف"
              intro="ما يتغير شي في طريقة شغلك: الطلب يُسجَّل كالعادة، والنداء يصير على جوال العميل."
            />
            <ol className="mt-12 grid gap-6 md:grid-cols-3">
              {steps.map((s, i) => (
                <li key={s.title} className="relative flex flex-col gap-3 rounded-2xl bg-zinc-50 p-6 ring-1 ring-zinc-200">
                  <span className="flex size-10 items-center justify-center rounded-full bg-brand text-lg font-bold text-white">
                    {i + 1}
                  </span>
                  <h3 className="text-lg font-semibold">{s.title}</h3>
                  <p className="text-zinc-600">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="features" aria-labelledby="features-title" className="scroll-mt-20 py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeading
              id="features-title"
              eyebrow="المزايا"
              title="كل اللي يحتاجه الكاونتر، في لوحة وحدة"
            />
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((f) => (
                <li
                  key={f.title}
                  className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-6 transition-colors hover:border-brand"
                >
                  <span className="flex size-11 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <MarketingIcon name={f.icon} />
                  </span>
                  <h3 className="font-semibold">{f.title}</h3>
                  <p className="text-sm leading-relaxed text-zinc-600">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Screens */}
        <section id="screens" aria-labelledby="screens-title" className="scroll-mt-20 bg-zinc-900 py-16 text-white lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto flex max-w-2xl flex-col gap-3 text-center">
              <p className="text-sm font-semibold text-teal-300">الشاشات</p>
              <h2 id="screens-title" className="text-3xl font-bold text-balance sm:text-4xl">
                أي شاشة عندك تصير شاشة طلبات
              </h2>
              <p className="text-lg text-pretty text-zinc-300">
                كل شاشة تفتح برابط سري من المتصفح، بدون تسجيل دخول، وتلغي رابطها من اللوحة متى ما تبي.
              </p>
            </div>
            <ul className="mt-12 grid gap-5 md:grid-cols-3">
              {screens.map((s) => (
                <li key={s.title} className="flex flex-col gap-3 rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-teal-400/15 text-teal-300">
                    <MarketingIcon name="screen" />
                  </span>
                  <h3 className="text-lg font-semibold">{s.title}</h3>
                  <p className="text-zinc-300">{s.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Integration */}
        <section id="integration" aria-labelledby="integration-title" className="scroll-mt-20 py-16 lg:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <p className="text-sm font-semibold text-brand">الربط مع نظام الكاشير</p>
              <h2 id="integration-title" className="text-3xl font-bold text-balance sm:text-4xl">
                نظامك يسجّل الطلب، والنداء يصير تلقائياً
              </h2>
              <p className="text-lg text-pretty text-zinc-600">
                واجهة برمجية موثّقة يربطها مبرمج نظامك. وإذا ما عندك ربط، الكاشير يضغط «جاهز» برقم الطلب.
              </p>
              <a href="/api/v1/openapi.json" className="btn-link inline-flex min-h-11 w-fit items-center text-base">
                توثيق الواجهة البرمجية (OpenAPI)
              </a>
            </div>
            <ul className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-6">
              {apiPoints.map((p) => (
                <li key={p} className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
                    <MarketingIcon name="code" className="size-4" />
                  </span>
                  <span className="text-zinc-700">{p}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Privacy */}
        <section aria-labelledby="privacy-title" className="bg-white py-16 lg:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
            <ul className="order-2 flex flex-col gap-3 lg:order-1">
              {privacyPoints.map((p) => (
                <li key={p} className="flex items-start gap-3 rounded-xl bg-zinc-50 p-4 ring-1 ring-zinc-200">
                  <MarketingIcon name="check" className="mt-0.5 size-5 shrink-0 text-brand" />
                  <span className="text-zinc-700">{p}</span>
                </li>
              ))}
            </ul>
            <div className="order-1 flex flex-col gap-4 lg:order-2">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                <MarketingIcon name="shield" className="size-7" />
              </span>
              <h2 id="privacy-title" className="text-3xl font-bold text-balance sm:text-4xl">
                بيانات عملائك بأمان، وبأقل قدر
              </h2>
              <p className="text-lg text-pretty text-zinc-600">
                نجمع اللي تحتاجه الخدمة فقط، ونمسحه بعد مدة محددة. ما نبيع البيانات ولا نستخدمها للإعلانات.
              </p>
              <Link href="/privacy" className="btn-link inline-flex min-h-11 w-fit items-center text-base">
                اقرأ صفحة الخصوصية
              </Link>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20 py-16 lg:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionHeading id="faq-title" eyebrow="الأسئلة الشائعة" title="أسئلة تجينا كثير" />
            <div className="mt-10 flex flex-col gap-3">
              {faqs.map((f) => (
                <details key={f.q} className="group rounded-2xl border border-zinc-200 bg-white open:border-brand">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl p-5 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span
                      aria-hidden="true"
                      className="text-2xl leading-none text-brand transition-transform group-open:rotate-45"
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

        {/* Final call to action */}
        <section aria-labelledby="cta-title" className="px-4 pb-16 sm:px-6 lg:pb-24">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 rounded-3xl bg-brand px-6 py-14 text-center text-white">
            <h2 id="cta-title" className="text-3xl font-bold text-balance sm:text-4xl">
              جهّز محلك في دقائق
            </h2>
            <p className="max-w-xl text-lg text-pretty text-white/90">
              سجّل بالبريد، أضف فرعك ومنيوك، واطبع الباركود. وأول طلب يرن على جوال عميلك اليوم.
            </p>
            <Link
              href="/login"
              className="rounded-lg bg-white px-8 py-3 text-lg font-semibold text-brand-dark transition-colors hover:bg-zinc-100"
            >
              ابدأ الآن
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-zinc-600 sm:flex-row sm:px-6">
          <p>منيو إلكتروني ونداء العميل وبطاقة أختام للمطاعم والمقاهي.</p>
          <nav aria-label="روابط التذييل">
            <ul className="flex items-center gap-5">
              <li>
                <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-brand">
                  الخصوصية
                </Link>
              </li>
              <li>
                <a href="/api/v1/openapi.json" className="inline-flex min-h-11 items-center hover:text-brand">
                  للمطورين
                </a>
              </li>
              <li>
                <Link href="/login" className="inline-flex min-h-11 items-center hover:text-brand">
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
