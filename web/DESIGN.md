---
version: alpha
name: nidaa-app-design
description: >-
  واجهة عربية أولاً (RTL) لمنتج يُباع للمطاعم والمقاهي: خلفية زنكية فاتحة، ولون واحد مميز (أخضر مزرق)،
  وخط Readex Pro، وزوايا مستديرة متوسطة. الموقع التسويقي ولوحة التحكم وصفحات العميل
  تشترك في هذه الرموز. مكتوب بصيغة DESIGN.md (github.com/VoltAgent/awesome-design-md)، والقيم من الكود
  نفسه (src/app/globals.css وأصناف Tailwind)، لا من علامة تجارية أخرى. ألوان zinc وemerald وteal
  معرّفة في Tailwind 4 بصيغة OKLCH، والقيم السداسية هنا تقريبية؛ المرجع اسم الصنف.

colors:
  brand: "#0f766e"        # --color-brand
  brand-dark: "#115e59"   # --color-brand-dark: hover للأزرار
  on-brand: "#ffffff"
  canvas: "#fafafa"       # zinc-50: خلفية الصفحات
  surface: "#ffffff"      # البطاقات والرأس والتذييل
  ink: "#18181b"          # zinc-900: العناوين والنص الأساسي
  body: "#52525b"         # zinc-600: الفقرات
  mute: "#71717a"         # zinc-500: نص مساعد صغير
  hairline: "#e4e4e7"     # zinc-200: حدود البطاقات
  ready-bg: "#ecfdf5"     # emerald-50: حالة «جاهز»
  ready-ink: "#065f46"    # emerald-800
  night: "#18181b"        # قسم الشاشات الداكن
  night-accent: "#5eead4" # teal-300: لمسة اللون على الداكن
  danger: "#b91c1c"       # red-700
  focus: "#0f766e"        # :focus-visible ring, 2px with 2px offset (globals.css)

typography:
  family: "Readex Pro", system-ui, "Segoe UI", Tahoma, "Noto Sans Arabic", "Geeza Pro", sans-serif
  display:
    fontSize: 48px   # text-5xl، و36px على الجوال
    fontWeight: 700
    lineHeight: 1.25
  heading:
    fontSize: 36px   # text-4xl، و30px على الجوال
    fontWeight: 700
    lineHeight: 1.25
  title:
    fontSize: 18px
    fontWeight: 600
  body-lg:
    fontSize: 18px
    lineHeight: 1.75
  body:
    fontSize: 16px
    lineHeight: 1.6
  small:
    fontSize: 14px
  number:            # رقم الطلب فقط
    fontSize: 60px
    fontWeight: 700
    letterSpacing: -0.025em

rounded:
  md: 8px      # الأزرار والحقول
  lg: 12px     # الأيقونات المؤطرة
  xl: 16px     # البطاقات
  2xl: 24px    # شريط الدعوة الأخير
  device: 40px # إطار الجوال في الرسمة
  full: 9999px

spacing:
  unit: 4px
  section-y: 64px   # و80px على الشاشات الكبيرة
  container: 1152px # max-w-6xl
  gutter: 16px      # و24px من sm

components:
  button-primary:     { background: "{colors.brand}", text: "{colors.on-brand}", hover: "{colors.brand-dark}", rounded: "{rounded.md}", minHeight: 44px }
  button-secondary:   { background: "{colors.surface}", text: "{colors.ink}", border: "{colors.hairline}", rounded: "{rounded.md}", minHeight: 44px }
  text-link:          { text: "{colors.brand}", underline: on-hover, minHeight: 44px }
  card:               { background: "{colors.surface}", border: "{colors.hairline}", rounded: "{rounded.xl}", padding: 24px, hover-border: "{colors.brand}" }
  status-ready:       { background: "{colors.ready-bg}", text: "{colors.ready-ink}", rounded: "{rounded.full}" }
  nav-bar:            { background: "surface/90 + blur", border-bottom: "{colors.hairline}", height: 64px, sticky: true }
  faq-item:           { element: details/summary, rounded: "{rounded.xl}", open-border: "{colors.brand}" }
---

## Overview

منتج عملي يستخدمه كاشير مستعجل وعميل واقف عند الكاونتر. التصميم هادئ وواضح: لون مميز واحد، وخط
النظام، ومسافات واسعة. الأولوية للقراءة السريعة على جوال في ضوء المحل، لا للزخرفة.

## Colors

- `brand` للفعل الأساسي فقط: الزر الرئيسي، والرابط، والأيقونة المؤطرة. لا يُستخدم خلفية لنص طويل إلا في
  شريط الدعوة الأخير.
- الأخضر الزمردي (`ready-*`) محجوز لحالة «جاهز» وحدها، حتى يعرفها العميل من لونها ونصها معاً.
- القسم الداكن (`night`) مرة واحدة في الصفحة لتغيير الإيقاع، لا أكثر.
- التباين 4.5:1 على الأقل لكل نص؛ `mute` لا يُستخدم لنص أصغر من 14px على خلفية غير بيضاء.

## Typography

- Readex Pro (رخصة SIL OFL، الملف `public/fonts/readex-pro-OFL.txt`) مستضاف على نطاقنا: لا طلب لخدمة خطوط خارجية. خط متغير، فملف
  واحد لكل لغة (عربي 22KB ولاتيني 31KB) يغطي كل الأوزان، و`unicode-range` يجلب فقط ما تحتاجه الصفحة. يُحمَّل مبكراً من
  `layout.tsx` ويظهر خط النظام حتى يكتمل (`font-display: swap`).
- لماذا خط ويب لا خط النظام: خطوط الأنظمة تختلف (أندرويد يعرض خطاً نسخياً تقليدياً، ولينكس DejaVu)، فيصير الشكل غير ثابت.
  قورن مع IBM Plex Sans Arabic وTajawal وAlmarai وCairo وNoto Kufi Arabic وAlexandria، واختير Readex Pro لوضوحه وخفته.
- **لا letter-spacing على النص العربي** (يفصل الحروف المتصلة). التضييق مسموح للأرقام فقط.
- `text-balance` للعناوين و`text-pretty` للفقرات، حتى لا تبقى كلمة وحيدة في سطر.

## Layout

- RTL أصلاً: خصائص منطقية فقط (`ps-*` و`start-*` و`text-start`)، لا `left/right`.
- الجوال أولاً؛ لا تمرير أفقي عند 375px ولا عند 1440px.
- عنصر قابل للضغط لا يقل عن 44×44px.
- `scroll-padding-top: 5rem` على `html` حتى لا يغطي الرأس الثابت العنصر الذي عليه التركيز.
- حلقة تركيز واحدة واضحة في كل التطبيق (`:focus-visible` في globals.css)؛ على الخلفية الملونة تصير بيضاء.

## Elevation & Depth

حدود رفيعة (`hairline`) تفصل السطوح. الظل للرسمة (الجوال والإشعار) فقط، لا للبطاقات.

## Shapes

زوايا متوسطة كما في `rounded`. الأيقونات خطية بلون واحد، مرسومة في `src/app/_marketing/icons.tsx` (لا مكتبة).

## Motion

حركة تشرح فعلاً لا تزين: انتقال حالة الطلب في العرض التفاعلي، وظهور التنبيه. 150–300ms. لا حركة متكررة بلا معنى.
مع `prefers-reduced-motion` تظهر النتيجة مباشرة بلا حركة (`motion-safe:`).

## Do's and Don'ts

### Do
- اكتب ما يعمله الكود اليوم فقط، وتحقق منه في `src/` قبل كتابته.
- سمِّ الزر بالفعل والمفعول به («سجّل محلك»، «جرّب النداء»).
- وسِم أي مثال أو رسمة بأنها مثال، بنص ظاهر لا بوصف مخفي فقط.
- انسخ نصوص الواجهة الحقيقية حرفياً في أي رسمة لها (صفحة الطلب، الإشعار، حالات اللوحة).
- قل الشرط مع الوعد: التنبيه يصل لمن فعّله، والختم لمن فعّل البطاقة على نفس الجوال.
- أبقِ التركيز داخل العرض التفاعلي إذا اختفى الزر المضغوط.
- اجعل لكل قسم سؤالاً واحداً جديداً يجيب عنه.

### Don't
- لا اسم للمنتج ولا شعار مخترع في أي واجهة حتى يُعتمد الاسم (docs/phase-1-plan.md القسم 11)؛ الرأس نص وصفي عادي.
- لا أسعار ولا «مجاناً» ولا «تجربة» حتى يُعتمد التسعير (القسم 10.1).
- لا أرقام أو مدد أو شهادات عملاء أو «يستخدمه كثيرون» غير مقاسة.
- لا عناوين صغيرة فوق العناوين (eyebrows)، ولا شارات (badges)، ولا ترقيم زخرفي 01/02، ولا توهج، ولا خطوط فاصلة للزينة، ولا ثلاث بطاقات متكررة.
- لا تكرار للمعلومة نفسها في قسمين؛ الأسئلة الشائعة لما لم تجب عنه الصفحة فقط.
- لا نسخ لتصميم علامة تجارية أخرى ولا لمنافس؛ ملفات awesome-design-md مرجع للصيغة فقط.
