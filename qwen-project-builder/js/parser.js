/* =============================================================================
 * parser.js — تحويل رد Qwen (نص أو DOM) إلى قائمة ملفات حقيقية
 * -----------------------------------------------------------------------------
 * الإصدار 1.0 كان يعتمد تعبيراً واحداً هشاً، فكان:
 *   - يخلط الملفات إذا لم توجد كتلة كود بعد كل وسم [FILE:].
 *   - يفشل مع الصيغ الشائعة:  ### src/app.js   |   **File:** src/app.js
 *                              --- app.js ---  |   ```js title="app.js"
 *   - يقطع الملف إذا لم يُغلق Qwen كتلة الكود (رد مقطوع).
 *   - يقبل أسماء ملفات غير صالحة (a:b?.js) فتتلف الـ ZIP.
 * هنا محلّل سطر-بسطر يغطي كل هذه الحالات ويُنظّف المسارات.
 * ========================================================================== */
(function (global) {
  'use strict';

  const zip = (global.QPB && global.QPB.zip) || {};

  const LANG_EXT = {
    javascript: 'js', js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx',
    typescript: 'ts', ts: 'ts', tsx: 'tsx',
    html: 'html', htm: 'html', xml: 'xml', svg: 'svg',
    css: 'css', scss: 'scss', sass: 'scss', less: 'less',
    json: 'json', jsonc: 'json', yaml: 'yml', yml: 'yml', toml: 'toml',
    python: 'py', py: 'py', ruby: 'rb', rb: 'rb', php: 'php',
    java: 'java', kotlin: 'kt', kt: 'kt', swift: 'swift', go: 'go',
    rust: 'rs', rs: 'rs', c: 'c', h: 'h', cpp: 'cpp', 'c++': 'cpp', cs: 'cs',
    shell: 'sh', bash: 'sh', sh: 'sh', zsh: 'sh', powershell: 'ps1',
    sql: 'sql', md: 'md', markdown: 'md', txt: 'txt', text: 'txt',
    dockerfile: 'dockerfile', docker: 'dockerfile', env: 'env',
    vue: 'vue', svelte: 'svelte', astro: 'astro', graphql: 'graphql',
    ini: 'ini', conf: 'conf', nginx: 'conf'
  };

  const EXT_LANG = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx',
    ts: 'typescript', tsx: 'tsx', html: 'html', htm: 'html', xml: 'xml', svg: 'xml',
    css: 'css', scss: 'scss', less: 'less', json: 'json', yml: 'yaml', yaml: 'yaml',
    toml: 'toml', py: 'python', rb: 'ruby', php: 'php', java: 'java', kt: 'kotlin',
    go: 'go', rs: 'rust', c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp', sh: 'shell',
    bash: 'shell', ps1: 'powershell', sql: 'sql', md: 'markdown', txt: 'text',
    vue: 'vue', svelte: 'svelte', astro: 'astro', graphql: 'graphql', ini: 'ini',
    env: 'text', dockerfile: 'dockerfile', conf: 'ini'
  };

  const FILENAME_RE = /^(?:[\w@.+-]+\/)*[\w@.+-][\w@.+\- ]*\.[A-Za-z][A-Za-z0-9]{0,11}$|^(?:Dockerfile|Makefile|Procfile|LICENSE|README|\.env[.\w]*|\.gitignore|\.npmrc|\.editorconfig)$/i;

  /* --------------------------- تنقية ومسارات ------------------------------ */

  function detectLang(path) {
    const name = String(path || '').split('/').pop().toLowerCase();
    if (name === 'dockerfile') return 'dockerfile';
    if (name === 'makefile') return 'makefile';
    const ext = name.includes('.') ? name.split('.').pop() : name;
    return EXT_LANG[ext] || 'text';
  }

  function extForLang(lang) {
    return LANG_EXT[String(lang || '').toLowerCase().trim()] || 'txt';
  }

  function cleanPath(raw) {
    let p = String(raw || '');
    p = p.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
    p = p.replace(/[`'"]/g, '').replace(/\*\*/g, '');
    p = p.replace(/[（(].*?[)）]\s*$/, ''); // (new) / (معدّل)
    p = p.replace(/^(?:file|path|filename)\s*[:=]\s*/i, '');
    p = p.trim().replace(/\s*[|,;]+\s*$/, '');
    const sanitize = zip.sanitizePath || ((x) => x.replace(/[<>:"|?*\\]/g, '_'));
    return sanitize(p, 'file.txt');
  }

  function looksLikePath(text) {
    const t = String(text || '').trim().replace(/^[`*_"'\-–—\s]+|[`*_"'\-–—\s]+$/g, '');
    if (!FILENAME_RE.test(t)) return null;
    if (!/[A-Za-z\u0600-\u06FF]/.test(t)) return null;   // يرفض "3.5" وأشباهها
    if (/\s/.test(t) || t.length > 120) return null;
    return t;
  }

  /* --------------------------- كتل الكود ----------------------------------- */

  /**
   * يستخرج أول كتلة كود من مقطع نصي.
   * يتعامل مع: ``` / ~~~ / عدم إغلاق الكتلة / كتلة فارغة.
   */
  function firstCodeBlock(segment) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)\n?/m.exec(segment);
    if (!fence) return null;
    const marker = fence[1][0];
    const markerLen = fence[1].length;
    const info = (fence[2] || '').trim();
    const bodyStart = fence.index + fence[0].length;
    const rest = segment.slice(bodyStart);
    const closing = new RegExp('^[ \\t]{0,3}' + (marker === '`' ? '`' : '~') + '{' + markerLen + ',}[ \\t]*$', 'm');
    const close = closing.exec(rest);
    const body = close ? rest.slice(0, close.index) : rest; // كتلة غير مغلقة => الباقي
    return { info, body: body.replace(/\s+$/, '') + (body.trim() ? '\n' : ''), closed: !!close };
  }

  /** يزيل كتل الكود من نص ليتبقى الشرح (يُستخدم لتحديد ما إذا كان المقطع شرحاً فقط). */
  function stripFences(text) {
    return text.replace(/^[ \t]{0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*$/gm, '');
  }

  /* ------------------------- عناوين الملفات ------------------------------- */

  const HEADER_RULES = [
    // [FILE: path] / [[FILE: path]] / **[FILE: path]**
    { re: /^\s*\*{0,2}\s*\[{1,2}\s*FILE\s*[:=]\s*([^\]\n]+?)\s*\]{1,2}\s*\*{0,2}\s*$/i },
    // جملة تبدأ بـ [FILE: path] ثم شرح
    { re: /^\s*\[{1,2}\s*FILE\s*[:=]\s*([^\]\n]+)/i },
    // **File:** path   |   File: path   |   المسار: path
    { re: /^\s*\*{0,2}\s*(?:FILE|PATH|الملف|المسار)\s*[:=]\s*\*{0,2}\s*`?([^`\n*]+?)`?\s*\*{0,2}\s*$/i },
    // ### src/app.js   |   ## `src/app.js`
    { re: /^\s*#{1,6}\s*(?:FILE\s*[:=]\s*)?`?([^`\n]+?)`?\s*$/i, mustLookLikePath: true },
    // **src/app.js**
    { re: /^\s*\*{1,2}\s*`?([^`\n*]+?)`?\s*\*{1,2}\s*$/i, mustLookLikePath: true },
    // --- src/app.js ---
    { re: /^\s*[-=]{3,}\s*`?([^`\n]+?)`?\s*[-=]{3,}\s*$/i, mustLookLikePath: true },
    // `src/app.js` (مع أو بدون نقطة قائمة)
    { re: /^\s*(?:[-*•+]\s*)?`([^`\n]+?\.[A-Za-z][A-Za-z0-9]{0,11})`\s*$/ },
    // مسار خام على سطر مستقل (مع أو بدون نقطة قائمة)
    { re: /^\s*(?:[-*•+]\s*)?([\w@.\/-]+\.[A-Za-z][A-Za-z0-9]{0,11})\s*$/, mustLookLikePath: true }
  ];

  function matchHeaderLine(line) {
    const s = line.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
    for (const rule of HEADER_RULES) {
      const m = rule.re.exec(s);
      if (!m) continue;
      const candidate = m[1];
      if (rule.mustLookLikePath) {
        const p = looksLikePath(candidate);
        if (!p) continue;
        return p;
      }
      const p = candidate.replace(/[`*]/g, '').trim();
      if (!p || /\s/.test(p)) continue;
      if (!/\.[A-Za-z][A-Za-z0-9]{0,11}$/.test(p) && !/^(Dockerfile|Makefile|Procfile|LICENSE|README)$/i.test(p)) continue;
      return p;
    }
    return null;
  }

  /* ---------------------------- المحلّل الرئيسي ---------------------------- */

  /**
   * @param {string} text رد Qwen الخام
   * @returns {{files: Array<{path:string, content:string}>, method:string, warnings:string[]}}
   */
  function filesFromText(text) {
    const warnings = [];
    let src = String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');

    if (!src.trim()) return { files: [], method: 'empty', warnings: ['النص فارغ'] };

    const lines = src.split('\n');
    const headers = [];
    let inFence = false;
    let fenceMarker = '';
    let fenceLen = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (fence) {
        const marker = fence[1][0];
        if (!inFence) {
          inFence = true; fenceMarker = marker; fenceLen = fence[1].length;
        } else if (marker === fenceMarker && fence[1].length >= fenceLen) {
          inFence = false;
        }
        continue;
      }
      if (inFence) continue; // لا تبحث عن عناوين داخل كتل الكود
      const path = matchHeaderLine(line);
      if (path) headers.push({ line: i, path });
    }

    const files = new Map();
    const addFile = (rawPath, content) => {
      const path = cleanPath(rawPath);
      if (!path || !content || !content.trim()) return false;
      files.set(path, content);
      return true;
    };

    if (headers.length) {
      for (let h = 0; h < headers.length; h++) {
        const start = headers[h].line + 1;
        const end = h + 1 < headers.length ? headers[h + 1].line : lines.length;
        const segment = lines.slice(start, end).join('\n');
        const block = firstCodeBlock(segment);
        if (block && block.body.trim()) {
          addFile(headers[h].path, block.body);
          if (!block.closed) warnings.push('كتلة كود غير مغلقة في ' + headers[h].path + ' — تم أخذ كل ما بعدها');
        } else {
          // لا كتلة: قد يكون الكود عارياً (مثل .env أو Dockerfile) بلا أسوار
          const raw = stripFences(segment).replace(/^\s*\n/, '').trim();
          if (raw) addFile(headers[h].path, raw + '\n');
        }
      }
    }

    // نمط احتياطي: لا عناوين => التقط كل كتل الكود واستنتج الأسماء
    if (!files.size) {
      const fences = [];
      const re = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)(?:^[ \t]{0,3}\1[ \t]*$|$)/gm;
      let m;
      while ((m = re.exec(src))) {
        fences.push({
          info: (m[2] || '').trim(),
          body: m[3].replace(/\s+$/, '') + (m[3].trim() ? '\n' : ''),
          index: m.index
        });
        if (m[0].length === 0) re.lastIndex++;
      }

      let auto = 0;
      const usedNames = new Set();
      for (const f of fences) {
        if (!f.body.trim()) continue;
        if (/^(diff|patch)$/i.test(f.info)) continue;

        let name = null;
        // 1) المسار داخل معلومات الكتلة:  js title="a.js"  /  a.js
        const infoPath = /(?:title\s*=\s*["']([^"']+)["']|filename\s*=\s*["']([^"']+)["']|\b([\w@\/.-]+\.[A-Za-z0-9]{1,12})\b)/i.exec(f.info);
        if (infoPath) name = infoPath[1] || infoPath[2] || infoPath[3];

        // 2) سطر سابق يشبه المسار (### index.html)
        if (!name) {
          const before = src.slice(Math.max(0, f.index - 400), f.index).split('\n').filter((l) => l.trim());
          for (let k = before.length - 1; k >= Math.max(0, before.length - 3); k--) {
            const p = matchHeaderLine(before[k]) || looksLikePath(before[k].replace(/^[#>\s]+/, ''));
            if (p) { name = p; break; }
          }
        }

        // 3) اسم تلقائي من اللغة
        if (!name) {
          const ext = extForLang(f.info.split(/\s+/)[0]);
          name = 'file-' + (++auto) + '.' + ext;
        }
        let path = cleanPath(name);
        if (!/\.[A-Za-z0-9]{1,12}$/.test(path)) {
          path += '.' + extForLang(f.info.split(/\s+/)[0]);
        }
        if (usedNames.has(path)) {
          const dot = path.lastIndexOf('.');
          path = path.slice(0, dot) + '-' + (++auto) + path.slice(dot);
        }
        usedNames.add(path);
        addFile(path, f.body);
      }
      if (files.size) warnings.push('لم أجد وسوم [FILE: ...] فاستخرجت كتل الكود تلقائياً — راجع أسماء الملفات');
    }

    // استنتج اسم المشروع من مسار شائع (package.json / index.html)
    return { files: Array.from(files, ([path, content]) => ({ path, content })), method: headers.length ? 'tags' : 'fences', warnings };
  }

  /* --------------------------- من الصفحة (DOM) ---------------------------- */

  /**
   * يحوّل رسالة Qwen المعروضة في الصفحة إلى نص Markdown-like قابل للتحليل.
   * الطريقة القديمة كانت تقرأ pre.innerText فقط فتفقد وسوم [FILE:] الواقعة
   * خارج كتلة الكود وترقّم الملفات file_1.txt. هنا نعيد بناء النص كاملاً
   * (نصوص + أسوار كود) ونمرّره على نفس المحلّل أعلاه.
   */
  function markupFromDom(root) {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) { out.push(node.nodeValue); return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'BUTTON' || tag === 'SVG') return;
      if (tag === 'BR') { out.push('\n'); return; }

      const isBlock = /^(DIV|P|LI|UL|OL|H[1-6]|SECTION|ARTICLE|TABLE|TR|BLOCKQUOTE|HR)$/.test(tag);
      if (tag === 'PRE') {
        const codeEl = node.querySelector('code') || node;
        const lang = (codeEl.className || '').match(/language-([\w+-]+)/);
        const text = codeEl.innerText || codeEl.textContent || '';
        out.push('\n```' + (lang ? lang[1] : '') + '\n' + text.replace(/\n$/, '') + '\n```\n');
        return;
      }
      if (tag === 'CODE' && node.closest('pre')) {
        out.push(node.textContent || '');
        return;
      }
      if (isBlock) out.push('\n');
      for (const child of node.childNodes) walk(child);
      if (isBlock) out.push('\n');
    };
    walk(root);
    return out.join('')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
  }

  /** يختار آخر رسالة مساعد في الصفحة (أو الصفحة كاملة كاحتياط). */
  function pickAssistantRoot(doc) {
    doc = doc || document;
    const selectors = [
      '[data-message-author-role="assistant"]',
      '[data-role="assistant"]',
      '[class*="assistant"]',
      '[class*="markdown"]',
      '[class*="message-content"]',
      '[class*="chat-message"]',
      'main'
    ];
    for (const sel of selectors) {
      const nodes = Array.from(doc.querySelectorAll(sel)).filter((n) => (n.innerText || '').trim().length > 20);
      if (nodes.length) return nodes[nodes.length - 1];
    }
    return doc.body;
  }

  /**
   * يستخرج الملفات من الصفحة مباشرة.
   * @returns {{files:Array, method:string, warnings:string[]}}
   */
  function filesFromDom(doc) {
    doc = doc || document;
    const root = pickAssistantRoot(doc);
    const text = markupFromDom(root);
    const result = filesFromText(text);
    if (!result.files.length) {
      // محاولة أخيرة: قراءة كل كتل pre في الصفحة
      const pres = Array.from(doc.querySelectorAll('pre'));
      let i = 0;
      const files = [];
      for (const pre of pres) {
        const codeEl = pre.querySelector('code') || pre;
        const content = (codeEl.innerText || '').replace(/\s+$/, '');
        if (!content.trim()) continue;
        const lang = (codeEl.className || '').match(/language-([\w+-]+)/);
        files.push({ path: 'file-' + (++i) + '.' + extForLang(lang ? lang[1] : ''), content: content + '\n' });
      }
      if (files.length) {
        return { files, method: 'pre-fallback', warnings: ['تم التقاط كتل الكود فقط — الأسماء مُولّدة، استخدم «لصق الرد» لدقة أعلى'] };
      }
    }
    return result;
  }

  /* ------------------------------ دمج الملفات ----------------------------- */

  /**
   * @param {Array<{path,content}>} existing
   * @param {Array<{path,content}>} incoming
   * @param {'merge'|'replace'|'only-new'} mode
   */
  function mergeFiles(existing, incoming, mode) {
    const map = new Map((existing || []).map((f) => [f.path, f.content]));
    const added = [];
    const updated = [];
    const skipped = [];
    for (const f of incoming || []) {
      const had = map.has(f.path);
      if (mode === 'only-new' && had) { skipped.push(f.path); continue; }
      if (had) updated.push(f.path); else added.push(f.path);
      map.set(f.path, f.content);
    }
    if (mode === 'replace') {
      const keep = new Set((incoming || []).map((f) => f.path));
      for (const p of Array.from(map.keys())) if (!keep.has(p)) map.delete(p);
    }
    const files = Array.from(map, ([path, content]) => ({ path, content }))
      .sort((a, b) => a.path.localeCompare(b.path));
    return { files, added, updated, skipped };
  }

  function fileTreeText(files, prefix) {
    return (files || []).map((f) => (prefix || '') + f.path).join('\n');
  }

  const api = {
    filesFromText,
    filesFromDom,
    markupFromDom,
    pickAssistantRoot,
    mergeFiles,
    detectLang,
    extForLang,
    cleanPath,
    fileTreeText,
    looksLikePath
  };

  if (typeof global.QPB === 'undefined') global.QPB = {};
  global.QPB.parse = api;
})(typeof self !== 'undefined' ? self : this);
