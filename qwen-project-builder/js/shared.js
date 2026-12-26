/* =============================================================================
 * shared.js — القوالب النصية (Blueprints) + أدوات مشتركة + الإعدادات
 * ========================================================================== */
(function (global) {
  'use strict';

  /* --------------------------- أوضاع البرومبت ----------------------------- */

  const FORMAT_RULES = `قواعد الإخراج (إلزامية حتى يعمل الاستخراج تلقائياً):
1) لكل ملف، اكتب سطراً مستقلاً بهذا الشكل تماماً:
[FILE: المسار/اسم-الملف.الامتداد]
2) بعد السطر مباشرة ضع كامل محتوى الملف داخل كتلة كود واحدة مغلقة:
[FILE: src/app.js]
\`\`\`js
// الكود الكامل هنا — بدون حذف أو "..."
\`\`\`
3) لا تختصر أي ملف ولا تكتب "بقية الملف كما هو"؛ اكتب الملف كاملاً من أول سطر لآخر سطر.
4) استخدم مسارات نسبية واقعية: package.json، index.html، src/main.js، styles/main.css، README.md.
5) لا تضع أي شرح داخل كتل الكود، والشرح يكون خارجها فقط.
6) حافظ على اتساق كل الملفات مع بعضها (نفس أسماء المتغيرات والمسارات والاعتماديات).
7) في النهاية اكتب قسماً بعنوان "## طريقة التشغيل" بخطوات قصيرة.`;

  const BLUEPRINTS = {
    full: (name) => `أنشئ مشروعاً كاملاً ومتكاملاً وجاهزاً للتشغيل اسمه "${name}".
المطلوب:
- مشروع حقيقي يعمل فوراً بعد فك الضغط، بدون ملفات ناقصة أو استيرادات مفقودة.
- ابدأ بقسم "## هيكل المشروع" (شجرة الملفات)، ثم اكتب كل ملف بالكامل.
- أضف README.md يشرح التشغيل والاعتماديات وأوامر البناء.
- أضف .gitignore و package.json (إن كان المشروع JS/TS) مع سكربتات صحيحة.
- الكود نظيف ومعلّق عند الحاجة، ويتبع أفضل الممارسات.

${FORMAT_RULES}

اكتب الآن المشروع كاملاً، ملفاً بعد ملف، دون توقف.`,

    feature: (name) => `أضف الميزة التالية إلى مشروعي "${name}".
المطلوب:
- التزم ببنية المشروع الحالية وأسلوب الكود ونفس الاعتماديات (لا تغيّر التقنيات).
- أعد كتابة الملفات المتأثرة بالكامل فقط (لا تُعد كتابة ملفات غير متأثرة).
- إن احتجت ملفاً جديداً فاذكره بمساره الكامل، وإن احتجت اعتمادية جديدة فاذكر أمر التثبيت في الشرح.

${FORMAT_RULES}

الميزة المطلوبة:
`,

    fix: (name) => `أصلح الأخطاء التالية في مشروعي "${name}".
المطلوب:
- حدّد السبب الجذري أولاً في سطرين.
- ثم أعد كتابة الملفات المصحّحة بالكامل (لا أجزاء ناقصة).

${FORMAT_RULES}

وصف الخطأ / رسالة الخطأ:
`,

    redesign: (name) => `أعد تصميم واجهة مشروعي "${name}" بشكل حديث واحترافي.
المطلوب:
- هوية بصرية واضحة (ألوان، خطوط، مسافات، ظلال، حواف دائرية).
- دعم كامل للعربية و RTL والوضع الليلي إن أمكن.
- تصميم متجاوب على الجوال والتابلت وسطح المكتب.
- لا تُغيّر منطق العمل، فقط طبقة العرض والأنماط (وعدّل المكوّنات عند الضرورة).

${FORMAT_RULES}

اكتب الملفات المتأثرة بالكامل.`,

    vibe: (name) => `سنعمل سوياً على مشروع "${name}" بأسلوب Vibe Coding:
- أنا أصف النتيجة التي أريدها بلغة طبيعية، وأنت تنفّذها بالكود.
- ابدأ مباشرة بالكود، بلا مقدمات طويلة.
- كل رد يجب أن يكون قابلاً للتطبيق فوراً على المشروع الحالي.

${FORMAT_RULES}

طلبي الآن:
`
  };

  function buildBlueprint(mode, projectName) {
    const key = BLUEPRINTS[mode] ? mode : 'full';
    return BLUEPRINTS[key](projectName || 'my-project');
  }

  /* ------------------------- برومبت منطقة Vibe ---------------------------- */

  /**
   * يبني برومبت "vibe coding" يحتوي على سياق المشروع الفعلي.
   * @param {{request:string, projectName:string, mode:string, files:Array<{path,content}>, targetFiles?:string[], maxChars?:number}} opts
   */
  function buildVibePrompt(opts) {
    const o = opts || {};
    const request = String(o.request || '').trim();
    const projectName = o.projectName || 'my-project';
    const mode = o.mode || 'feature';
    const files = o.files || [];
    const maxChars = o.maxChars || 60000;

    const header = {
      feature: 'أضف/طوّر الميزة التالية',
      fix: 'أصلح المشكلة التالية',
      redesign: 'أعد تصميم الواجهة حسب الطلب التالي',
      refactor: 'أعد هيكلة الكود حسب الطلب التالي',
      explain: 'اشرح ووثّق الكود حسب الطلب التالي',
      full: 'أنشئ/أكمل المشروع حسب الطلب التالي'
    }[mode] || 'نفّذ الطلب التالي';

    const targetSet = Array.isArray(o.targetFiles) && o.targetFiles.length
      ? new Set(o.targetFiles)
      : null;

    const chosen = targetSet ? files.filter((f) => targetSet.has(f.path)) : files;

    let budget = maxChars;
    const context = [];
    for (const f of chosen) {
      const lang = (global.QPB && global.QPB.parse) ? global.QPB.parse.detectLang(f.path) : '';
      let content = String(f.content || '');
      let truncated = false;
      if (content.length > budget) {
        content = content.slice(0, Math.max(0, budget)) + '\n/* ... تم اختصار الملف لتجاوز حجم السياق ... */';
        truncated = true;
      }
      if (budget <= 0) break;
      budget -= content.length;
      context.push('[FILE: ' + f.path + ']\n```' + lang + '\n' + content + '\n```' + (truncated ? '\n_(مختصر)_' : ''));
    }

    return `أنت الآن في وضع Vibe Coding داخل مشروع "${projectName}".
${header}:
"""
${request || '(لم أكتب وصفاً — حسّن المشروع بشكل عام)'}
"""

— سياق المشروع الحالي —
شجرة الملفات:
${(global.QPB && global.QPB.parse) ? global.QPB.parse.fileTreeText(files) : files.map((f) => f.path).join('\n')}

— محتوى الملفات المرجعية —
${context.join('\n\n') || '(المشروع فارغ)'}

— قواعد الرد —
1) غيّر فقط ما يلزم لتنفيذ الطلب، وحافظ على توافق باقي الكود.
2) أعد كل ملف متأثر بالكامل داخل كتلة كود، بلا اختصار وبلا "...".
3) استخدم هذا السطر قبل كل ملف حرفياً: [FILE: المسار]
4) لا تُعد كتابة ملفات لم تتغير (إلا لو طلبت منك ذلك).
5) إن كان الطلب غامضاً، نفّذ أفضل تفسير عملي ثم اذكر افتراضك في سطر واحد فقط.

ابدأ الآن بالكود مباشرة.`;
  }

  /* ------------------------------ أدوات ---------------------------------- */

  const ICONS = {
    js: '🟡', mjs: '🟡', cjs: '🟡', jsx: '⚛️', ts: '🔷', tsx: '⚛️',
    html: '🌐', htm: '🌐', css: '🎨', scss: '🎨', less: '🎨',
    json: '🧾', md: '📘', txt: '📄', py: '🐍', sh: '🖥️', bash: '🖥️',
    yml: '⚙️', yaml: '⚙️', toml: '⚙️', env: '🔑', lock: '🔒',
    png: '🖼️', jpg: '🖼️', jpeg: '🖼️', gif: '🖼️', svg: '🖼️', webp: '🖼️', ico: '🖼️',
    vue: '💚', svelte: '🧡', php: '🐘', rb: '💎', go: '🐹', rs: '🦀',
    java: '☕', kt: '🟪', sql: '🗄️', xml: '📐', dockerfile: '🐳', conf: '⚙️'
  };

  function fileIcon(path) {
    const name = String(path || '').split('/').pop().toLowerCase();
    if (name === 'package.json') return '📦';
    if (name === 'readme.md') return '📘';
    if (name === 'dockerfile') return '🐳';
    if (name.startsWith('.env')) return '🔑';
    if (name.startsWith('.git')) return '🔧';
    const ext = name.includes('.') ? name.split('.').pop() : '';
    return ICONS[ext] || (name.includes('.') ? '📄' : '📁');
  }

  function formatBytes(n) {
    if (!n) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return (n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)) + ' ' + units[i];
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function debounce(fn, wait) {
    let t = null;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(self, args), wait);
    };
  }

  function timeLabel(ts) {
    try {
      return new Date(ts).toLocaleString('ar', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    } catch (e) { return new Date(ts).toISOString().slice(0, 16).replace('T', ' '); }
  }

  const DEFAULT_SETTINGS = {
    fontSize: 13,
    tabSize: 2,
    wordWrap: false,
    accent: 'violet',
    autoDetect: true,
    autoPreview: true,
    livePreviewDelay: 700,
    showConsole: true
  };

  const ACCENTS = [
    { id: 'violet', label: 'بنفسجي', a: '#8b5cf6', b: '#22d3ee' },
    { id: 'emerald', label: 'زمردي', a: '#10b981', b: '#22d3ee' },
    { id: 'amber', label: 'ذهبي', a: '#f59e0b', b: '#f43f5e' },
    { id: 'rose', label: 'وردي', a: '#f43f5e', b: '#8b5cf6' },
    { id: 'mono', label: 'رمادي', a: '#94a3b8', b: '#e2e8f0' }
  ];

  const storage = {
    get(keys) {
      return new Promise((resolve) => {
        try { chrome.storage.local.get(keys, (v) => resolve(v || {})); }
        catch (e) { resolve({}); }
      });
    },
    set(obj) {
      return new Promise((resolve) => {
        try { chrome.storage.local.set(obj, () => resolve(true)); }
        catch (e) { resolve(false); }
      });
    },
    remove(keys) {
      return new Promise((resolve) => {
        try { chrome.storage.local.remove(keys, () => resolve(true)); }
        catch (e) { resolve(false); }
      });
    }
  };

  const api = {
    BLUEPRINTS,
    FORMAT_RULES,
    buildBlueprint,
    buildVibePrompt,
    fileIcon,
    formatBytes,
    escapeHtml,
    uid,
    debounce,
    timeLabel,
    DEFAULT_SETTINGS,
    ACCENTS,
    storage
  };

  if (typeof global.QPB === 'undefined') global.QPB = {};
  global.QPB.shared = api;
  global.QPB_BLUEPRINT = buildBlueprint('full', 'my-project'); // توافق خلفي
})(typeof self !== 'undefined' ? self : this);
