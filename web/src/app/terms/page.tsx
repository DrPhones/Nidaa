import type { Metadata } from "next";
import Link from "next/link";
import { contact } from "../_marketing/content";

export const metadata: Metadata = { title: "شروط الاستخدام" };

const SECTIONS: { title: string; points: string[] }[] = [
  { title: "الخدمة", points: ["نقدّم للمحلات منيو إلكترونياً، واستقبال طلبات، وتنبيه العميل عند جاهزية طلبه، وبطاقة ولاء، وتقارير.", "البيع بين المحل وعميله. لسنا طرفاً فيه، ولا نستلم ثمن الطلبات."] },
  { title: "على صاحب المحل", points: ["صحة الأصناف والأسعار ومسببات الحساسية المعروضة، وتحديثها.", "الالتزام بأنظمة نشاطه، ومنها إصدار الفاتورة الضريبية. ملخص الطلب هنا ليس فاتورة ضريبية.", "ألا ينشر صوراً أو نصوصاً لا يملك حق استخدامها.", "حماية بريد الدخول، وإزالة من يترك العمل من الفريق."] },
  { title: "على العميل", points: ["أن يكون الطلب حقيقياً، وأن يدفع ثمنه للمحل عند الاستلام.", "الإلغاء من صفحة الطلب متاح حتى يقبله المحل. بعد ذلك يتواصل مع المحل."] },
  { title: "التنبيهات", points: ["تعتمد على جوال العميل ومتصفحه واتصاله، فقد يتأخر التنبيه أو لا يصل. يبقى رقم الطلب المعروض عند المحل هو المرجع."] },
  { title: "الإيقاف والخروج", points: ["نوقف المنشأة التي تخالف الأنظمة أو تسيء استخدام الخدمة، ونوضح لها السبب.", "يستطيع المالك تنزيل بياناته أو حذف منشأته في أي وقت. تُحذف البيانات نهائياً بعد 30 يوماً من الطلب."] },
];

/** A draft in plain words. It says itself that it still needs a lawyer. */
export default function TermsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-6 leading-relaxed">
      <Link href="/" className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start"><span aria-hidden="true">→</span> الصفحة الرئيسية</Link>
      <h1 className="text-2xl font-bold">شروط الاستخدام</h1>
      <p className="rounded-xl bg-amber-100 px-4 py-3 text-amber-950">نسخة أولية قيد المراجعة القانونية، وقد تتغير قبل الإطلاق الرسمي.</p>
      {SECTIONS.map((s) => (
        <section key={s.title} className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{s.title}</h2>
          <ul className="list-disc ps-6">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      ))}
      <p>
        بياناتك موضحة في <Link href="/privacy" className="btn-link text-base">صفحة الخصوصية</Link>. لأي سؤال راسلنا على <a href={`mailto:${contact.email}`} className="underline"><bdi>{contact.email}</bdi></a>.
      </p>
    </main>
  );
}
