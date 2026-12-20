# النشر على Cloudflare Workers

التطبيق يعمل على Cloudflare Workers عبر `@opennextjs/cloudflare`. القاعدة PostgreSQL على Neon
(فرانكفورت، `aws-eu-central-1`، أقرب منطقة للسعودية)، ويصل إليها Cloudflare عبر Hyperdrive.
بقيت القاعدة PostgreSQL لأن عزل المنشآت مبني على RLS، وD1 (SQLite) لا يدعمه.

## ما الذي يعمل أين

| الجزء | على Cloudflare | ملاحظات |
| --- | --- | --- |
| التطبيق والصفحات والـ API | Worker واحد `nidaa-web` | اتصال جديد بالقاعدة لكل طلب (Hyperdrive يجمع الاتصالات) |
| الرنين وإعادته والـ Webhooks | Durable Object `JobScheduler` | يوقظه التطبيق بعد كل حفظ يضيف عملاً، ويضبط منبّهه لموعد العمل التالي فقط؛ القاعدة تنام حين لا يوجد عمل |
| التنظيف وشبكة أمان | Cron كل ساعة (الدقيقة 17) | يمسح بيانات العملاء بعد 30 يوماً، ويوقظ المجدول احتياطاً |
| الصور والملفات الثابتة | Static Assets | من مخرجات البناء |

`Cache Components` معطّلة: المحوّل لا يشغّلها بعد على Workers (طلبات تتعلق). تُعاد حين يصدر الإصلاح
(opennextjs/opennextjs-cloudflare#1318).

## الخطة والتكلفة (مقاسة محلياً، الحد الأعلى لأنها تشمل وقت القاعدة)

| الطلب | الزمن الوسيط |
| --- | --- |
| استعلام حالة الطلب (يتكرر كل 4 ثوانٍ) | 14ms |
| صفحة الدخول | 18ms |
| صفحة طلب العميل | 23ms |
| لوحة التحكم | 26ms |
| المنيو (80 صنفاً) | 30ms |
| قائمة الطلبات | 34ms |

الخطة المجانية تسمح بـ 10ms من المعالج لكل طلب و100 ألف طلب واستعلام Hyperdrive يومياً، وشاشة واحدة
تتحدث كل ثانيتين تقارب هذا الحد وحدها. لذلك الخطة الواقعية **Workers Paid (5$ شهرياً)**.
Neon المجاني: 100 ساعة حوسبة (CU-hour) شهرياً لكل مشروع، أي نحو 13 ساعة نشاط يومياً بأصغر حجم؛ إن
تجاوزها توقفت القاعدة حتى الشهر التالي. فرع واحد بساعات عمل معتادة قريب من الحد، فراقب الاستهلاك.

## الإعداد مرة واحدة

يحتاج: حساب Cloudflare فيه نطاق `demeure.vip`، ومشروع Neon، وتوكن API من Cloudflare بصلاحيات
Workers Scripts وWorkers Routes وHyperdrive وDurable Objects (يُحفظ في متغير `CLOUDFLARE_API_TOKEN`
على جهاز النشر، لا في ملف).

1. **القاعدة (Neon):** أنشئ مشروعاً في `aws-eu-central-1`، ثم شغّل `web/db/bootstrap.sql` بدور
   مالك المشروع عبر `psql` (كلمات المرور متغيرات psql: `-v owner_password=... -v app_password=...
   -v worker_password=...`، كل واحدة 32 حرفاً عشوائياً على الأقل). لا تستخدم أدوار لوحة Neon للتطبيق:
   أدوار اللوحة أعضاء في `neon_superuser` وتتجاوز RLS. ثم الترحيلات:
   `MIGRATION_DATABASE_URL=<nidaa_owner> npm run db:migrate`.
2. **Hyperdrive:** إعدادان، والتخزين المؤقت معطّل في الاثنين (النتائج تعتمد على إعدادات المعاملة):
   ```
   npx wrangler hyperdrive create nidaa-app --connection-string="$APP_URL_NIDAA_APP" --caching-disabled
   npx wrangler hyperdrive create nidaa-worker --connection-string="$WORKER_URL_NIDAA_WORKER" --caching-disabled
   ```
   ضع المعرّفين في `web/wrangler.jsonc` مكان `REPLACE_WITH_...` (المعرّف ليس سراً).
3. **الأسرار** (كل أمر يطلب القيمة ولا تمر بملف):
   ```
   npx wrangler secret put AUTH_SECRET
   npx wrangler secret put WEBHOOK_SECRET_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put ANTHROPIC_API_KEY   # اختياري: استيراد المنيو بالصور
   ```
   وغير السرية في `vars` داخل `wrangler.jsonc`: `VAPID_PUBLIC_KEY` و`VAPID_SUBJECT` (mailto: بريد
   التواصل) و`EMAIL_FROM`. `APP_URL` و`TRUST_PROXY=1` و`CLIENT_IP_HEADER=cf-connecting-ip` موجودة.
4. **النشر:** من `web/`: `npm run cf:deploy`. ينشئ النطاق `app.demeure.vip` وسجل DNS وشهادته تلقائياً
   (النطاق في الحساب نفسه). روابط `*.workers.dev` والمعاينات معطّلة.

## التحقق بعد النشر

- `https://app.demeure.vip/` و`/login` و`/m/<slug>` تعيد 200.
- إنشاء طلب ثم «جاهز»: يصل الإشعار خلال ثوانٍ، وتعاد الرنة بعد دقيقة إن لم يفتحه العميل.
- `npx wrangler tail nidaa-web` بلا أخطاء متكررة.

## التشغيل المحلي على بيئة Workers

`npm run cf:build` ثم `npx wrangler dev` مع:
- `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` و`..._HYPERDRIVE_WORKER` في البيئة (لا في ملف مُتتبَّع).
- ملف `web/.dev.vars` (متجاهَل في git) للأسرار المحلية، و`APP_URL=http://127.0.0.1:8787`.

## مخاطر معروفة

- **DNS rebinding في الـ Webhooks:** على Node يُفحص العنوان المحلول لحظة الاتصال؛ fetch في Workers
  لا يسمح بذلك، فيبقى فحص الرابط فقط. طلبات Workers تخرج من شبكة Cloudflare التي لا تصل شبكتنا
  الداخلية، فالأثر محدود.
- **روابط الإشعارات:** تُقبل فقط خدمات إشعارات المتصفحات (Google وMozilla وMicrosoft وApple)،
  فلا يستطيع أحد توجيه الخادم إلى عنوان من اختياره.
- **حصة Neon المجانية:** راقب ساعات الحوسبة؛ عند تجاوزها تتوقف القاعدة حتى الشهر التالي.
