/* =============================================================================
 * editor.js — محرّر أكواد خفيف بلا اعتماديات: أرقام أسطر + تلوين + إزاحة ذكية
 * -----------------------------------------------------------------------------
 * لماذا محرّر مخصص؟ لأن سكربتات المحتوى لا تستطيع تحميل Monaco/CodeMirror من
 * CDN (سياسة CSP للموقع قد تحجبها، ولن تعمل بلا إنترنت). هذا المحرّر:
 *   - textarea شفافة فوق طبقة تلوين (pre) — نفس المقاسات تماماً.
 *   - أرقام أسطر تتزامن مع التمرير (وتدعم الالتفاف عند تفعيله).
 *   - Tab / Shift+Tab، إزاحة تلقائية عند Enter، إغلاق أقواس، Ctrl+/ تعليق.
 *   - تقرير موضع المؤشر (سطر/عمود) للمحرّر.
 * ========================================================================== */
(function (global) {
  'use strict';

  const KEYWORDS_JS = 'const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|this|typeof|instanceof|in|of|try|catch|finally|throw|async|await|yield|import|export|from|default|delete|void|static|get|set|as|interface|type|enum|implements|public|private|protected|readonly|namespace|declare|satisfies';

  function esc(s) {
    return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  }

  const RULES = {
    javascript: [
      ['comment', '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'],
      ['string', '"(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\'|`(?:[^`\\\\]|\\\\.)*`'],
      ['number', '\\b(?:0[xX][0-9a-fA-F]+|0[bB][01]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b'],
      ['keyword', '\\b(?:' + KEYWORDS_JS + ')\\b'],
      ['literal', '\\b(?:true|false|null|undefined|NaN|Infinity)\\b'],
      ['fn', '\\b[A-Za-z_$][\\w$]*(?=\\s*\\()']
    ],
    json: [
      ['key', '"(?:[^"\\\\]|\\\\.)*"(?=\\s*:)'],
      ['string', '"(?:[^"\\\\]|\\\\.)*"'],
      ['number', '-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b'],
      ['literal', '\\b(?:true|false|null)\\b']
    ],
    html: [
      ['comment', '<!--[\\s\\S]*?-->'],
      ['doctype', '<!DOCTYPE[^>]*>'],
      ['string', '"[^"]*"|\'[^\']*\''],
      ['tag', '<\\/?[A-Za-z][\\w:.-]*|\\/?>'],
      ['attr', '\\b[\\w:.-]+(?=\\s*=)'],
      ['entity', '&[a-zA-Z#0-9]+;']
    ],
    css: [
      ['comment', '\\/\\*[\\s\\S]*?\\*\\/'],
      ['string', '"[^"]*"|\'[^\']*\''],
      ['atrule', '@[\\w-]+'],
      ['color', '#[0-9a-fA-F]{3,8}\\b'],
      ['property', '\\b[a-zA-Z-]+(?=\\s*:)'],
      ['number', '\\b\\d+(?:\\.\\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr|pt|ch)?\\b'],
      ['important', '!important']
    ],
    markdown: [
      ['heading', '^#{1,6}[^\\n]*'],
      ['comment', '^>[^\\n]*'],
      ['string', '`[^`\\n]+`'],
      ['keyword', '\\*\\*[^*\\n]+\\*\\*|\\[[^\\]]+\\]\\([^)]+\\)'],
      ['fence', '^```[^\\n]*']
    ],
    python: [
      ['comment', '#[^\\n]*'],
      ['string', '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|"(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\''],
      ['number', '\\b\\d+(?:\\.\\d+)?\\b'],
      ['keyword', '\\b(?:def|class|import|from|return|if|elif|else|for|while|try|except|finally|with|as|lambda|and|or|not|is|in|pass|raise|yield|global|nonlocal|assert|del|async|await)\\b'],
      ['literal', '\\b(?:True|False|None|self)\\b'],
      ['fn', '\\b[A-Za-z_]\\w*(?=\\s*\\()']
    ],
    shell: [
      ['comment', '#[^\\n]*'],
      ['string', '"(?:[^"\\\\]|\\\\.)*"|\'[^\']*\''],
      ['keyword', '\\b(?:if|then|else|fi|for|in|do|done|while|case|esac|function|export|local|return|echo|cd|source|sudo|npm|npx|node|python3?|git|docker|curl|chmod|mkdir|rm|cp|mv)\\b'],
      ['number', '\\b\\d+\\b'],
      ['fn', '\\$\\{?\\w+\\}?']
    ],
    sql: [
      ['comment', '--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'],
      ['string', '\'(?:[^\']|\'\')*\''],
      ['keyword', '\\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|AS|AND|OR|NOT|NULL|PRIMARY|KEY|FOREIGN|REFERENCES|INDEX|DISTINCT|COUNT|SUM|AVG|MIN|MAX|UNION|ALL|CASE|WHEN|THEN|ELSE|END)\\b'],
      ['number', '\\b\\d+(?:\\.\\d+)?\\b']
    ],
    yaml: [
      ['comment', '#[^\\n]*'],
      ['key', '^[ \\t-]*[\\w.-]+(?=\\s*:)'],
      ['string', '"[^"\\n]*"|\'[^\'\\n]*\''],
      ['number', '\\b\\d+(?:\\.\\d+)?\\b'],
      ['literal', '\\b(?:true|false|null|yes|no|on|off)\\b']
    ]
  };
  RULES.js = RULES.javascript;
  RULES.ts = RULES.javascript;
  RULES.jsx = RULES.javascript;
  RULES.tsx = RULES.javascript;
  RULES.typescript = RULES.javascript;
  RULES.xml = RULES.html;
  RULES.vue = RULES.html;
  RULES.svelte = RULES.html;
  RULES.scss = RULES.css;
  RULES.less = RULES.css;

  const COMPILED = {};
  function getRule(lang) {
    const rules = RULES[lang];
    if (!rules) return null;
    if (COMPILED[lang]) return COMPILED[lang];
    const names = rules.map((r) => r[0]);
    const source = rules.map((r) => '(?<' + r[0] + '>' + r[1] + ')').join('|');
    COMPILED[lang] = { re: new RegExp(source, 'gm'), names };
    return COMPILED[lang];
  }

  const MAX_HIGHLIGHT = 220000;

  function highlight(code, lang) {
    const rule = getRule(lang);
    if (!rule || code.length > MAX_HIGHLIGHT) return esc(code);
    const re = rule.re;
    re.lastIndex = 0;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(code)) !== null) {
      if (m[0] === '') { re.lastIndex++; continue; }
      if (m.index > last) out += esc(code.slice(last, m.index));
      let cls = '';
      const groups = m.groups || {};
      for (const n of rule.names) { if (groups[n] !== undefined) { cls = n; break; } }
      out += '<span class="qpb-tk-' + (cls || 'x') + '">' + esc(m[0]) + '</span>';
      last = m.index + m[0].length;
    }
    out += esc(code.slice(last));
    return out;
  }

  const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
  const COMMENT_TOKENS = {
    javascript: '//', typescript: '//', js: '//', ts: '//', jsx: '//', tsx: '//',
    css: '/*', scss: '/*', less: '/*', python: '#', yaml: '#', shell: '#', toml: '#',
    sql: '--', json: null, html: null, markdown: null, text: null
  };

  class CodeEditor {
    constructor(mount) {
      this.mount = mount;
      this.lang = 'javascript';
      this.tabSize = 2;
      this.wordWrap = false;
      this._onChange = null;
      this._onCursor = null;
      this._silent = false;
      this._renderQueued = false;

      mount.innerHTML =
        '<div class="qpb-ed">' +
          '<div class="qpb-ed-gutter" aria-hidden="true"><div class="qpb-ed-gutter-inner"></div></div>' +
          '<div class="qpb-ed-scroll">' +
            '<pre class="qpb-ed-hl" aria-hidden="true"><code></code></pre>' +
            '<textarea class="qpb-ed-ta" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" wrap="off" aria-label="محرر الكود"></textarea>' +
          '</div>' +
        '</div>';

      this.el = mount.querySelector('.qpb-ed');
      this.scroll = mount.querySelector('.qpb-ed-scroll');
      this.hl = mount.querySelector('.qpb-ed-hl');
      this.hlCode = this.hl.querySelector('code');
      this.gutter = mount.querySelector('.qpb-ed-gutter-inner');
      this.ta = mount.querySelector('.qpb-ed-ta');
      this._measureCanvas = null;

      this.ta.addEventListener('input', () => {
        this.renderHighlight();
        this.renderGutter();
        this.reportCursor();
        if (!this._silent && this._onChange) this._onChange(this.ta.value);
      });
      this.ta.addEventListener('scroll', () => this.syncScroll());
      this.ta.addEventListener('keydown', (e) => this.onKeyDown(e));
      this.ta.addEventListener('keyup', () => this.reportCursor());
      this.ta.addEventListener('click', () => this.reportCursor());
      this.ta.addEventListener('focus', () => this.reportCursor());
      window.addEventListener('resize', () => { this.renderGutter(); this.syncScroll(); });
    }

    get value() { return this.ta.value; }

    setValue(text, opts) {
      const o = opts || {};
      this._silent = true;
      this.ta.value = text == null ? '' : String(text);
      this.ta.scrollTop = 0;
      this.ta.scrollLeft = 0;
      this.renderAll();
      this._silent = false;
      if (o.keepCursor === false) this.ta.setSelectionRange(0, 0);
    }

    setLanguage(lang) {
      this.lang = lang || 'text';
      this.renderHighlight();
    }

    setFontSize(px) {
      this._charWidth = null;
      this.el.style.setProperty('--qpb-ed-font', (px || 13) + 'px');
      this.renderGutter();
      this.syncScroll();
    }

    setTabSize(n) { this.tabSize = n || 2; }

    setWordWrap(on) {
      this.wordWrap = !!on;
      this.ta.setAttribute('wrap', this.wordWrap ? 'soft' : 'off');
      this.el.classList.toggle('qpb-ed-wrap', this.wordWrap);
      this.renderAll();
    }

    onChange(fn) { this._onChange = fn; }
    onCursor(fn) { this._onCursor = fn; }
    focus() { this.ta.focus(); }

    destroy() {
      if (this.mount) this.mount.innerHTML = '';
    }

    /* ----------------------------- العرض -------------------------------- */

    renderAll() { this.renderHighlight(); this.renderGutter(); this.reportCursor(); }

    renderHighlight() {
      if (this._renderQueued) return;
      this._renderQueued = true;
      requestAnimationFrame(() => {
        this._renderQueued = false;
        const value = this.ta.value;
        this.hlCode.innerHTML = highlight(value, this.lang) + '\n';
        this.syncScroll();
      });
    }

    charWidth() {
      if (this._charWidth) return this._charWidth;
      const ta = this.ta;
      const probe = document.createElement('span');
      probe.textContent = '0000000000';
      const cs = getComputedStyle(ta);
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:' + cs.font;
      this.scroll.appendChild(probe);
      this._charWidth = probe.getBoundingClientRect().width / 10 || 7.5;
      probe.remove();
      return this._charWidth;
    }

    renderGutter() {
      const allLines = this.ta.value.split('\n');
      const parts = [];
      if (!this.wordWrap) {
        for (let i = 1; i <= allLines.length; i++) parts.push(i);
      } else {
        const avail = Math.max(200, this.scroll.clientWidth - 16);
        const cw = this.charWidth();
        for (let i = 0; i < allLines.length; i++) {
          const rows = Math.max(1, Math.ceil((allLines[i].length * cw + cw) / avail));
          parts.push(i + 1);
          for (let r = 1; r < rows; r++) parts.push('');
        }
      }
      this.gutter.innerHTML = parts.map((n) => '<span>' + n + '</span>').join('');
      this.syncScroll();
    }

    syncScroll() {
      const top = this.ta.scrollTop;
      const left = this.ta.scrollLeft;
      this.hl.scrollTop = top;
      this.hl.scrollLeft = left;
      this.gutter.style.transform = 'translateY(' + (-top) + 'px)';
    }

    reportCursor() {
      if (!this._onCursor) return;
      const upto = this.ta.value.slice(0, this.ta.selectionStart);
      const lines = upto.split('\n');
      this._onCursor({ line: lines.length, col: lines[lines.length - 1].length + 1, selected: this.ta.selectionEnd - this.ta.selectionStart });
    }

    /* ---------------------------- الإدخال -------------------------------- */

    replaceRange(start, end, text, caret) {
      const v = this.ta.value;
      this.ta.value = v.slice(0, start) + text + v.slice(end);
      const pos = caret == null ? start + text.length : caret;
      this.ta.setSelectionRange(pos, pos);
      this.ta.dispatchEvent(new Event('input', { bubbles: true }));
    }

    onKeyDown(e) {
      const ta = this.ta;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const value = ta.value;

      if (e.key === 'Tab') {
        e.preventDefault();
        if (start !== end && !e.shiftKey) {
          // إزاحة كتلة للداخل
          const lineStart = value.lastIndexOf('\n', start - 1) + 1;
          const block = value.slice(lineStart, end);
          const pad = ' '.repeat(this.tabSize);
          const shifted = block.split('\n').map((l) => pad + l).join('\n');
          this.replaceRange(lineStart, end, shifted, lineStart + shifted.length);
        } else if (e.shiftKey) {
          // إزاحة للخارج
          const lineStart = value.lastIndexOf('\n', start - 1) + 1;
          const lineEnd = value.indexOf('\n', end) === -1 ? value.length : value.indexOf('\n', end);
          const block = value.slice(lineStart, lineEnd);
          let removed = 0;
          const out = block.split('\n').map((l) => {
            const m = l.match(new RegExp('^ {1,' + this.tabSize + '}'));
            if (m) { removed += m[0].length; return l.slice(m[0].length); }
            return l;
          }).join('\n');
          this.replaceRange(lineStart, lineEnd, out, Math.max(lineStart, start - Math.min(this.tabSize, removed)));
        } else {
          this.replaceRange(start, end, ' '.repeat(this.tabSize));
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const currentLine = value.slice(lineStart, start);
        const indent = (currentLine.match(/^[ \t]*/) || [''])[0];
        const before = value.slice(0, start).replace(/[ \t]+$/, '');
        const lastChar = before.slice(-1);
        const nextChar = value.slice(end, end + 1);
        let extra = '';
        let closing = '';
        if (lastChar === '{' || lastChar === '[' || lastChar === '(') {
          extra = ' '.repeat(this.tabSize);
          if (nextChar === '}' || nextChar === ']' || nextChar === ')') closing = '\n' + indent;
        }
        const insert = '\n' + indent + extra + closing;
        const caret = start + 1 + indent.length + extra.length;
        this.replaceRange(start, end, insert, caret);
        return;
      }

      if (e.key === '/' && (e.ctrlKey || e.metaKey)) {
        const token = COMMENT_TOKENS[this.lang];
        if (token) {
          e.preventDefault();
          this.toggleComment(token, start, end);
        }
        return;
      }

      if (PAIRS[e.key] && start === end) {
        const nextChar = value.slice(start, start + 1);
        if (e.key === '"' || e.key === "'" || e.key === '`') {
          if (nextChar === e.key) { e.preventDefault(); ta.setSelectionRange(start + 1, start + 1); return; }
        }
        e.preventDefault();
        this.replaceRange(start, end, e.key + PAIRS[e.key], start + 1);
        return;
      }

      if (e.key === ')' || e.key === ']' || e.key === '}') {
        if (value.slice(start, start + 1) === e.key && start === end) {
          e.preventDefault();
          ta.setSelectionRange(start + 1, start + 1);
        }
        return;
      }

      if (e.key === 'Backspace' && start === end && start > 0) {
        const prev = value[start - 1];
        const next = value[start];
        if (PAIRS[prev] && PAIRS[prev] === next) {
          e.preventDefault();
          this.replaceRange(start - 1, start + 1, '', start - 1);
        }
      }
    }

    toggleComment(token, start, end) {
      const value = this.ta.value;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = value.indexOf('\n', end);
      if (lineEnd === -1) lineEnd = value.length;
      const block = value.slice(lineStart, lineEnd);
      const lines = block.split('\n');
      const allCommented = lines.every((l) => !l.trim() || l.trim().startsWith(token));
      const out = lines.map((l) => {
        if (!l.trim()) return l;
        if (allCommented) {
          const idx = l.indexOf(token);
          return l.slice(0, idx) + l.slice(idx + token.length).replace(/^ /, '');
        }
        return token + ' ' + l;
      }).join('\n');
      this.replaceRange(lineStart, lineEnd, out, lineStart + out.length);
    }

    goToLine(line) {
      const lines = this.ta.value.split('\n');
      const target = Math.max(1, Math.min(line, lines.length));
      let pos = 0;
      for (let i = 0; i < target - 1; i++) pos += lines[i].length + 1;
      this.ta.focus();
      this.ta.setSelectionRange(pos, pos);
      const lineHeight = parseFloat(getComputedStyle(this.ta).lineHeight) || 20;
      this.ta.scrollTop = Math.max(0, (target - 4) * lineHeight);
      this.syncScroll();
    }

    insertAtCursor(text) {
      const start = this.ta.selectionStart;
      const end = this.ta.selectionEnd;
      this.replaceRange(start, end, text, start + text.length);
    }
  }

  if (typeof global.QPB === 'undefined') global.QPB = {};
  global.QPB.CodeEditor = CodeEditor;
  global.QPB.highlight = highlight;
})(typeof self !== 'undefined' ? self : this);
