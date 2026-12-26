/* content.js — يُحقن داخل صفحة Qwen ويضيف اللوحة العائمة وميزات الاستخراج. */
(function () {
  'use strict';

  const BLUEPRINT = (typeof QPB_BLUEPRINT !== 'undefined')
    ? QPB_BLUEPRINT
    : 'أنشئ مشروعاً كاملاً مع وسوم [FILE: path] وكتل كود.';

  // الملفات المستخرجة حالياً
  let currentFiles = [];
  let panelInjected = false;

  /* ===================== أدوات مساعدة ===================== */

  function normalizeName(name) {
    name = (name || '').trim().replace(/\\/g, '/');
    name = name.replace(/^(\.\/|\/)+/, '');
    if (!name) name = 'file.txt';
    return name;
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  /* ===================== إيجاد صندوق الكتابة وحقن النص ===================== */

  function findComposer() {
    const candidates = [
      'textarea',
      '[contenteditable="true"]',
      '[contenteditable=""]',
      'div[role="textbox"]',
      'div.ql-editor',
      'textarea[placeholder]',
      'input[type="text"]'
    ];
    for (const sel of candidates) {
      const list = document.querySelectorAll(sel);
      for (const el of list) {
        if (el.offsetParent !== null && el.clientHeight > 0) {
          const rect = el.getBoundingClientRect();
          // صندوق الكتابة عادة في أسفل الصفحة وعريض
          if (rect.width > 150 && rect.height > 20) return el;
        }
      }
    }
    return null;
  }

  function setComposerValue(text) {
    const el = findComposer();
    if (!el) {
      toast('لم أتمكن من إيجاد صندوق الكتابة. الصق يدوياً.', true);
      return false;
    }
    try {
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        const proto = el.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.focus();
        // امسح المحتوى القديم إن وُجد
        el.innerHTML = '';
        document.execCommand('insertText', false, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      toast('تم حقن المخطط في صندوق الكتابة. اضغط إرسال.');
      return true;
    } catch (e) {
      toast('تعذّر الحقن التلقائي، الصق يدوياً.', true);
      return false;
    }
  }

  /* ===================== تحليل النص (الصق والاستخراج) ===================== */

  // يوزّع نص الرد إلى ملفات: يدعم [FILE: path] + كتلة كود، ويقع على الكتل العادية.
  function parseText(text) {
    const files = new Map();
    // النمط 1: [FILE: path] متبوعاً بكتلة ```...```
    const reFile = /\[FILE:\s*([^\]\n]+)\][\s\S]*?```(?:[^\n]*)?\n([\s\S]*?)```/gi;
    let m;
    while ((m = reFile.exec(text))) {
      const name = normalizeName(m[1]);
      const content = (m[2] || '').replace(/\s+$/, '');
      files.set(name, content);
    }
    if (files.size === 0) {
      // النمط 2: كتل ``` عادية، الاسم من لغة الكتلة أو ترقيم تلقائي
      const reFence = /```([^\n]*)\n([\s\S]*?)```/g;
      let i = 0;
      while ((m = reFence.exec(text))) {
        const lang = (m[1] || '').trim();
        const content = (m[2] || '').replace(/\s+$/, '');
        let name;
        if (/^[\w./\\-]+\.\w{1,12}$/.test(lang)) name = normalizeName(lang);
        else name = 'file_' + (++i) + '.' + (lang || 'txt');
        if (!files.has(name)) files.set(name, content);
      }
    }
    return Array.from(files, ([name, content]) => ({ name, content }));
  }

  // يلتقط البلوكات البرمجية من DOM مباشرة (استخراج تلقائي من الصفحة).
  function scrapePage() {
    const files = new Map();
    let autoIdx = 0;
    const pres = Array.from(document.querySelectorAll('pre'));
    for (const pre of pres) {
      const code = (pre.innerText || '').replace(/\s+$/, '');
      if (!code.trim()) continue;
      let name = null;
      // ابحث عن [FILE: ...] في الأخ المتقدم أو حاوية الرسالة
      let sib = pre.previousElementSibling;
      let guard = 0;
      while (sib && guard < 6) {
        const mm = (sib.innerText || '').match(/\[FILE:\s*([^\]\n]+)\]/i);
        if (mm) { name = normalizeName(mm[1]); break; }
        sib = sib.previousElementSibling; guard++;
      }
      if (!name) {
        const container = pre.closest('[class*="message"],[class*="bubble"],[class*="response"],main,article,section')
          || pre.parentElement;
        if (container) {
          const mm = (container.innerText || '').match(/\[FILE:\s*([^\]\n]+)\]/i);
          if (mm) name = normalizeName(mm[1]);
        }
      }
      if (!name) name = 'file_' + (++autoIdx) + '.txt';
      files.set(name, code);
    }
    return Array.from(files, ([name, content]) => ({ name, content }));
  }

  /* ===================== بناء ZIP وتحميله ===================== */

  function buildAndDownload() {
    if (!currentFiles.length) {
      toast('لا توجد ملفات للتحميل. استخرج أولاً.', true);
      return;
    }
    const encoder = new TextEncoder();
    const zipFiles = currentFiles.map((f) => ({
      name: f.name,
      data: encoder.encode(f.content)
    }));
    let zip;
    try {
      zip = buildZipFile(zipFiles);
    } catch (e) {
      toast('تعذّر إنشاء الملف المضغوط.', true);
      return;
    }
    const projectName = (currentFiles.find(f => /readme/i.test(f.name))?.name
      || 'qwen-project').replace(/\/.*$/, '') || 'qwen-project';
    const filename = 'qwen-project-' + Date.now() + '.zip';
    chrome.runtime.sendMessage(
      { type: 'download', data: zip, filename: filename },
      (resp) => {
        if (chrome.runtime.lastError) {
          // بديل: تنزيل عبر رابط blob داخل الصفحة
          fallbackDownload(zip, filename);
        } else {
          toast('تم إرسال المشروع للتحميل (' + currentFiles.length + ' ملف).');
        }
      }
    );
  }

  function fallbackDownload(bytes, filename) {
    try {
      const blob = new Blob([bytes], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
    } catch (e) {
      toast('فشل التحميل.', true);
    }
  }

  /* ===================== واجهة اللوحة ===================== */

  function renderFileList() {
    const box = document.getElementById('qpb-files');
    const dl = document.getElementById('qpb-download');
    if (!box) return;
    if (!currentFiles.length) {
      box.innerHTML = '<div class="qpb-empty">لا توجد ملفات مستخرجة بعد.</div>';
      dl.disabled = true;
      return;
    }
    box.innerHTML = currentFiles.map((f, i) =>
      '<div class="qpb-file" data-i="' + i + '">' +
        '<span class="qpb-ico">📄</span>' +
        '<span class="qpb-name" title="' + escapeHtml(f.name) + '">' + escapeHtml(f.name) + '</span>' +
        '<span class="qpb-del" data-del="' + i + '">✕</span>' +
      '</div>'
    ).join('');
    dl.disabled = false;
    dl.textContent = '📦 تحميل ZIP (' + currentFiles.length + ')';
  }

  function setFiles(files) {
    if (!files || !files.length) {
      toast('لم أجد ملفات في هذا النص/الصفحة.', true);
      return;
    }
    currentFiles = files;
    renderFileList();
    toast('تم استخراج ' + files.length + ' ملف.');
  }

  let toastTimer = null;
  function toast(msg, isError) {
    let t = document.getElementById('qpb-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'qpb-toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'show' + (isError ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = ''; }, 3200);
  }

  function injectPanel() {
    if (document.getElementById('qwen-pb-toggle')) return;

    // الزر العائم
    const toggle = document.createElement('button');
    toggle.id = 'qwen-pb-toggle';
    toggle.title = 'منشئ مشاريع Qwen';
    toggle.textContent = '🛠️';
    document.body.appendChild(toggle);

    // اللوحة
    const panel = document.createElement('div');
    panel.id = 'qwen-pb-panel';
    panel.dir = 'rtl';
    panel.innerHTML = `
      <div class="qpb-header">
        <span>🛠️ منشئ مشاريع Qwen</span>
        <button id="qpb-close" title="إغلاق">✕</button>
      </div>
      <div class="qpb-body">
        <button id="qpb-blueprint">📐 حقن المخطط (Blueprint)</button>
        <button id="qpb-extract">🔍 استخراج تلقائي من الصفحة</button>
        <button id="qpb-paste">📋 لصق رد Qwen واستخراج</button>
        <button id="qpb-download" disabled>📦 تحميل ZIP</button>
        <textarea id="qpb-paste-area" placeholder="الصق هنا رد Qwen كاملاً (يُفضّل مع وسوم [FILE: path])..."></textarea>
        <div id="qpb-files"><div class="qpb-empty">لا توجد ملفات مستخرجة بعد.</div></div>
        <div class="qpb-hint">استخدم «حقن المخطط» لطلب مشروع كامل، ثم «استخراج» أو «لصق» لتحويله لـ ZIP.</div>
      </div>`;
    document.body.appendChild(panel);

    toggle.addEventListener('click', () => {
      panel.classList.toggle('open');
      toggle.classList.toggle('active');
    });
    document.getElementById('qpb-close').addEventListener('click', () => {
      panel.classList.remove('open');
      toggle.classList.remove('active');
    });
    document.getElementById('qpb-blueprint').addEventListener('click', () => {
      setComposerValue(BLUEPRINT);
    });
    document.getElementById('qpb-extract').addEventListener('click', () => {
      setFiles(scrapePage());
    });
    document.getElementById('qpb-paste').addEventListener('click', () => {
      const ta = document.getElementById('qpb-paste-area');
      const text = ta.value;
      if (!text.trim()) { toast('الصق رد Qwen أولاً.', true); return; }
      setFiles(parseText(text));
    });
    document.getElementById('qpb-download').addEventListener('click', buildAndDownload);

    // حذف ملف من القائمة
    document.getElementById('qpb-files').addEventListener('click', (e) => {
      const del = e.target.getAttribute('data-del');
      if (del !== null) {
        currentFiles.splice(Number(del), 1);
        renderFileList();
      }
    });

    renderFileList();
  }

  // إعادة حقن اللوحة عند تغيّر الصفحة (تطبيق صفحة واحدة)
  function ensurePanel() {
    if (!document.getElementById('qwen-pb-toggle')) injectPanel();
  }

  function init() {
    injectPanel();
    // مراقبة التغيّرات لإعادة الحقن عند الحاجة
    setInterval(ensurePanel, 1500);
    const obs = new MutationObserver(ensurePanel);
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
