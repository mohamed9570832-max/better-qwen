/* =============================================================================
 * zip.js — مولّد ZIP احترافي بدون أي مكتبات خارجية (Method: STORE)
 * -----------------------------------------------------------------------------
 * لماذا هذا الملف موجود؟ النسخة القديمة كانت تُنشئ ZIP صحيحاً بايت-ببايت، لكن
 * كانت البيانات تُرسل إلى background.js عبر chrome.runtime.sendMessage وهي
 * واجهة تعتمد JSON (وليس structured clone)، فيتحوّل Uint8Array إلى كائن
 * {"0":80,"1":75,...} ثم يُكتب في الملف كنص "[object Object]" = 15 بايت فقط.
 * النتيجة: كل ملف ZIP كان تالفاً ورسالة "الملف تالف / مشاكل في الصيغة".
 *
 * الإصلاحات هنا:
 *  1) البناء يتم كاملاً داخل الصفحة ثم يُنزّل عبر Blob (بدون أي تسلسل JSON).
 *  2) عند الحاجة لتمرير البيانات إلى الخلفية تُمرَّر كـ base64 نصي فقط.
 *  3) إنشاء سجلات المجلدات (Directory Entries) — بعض أدوات فك الضغط ترفض
 *     الأرشيف بدونها (خاصة مستكشف Windows وإصدارات unzip القديمة).
 *  4) تنظيف المسارات من المحارف الممنوعة في Windows:  : * ? " < > |  \
 *     وإزالة النقاط/المسافات في النهاية، ومنع .. والمسارات المطلقة، ومعالجة
 *     الأسماء المحجوزة (CON, PRN, NUL, COM1...) — وهي أكثر أسباب فشل الـ ZIP.
 *  5) توحيد الأسماء لمنع التكرار (a.js / a.js) الذي يفسد فك الضغط.
 *  6) تاريخ/وقت DOS صحيح (بدل 0 الذي يظهر كسنة 1979).
 *  7) فحص تلقائي للملف الناتج (verifyZip) قبل التنزيل: التوقيعات، عدد السجلات،
 *     حدود البيانات، CRC لكل ملف.
 *
 * واجهة الاستخدام:
 *   QPB.zip.build([{path:'src/app.js', data:'...'}], {date: new Date()})
 *   QPB.zip.verify(bytes)  ->  {ok, entries, error}
 *   QPB.zip.sanitizePath('src\\app.js')
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ------------------------------- CRC32 ---------------------------------- */

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  /* ------------------------------ مساعدات --------------------------------- */

  const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00AD]/g;
  const WIN_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.[^.]*)?$/i;

  function toBytes(input) {
    if (input == null) return new Uint8Array(0);
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (Array.isArray(input)) return Uint8Array.from(input);
    return new TextEncoder().encode(String(input));
  }

  /**
   * ينظّف مساراً ليكون صالحاً على Windows و macOS و Linux معاً.
   * @param {string} input
   * @param {string} [fallback]
   * @returns {string}
   */
  function sanitizePath(input, fallback) {
    let s = String(input == null ? '' : input);
    s = s.replace(INVISIBLE, '').replace(/\\/g, '/').trim();
    s = s.replace(/^[a-zA-Z]:/, '');          // C:\path -> /path
    s = s.replace(/^\.\//, '');
    s = s.replace(/^\/+/, '');                 // لا مسارات مطلقة
    s = s.replace(/\/{2,}/g, '/');

    const parts = s.split('/');
    const out = [];
    for (let raw of parts) {
      let seg = raw.trim().replace(/[\u0000-\u001f<>:"|?*]/g, '_');
      // اسم مختوم بنقطة أو مسافة يفشل على Windows
      seg = seg.replace(/[. ]+$/g, '');
      seg = seg.replace(/^[. ]+/g, '');
      if (!seg || seg === '.' || seg === '..') continue;
      if (WIN_RESERVED.test(seg)) seg = '_' + seg;
      if (seg.length > 90) {
        const dot = seg.lastIndexOf('.');
        if (dot > 0 && seg.length - dot <= 12) {
          seg = seg.slice(0, 80) + '~' + seg.slice(dot);
        } else {
          seg = seg.slice(0, 90);
        }
      }
      out.push(seg);
    }

    let path = out.join('/');
    if (!path) path = fallback || 'file.txt';
    return path;
  }

  /** يعيد اسماً غير مكرّر داخل `taken` (Set بأحرف صغيرة). */
  function uniquePath(taken, path) {
    const key = (p) => p.toLowerCase();
    if (!taken.has(key(path))) {
      taken.add(key(path));
      return path;
    }
    const slash = path.lastIndexOf('/');
    const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
    const base = slash >= 0 ? path.slice(slash + 1) : path;
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : '';
    for (let i = 2; i < 10000; i++) {
      const candidate = dir + stem + '-' + i + ext;
      if (!taken.has(key(candidate))) {
        taken.add(key(candidate));
        return candidate;
      }
    }
    const fallback = dir + stem + '-' + Date.now() + ext;
    taken.add(key(fallback));
    return fallback;
  }

  function dosDateTime(input) {
    const d = input instanceof Date && !isNaN(input) ? input : new Date();
    const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
    const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
    const date = (((year - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
    return { time, date };
  }

  function concat(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) { out.set(c, pos); pos += c.length; }
    return out;
  }

  const MAX_ENTRIES = 65000;
  const MAX_BYTES = 0xffffffff; // حدود صيغة ZIP الكلاسيكية (بدون ZIP64)

  /* ------------------------------ البناء ---------------------------------- */

  /**
   * @param {Array<{path?:string, name?:string, data?:any, date?:Date}>} files
   * @param {{date?:Date, comment?:string}} [options]
   * @returns {Uint8Array}
   */
  function build(files, options) {
    const opts = options || {};
    const encoder = new TextEncoder();
    const { time, date } = dosDateTime(opts.date);
    const normalized = [];
    const taken = new Set();

    for (const raw of (files || [])) {
      const original = raw && (raw.path || raw.name);
      const path = uniquePath(taken, sanitizePath(original, 'file.txt'));
      normalized.push({ path, data: toBytes(raw && raw.data) });
    }

    if (normalized.length > MAX_ENTRIES) {
      throw new Error('عدد الملفات كبير جداً على صيغة ZIP (' + normalized.length + ')');
    }

    // سجلات المجلدات — ضرورية لبعض أدوات فك الضغط
    const dirs = new Set();
    for (const f of normalized) {
      const parts = f.path.split('/');
      parts.pop();
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/') + '/');
    }

    const entries = [];
    for (const dir of Array.from(dirs).sort()) {
      entries.push({ path: dir, data: new Uint8Array(0), isDir: true });
    }
    for (const f of normalized) {
      entries.push({ path: f.path, data: f.data, isDir: false });
    }

    const chunks = [];
    const central = [];
    let offset = 0;
    const utf8Flag = 0x0800; // أسماء UTF-8 (يدعم العربية)
    const versionNeeded = 20; // 2.0
    const versionMadeBy = 0x0014; // MS-DOS, 2.0 -> أعلى توافق مع Windows
    const method = 0; // STORE

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.path);
      const data = entry.data;
      const crc = entry.isDir ? 0 : crc32(data);
      const size = data.length;

      if (offset + 30 + nameBytes.length + size > MAX_BYTES) {
        throw new Error('المشروع أكبر من 4GB — لا يمكن إنشاؤه بصيغة ZIP عادية');
      }

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, versionNeeded, true);
      local.setUint16(6, utf8Flag, true);
      local.setUint16(8, method, true);
      local.setUint16(10, time, true);
      local.setUint16(12, date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);

      chunks.push(new Uint8Array(local.buffer));
      chunks.push(nameBytes);
      if (size) chunks.push(data);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, versionMadeBy, true);
      cd.setUint16(6, versionNeeded, true);
      cd.setUint16(8, utf8Flag, true);
      cd.setUint16(10, method, true);
      cd.setUint16(12, time, true);
      cd.setUint16(14, date, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, size, true);
      cd.setUint32(24, size, true);
      cd.setUint16(28, nameBytes.length, true);
      cd.setUint16(30, 0, true);   // extra len
      cd.setUint16(32, 0, true);   // comment len
      cd.setUint16(34, 0, true);   // disk start
      cd.setUint16(36, 0, true);   // internal attrs
      cd.setUint32(38, entry.isDir ? 0x10 : 0, true); // external attrs (DOS dir bit)
      cd.setUint32(42, offset, true);

      central.push({ header: new Uint8Array(cd.buffer), name: nameBytes });
      offset += 30 + nameBytes.length + size;
    }

    const centralStart = offset;
    let centralSize = 0;
    for (const c of central) {
      chunks.push(c.header);
      chunks.push(c.name);
      centralSize += c.header.length + c.name.length;
    }

    const commentBytes = encoder.encode(opts.comment || '');
    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(4, 0, true);
    eocd.setUint16(6, 0, true);
    eocd.setUint16(8, entries.length & 0xffff, true);
    eocd.setUint16(10, entries.length & 0xffff, true);
    eocd.setUint32(12, centralSize, true);
    eocd.setUint32(16, centralStart, true);
    eocd.setUint16(20, commentBytes.length, true);
    chunks.push(new Uint8Array(eocd.buffer));
    if (commentBytes.length) chunks.push(commentBytes);

    return concat(chunks);
  }

  /* --------------------------- التحقق الذاتي ------------------------------ */

  /**
   * يفحص الأرشيف بايت-ببايت قبل تنزيله حتى لا يصل للمستخدم ملف تالف أبداً.
   * @param {Uint8Array} bytes
   * @returns {{ok:boolean, entries:number, error?:string}}
   */
  function verify(bytes) {
    try {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const size = bytes.byteLength;
      if (size < 22) return { ok: false, entries: 0, error: 'الملف أصغر من أن يكون ZIP صالحاً' };
      const firstSig = view.getUint32(0, true);
      // أرشيف فارغ يبدأ مباشرة بسجل نهاية الدليل المركزي (EOCD)
      if (firstSig !== 0x04034b50 && firstSig !== 0x06054b50) {
        return { ok: false, entries: 0, error: 'توقيع ZIP غير موجود في بداية الملف' };
      }

      // ابحث عن نهاية الدليل المركزي (EOCD) من آخر الملف
      let eocd = -1;
      const min = Math.max(0, size - 65557);
      for (let i = size - 22; i >= min; i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) return { ok: false, entries: 0, error: 'سجل نهاية الدليل المركزي مفقود' };

      const count = view.getUint16(eocd + 10, true);
      const cdSize = view.getUint32(eocd + 12, true);
      const cdOffset = view.getUint32(eocd + 16, true);
      if (cdOffset + cdSize > size) {
        return { ok: false, entries: count, error: 'الدليل المركزي يتجاوز حجم الملف' };
      }

      // افحص كل سجل مركزي وكل رأس محلي + CRC
      let ptr = cdOffset;
      for (let i = 0; i < count; i++) {
        if (ptr + 46 > size || view.getUint32(ptr, true) !== 0x02014b50) {
          return { ok: false, entries: count, error: 'سجل مركزي رقم ' + (i + 1) + ' تالف' };
        }
        const crcExpected = view.getUint32(ptr + 16, true);
        const compSize = view.getUint32(ptr + 20, true);
        const nameLen = view.getUint16(ptr + 28, true);
        const extraLen = view.getUint16(ptr + 30, true);
        const commentLen = view.getUint16(ptr + 32, true);
        const localOffset = view.getUint32(ptr + 42, true);
        if (localOffset + 30 > size || view.getUint32(localOffset, true) !== 0x04034b50) {
          return { ok: false, entries: count, error: 'رأس محلي تالف للملف رقم ' + (i + 1) };
        }
        const localNameLen = view.getUint16(localOffset + 26, true);
        const localExtraLen = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + localNameLen + localExtraLen;
        if (dataStart + compSize > size) {
          return { ok: false, entries: count, error: 'بيانات الملف رقم ' + (i + 1) + ' مقطوعة' };
        }
        if (compSize > 0) {
          const actual = crc32(bytes.subarray(dataStart, dataStart + compSize));
          if (actual !== crcExpected) {
            return { ok: false, entries: count, error: 'CRC غير مطابق للملف رقم ' + (i + 1) };
          }
        }
        ptr += 46 + nameLen + extraLen + commentLen;
      }

      return { ok: true, entries: count };
    } catch (e) {
      return { ok: false, entries: 0, error: String(e && e.message || e) };
    }
  }

  /* --------------------------- base64 (للرسائل) --------------------------- */

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  /* ------------------------------- التصدير -------------------------------- */

  const api = {
    build,
    verify,
    crc32,
    sanitizePath,
    uniquePath,
    toBytes,
    bytesToBase64,
    base64ToBytes
  };

  if (typeof global.QPB === 'undefined') global.QPB = {};
  global.QPB.zip = api;

  // توافق خلفي مع النسخة 1.0
  global.buildZipFile = function (files) {
    return build((files || []).map((f) => ({ path: f && (f.name || f.path), data: f && f.data })));
  };
})(typeof self !== 'undefined' ? self : this);
