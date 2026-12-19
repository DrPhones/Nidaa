import type { Metadata } from "next";

export const metadata: Metadata = { title: "الخصوصية | نداء" };

/**
 * What a customer's data is used for and how long it is kept. Every period
 * here matches the code: worker cleanups (30 days for names, notes and push
 * subscriptions; 90 days for rating notes) and the self-service card delete.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 p-6 leading-relaxed">
      <h1 className="text-2xl font-bold">الخصوصية</h1>
      <p>نجمع أقل قدر ممكن من البيانات، ونستخدمها لخدمة طلبك فقط، ولا نبيعها ولا نستخدمها للإعلانات.</p>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">صفحة طلبك</h2>
        <ul className="list-disc ps-6">
          <li>لا نطلب رقم جوالك ولا بريدك.</li>
          <li>قد يكتب الكاشير اسمك أو ملاحظة على الطلب. تُمسح تلقائياً بعد 30 يوماً.</li>
          <li>
            إذا فعّلت التنبيهات، يحفظ متصفحك اشتراك إشعارات لهذا الطلب فقط. نحذفه بعد استلام الطلب أو إلغائه، وفي كل
            الأحوال بعد 30 يوماً. تستطيع إيقافه من إعدادات المتصفح في أي وقت.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">بطاقة الأختام</h2>
        <ul className="list-disc ps-6">
          <li>البطاقة بلا اسم ولا رقم جوال. رابطها السري يُحفظ في متصفحك على هذا الجهاز.</li>
          <li>نسجّل عليها ختماً لكل طلب استلمته، والمكافآت التي صرفتها.</li>
          <li>تستطيع حذف البطاقة وكل أختامها من صفحة البطاقة في أي وقت.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">التقييم</h2>
        <ul className="list-disc ps-6">
          <li>تقييمك بالنجوم يصل للمنشأة بلا اسمك.</li>
          <li>الملاحظة المكتوبة تصل لمالك المنشأة فقط، وتُمسح تلقائياً بعد 90 يوماً.</li>
        </ul>
      </section>

      <p className="text-sm text-zinc-600">لأي طلب يخص بياناتك، تواصل مع المنشأة التي طلبت منها.</p>
    </main>
  );
}
