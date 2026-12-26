/* =============================================================================
 * preview.js — تشغيل المشروع المستخرج داخل لوحة Vibe Studio (Live Preview)
 * -----------------------------------------------------------------------------
 * لا خادم ولا إنترنت: نبني مستند HTML واحد نُضمّن فيه CSS و JS والاستيرادات
 * النسبية الموجودة في المشروع، ثم نعرضه داخل iframe معزول (sandbox) مع جسر
 * يمرّر console/الأخطاء إلى لوحة الطرفية.
 * ========================================================================== */
(function (global) {
  'use strict';

  const TEXT_EXT = /\.(html?|css|scss|sass|less|js|mjs|cjs|jsx|ts|tsx|json|md|txt|svg|xml|yml|yaml|env|toml|py|sh|sql|vue|svelte|astro|ini|conf)$/i;

  function normalize(p) {
    const parts = String(p || '').replace(/\\/g, '/').split('/');
    const out = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop();
      else out.push(part);
    }
    return out.join('/');
  }

  function resolvePath(baseDir, ref) {
    if (!ref) return null;
    if (/^(?:[a-z]+:)?\/\//i.test(ref) || /^(?:data|blob|mailto|tel|javascript):/i.test(ref) || ref.startsWith('#')) return null;
    const clean = ref.split('#')[0].split('?')[0].trim();
    if (!clean) return null;
    if (clean.startsWith('/')) return normalize(clean.slice(1));
    return normalize((baseDir ? baseDir + '/' : '') + clean);
  }

  function fileMap(files) {
    const map = new Map();
    for (const f of files || []) map.set(normalize(f.path), f.content);
    return map;
  }

  function pickEntry(map) {
    const paths = Array.from(map.keys());
    const score = (p) => {
      const lower = p.toLowerCase();
      let s = 0;
      if (/(^|\/)index\.html?$/.test(lower)) s += 100;
      if (/(^|\/)public\/index\.html?$/.test(lower)) s += 90;
      if (/(^|\/)(app|main|home)\.html?$/.test(lower)) s += 60;
      if (/\.html?$/.test(lower)) s += 40;
      s -= lower.split('/').length;
      return s;
    };
    const html = paths.filter((p) => /\.html?$/i.test(p)).sort((a, b) => score(b) - score(a));
    if (html.length) return html[0];
    const md = paths.find((p) => /readme\.md$/i.test(p)) || paths.find((p) => /\.md$/i.test(p));
    if (md) return md;
    const js = paths.find((p) => /(^|\/)(index|main|app)\.(js|mjs|ts)$/i.test(p)) || paths.find((p) => /\.(js|jsx|ts|tsx)$/i.test(p));
    if (js) return js;
    if (paths.length) return paths[0];
    return null;
  }

  const CONSOLE_BRIDGE = `<script>
(function(){
  var seq = 0;
  // إشارة جاهزية: تسمح للوحة بمعرفة أن سياسة CSP للموقع لم تحجب السكربتات
  try { parent.postMessage({ __qpbReady: true }, '*'); } catch (e) {}
  function fmt(v){
    try {
      if (typeof v === 'string') return v;
      if (v instanceof Error) return v.stack || v.message;
      if (typeof v === 'object' && v !== null) return JSON.stringify(v);
      return String(v);
    } catch (e) { return '[object]'; }
  }
  function send(level, args){
    try {
      parent.postMessage({ __qpbConsole: true, level: level, id: ++seq, text: Array.prototype.map.call(args, fmt).join(' ') }, '*');
    } catch (e) {}
  }
  ['log','info','warn','error','debug'].forEach(function(k){
    var orig = console[k] ? console[k].bind(console) : function(){};
    console[k] = function(){ send(k === 'debug' ? 'log' : k, arguments); orig.apply(null, arguments); };
  });
  window.addEventListener('error', function(e){
    send('error', [ (e.message || 'Error') + '  ' + (e.filename || '') + ':' + (e.lineno || 0) ]);
  });
  window.addEventListener('unhandledrejection', function(e){
    send('error', ['Unhandled promise rejection: ' + fmt(e.reason)]);
  });
  // بديل للتخزين عندما يكون الـ iframe معزولاً (sandbox بدون allow-same-origin)
  try {
    window.localStorage.getItem('__qpb');
  } catch (e) {
    function memStore(){ var d = {}; return {
      getItem: function(k){ return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
      setItem: function(k, v){ d[k] = String(v); },
      removeItem: function(k){ delete d[k]; },
      clear: function(){ d = {}; },
      key: function(i){ return Object.keys(d)[i] || null; },
      get length(){ return Object.keys(d).length; }
    }; }
    try { Object.defineProperty(window, 'localStorage', { value: memStore(), configurable: true }); } catch (err) {}
    try { Object.defineProperty(window, 'sessionStorage', { value: memStore(), configurable: true }); } catch (err) {}
  }
})();
</script>`;

  function escapeCloseTag(code) {
    return String(code).replace(/<\/script/gi, '<\\/script');
  }

  function inlineHtml(html, entryPath, map, warnings) {
    const baseDir = entryPath.includes('/') ? entryPath.slice(0, entryPath.lastIndexOf('/')) : '';

    // 1) CSS
    let out = html.replace(/<link\b[^>]*>/gi, (tag) => {
      if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
      const m = /href\s*=\s*["']([^"']+)["']/i.exec(tag);
      if (!m) return tag;
      const target = resolvePath(baseDir, m[1]);
      if (!target || !map.has(target)) {
        if (target && /\.css$/i.test(target)) warnings.push('ملف CSS مفقود: ' + target);
        return tag;
      }
      return '<style data-qpb-src="' + target + '">\n' + map.get(target) + '\n</style>';
    });

    // 2) JS
    out = out.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, pre, src, post) => {
      const target = resolvePath(baseDir, src);
      if (!target || !map.has(target)) {
        warnings.push('ملف JS مفقود: ' + (target || src));
        return tag;
      }
      const attrs = (pre + ' ' + post)
        .replace(/\s(?:integrity|crossorigin|referrerpolicy)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      const code = map.get(target);
      if (/type\s*=\s*["']?module/i.test(attrs) && /^\s*(?:import|export)\b/m.test(code)) {
        warnings.push('وحدة ES متعددة الملفات (' + target + ') — المعاينة تعمل للملفات المستقلة؛ استخدم التصدير أو شغّل المشروع محلياً');
      }
      return '<script' + attrs + ' data-qpb-src="' + target + '">\n/* ' + target + ' */\n' + escapeCloseTag(code) + '\n</script>';
    });

    // 3) روابط محلية إلى صفحات أخرى -> تنبيه لطيف فقط
    out = out.replace(/<img\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*>/gi, (tag, src) => {
      const target = resolvePath(baseDir, src);
      if (!target) return tag;
      const data = map.get(target);
      if (data && /^data:image\//.test(data.trim())) {
        return tag.replace(src, data.trim());
      }
      if (/\.(png|jpe?g|gif|webp|ico|svg)$/i.test(target) && !map.has(target)) {
        warnings.push('صورة غير موجودة: ' + target + ' (المعاينة تعمل بلا ملفات ثنائية)');
      }
      return tag;
    });

    return out;
  }

  function injectBridge(html) {
    if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + '\n' + CONSOLE_BRIDGE);
    if (/<!DOCTYPE[^>]*>/i.test(html)) return html.replace(/<!DOCTYPE[^>]*>/i, (m) => m + '\n' + CONSOLE_BRIDGE);
    return CONSOLE_BRIDGE + html;
  }

  /* ------------------------- عارض Markdown مصغّر -------------------------- */

  function renderMarkdown(md) {
    const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    let html = esc(String(md || ''));
    const blocks = [];
    html = html.replace(/```[\s\S]*?```/g, (m) => {
      blocks.push('<pre class="qpb-md-code">' + m.replace(/```[^\n]*\n?/g, '') + '</pre>');
      return '\u0000' + (blocks.length - 1) + '\u0000';
    });
    html = html
      .replace(/^######\s+(.*)$/gm, '<h6>$1</h6>')
      .replace(/^#####\s+(.*)$/gm, '<h5>$1</h5>')
      .replace(/^####\s+(.*)$/gm, '<h4>$1</h4>')
      .replace(/^###\s+(.*)$/gm, '<h3>$1</h3>')
      .replace(/^##\s+(.*)$/gm, '<h2>$1</h2>')
      .replace(/^#\s+(.*)$/gm, '<h1>$1</h1>')
      .replace(/^\s*[-*]\s+(.*)$/gm, '<li>$1</li>')
      .replace(/(<li>.*<\/li>)/gs, '<ul>$1</ul>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/\n{2,}/g, '</p><p>')
      .replace(/\n/g, '<br>');
    html = '<p>' + html + '</p>';
    html = html.replace(/\u0000(\d+)\u0000/g, (m, i) => blocks[Number(i)]);
    return html;
  }

  function shellDoc(title, bodyHtml) {
    return '<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + title + '</title>\n' +
      '<style>\n' +
      'body{margin:0;background:#0b0d12;color:#e6e9ef;font:14px/1.7 system-ui,"Segoe UI",Tahoma,sans-serif;padding:22px}\n' +
      'h1,h2,h3{color:#fff;margin:1.1em 0 .4em}h1{font-size:22px}h2{font-size:18px}h3{font-size:16px}\n' +
      'a{color:#8b5cf6}pre{background:#12151c;border:1px solid #232833;border-radius:10px;padding:12px;overflow:auto;direction:ltr;text-align:left}\n' +
      'code{background:#1a1e26;padding:1px 5px;border-radius:5px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px}\n' +
      '.qpb-md-code{direction:ltr;text-align:left}.qpb-empty{opacity:.7}.qpb-filelink{display:block;padding:6px 10px;border-radius:8px;color:#c7d2fe;text-decoration:none}\n' +
      '.qpb-filelink:hover{background:#171b23}\n' +
      '</style>\n</head>\n<body>\n' + bodyHtml + '\n</body>\n</html>';
  }

  function listingDoc(map) {
    const rows = Array.from(map.keys()).sort().map((p) =>
      '<a class="qpb-filelink" href="#' + encodeURIComponent(p) + '">' + p.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</a>'
    ).join('');
    return shellDoc('مشروع بدون صفحة HTML', '<h1>ملفات المشروع</h1><p class="qpb-empty">لا يوجد index.html — هذه قائمة الملفات. أيقونة ▶ تشغّل الملف النشط فقط.</p>' + rows);
  }

  /**
   * يبني مستند المعاينة.
   * @param {Array<{path:string, content:string}>} files
   * @param {{entry?:string, bridge?:boolean, device?:string}} [options]
   * @returns {{html:string, entry:string|null, warnings:string[]}}
   */
  function buildPreviewDoc(files, options) {
    const opts = options || {};
    const map = fileMap(files);
    const warnings = [];
    if (!map.size) {
      return { html: shellDoc('لا مشروع', '<h1>لا يوجد ملفات بعد</h1><p class="qpb-empty">استخرج مشروعاً من Qwen أو أنشئ ملفاً جديداً لتبدأ.</p>'), entry: null, warnings };
    }

    const entry = opts.entry && map.has(normalize(opts.entry)) ? normalize(opts.entry) : pickEntry(map);
    if (!entry) return { html: listingDoc(map), entry: null, warnings };

    const content = map.get(entry);

    if (/\.html?$/i.test(entry)) {
      let html = inlineHtml(content, entry, map, warnings);
      html = injectBridge(html);
      if (!/<base\b/i.test(html)) {
        html = html.replace(/<head[^>]*>/i, (m) => m + '\n<base href="about:blank">');
      }
      return { html, entry, warnings };
    }

    if (/\.md$/i.test(entry)) {
      const html = injectBridge(shellDoc(entry, renderMarkdown(content)));
      return { html, entry, warnings };
    }

    if (/\.(js|mjs|jsx|ts|tsx)$/i.test(entry)) {
      const html = injectBridge(shellDoc(entry,
        '<h1>' + entry + '</h1><p class="qpb-empty">تشغيل ملف JavaScript مباشرة (وحدة ES). المخرجات تظهر في الطرفية.</p>' +
        '<script type="module">\ntry {\n' + escapeCloseTag(content) + '\n} catch (e) { console.error(e && e.stack || e); }\n</script>'));
      return { html, entry, warnings };
    }

    if (/\.css$/i.test(entry)) {
      const html = injectBridge(shellDoc(entry, '<style>' + content + '</style><h1>معاينة الأنماط</h1><p>نموذج نص لتجربة التنسيق.</p><button>زر</button> <a href="#">رابط</a>'));
      return { html, entry, warnings };
    }

    const escaped = content.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    return { html: shellDoc(entry, '<h1>' + entry + '</h1><pre>' + escaped + '</pre>'), entry, warnings };
  }

  /** نسخة HTML واحدة قابلة للتصدير (بلا جسر الطرفية). */
  function buildSingleHtml(files, entry) {
    const map = fileMap(files);
    if (!map.size) return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>فارغ</title></head><body><h1>لا ملفات</h1></body></html>';
    const target = entry && map.has(normalize(entry)) ? normalize(entry) : pickEntry(map);
    if (!target) return listingDoc(map);
    const content = map.get(target);
    if (/\.html?$/i.test(target)) {
      const warnings = [];
      let html = inlineHtml(content, target, map, warnings);
      const banner = '<!-- تم التصدير من Qwen Vibe Studio — ملف واحد مستقل (تم تضمين ' + (files.length) + ' ملف) -->\n';
      return banner + html;
    }
    if (/\.md$/i.test(target)) return shellDoc(target, renderMarkdown(content));
    return shellDoc(target, '<pre>' + content.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</pre>');
  }

  const api = { buildPreviewDoc, buildSingleHtml, pickEntry, resolvePath, normalize, fileMap, renderMarkdown, CONSOLE_BRIDGE };
  if (typeof global.QPB === 'undefined') global.QPB = {};
  global.QPB.preview = api;
})(typeof self !== 'undefined' ? self : this);
