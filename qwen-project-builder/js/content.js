/* =============================================================================
 * content.js — Qwen Vibe Studio: واجهة التطوير الكاملة داخل صفحة Qwen
 * -----------------------------------------------------------------------------
 * المكوّنات:
 *   1) زر عائم + لوحة IDE (Shadow DOM معزول حتى لا تتعارض مع أنماط الموقع).
 *   2) مستكشف ملفات (شجرة)، إنشاء/إعادة تسمية/حذف، بحث.
 *   3) محرّر أكواد + تبويبات + شريط حالة.
 *   4) معاينة مباشرة (iframe) + طرفية تجمع console والأخطاء.
 *   5) منطقة Vibe Coding: تبني برومبتاً بسياق المشروع وتحقنه في Qwen، ثم
 *      تطبّق الرد على الملفات (دمج/جديد فقط/استبدال) مع نقاط حفظ.
 *   6) تصدير ZIP (مولّد محلي + تحقق قبل التنزيل) و HTML واحد ونسخة JSON.
 * ========================================================================== */
(function () {
  'use strict';

  // حارس ضد الحقن المزدوج (قد تُحقن السكربتات مرة أخرى عبر chrome.scripting)
  if (window.__QPB_STUDIO_LOADED__) return;
  window.__QPB_STUDIO_LOADED__ = true;

  const QPB = window.QPB || {};
  const parse = QPB.parse;
  const zipLib = QPB.zip;
  const shared = QPB.shared;
  const previewLib = QPB.preview;
  const CodeEditor = QPB.CodeEditor;

  if (!parse || !zipLib || !shared || !previewLib || !CodeEditor) {
    console.warn('[Qwen Vibe Studio] لم تُحمّل الوحدات الأساسية بشكل صحيح.');
    return;
  }

  const HOST_ID = 'qwen-vibe-studio-host';
  const STORE_KEY = 'qpb.studio.v2';
  const MAX_SNAPSHOTS = 20;

  /* ------------------------------- الحالة --------------------------------- */

  const state = {
    projectName: 'qwen-project',
    files: [],
    openTabs: [],
    activePath: null,
    view: 'explorer',
    entry: null,
    expanded: {},
    snapshots: [],
    settings: Object.assign({}, shared.DEFAULT_SETTINGS),
    device: 'full',
    detected: 0
  };

  let shadow = null;
  let appEl = null;
  let fabEl = null;
  let toastEl = null;
  let editor = null;
  let previewTimer = null;
  let isOpen = false;
  let lastAssistantSignature = '';

  const el = {};
  const $ = (id) => shadow.getElementById(id);

  /* ------------------------------ تخزين ----------------------------------- */

  function saveNow() {
    try {
      chrome.storage.local.set({
        [STORE_KEY]: {
          projectName: state.projectName,
          files: state.files,
          openTabs: state.openTabs,
          activePath: state.activePath,
          view: state.view,
          entry: state.entry,
          expanded: state.expanded,
          snapshots: state.snapshots.slice(0, MAX_SNAPSHOTS),
          settings: state.settings
        }
      });
    } catch (e) { /* تجاهل */ }
  }

  const persist = shared.debounce(saveNow, 400);

  async function restore() {
    try {
      const data = await shared.storage.get(STORE_KEY);
      const saved = data && data[STORE_KEY];
      if (!saved || !Array.isArray(saved.files)) return false;
      state.projectName = saved.projectName || state.projectName;
      state.files = saved.files.filter((f) => f && typeof f.path === 'string');
      state.openTabs = (saved.openTabs || []).filter((p) => state.files.some((f) => f.path === p));
      state.activePath = state.openTabs.includes(saved.activePath) ? saved.activePath : (state.openTabs[0] || null);
      state.view = saved.view || 'explorer';
      state.entry = saved.entry || null;
      state.expanded = saved.expanded || {};
      state.snapshots = saved.snapshots || [];
      state.settings = Object.assign({}, shared.DEFAULT_SETTINGS, saved.settings || {});
      return state.files.length > 0;
    } catch (e) {
      return false;
    }
  }

  /* --------------------------- مشروع ترحيبي -------------------------------- */

  const STARTER = [
    {
      path: 'index.html',
      content: `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>مرحباً بك في Vibe Studio</title>
  <link rel="stylesheet" href="styles/main.css" />
</head>
<body>
  <main class="hero">
    <span class="badge">Qwen Vibe Studio</span>
    <h1>ابدأ مشروعك من هنا</h1>
    <p class="lead">
      استخرج مشروعاً من رد Qwen، عدّل الملفات، شاهد النتيجة مباشرة،
      ثم نزّلها كملف ZIP يعمل فوراً.
    </p>

    <div class="actions">
      <button id="cta" type="button">جرّب الزر</button>
      <a class="ghost" href="README.md">اقرأ README</a>
    </div>

    <p class="counter">عدد النقرات: <b id="count">0</b></p>
  </main>

  <script src="scripts/app.js"></script>
</body>
</html>
`
    },
    {
      path: 'styles/main.css',
      content: `:root {
  --bg: #0a0b0f;
  --card: #12141b;
  --border: #232733;
  --text: #e8ecf4;
  --muted: #9aa4b8;
  --accent: #8b5cf6;
  --accent-2: #22d3ee;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background:
    radial-gradient(1200px 600px at 20% -10%, rgba(139, 92, 246, 0.18), transparent 60%),
    radial-gradient(900px 500px at 100% 10%, rgba(34, 211, 238, 0.12), transparent 55%),
    var(--bg);
  color: var(--text);
  font-family: "Segoe UI", Tahoma, system-ui, sans-serif;
}

.hero {
  max-width: 640px;
  margin: 24px;
  padding: 36px 32px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.04), rgba(255, 255, 255, 0.01));
  border: 1px solid var(--border);
  border-radius: 22px;
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
  text-align: center;
}

.badge {
  display: inline-block;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12px;
  letter-spacing: 0.4px;
  color: #d9ccff;
  background: rgba(139, 92, 246, 0.16);
  border: 1px solid rgba(139, 92, 246, 0.35);
}

h1 {
  margin: 18px 0 10px;
  font-size: clamp(26px, 5vw, 38px);
  background: linear-gradient(120deg, #fff, var(--accent), var(--accent-2));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.lead { color: var(--muted); line-height: 1.9; margin: 0 0 26px; }

.actions { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }

button, .ghost {
  padding: 12px 22px;
  border-radius: 12px;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

button {
  border: 0;
  color: #fff;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  box-shadow: 0 10px 26px rgba(139, 92, 246, 0.35);
}

button:hover, .ghost:hover { transform: translateY(-2px); }

.ghost {
  color: var(--text);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--border);
}

.counter { margin-top: 26px; color: var(--muted); }
.counter b { color: var(--accent-2); font-size: 18px; }
`
    },
    {
      path: 'scripts/app.js',
      content: `const output = document.getElementById('count');
const button = document.getElementById('cta');

let clicks = 0;

button.addEventListener('click', () => {
  clicks += 1;
  output.textContent = String(clicks);
  console.log('تم النقر', clicks, 'مرة');
});

console.log('Vibe Studio جاهز ✨');
`
    },
    {
      path: 'README.md',
      content: `# مشروع تجريبي — Qwen Vibe Studio

هذا مشروع ترحيبي يُنشأ تلقائياً عند أول تشغيل للإضافة.

## التشغيل
افتح \`index.html\` في المتصفح مباشرة — لا يحتاج أي اعتماديات.

## الملفات
- \`index.html\` — الصفحة.
- \`styles/main.css\` — الأنماط (وضع داكن).
- \`scripts/app.js\` — منطق بسيط.

> جرّب «✨ Vibe» لطلب ميزة جديدة من Qwen، ثم الصق الرد وطبّقه.
`
    }
  ];

  /* ------------------------------- أدوات UI -------------------------------- */

  function toast(msg, type) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'qpb-toast is-visible' + (type ? ' is-' + type : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toastEl.className = 'qpb-toast'; }, 3600);
  }

  function log(level, text) {
    const body = el.consoleBody;
    if (!body) return;
    const row = document.createElement('div');
    row.className = 'qpb-log qpb-log-' + (level || 'log');
    const time = new Date().toLocaleTimeString('ar', { hour12: false });
    row.innerHTML = '<span class="qpb-log-time">' + time + '</span><span class="qpb-log-text"></span>';
    row.querySelector('.qpb-log-text').textContent = String(text);
    body.appendChild(row);
    while (body.children.length > 400) body.removeChild(body.firstChild);
    body.scrollTop = body.scrollHeight;
  }

  function askText(opts) {
    return new Promise((resolve) => {
      const modal = document.createElement('div');
      modal.className = 'qpb-modal';
      modal.innerHTML =
        '<div class="qpb-modal-card">' +
          '<h4></h4>' +
          '<p class="qpb-muted"></p>' +
          '<input class="qpb-input qpb-modal-input" spellcheck="false" />' +
          '<div class="qpb-modal-actions">' +
            '<button class="qpb-btn qpb-primary" data-ok>موافق</button>' +
            '<button class="qpb-btn qpb-ghost" data-cancel>إلغاء</button>' +
          '</div>' +
        '</div>';
      modal.querySelector('h4').textContent = opts.title || '';
      modal.querySelector('p').textContent = opts.hint || '';
      const input = modal.querySelector('input');
      input.value = opts.value || '';
      input.placeholder = opts.placeholder || '';
      shadow.appendChild(modal);
      setTimeout(() => { input.focus(); input.select(); }, 30);

      const close = (val) => {
        modal.remove();
        resolve(val);
      };
      modal.querySelector('[data-ok]').addEventListener('click', () => close(input.value.trim()));
      modal.querySelector('[data-cancel]').addEventListener('click', () => close(null));
      modal.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); close(input.value.trim()); }
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
      });
      modal.addEventListener('click', (e) => { if (e.target === modal) close(null); });
    });
  }

  function askConfirm(opts) {
    return new Promise((resolve) => {
      const modal = document.createElement('div');
      modal.className = 'qpb-modal';
      modal.innerHTML =
        '<div class="qpb-modal-card qpb-modal-danger">' +
          '<h4></h4><p class="qpb-muted"></p>' +
          '<div class="qpb-modal-actions">' +
            '<button class="qpb-btn qpb-danger" data-ok>تأكيد</button>' +
            '<button class="qpb-btn qpb-ghost" data-cancel>إلغاء</button>' +
          '</div>' +
        '</div>';
      modal.querySelector('h4').textContent = opts.title || 'تأكيد';
      modal.querySelector('p').textContent = opts.hint || '';
      shadow.appendChild(modal);
      const close = (v) => { modal.remove(); resolve(v); };
      modal.querySelector('[data-ok]').addEventListener('click', () => close(true));
      modal.querySelector('[data-cancel]').addEventListener('click', () => close(false));
      modal.addEventListener('click', (e) => { if (e.target === modal) close(false); });
    });
  }

  /* --------------------------- عمليات المشروع ------------------------------ */

  function fileByPath(path) { return state.files.find((f) => f.path === path) || null; }
  function filePaths() { return state.files.map((f) => f.path); }

  function totalSize() {
    let n = 0;
    for (const f of state.files) n += new Blob([f.content || '']).size;
    return n;
  }

  function snapshot(label) {
    state.snapshots.unshift({
      id: shared.uid('snap'),
      at: Date.now(),
      label: label || 'نقطة حفظ',
      projectName: state.projectName,
      files: state.files.map((f) => ({ path: f.path, content: f.content }))
    });
    state.snapshots = state.snapshots.slice(0, MAX_SNAPSHOTS);
    persist();
    renderSnapshots();
  }

  function applyFiles(incoming, mode, label) {
    if (!incoming || !incoming.length) {
      toast('لا توجد ملفات للتطبيق', 'error');
      return null;
    }
    snapshot(label || 'قبل التطبيق');
    const result = parse.mergeFiles(state.files, incoming, mode || 'merge');
    state.files = result.files;

    // افتح أول ملف جديد/معدّل
    const first = incoming.find((f) => fileByPath(f.path)) || incoming[0];
    if (first) openFile(first.path, { silent: true });

    // احذف التبويبات المحذوفة
    const existing = new Set(filePaths());
    state.openTabs = state.openTabs.filter((p) => existing.has(p));
    if (!existing.has(state.activePath)) state.activePath = state.openTabs[0] || null;

    persist();
    renderAll();
    schedulePreview(200);

    const summary = [];
    if (result.added.length) summary.push(result.added.length + ' جديد');
    if (result.updated.length) summary.push(result.updated.length + ' محدّث');
    if (result.skipped.length) summary.push(result.skipped.length + ' متجاهل');
    toast('تم التطبيق: ' + (summary.join(' • ') || 'لا تغييرات'), 'ok');
    log('ok', 'تطبيق ' + incoming.length + ' ملف (' + (mode || 'merge') + ') — ' + summary.join(', '));
    return result;
  }

  function openFile(path, opts) {
    const o = opts || {};
    const file = fileByPath(path);
    if (!file) return;
    if (!state.openTabs.includes(path)) {
      state.openTabs.push(path);
      if (state.openTabs.length > 12) state.openTabs.shift();
    }
    state.activePath = path;
    if (o.silent !== true && state.view !== 'explorer' && state.view !== 'preview') {
      state.view = 'explorer';
      switchView('explorer');
    }
    renderTabs();
    renderEditor();
    persist();
  }

  function closeTab(path) {
    const idx = state.openTabs.indexOf(path);
    if (idx === -1) return;
    state.openTabs.splice(idx, 1);
    if (state.activePath === path) {
      state.activePath = state.openTabs[Math.max(0, idx - 1)] || null;
    }
    persist();
    renderTabs();
    renderEditor();
  }

  async function createFile() {
    const value = await askText({
      title: 'ملف جديد',
      hint: 'اكتب المسار الكامل، مثال: src/components/Button.jsx',
      value: 'src/new-file.js'
    });
    if (!value) return;
    let path = zipLib.sanitizePath(value, 'file.js');
    if (fileByPath(path)) {
      toast('هذا الملف موجود مسبقاً', 'error');
      return;
    }
    const lang = parse.detectLang(path);
    const templates = {
      html: '<!doctype html>\n<html lang="ar" dir="rtl">\n<head>\n  <meta charset="utf-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>صفحة جديدة</title>\n</head>\n<body>\n  <h1>مرحباً</h1>\n</body>\n</html>\n',
      css: '/* أنماط جديدة */\n',
      markdown: '# عنوان\n',
      json: '{\n  \n}\n'
    };
    state.files.push({ path, content: templates[lang] || '' });
    openFile(path);
    renderTree();
    renderStatus();
    persist();
    schedulePreview();
    toast('تم إنشاء ' + path, 'ok');
  }

  async function createFolder() {
    const value = await askText({ title: 'مجلد جديد', hint: 'المجلدات تُنشأ مع أول ملف بداخلها', value: 'src/components' });
    if (!value) return;
    const path = zipLib.sanitizePath(value.replace(/\/+$/, ''), 'folder');
    state.expanded[path] = true;
    state.files.push({ path: path + '/.gitkeep', content: '' });
    renderTree();
    persist();
    toast('تم إنشاء المجلد ' + path, 'ok');
  }

  async function renameFile(path) {
    const value = await askText({ title: 'إعادة تسمية', hint: path, value: path });
    if (!value) return;
    const next = zipLib.sanitizePath(value, path);
    if (next === path) return;
    if (fileByPath(next)) { toast('الاسم مستخدم بالفعل', 'error'); return; }
    const file = fileByPath(path);
    if (!file) return;
    file.path = next;
    state.openTabs = state.openTabs.map((p) => (p === path ? next : p));
    if (state.activePath === path) state.activePath = next;
    persist();
    renderAll();
    toast('تمت التسمية إلى ' + next, 'ok');
  }

  async function deleteFile(path) {
    const ok = await askConfirm({ title: 'حذف الملف', hint: path + ' — يمكنك التراجع عبر «السجل».' });
    if (!ok) return;
    snapshot('قبل حذف ' + path);
    state.files = state.files.filter((f) => f.path !== path);
    state.openTabs = state.openTabs.filter((p) => p !== path);
    if (state.activePath === path) state.activePath = state.openTabs[0] || null;
    persist();
    renderAll();
    schedulePreview();
    toast('تم حذف ' + path, 'ok');
  }

  async function clearProject() {
    const ok = await askConfirm({ title: 'مسح كل الملفات', hint: 'سيتم الاحتفاظ بنسخة في السجل إن أردت التراجع.' });
    if (!ok) return;
    snapshot('قبل المسح الكامل');
    state.files = [];
    state.openTabs = [];
    state.activePath = null;
    persist();
    renderAll();
    schedulePreview();
  }

  /* ---------------------------- شجرة الملفات ------------------------------- */

  function buildTree(files) {
    const root = { type: 'dir', name: '', path: '', children: new Map() };
    for (const f of files) {
      const parts = f.path.split('/');
      let node = root;
      for (let i = 0; i < parts.length; i++) {
        const name = parts[i];
        const isFile = i === parts.length - 1;
        if (!node.children.has(name)) {
          node.children.set(name, {
            type: isFile ? 'file' : 'dir',
            name,
            path: parts.slice(0, i + 1).join('/'),
            children: new Map()
          });
        }
        node = node.children.get(name);
      }
    }
    return root;
  }

  function renderTree() {
    const box = el.tree;
    if (!box) return;
    if (!state.files.length) {
      box.innerHTML = '<div class="qpb-empty">لا ملفات بعد.<br />استخرج من Qwen أو أنشئ ملفاً جديداً.</div>';
      renderStatus();
      return;
    }

    const filter = (el.filter && el.filter.value || '').trim().toLowerCase();
    const tree = buildTree(state.files);
    const out = [];

    const walk = (node, depth) => {
      const children = Array.from(node.children.values()).sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      for (const child of children) {
        const isActive = child.type === 'file' && child.path === state.activePath;
        const open = state.expanded[child.path] !== false;
        if (child.type === 'dir') {
          const hasMatch = !filter || walkHasMatch(child, filter);
          if (!hasMatch) continue;
          out.push(
            '<div class="qpb-tree-row qpb-dir" data-dir="' + shared.escapeHtml(child.path) + '" style="--depth:' + depth + '">' +
              '<span class="qpb-caret">' + (open ? '▾' : '▸') + '</span>' +
              '<span class="qpb-tree-name">' + shared.escapeHtml(child.name) + '</span>' +
            '</div>'
          );
          if (open) walk(child, depth + 1);
        } else {
          if (filter && !child.path.toLowerCase().includes(filter)) continue;
          out.push(
            '<div class="qpb-tree-row qpb-file' + (isActive ? ' is-active' : '') + '" data-file="' + shared.escapeHtml(child.path) + '" style="--depth:' + depth + '">' +
              '<span class="qpb-file-ico">' + shared.fileIcon(child.path) + '</span>' +
              '<span class="qpb-tree-name" title="' + shared.escapeHtml(child.path) + '">' + shared.escapeHtml(child.name) + '</span>' +
              '<span class="qpb-row-actions">' +
                '<button data-rename="' + shared.escapeHtml(child.path) + '" title="إعادة تسمية">✎</button>' +
                '<button data-del="' + shared.escapeHtml(child.path) + '" title="حذف">✕</button>' +
              '</span>' +
            '</div>'
          );
        }
      }
    };

    walk(tree, 0);
    box.innerHTML = out.join('') || '<div class="qpb-empty">لا نتائج للبحث.</div>';
    renderStatus();
  }

  function walkHasMatch(node, filter) {
    for (const c of node.children.values()) {
      if (c.type === 'file' && c.path.toLowerCase().includes(filter)) return true;
      if (c.type === 'dir' && walkHasMatch(c, filter)) return true;
    }
    return false;
  }

  /* ------------------------------- التبويبات ------------------------------- */

  function renderTabs() {
    const box = el.tabs;
    if (!box) return;
    if (!state.openTabs.length) {
      box.innerHTML = '<span class="qpb-tabs-empty">لا ملف مفتوح</span>';
      return;
    }
    box.innerHTML = state.openTabs.map((p) => {
      const name = p.split('/').pop();
      const active = p === state.activePath;
      return '<div class="qpb-tab' + (active ? ' is-active' : '') + '" data-tab="' + shared.escapeHtml(p) + '" title="' + shared.escapeHtml(p) + '">' +
        '<span class="qpb-tab-ico">' + shared.fileIcon(p) + '</span>' +
        '<span class="qpb-tab-name">' + shared.escapeHtml(name) + '</span>' +
        '<button class="qpb-tab-close" data-close-tab="' + shared.escapeHtml(p) + '">✕</button>' +
      '</div>';
    }).join('');
  }

  /* ------------------------------- المحرّر -------------------------------- */

  function ensureEditor() {
    if (editor) return editor;
    const host = el.editorHost;
    if (!host) return null;
    editor = new CodeEditor(host);
    editor.setFontSize(state.settings.fontSize);
    editor.setTabSize(state.settings.tabSize);
    editor.setWordWrap(state.settings.wordWrap);
    editor.onChange((value) => {
      const file = fileByPath(state.activePath);
      if (!file) return;
      file.content = value;
      persist();
      renderStatus();
      schedulePreview();
    });
    editor.onCursor((info) => {
      if (el.stCursor) {
        el.stCursor.textContent = 'Ln ' + info.line + ', Col ' + info.col +
          (info.selected ? '  (' + info.selected + ' محدد)' : '');
      }
    });
    return editor;
  }

  function renderEditor() {
    const file = fileByPath(state.activePath);
    if (el.edPath) el.edPath.textContent = file ? file.path : '—';
    if (el.edPath) el.edPath.title = file ? file.path : '';
    if (el.editorEmpty) el.editorEmpty.classList.toggle('is-hidden', !!file);
    if (el.editorHost) el.editorHost.classList.toggle('is-hidden', !file);
    if (!file) return;
    const ed = ensureEditor();
    if (!ed) return;
    ed.setLanguage(parse.detectLang(file.path));
    ed.setValue(file.content, { keepCursor: false });
    renderStatus();
  }

  function renderStatus() {
    if (el.stFiles) el.stFiles.textContent = state.files.length + ' ملف';
    if (el.stSize) el.stSize.textContent = shared.formatBytes(totalSize());
    if (el.stLang) el.stLang.textContent = state.activePath ? parse.detectLang(state.activePath) : '—';
    if (el.projectInput && (!shadow || shadow.activeElement !== el.projectInput)) {
      el.projectInput.value = state.projectName;
    }
  }

  /* ------------------------------ المعاينة -------------------------------- */

  function schedulePreview(delay) {
    if (!state.settings.autoPreview) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => renderPreview(), delay == null ? state.settings.livePreviewDelay : delay);
  }

  let previewReady = false;
  let previewTimerGuard = null;

  function showPreviewCspWarning(show) {
    const box = el.previewFrame && el.previewFrame.querySelector('.qpb-preview-warn');
    if (!box) return;
    box.classList.toggle('is-visible', !!show);
  }

  function renderPreview() {
    const iframe = el.iframe;
    if (!iframe) return;
    previewReady = false;
    showPreviewCspWarning(false);
    clearTimeout(previewTimerGuard);
    previewTimerGuard = setTimeout(() => {
      if (!previewReady) {
        showPreviewCspWarning(true);
        log('warn', 'المعاينة لم تبدأ: قد تحجب سياسة أمان المحتوى (CSP) تشغيل السكربتات داخل الصفحة');
      }
    }, 2200);
    if (!state.files.length) {
      iframe.srcdoc = previewLib.buildPreviewDoc([]).html;
      return;
    }
    try {
      const result = previewLib.buildPreviewDoc(state.files, { entry: state.entry });
      iframe.srcdoc = result.html;
      if (result.warnings && result.warnings.length) {
        for (const w of result.warnings.slice(0, 6)) log('warn', w);
      }
      if (el.previewTitle) {
        el.previewTitle.textContent = result.entry ? 'معاينة · ' + result.entry : 'معاينة';
      }
    } catch (e) {
      log('error', 'تعذّر بناء المعاينة: ' + (e && e.message ? e.message : e));
    }
  }

  function setDevice(device) {
    state.device = device;
    if (el.previewFrame) {
      el.previewFrame.dataset.device = device;
    }
    Array.from(shadow.querySelectorAll('#qpb-devices button')).forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-device') === device);
    });
    persist();
  }

  /* -------------------------------- السجل --------------------------------- */

  function renderSnapshots() {
    const box = el.history;
    if (!box) return;
    if (!state.snapshots.length) {
      box.innerHTML = '<div class="qpb-empty">لا نقاط حفظ بعد.<br />تُنشأ تلقائياً قبل كل تطبيق أو استخراج.</div>';
      return;
    }
    box.innerHTML = state.snapshots.map((s) =>
      '<div class="qpb-snap" data-snap="' + s.id + '">' +
        '<div class="qpb-snap-main">' +
          '<strong>' + shared.escapeHtml(s.label) + '</strong>' +
          '<span class="qpb-muted">' + shared.timeLabel(s.at) + ' · ' + s.files.length + ' ملف</span>' +
        '</div>' +
        '<div class="qpb-snap-actions">' +
          '<button class="qpb-btn qpb-ghost qpb-sm" data-restore="' + s.id + '">استعادة</button>' +
          '<button class="qpb-btn qpb-danger qpb-sm" data-drop-snap="' + s.id + '">حذف</button>' +
        '</div>' +
      '</div>'
    ).join('');
  }

  function restoreSnapshot(id) {
    const snap = state.snapshots.find((s) => s.id === id);
    if (!snap) return;
    snapshot('قبل الاستعادة');
    state.files = snap.files.map((f) => ({ path: f.path, content: f.content }));
    state.projectName = snap.projectName || state.projectName;
    const existing = new Set(filePaths());
    state.openTabs = state.openTabs.filter((p) => existing.has(p));
    if (!existing.has(state.activePath)) state.activePath = filePaths()[0] || null;
    persist();
    renderAll();
    schedulePreview(200);
    toast('تمت استعادة «' + snap.label + '»', 'ok');
  }

  /* --------------------------- منطقة Vibe --------------------------------- */

  let vibeMode = 'feature';

  function renderVibeFiles() {
    const box = el.vibeFiles;
    if (!box) return;
    if (!state.files.length) {
      box.innerHTML = '<div class="qpb-empty">لا ملفات — أنشئ ملفاً أو استخرج مشروعاً أولاً.</div>';
      updateContextSize();
      return;
    }
    box.innerHTML = state.files.map((f) => {
      const checked = !state.vibeSelection || state.vibeSelection.has(f.path);
      return '<label class="qpb-pick-row">' +
        '<input type="checkbox" data-pick="' + shared.escapeHtml(f.path) + '"' + (checked ? ' checked' : '') + ' />' +
        '<span class="qpb-pick-ico">' + shared.fileIcon(f.path) + '</span>' +
        '<span class="qpb-pick-name">' + shared.escapeHtml(f.path) + '</span>' +
        '<span class="qpb-muted">' + shared.formatBytes(new Blob([f.content || '']).size) + '</span>' +
      '</label>';
    }).join('');
    updateContextSize();
  }

  function selectedVibeFiles() {
    const boxes = Array.from(shadow.querySelectorAll('#qpb-vibe-files input[data-pick]'));
    return boxes.filter((b) => b.checked).map((b) => b.getAttribute('data-pick'));
  }

  function updateContextSize() {
    if (!el.contextSize) return;
    const paths = selectedVibeFiles();
    let bytes = 0;
    for (const p of paths) {
      const f = fileByPath(p);
      if (f) bytes += new Blob([f.content || '']).size;
    }
    el.contextSize.textContent = paths.length + ' ملف · ' + shared.formatBytes(bytes);
  }

  function buildVibePromptNow() {
    const request = (el.vibeRequest && el.vibeRequest.value || '').trim();
    if (!request) {
      toast('اكتب أولاً ماذا تريد أن نبني أو نعدّل', 'error');
      return null;
    }
    const targets = selectedVibeFiles();
    const files = targets.length ? state.files.filter((f) => targets.includes(f.path)) : state.files;
    return shared.buildVibePrompt({
      request,
      projectName: state.projectName,
      mode: vibeMode,
      files,
      maxChars: 90000
    });
  }

  function vibeInject() {
    const prompt = buildVibePromptNow();
    if (!prompt) return;
    const ok = setComposerValue(prompt);
    try { navigator.clipboard.writeText(prompt); } catch (e) { /* تجاهل */ }
    if (ok) {
      toast('تم حقن البرومبت في Qwen (ونسخه للحافظة) — اضغط إرسال', 'ok');
      log('ok', 'تم حقن برومبت Vibe (' + prompt.length + ' حرف)');
      closeStudio();
    } else {
      toast('تعذّر الحقن التلقائي — البرومبت منسوخ، الصقه يدوياً', 'warn');
    }
  }

  function vibeApply() {
    const text = (el.vibeResponse && el.vibeResponse.value || '').trim();
    if (!text) { toast('الصق رد Qwen أولاً', 'error'); return; }
    const parsed = parse.filesFromText(text);
    if (!parsed.files.length) {
      toast('لم أجد ملفات في النص — تأكد من وسوم [FILE: ...]', 'error');
      return;
    }
    const mode = el.applyMode ? el.applyMode.value : 'merge';
    const result = applyFiles(parsed.files, mode, 'قبل تطبيق Vibe');
    if (el.applyResult) {
      el.applyResult.innerHTML =
        '<div class="qpb-result-ok">✅ تم تطبيق ' + parsed.files.length + ' ملف</div>' +
        '<div class="qpb-muted">جديد: ' + result.added.length + ' · محدّث: ' + result.updated.length + ' · متجاهل: ' + result.skipped.length + '</div>' +
        parsed.files.map((f) => '<div class="qpb-result-file">' + shared.fileIcon(f.path) + ' ' + shared.escapeHtml(f.path) + '</div>').join('');
    }
    if (parsed.warnings.length) parsed.warnings.forEach((w) => log('warn', w));
    switchView('explorer');
    renderPreview();
  }

  function vibeCopy() {
    const prompt = buildVibePromptNow();
    if (!prompt) return;
    try {
      navigator.clipboard.writeText(prompt);
      toast('تم نسخ البرومبت', 'ok');
    } catch (e) {
      if (el.vibeRequest) {
        el.vibeRequest.value = prompt;
        el.vibeRequest.select();
      }
      toast('انسخ النص الظاهر يدوياً', 'warn');
    }
  }

  /* --------------------------- الاستخراج من الصفحة ------------------------- */

  function extractFromPage(silent) {
    let result;
    try {
      result = parse.filesFromDom(document);
    } catch (e) {
      result = { files: [], warnings: ['فشل التحليل: ' + e.message] };
    }
    if (!result.files.length) {
      if (!silent) toast('لم أجد ملفات في الصفحة — استخدم «لصق رد Qwen»', 'error');
      return null;
    }
    const mode = el.applyMode ? el.applyMode.value : 'merge';
    applyFiles(result.files, mode, 'قبل استخراج من الصفحة');
    if (el.vibeResponse) el.vibeResponse.value = '';
    if (el.applyResult) {
      el.applyResult.innerHTML =
        '<div class="qpb-result-ok">⤓ تم استخراج ' + result.files.length + ' ملف من الصفحة</div>' +
        result.files.map((f) => '<div class="qpb-result-file">' + shared.fileIcon(f.path) + ' ' + shared.escapeHtml(f.path) + '</div>').join('');
    }
    result.warnings.forEach((w) => log('warn', w));
    log('ok', 'استخراج: ' + result.files.length + ' ملف (' + result.method + ')');
    return result;
  }

  /* ------------------------------ تحميل ZIP ------------------------------- */

  function projectSlug() {
    const raw = (state.projectName || 'qwen-project').trim().replace(/\s+/g, '-');
    return (zipLib.sanitizePath(raw, 'qwen-project') || 'qwen-project').replace(/[\/\\]/g, '-');
  }

  async function downloadZip() {
    if (!state.files.length) { toast('لا ملفات للتصدير', 'error'); return; }
    toast('جارٍ تجهيز ZIP…');
    let bytes;
    try {
      bytes = zipLib.build(
        state.files.map((f) => ({ path: f.path, data: f.content })),
        { date: new Date(), comment: 'Qwen Vibe Studio — ' + state.projectName }
      );
    } catch (e) {
      toast('تعذّر إنشاء ZIP: ' + e.message, 'error');
      return;
    }

    const check = zipLib.verify(bytes);
    if (!check.ok) {
      log('error', 'فشل فحص ZIP: ' + check.error);
      toast('فشل فحص الأرشيف: ' + check.error, 'error');
      return;
    }

    const filename = projectSlug() + '.zip';
    const ok = await saveBytes(bytes, filename);
    if (ok) {
      toast('تم تنزيل ' + filename + ' · ' + state.files.length + ' ملف · ' + shared.formatBytes(bytes.length), 'ok');
      log('ok', 'ZIP جاهز: ' + filename + ' (' + shared.formatBytes(bytes.length) + ', ' + check.entries + ' سجل)');
    } else {
      toast('تعذّر بدء التنزيل — جرّب مرة أخرى', 'error');
    }
  }

  function saveBytes(bytes, filename, mime) {
    return new Promise((resolve) => {
      // 1) المسار الأساسي: blob داخل الصفحة (بلا حدود حجم، بلا تسلسل JSON)
      if (anchorDownload(bytes, filename, mime)) { resolve(true); return; }

      // 2) بديل: الخلفية عبر base64 (نص فقط) — service worker بلا blob URLs
      try {
        const b64 = zipLib.bytesToBase64(bytes);
        chrome.runtime.sendMessage({ type: 'qpb:download', base64: b64, filename, mime }, (resp) => {
          if (chrome.runtime.lastError || !resp || !resp.ok) resolve(false);
          else resolve(true);
        });
      } catch (e) {
        resolve(false);
      }
    });
  }

  function anchorDownload(bytes, filename, mime) {
    try {
      const blob = new Blob([bytes], { type: mime || 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
      return true;
    } catch (e) {
      log('error', 'تنزيل بديل فشل: ' + e.message);
      return false;
    }
  }

  function downloadSingleHtml() {
    if (!state.files.length) { toast('لا ملفات', 'error'); return; }
    const html = previewLib.buildSingleHtml(state.files, state.entry);
    const bytes = new TextEncoder().encode(html);
    saveBytes(bytes, projectSlug() + '.html', 'text/html');
    toast('تم تصدير صفحة HTML واحدة', 'ok');
  }

  function exportJson() {
    const data = {
      app: 'qwen-vibe-studio',
      version: 2,
      projectName: state.projectName,
      exportedAt: new Date().toISOString(),
      files: state.files
    };
    saveBytes(new TextEncoder().encode(JSON.stringify(data, null, 2)), projectSlug() + '.qpb.json', 'application/json');
    toast('تم تصدير نسخة JSON', 'ok');
  }

  function importJson() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          const files = (data.files || data).map((f) => ({ path: zipLib.sanitizePath(f.path || f.name), content: String(f.content || '') }));
          if (!files.length) throw new Error('لا ملفات');
          applyFiles(files, state.files.length ? 'merge' : 'replace', 'قبل استيراد JSON');
          if (data.projectName) { state.projectName = data.projectName; renderStatus(); }
          toast('تم استيراد ' + files.length + ' ملف', 'ok');
        } catch (e) {
          toast('ملف JSON غير صالح: ' + e.message, 'error');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  /* --------------------------- حقن في صندوق Qwen -------------------------- */

  function findComposer() {
    const selectors = [
      'textarea[placeholder]',
      'textarea',
      '[contenteditable="true"]',
      '[contenteditable=""]',
      'div[role="textbox"]',
      '.chat-input textarea'
    ];
    const vh = window.innerHeight || 800;
    let best = null;
    let fallback = null;
    let bestScore = -Infinity;

    for (const sel of selectors) {
      for (const node of document.querySelectorAll(sel)) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.getAttribute('aria-hidden') === 'true') continue;
        if (node.hasAttribute('readonly') || node.hasAttribute('disabled')) continue;
        if (node.closest('#' + HOST_ID)) continue; // لا تختَر صندوقنا
        const rect = node.getBoundingClientRect();
        const usable = rect.width >= 120 && rect.height >= 18;
        if (!usable) {
          // احتياط: بعض الواجهات تُخفي المقاسات؛ نأخذ آخر صندوق قابل للتحرير
          fallback = node;
          continue;
        }
        // صندوق الكتابة عادةً قريب من أسفل الشاشة وعريض
        const score = rect.width * 0.6 + (rect.top / vh) * 400 + rect.height * 0.5;
        if (score > bestScore) { bestScore = score; best = node; }
      }
      if (best) return best;
    }
    return best || fallback;
  }

  function setComposerValue(text) {
    const node = findComposer();
    if (!node) {
      log('warn', 'لم أجد صندوق الكتابة');
      return false;
    }
    try {
      node.focus();
      if (node.tagName === 'TEXTAREA' || node.tagName === 'INPUT') {
        const proto = node.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(node, text);
        node.dispatchEvent(new Event('input', { bubbles: true }));
        node.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(node);
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('delete', false, null);
        document.execCommand('insertText', false, text);
        node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      }
      // مرّر إلى الصندوق ليراه المستخدم
      try { node.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* تجاهل */ }
      return true;
    } catch (e) {
      log('error', 'فشل الحقن: ' + e.message);
      return false;
    }
  }

  /* ------------------------------ الواجهة --------------------------------- */

  function switchView(view) {
    state.view = view;
    if (appEl) appEl.dataset.view = view;
    Array.from(shadow.querySelectorAll('.qpb-rail button')).forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-view') === view);
    });
    Array.from(shadow.querySelectorAll('[data-panel]')).forEach((p) => {
      p.classList.toggle('is-active', p.getAttribute('data-panel') === view);
    });
    if (view === 'explorer' || view === 'preview') {
      renderTabs();
      renderEditor();
      renderPreview();
    }
    if (view === 'vibe') renderVibeFiles();
    if (view === 'history') renderSnapshots();
    persist();
  }

  function renderAll() {
    renderTree();
    renderTabs();
    renderEditor();
    renderStatus();
    renderVibeFiles();
    renderSnapshots();
    renderPreview();
  }

  function openStudio() {
    if (!appEl) return;
    isOpen = true;
    appEl.classList.add('is-open');
    if (fabEl) fabEl.classList.remove('has-badge');
    switchView(state.view);
    if (state.files.length && !state.activePath) openFile(filePaths()[0], { silent: true });
    setTimeout(() => { if (el.vibeRequest && state.view === 'vibe') el.vibeRequest.focus(); }, 150);
  }

  function closeStudio() {
    isOpen = false;
    if (appEl) appEl.classList.remove('is-open');
  }

  function toggleStudio() {
    if (isOpen) closeStudio(); else openStudio();
  }

  /* ------------------------- الاستماع للطرفية ----------------------------- */

  window.addEventListener('message', (e) => {
    if (!el.iframe || e.source !== el.iframe.contentWindow) return;
    const data = e.data;
    if (!data) return;
    if (data.__qpbReady) {
      previewReady = true;
      clearTimeout(previewTimerGuard);
      showPreviewCspWarning(false);
      return;
    }
    if (!data.__qpbConsole) return;
    log(data.level || 'log', data.text || '');
  });

  /* ------------------- اكتشاف ردود Qwen الجديدة تلقائياً ------------------ */

  const detectNewReply = shared.debounce(() => {
    if (!state.settings.autoDetect) return;
    let root;
    try { root = parse.pickAssistantRoot(document); } catch (e) { return; }
    if (!root) return;
    const text = (root.innerText || '').slice(-120000);
    if (text.length < 40) return;
    const count = (text.match(/\[FILE:/gi) || []).length;
    const signature = text.length + ':' + count;
    if (signature === lastAssistantSignature) return;
    lastAssistantSignature = signature;
    if (count > 0) {
      state.detected = count;
      if (!isOpen && fabEl) {
        fabEl.classList.add('has-badge');
        fabEl.title = 'Qwen Vibe Studio — تم اكتشاف ' + count + ' ملف في الرد';
      }
      if (isOpen && state.view !== 'vibe') {
        toast('تم اكتشاف ' + count + ' ملف في رد Qwen — اضغط «استخراج»', 'ok');
      }
    }
  }, 1400);

  function observePage() {
    try {
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length) { detectNewReply(); return; }
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    } catch (e) { /* تجاهل */ }
  }

  /* --------------------- أوامر من النافذة/الاختصار ------------------------ */

  function bindLifecycle() {
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') saveNow();
    });
  }

  let studioReady = false;
  let pendingCommand = null;

  function runCommand(command) {
    if (!studioReady) { pendingCommand = command || 'open'; return; }
    switch (command) {
      case 'toggle': toggleStudio(); break;
      case 'extract': openStudio(); setTimeout(() => extractFromPage(false), 250); break;
      case 'zip': openStudio(); setTimeout(downloadZip, 250); break;
      default: openStudio();
    }
  }

  // نسجّل المستمع فوراً حتى تعمل أوامر النافذة/الاختصار أثناء التهيئة
  function bindRuntimeMessages() {
    try {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === 'qpb:command') runCommand(msg.command);
      });
    } catch (e) { /* تجاهل */ }
  }

  /* ------------------------------ البناء --------------------------------- */

  const TEMPLATE = `
  <div class="qpb-app" dir="rtl" data-view="explorer" data-accent="violet">
    <div class="qpb-backdrop" data-act="close"></div>

    <div class="qpb-window" role="dialog" aria-label="Qwen Vibe Studio">
      <header class="qpb-title">
        <div class="qpb-brand">
          <span class="qpb-logo">◆</span>
          <div class="qpb-brand-text">
            <strong>Qwen Vibe Studio</strong>
            <span>بيئة تطوير كاملة داخل Qwen</span>
          </div>
        </div>
        <input id="qpb-project" class="qpb-project-input" spellcheck="false" title="اسم المشروع" aria-label="اسم المشروع" />
        <div class="qpb-title-actions">
          <button class="qpb-btn qpb-ghost" data-act="extract" title="استخراج آخر رد من الصفحة (Alt+E)">⤓ استخراج</button>
          <button class="qpb-btn qpb-ghost" data-act="vibe" title="منطقة Vibe Coding">✨ Vibe</button>
          <button class="qpb-btn qpb-primary" data-act="zip" title="تحميل ZIP">⬇ ZIP</button>
          <button class="qpb-icon-btn" data-act="close" title="إغلاق (Esc)">✕</button>
        </div>
      </header>

      <div class="qpb-body">
        <nav class="qpb-rail" aria-label="التنقل">
          <button data-view="explorer" class="is-active" title="المستكشف">🗂️</button>
          <button data-view="vibe" title="Vibe Coding">✨</button>
          <button data-view="preview" title="معاينة مكبّرة">▶️</button>
          <button data-view="history" title="نقاط الحفظ">🕘</button>
          <button data-view="export" title="التصدير والإعدادات">⚙️</button>
        </nav>

        <aside class="qpb-side">
          <div class="qpb-side-head">
            <span>المستكشف</span>
            <div class="qpb-side-tools">
              <button data-act="new-file" title="ملف جديد">＋</button>
              <button data-act="new-folder" title="مجلد جديد">🗀</button>
              <button data-act="snapshot" title="نقطة حفظ">📸</button>
            </div>
          </div>
          <input id="qpb-filter" class="qpb-input qpb-filter" placeholder="ابحث في الملفات…" spellcheck="false" />
          <div id="qpb-tree" class="qpb-tree"></div>
          <div class="qpb-side-foot">
            <button class="qpb-btn qpb-ghost qpb-sm" data-act="paste">📋 لصق رد</button>
            <button class="qpb-btn qpb-danger qpb-sm" data-act="clear">🗑 مسح</button>
          </div>
        </aside>

        <main class="qpb-main">
          <div class="qpb-tabs" id="qpb-tabs"></div>

          <div class="qpb-stage">
            <div class="qpb-split" id="qpb-split">
              <section class="qpb-editor-pane" id="qpb-editor-pane">
                <div class="qpb-ed-toolbar" id="qpb-ed-toolbar">
                  <span class="qpb-ed-path" id="qpb-ed-path">—</span>
                  <div class="qpb-ed-tools">
                    <button data-act="copy-file" title="نسخ محتوى الملف">⧉</button>
                    <button data-act="download-file" title="تنزيل هذا الملف">⤓</button>
                    <button data-act="delete-file" title="حذف الملف">🗑</button>
                  </div>
                </div>
                <div class="qpb-editor-empty" id="qpb-editor-empty">
                  <div class="qpb-empty-card">
                    <span class="qpb-empty-logo">◆</span>
                    <h3>Qwen Vibe Studio</h3>
                    <p>استخرج مشروعاً من رد Qwen، أو ابدأ بمشروع ترحيبي جاهز.</p>
                    <div class="qpb-empty-actions">
                      <button class="qpb-btn qpb-primary" data-act="extract">⤓ استخراج من الصفحة</button>
                      <button class="qpb-btn qpb-ghost" data-act="vibe">✨ ابدأ بـ Vibe</button>
                    </div>
                  </div>
                </div>
                <div class="qpb-editor-host" id="qpb-editor-host"></div>
              </section>

              <div class="qpb-resizer" id="qpb-resizer" title="اسحب لتغيير الحجم"></div>

              <section class="qpb-preview-pane" id="qpb-preview-pane">
                <div class="qpb-preview-bar">
                  <span class="qpb-preview-title" id="qpb-preview-title">معاينة</span>
                  <div class="qpb-seg" id="qpb-devices">
                    <button data-device="full" class="is-active" title="سطح المكتب">🖥️</button>
                    <button data-device="tablet" title="تابلت">📋</button>
                    <button data-device="mobile" title="جوال">📱</button>
                  </div>
                  <button class="qpb-icon-btn" data-act="reload-preview" title="إعادة تشغيل">⟳</button>
                  <button class="qpb-icon-btn" data-act="preview-full" title="تكبير/تصغير المعاينة">⛶</button>
                </div>
                <div class="qpb-preview-frame" id="qpb-preview-frame" data-device="full">
                  <iframe id="qpb-iframe" sandbox="allow-scripts allow-forms allow-modals allow-popups" title="معاينة المشروع"></iframe>
                  <div class="qpb-preview-warn">
                    <span>قد يمنع موقع Qwen تشغيل المعاينة (سياسة CSP). صدّر المشروع كصفحة HTML واحدة وشغّله محلياً.</span>
                    <button class="qpb-btn qpb-ghost qpb-sm" data-act="export-html">⤓ تصدير HTML</button>
                  </div>
                </div>
              </section>
            </div>

            <section class="qpb-panel" data-panel="vibe">
              <div class="qpb-vibe">
                <div class="qpb-vibe-col">
                  <h3>✨ منطقة Vibe Coding</h3>
                  <p class="qpb-muted">اكتب ما تريده بلغتك، وسنبني برومبتاً كاملاً بسياق مشروعك، نحقنه في Qwen، ثم نطبّق الناتج على الملفات.</p>
                  <textarea id="qpb-vibe-request" class="qpb-textarea" placeholder="مثال: أضف صفحة تسجيل دخول داكنة مع تحقق من البريد، واجعلها متجاوبة بالعربية…"></textarea>
                  <div class="qpb-chips" id="qpb-vibe-chips">
                    <button class="qpb-chip is-active" data-mode="feature">ميزة جديدة</button>
                    <button class="qpb-chip" data-mode="redesign">إعادة تصميم</button>
                    <button class="qpb-chip" data-mode="fix">إصلاح خطأ</button>
                    <button class="qpb-chip" data-mode="refactor">إعادة هيكلة</button>
                    <button class="qpb-chip" data-mode="full">مشروع كامل</button>
                  </div>
                  <div class="qpb-chips" id="qpb-presets">
                    <button class="qpb-chip qpb-preset" data-preset="أضف وضعاً داكناً أنيقاً لكل الصفحات مع زر تبديل يحفظ الاختيار في localStorage">🌙 وضع داكن</button>
                    <button class="qpb-chip qpb-preset" data-preset="اجعل الواجهة متجاوبة بالكامل على الجوال والتابلت مع قائمة تنقّل منزلقة">📱 متجاوب</button>
                    <button class="qpb-chip qpb-preset" data-preset="أضف صفحة تسجيل دخول كاملة مع تحقق من صحة البريد وكلمة المرور وإظهار رسائل الخطأ">🔐 تسجيل دخول</button>
                    <button class="qpb-chip qpb-preset" data-preset="حسّن الأداء والوصولية: صور محسّنة، aria-labels، تباين ألوان مناسب، وتقليل إعادة الرسم">🚀 أداء ووصولية</button>
                  </div>
                  <div class="qpb-field">
                    <label>الملفات المرجعية (السياق المُرسل)</label>
                    <div class="qpb-pick" id="qpb-vibe-files"></div>
                    <div class="qpb-row">
                      <button class="qpb-btn qpb-ghost qpb-sm" data-act="vibe-all">تحديد الكل</button>
                      <button class="qpb-btn qpb-ghost qpb-sm" data-act="vibe-none">إلغاء التحديد</button>
                      <span class="qpb-muted" id="qpb-context-size"></span>
                    </div>
                  </div>
                  <div class="qpb-row">
                    <button class="qpb-btn qpb-primary" data-act="vibe-inject">✨ توليد وحقن في Qwen</button>
                    <button class="qpb-btn qpb-ghost" data-act="vibe-copy">📋 نسخ</button>
                  </div>
                </div>

                <div class="qpb-vibe-col">
                  <h3>تطبيق رد Qwen</h3>
                  <p class="qpb-muted">الصق رد Qwen هنا ثم طبّقه — أو استخرجه مباشرة من الصفحة.</p>
                  <textarea id="qpb-vibe-response" class="qpb-textarea qpb-mono" placeholder="[FILE: src/app.js]&#10;&#96;&#96;&#96;js&#10;…&#10;&#96;&#96;&#96;"></textarea>
                  <div class="qpb-row">
                    <select id="qpb-apply-mode" class="qpb-select">
                      <option value="merge">دمج (استبدال الملفات المتشابهة)</option>
                      <option value="only-new">إضافة الجديد فقط</option>
                      <option value="replace">استبدال المشروع بالكامل</option>
                    </select>
                    <button class="qpb-btn qpb-primary" data-act="vibe-apply">⇩ تطبيق</button>
                  </div>
                  <div class="qpb-row">
                    <button class="qpb-btn qpb-ghost" data-act="extract">⤓ استخراج من الصفحة</button>
                    <button class="qpb-btn qpb-ghost" data-act="vibe-preview">▶ معاينة</button>
                  </div>
                  <div id="qpb-apply-result" class="qpb-result"></div>
                </div>
              </div>
            </section>

            <section class="qpb-panel" data-panel="history">
              <div class="qpb-panel-inner">
                <h3>🕘 نقاط الحفظ</h3>
                <p class="qpb-muted">تُنشأ تلقائياً قبل كل تطبيق أو استخراج — يمكنك استعادة أي نقطة.</p>
                <div id="qpb-history" class="qpb-history"></div>
              </div>
            </section>

            <section class="qpb-panel" data-panel="export">
              <div class="qpb-panel-inner">
                <h3>⚙️ التصدير والإعدادات</h3>
                <div class="qpb-cards">
                  <div class="qpb-card">
                    <h4>📦 مشروع ZIP</h4>
                    <p class="qpb-muted">أرشيف صالح 100% مع سجلات مجلدات وأسماء منظّفة — يُفحص تلقائياً قبل التنزيل.</p>
                    <button class="qpb-btn qpb-primary" data-act="zip">تحميل ZIP</button>
                  </div>
                  <div class="qpb-card">
                    <h4>🌐 صفحة HTML واحدة</h4>
                    <p class="qpb-muted">كل الملفات مضمّنة داخل ملف واحد يعمل بالنقر المزدوج.</p>
                    <button class="qpb-btn qpb-ghost" data-act="export-html">تصدير HTML</button>
                  </div>
                  <div class="qpb-card">
                    <h4>🗄️ نسخة JSON</h4>
                    <p class="qpb-muted">احفظ المشروع أو انقله بين المتصفحات.</p>
                    <div class="qpb-row">
                      <button class="qpb-btn qpb-ghost qpb-sm" data-act="export-json">تصدير</button>
                      <button class="qpb-btn qpb-ghost qpb-sm" data-act="import-json">استيراد</button>
                    </div>
                  </div>
                </div>

                <h3 class="qpb-h3">الإعدادات</h3>
                <div class="qpb-settings">
                  <label class="qpb-setting">
                    <span>حجم الخط</span>
                    <input type="range" id="qpb-set-font" min="11" max="20" step="1" />
                    <b id="qpb-set-font-val"></b>
                  </label>
                  <label class="qpb-setting">
                    <span>المسافة البادئة</span>
                    <input type="range" id="qpb-set-tab" min="2" max="8" step="2" />
                    <b id="qpb-set-tab-val"></b>
                  </label>
                  <label class="qpb-setting qpb-setting-row">
                    <span>التفاف الأسطر</span>
                    <input type="checkbox" id="qpb-set-wrap" />
                  </label>
                  <label class="qpb-setting qpb-setting-row">
                    <span>معاينة تلقائية</span>
                    <input type="checkbox" id="qpb-set-preview" />
                  </label>
                  <label class="qpb-setting qpb-setting-row">
                    <span>اكتشاف ردود Qwen</span>
                    <input type="checkbox" id="qpb-set-detect" />
                  </label>
                  <div class="qpb-setting qpb-setting-row">
                    <span>لون التمييز</span>
                    <div class="qpb-accents" id="qpb-accents"></div>
                  </div>
                </div>
                <div class="qpb-row qpb-danger-row">
                  <button class="qpb-btn qpb-danger" data-act="clear">مسح المشروع بالكامل</button>
                </div>
              </div>
            </section>
          </div>

          <div class="qpb-console" id="qpb-console">
            <div class="qpb-console-head">
              <span>▣ الطرفية</span>
              <div class="qpb-console-actions">
                <button data-act="clear-console" title="مسح">مسح</button>
                <button data-act="toggle-console" title="طي">▾</button>
              </div>
            </div>
            <div class="qpb-console-body" id="qpb-console-body"></div>
          </div>
        </main>
      </div>

      <footer class="qpb-status">
        <span class="qpb-status-item"><b class="qpb-branch">◆ main</b></span>
        <span class="qpb-status-item" id="st-files">0 ملف</span>
        <span class="qpb-status-item" id="st-size">0 B</span>
        <span class="qpb-status-spacer"></span>
        <span class="qpb-status-item" id="st-lang">—</span>
        <span class="qpb-status-item" id="st-cursor">Ln 1, Col 1</span>
        <button class="qpb-status-item qpb-status-btn" data-act="toggle-console">الطرفية</button>
      </footer>
    </div>

    <div class="qpb-toast"></div>
  </div>
  <button class="qpb-fab" id="qpb-fab" title="Qwen Vibe Studio (Alt+Q)">
    <span class="qpb-fab-logo">◆</span>
    <span class="qpb-fab-badge"></span>
  </button>`;

  function cacheElements() {
    el.tree = $('qpb-tree');
    el.tabs = $('qpb-tabs');
    el.filter = $('qpb-filter');
    el.editorHost = $('qpb-editor-host');
    el.editorEmpty = $('qpb-editor-empty');
    el.edPath = $('qpb-ed-path');
    el.previewFrame = $('qpb-preview-frame');
    el.previewTitle = $('qpb-preview-title');
    el.iframe = $('qpb-iframe');
    el.consoleBody = $('qpb-console-body');
    el.history = $('qpb-history');
    el.vibeRequest = $('qpb-vibe-request');
    el.vibeResponse = $('qpb-vibe-response');
    el.vibeFiles = $('qpb-vibe-files');
    el.contextSize = $('qpb-context-size');
    el.applyMode = $('qpb-apply-mode');
    el.applyResult = $('qpb-apply-result');
    el.projectInput = $('qpb-project');
    el.stFiles = $('st-files');
    el.stSize = $('st-size');
    el.stLang = $('st-lang');
    el.stCursor = $('st-cursor');
    el.setFont = $('qpb-set-font');
    el.setFontVal = $('qpb-set-font-val');
    el.setTab = $('qpb-set-tab');
    el.setTabVal = $('qpb-set-tab-val');
    el.setWrap = $('qpb-set-wrap');
    el.setPreview = $('qpb-set-preview');
    el.setDetect = $('qpb-set-detect');
    el.accents = $('qpb-accents');
  }

  function applySettingsToUi() {
    if (!appEl) return;
    appEl.dataset.accent = state.settings.accent;
    if (el.setFont) { el.setFont.value = state.settings.fontSize; el.setFontVal.textContent = state.settings.fontSize + 'px'; }
    if (el.setTab) { el.setTab.value = state.settings.tabSize; el.setTabVal.textContent = state.settings.tabSize; }
    if (el.setWrap) el.setWrap.checked = !!state.settings.wordWrap;
    if (el.setPreview) el.setPreview.checked = !!state.settings.autoPreview;
    if (el.setDetect) el.setDetect.checked = !!state.settings.autoDetect;
    if (el.accents) {
      el.accents.innerHTML = shared.ACCENTS.map((a) =>
        '<button class="qpb-accent' + (a.id === state.settings.accent ? ' is-active' : '') + '" data-accent-pick="' + a.id + '" title="' + a.label + '" style="--a:' + a.a + ';--b:' + a.b + '"></button>'
      ).join('');
    }
  }

  function activeFile() { return fileByPath(state.activePath); }

  function copyActiveFile() {
    const file = activeFile();
    if (!file) return;
    try {
      navigator.clipboard.writeText(file.content || '');
      toast('تم نسخ محتوى ' + file.path, 'ok');
    } catch (e) {
      toast('تعذّر النسخ', 'error');
    }
  }

  function downloadActiveFile() {
    const file = activeFile();
    if (!file) return;
    const bytes = new TextEncoder().encode(file.content || '');
    saveBytes(bytes, file.path.split('/').pop(), 'text/plain');
  }

  const ACTIONS = {
    close: closeStudio,
    'copy-file': copyActiveFile,
    'download-file': downloadActiveFile,
    'delete-file': () => { if (state.activePath) deleteFile(state.activePath); },
    zip: downloadZip,
    extract: () => extractFromPage(false),
    paste: () => { switchView('vibe'); if (el.vibeResponse) el.vibeResponse.focus(); },
    vibe: () => switchView('vibe'),
    'new-file': createFile,
    'new-folder': createFolder,
    snapshot: () => { snapshot('نقطة حفظ يدوية'); toast('تم إنشاء نقطة حفظ', 'ok'); },
    clear: clearProject,
    'reload-preview': () => { renderPreview(); log('log', 'تم تحديث المعاينة'); },
    'preview-full': () => { switchView(state.view === 'preview' ? 'explorer' : 'preview'); },
    'clear-console': () => { if (el.consoleBody) el.consoleBody.innerHTML = ''; },
    'toggle-console': () => {
      const con = $('qpb-console');
      if (con) { con.classList.toggle('is-collapsed'); }
    },
    'vibe-inject': vibeInject,
    'vibe-copy': vibeCopy,
    'vibe-apply': vibeApply,
    'vibe-preview': () => { switchView('preview'); renderPreview(); },
    'vibe-all': () => { shadow.querySelectorAll('#qpb-vibe-files input[data-pick]').forEach((b) => { b.checked = true; }); updateContextSize(); },
    'vibe-none': () => { shadow.querySelectorAll('#qpb-vibe-files input[data-pick]').forEach((b) => { b.checked = false; }); updateContextSize(); },
    'export-html': downloadSingleHtml,
    'export-json': exportJson,
    'import-json': importJson
  };

  function bindEvents() {
    shadow.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target.closest('[data-act], [data-view], [data-file], [data-dir], [data-tab], [data-close-tab], [data-rename], [data-del], [data-restore], [data-drop-snap], [data-device], [data-mode], [data-accent-pick], [data-preset]') : null;
      if (!target) return;

      const act = target.getAttribute('data-act');
      if (act && ACTIONS[act]) { ACTIONS[act](); return; }

      const view = target.getAttribute('data-view');
      if (view) { switchView(view); return; }

      const device = target.getAttribute('data-device');
      if (device) { setDevice(device); return; }

      const mode = target.getAttribute('data-mode');
      if (mode) {
        vibeMode = mode;
        shadow.querySelectorAll('#qpb-vibe-chips .qpb-chip').forEach((c) => c.classList.toggle('is-active', c.getAttribute('data-mode') === mode));
        return;
      }

      const preset = target.getAttribute('data-preset');
      if (preset) {
        if (el.vibeRequest) {
          el.vibeRequest.value = preset;
          el.vibeRequest.focus();
        }
        return;
      }

      const accent = target.getAttribute('data-accent-pick');
      if (accent) {
        state.settings.accent = accent;
        applySettingsToUi();
        persist();
        return;
      }

      const del = target.getAttribute('data-del');
      if (del) { deleteFile(del); return; }

      const rename = target.getAttribute('data-rename');
      if (rename) { renameFile(rename); return; }

      const dir = target.getAttribute('data-dir');
      if (dir) {
        state.expanded[dir] = state.expanded[dir] === false;
        renderTree();
        persist();
        return;
      }

      const file = target.getAttribute('data-file');
      if (file) { openFile(file); return; }

      const tab = target.getAttribute('data-tab');
      if (tab) { openFile(tab); return; }

      const closeTabPath = target.getAttribute('data-close-tab');
      if (closeTabPath) { e.stopPropagation(); closeTab(closeTabPath); return; }

      const restoreId = target.getAttribute('data-restore');
      if (restoreId) { restoreSnapshot(restoreId); return; }

      const dropSnap = target.getAttribute('data-drop-snap');
      if (dropSnap) {
        state.snapshots = state.snapshots.filter((s) => s.id !== dropSnap);
        renderSnapshots();
        persist();
      }
    });

    if (el.filter) {
      el.filter.addEventListener('input', shared.debounce(renderTree, 120));
    }

    if (el.projectInput) {
      el.projectInput.addEventListener('input', () => {
        state.projectName = el.projectInput.value.trim() || 'qwen-project';
        persist();
      });
      el.projectInput.addEventListener('blur', () => { el.projectInput.value = state.projectName; });
    }

    if (el.setFont) el.setFont.addEventListener('input', () => {
      state.settings.fontSize = Number(el.setFont.value);
      el.setFontVal.textContent = state.settings.fontSize + 'px';
      if (editor) editor.setFontSize(state.settings.fontSize);
      persist();
    });
    if (el.setTab) el.setTab.addEventListener('input', () => {
      state.settings.tabSize = Number(el.setTab.value);
      el.setTabVal.textContent = state.settings.tabSize;
      if (editor) editor.setTabSize(state.settings.tabSize);
      persist();
    });
    if (el.setWrap) el.setWrap.addEventListener('change', () => {
      state.settings.wordWrap = el.setWrap.checked;
      if (editor) editor.setWordWrap(state.settings.wordWrap);
      persist();
    });
    if (el.setPreview) el.setPreview.addEventListener('change', () => {
      state.settings.autoPreview = el.setPreview.checked;
      persist();
      if (state.settings.autoPreview) renderPreview();
    });
    if (el.setDetect) el.setDetect.addEventListener('change', () => {
      state.settings.autoDetect = el.setDetect.checked;
      persist();
    });

    if (el.vibeFiles) el.vibeFiles.addEventListener('change', updateContextSize);

    const resizer = $('qpb-resizer');
    if (resizer) {
      let dragging = false;
      const split = $('qpb-split');
      resizer.addEventListener('pointerdown', (e) => {
        dragging = true;
        resizer.setPointerCapture(e.pointerId);
        resizer.classList.add('is-dragging');
      });
      resizer.addEventListener('pointermove', (e) => {
        if (!dragging || !split) return;
        const rect = split.getBoundingClientRect();
        // RTL: المحرر على اليمين
        const width = Math.max(240, Math.min(rect.width - 260, rect.right - e.clientX));
        split.style.setProperty('--editor-width', width + 'px');
      });
      const stop = () => { dragging = false; resizer.classList.remove('is-dragging'); };
      resizer.addEventListener('pointerup', stop);
      resizer.addEventListener('pointercancel', stop);
    }

    if (fabEl) fabEl.addEventListener('click', toggleStudio);

    document.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'q' || e.key === 'Q' || e.code === 'KeyQ')) {
        e.preventDefault();
        toggleStudio();
      }
      if (!isOpen) return;
      if (e.key === 'Escape') {
        const modal = shadow.querySelector('.qpb-modal');
        if (!modal) closeStudio();
      }
      if (e.altKey && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        extractFromPage(false);
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        persist();
        toast('تم الحفظ تلقائياً في المتصفح ✅', 'ok');
      }
    });
  }

  /* ------------------------------ التشغيل --------------------------------- */

  async function init() {
    if (document.getElementById(HOST_ID)) return;

    const host = document.createElement('div');
    host.id = HOST_ID;
    document.documentElement.appendChild(host);
    shadow = host.attachShadow({ mode: 'open' });

    // ملف الأنماط من داخل الإضافة (معزول تماماً عن أنماط Qwen)
    try {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL('css/content.css');
      // لو حجب الموقع تحميل المورد لأي سبب: نقرأ الملف ونحقنه كـ <style>
      link.onerror = () => {
        fetch(chrome.runtime.getURL('css/content.css'))
          .then((r) => r.text())
          .then((css) => {
            const style = document.createElement('style');
            style.textContent = css;
            shadow.appendChild(style);
          })
          .catch(() => {});
      };
      shadow.appendChild(link);
    } catch (e) { /* تجاهل */ }

    const wrap = document.createElement('div');
    wrap.innerHTML = TEMPLATE;
    while (wrap.firstChild) shadow.appendChild(wrap.firstChild);

    appEl = shadow.querySelector('.qpb-app');
    fabEl = shadow.getElementById('qpb-fab');
    toastEl = shadow.querySelector('.qpb-toast');

    cacheElements();
    applySettingsToUi();

    const hadState = await restore();
    applySettingsToUi();
    if (!hadState) {
      state.files = STARTER.map((f) => ({ path: f.path, content: f.content }));
      state.openTabs = ['index.html'];
      state.activePath = 'index.html';
      state.entry = 'index.html';
      snapshot('مشروع ترحيبي');
    }

    bindEvents();
    bindLifecycle();
    if (!editor && state.activePath) ensureEditor();

    renderAll();
    switchView(state.view || 'explorer');
    setDevice(state.device || 'full');
    observePage();

    log('ok', 'Qwen Vibe Studio جاهز — Alt+Q لفتح اللوحة');
    if (state.files.length) log('log', state.files.length + ' ملف في المشروع');

    studioReady = true;
    if (pendingCommand) {
      const cmd = pendingCommand;
      pendingCommand = null;
      setTimeout(() => runCommand(cmd), 80);
    }

    // فتح تلقائي أول مرة لتظهر الإضافة للمستخدم
    if (!hadState) setTimeout(() => { if (!isOpen) openStudio(); }, 1200);
  }

  bindRuntimeMessages();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
