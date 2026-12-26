import type { Metadata } from "next";
import Link from "next/link";
import { contact } from "../_marketing/content";

export const metadata: Metadata = { title: "الخصوصية" };

/**
 * What data is kept, why, where, and for how long. Every period here matches
 * the code: worker clean-ups (30 days for names, notes and push subscriptions;
 * 90 days for rating notes; 2 days for sign-in codes; sessions once expired
 * after 30 days) and the self-service card delete. Where the data is hosted
 * matches deploy/cloudflare.md.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 p-6 leading-relaxed">
      <h1 className="text-2xl font-bold">الخصوصية</h1>
      <p>نجمع أقل قدر ممكن من البيانات، ونستخدمها لتقديم الخدمة فقط، ولا نبيعها ولا نستخدمها للإعلانات.</p>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">من المسؤول عن بياناتك</h2>
        <ul className="list-disc ps-6">
          <li>
            بيانات طلبك وتقييمك وبطاقتك تخص المنشأة التي طلبت منها، والمنصة تعالجها نيابة عنها لتقديم الخدمة.
          </li>
          <li>بيانات حسابات أصحاب المنشآت وفرقهم تخص المنصة نفسها.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">صفحة طلبك</h2>
        <ul className="list-disc ps-6">
          <li>لا نطلب رقم جوالك ولا بريدك.</li>
          <li>قد تكتب أنت أو الكاشير اسمك أو ملاحظة أو وصف سيارتك على الطلب. تُمسح تلقائياً بعد 30 يوماً.</li>
          <li>إذا طلبت من المنيو، نحفظ الأصناف والمبلغ وطريقة الاستلام ورقم الطاولة مع الطلب.</li>
          <li>لمنع الطلبات الوهمية نحفظ بصمة مشفّرة من عنوان الإنترنت الذي طلبت منه، لا العنوان نفسه، وتُحذف خلال ساعات.</li>
          <li>
            إذا فعّلت التنبيهات، يحفظ متصفحك اشتراك إشعارات لهذا الطلب فقط. نحذفه بعد استلام الطلب أو إلغائه، وفي كل
            الأحوال بعد 30 يوماً. تستطيع إيقافه من إعدادات المتصفح في أي وقت.
          </li>
          <li>رقم الطلب وأصنافه وحالته وأوقاته تبقى بلا اسم لتقارير المنشأة.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">سلة المنيو</h2>
        <ul className="list-disc ps-6">
          <li>الأصناف التي تضعها في السلة تُحفظ في متصفحك على هذا الجهاز، ولا تصل إلينا ولا إلى المنشأة حتى تضغط «أرسل الطلب».</li>
          <li>تستطيع إفراغها من السلة نفسها في أي وقت.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">بطاقة الأختام أو النقاط</h2>
        <ul className="list-disc ps-6">
          <li>البطاقة بلا اسم ولا رقم جوال. رابطها السري يُحفظ في متصفحك على هذا الجهاز.</li>
          <li>نسجّل عليها رصيد كل طلب استلمته، والمكافآت التي صرفتها.</li>
          <li>رسائل المحل لا تصلك إلا إذا فعّلتها من بطاقتك. توقفها من البطاقة نفسها، فيُحذف اشتراك جهازك.</li>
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

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">أصحاب المنشآت وفرقهم</h2>
        <ul className="list-disc ps-6">
          <li>نحفظ البريد الإلكتروني للدخول طوال بقاء الحساب.</li>
          <li>رمز الدخول المرسل بالبريد، مع عنوان IP الذي طلبه، يُحذف بعد يومين.</li>
          <li>جلسة الدخول تنتهي بعد 30 يوماً وتُحذف بعدها.</li>
          <li>نسجّل تغييرات الفريق والأسعار والدفع والمكافآت والرسائل، ليراجعها مالك المنشأة.</li>
          <li>إذا طلب المالك حذف منشأته تختفي عن العملاء فوراً، وتُحذف بياناتها بعد 30 يوماً. وتحذف حسابك من صفحة «حسابي».</li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">أين تُحفظ البيانات ومن يساعدنا</h2>
        <ul className="list-disc ps-6">
          <li>قاعدة البيانات لدى Supabase في فرانكفورت، ألمانيا.</li>
          <li>الموقع يعمل عبر شبكة Cloudflare، فتمر الطلبات بخوادمها في عدة دول.</li>
          <li>رموز الدخول تُرسل بالبريد عبر Resend من خوادمها في أيرلندا.</li>
          <li>
            الإشعارات تمر بخدمة الإشعارات في متصفحك (Google أو Apple أو Mozilla)، ومحتواها مشفّر لا تقرؤه تلك الخدمة.
          </li>
          <li>
            إذا استورد مالك المنشأة المنيو من صور أو ملف أو رابط، تُرسل الصور أو الملف أو عنوان الرابط إلى Anthropic في
            الولايات المتحدة لقراءتها، وتفتح خوادم Anthropic الرابط لقراءة صفحته. لا يُرسل معها أي بيانات عن العملاء.
          </li>
          <li>
            إذا أضاف مالك المنشأة رابط فرعه في خرائط قوقل، تُرسل إحداثيات الفرع إلى OpenStreetMap لقراءة عنوانه. لا
            يُرسل معها أي بيانات عن العملاء.
          </li>
          <li>لا نشارك البيانات مع أي جهة أخرى إلا إذا ألزمنا القانون بذلك.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">حقوقك</h2>
        <ul className="list-disc ps-6">
          <li>لك أن تطلب الاطلاع على بياناتك أو تصحيحها أو حذفها.</li>
          <li>التنبيهات وبطاقة الأختام اختيارية، وتستطيع إيقافها أو حذفها في أي وقت.</li>
          <li>
            لطلبات بيانات طلبك، تواصل مع المنشأة التي طلبت منها. ولغير ذلك راسلنا على{" "}
            <a href={`mailto:${contact.email}`} className="underline" dir="ltr">
              {contact.email}
            </a>
            .
          </li>
          <li>ولك تقديم شكوى إلى الهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا).</li>
        </ul>
      </section>

      <Link href="/" className="btn-link inline-flex min-h-11 items-center self-start">
        العودة للرئيسية
      </Link>
    </main>
  );
}
