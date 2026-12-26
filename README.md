# better-qwen

**Qwen Vibe Studio** — إضافة متصفح تحوّل دردشة Qwen إلى بيئة تطوير كاملة: مستكشف ملفات، محرّر أكواد، معاينة مباشرة، منطقة Vibe Coding، وتصدير ZIP صالح ومفحوص قبل التنزيل.

```
better-qwen/
├─ qwen-project-builder/     ← الإضافة نفسها (Manifest V3) — ابدأ من README هناك
└─ tools/pack.mjs            ← بناء نسخة ZIP قابلة للتوزيع
```

## تثبيت سريع
1. `chrome://extensions` → فعّل **Developer mode**.
2. **Load unpacked** → اختر `qwen-project-builder`.
3. افتح `chat.qwen.ai` واضغط `Alt+Q` (أو أيقونة ◆ أسفل اليسار).

## أبرز ما في الإصدار 2.0
- **إصلاح كامل لمشكلة ZIP**: كان الأرشيف يُكتب كنص `[object Object]` (15 بايت) بسبب تسلسل الرسائل بـ JSON؛ الآن يُبنى ويُنزَّل داخل الصفحة، إلى جانب `verify()` يفحص CRC والرؤوس قبل التنزيل.
- واجهة **IDE داكنة حديثة** (Shadow DOM معزول عن أنماط الموقع).
- **منطقة Vibe Coding** كاملة: طلب بلغة طبيعية → برومبت بسياق المشروع → حقن في Qwen → تطبيق الرد على الملفات (دمج/جديد/استبدال) → نقاط حفظ واستعادة.
- معاينة مباشرة + طرفية، تصدير ZIP / HTML واحد / JSON، اختصارات، وإعدادات.

## الاختبارات
```bash
node qwen-project-builder/tests/selftest.mjs   # 28 اختباراً (ZIP + محلّل + معاينة)
node tools/pack.mjs                            # إنتاج qwen-vibe-studio-2.0.0.zip
```

كل التفاصيل والاستكشاف: [`qwen-project-builder/README.md`](qwen-project-builder/README.md).
