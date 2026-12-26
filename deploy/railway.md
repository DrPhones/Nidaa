# النشر على Railway

بديل لـ Docker Compose في `deploy/README.md`. نفس صورة التطبيق ونفس الترحيلات، مع قاعدة
PostgreSQL من Railway. المنطقة: أوروبا (europe-west4).

## الخدمات

| الخدمة | المصدر | ما تفعله |
| --- | --- | --- |
| Postgres | قالب Railway الرسمي | القاعدة، على قرص دائم |
| bootstrap | المستودع، `web/db/Dockerfile.bootstrap` | مرة واحدة: ينشئ الأدوار وقاعدة `nidaa` بالمستخدم الأعلى ثم يخرج. يرفض كلمة مرور فارغة أو قصيرة أو غير مولّدة |
| web | المستودع، `web/Dockerfile` | التطبيق. قبل كل نشر يشغّل الترحيلات بدور `nidaa_owner` |
| worker | المستودع، `web/Dockerfile` بأمر `tsx scripts/worker.ts` | التنبيهات وإعادة الرنين والـ Webhooks والتنظيف |

## المتغيرات

الأسرار الداخلية يولّدها Railway نفسه (`${{secret(...)}}`) كمتغيرات مشتركة، فلا تمر قيمها
بأي محادثة أو ملف: `OWNER_DB_PASSWORD` و`APP_DB_PASSWORD` و`WORKER_DB_PASSWORD` و`AUTH_SECRET`
و`WEBHOOK_SECRET_KEY`. الخدمات تشير إليها بـ `${{shared.NAME}}`.

يضعها المالك بنفسه في لوحة Railway (لا تُرسل في محادثة):

- `RESEND_API_KEY` في web: بعد توثيق النطاق في Resend.
- `VAPID_PUBLIC_KEY` في web وworker، و`VAPID_PRIVATE_KEY` و`VAPID_SUBJECT` في worker.
- `ANTHROPIC_API_KEY` في web: لاستيراد المنيو بالصور (اختياري).

خلف Railway: `TRUST_PROXY=1` و`CLIENT_IP_HEADER=x-real-ip`. يضع Railway عنوان العميل في
`X-Real-IP`، أما `X-Forwarded-For` فقد يمر كما أرسله العميل، فلا يُقرأ.

## النطاق

`app.demeure.vip` في Cloudflare: سجل CNAME وسجل TXT للتحقق كما يعرضهما Railway، والسجل
بوضع DNS only حتى يصدر Railway الشهادة.

## النسخ الاحتياطي

نسخ القرص من Railway (Backups في خدمة Postgres). الاسترجاع من اللوحة نفسها.
