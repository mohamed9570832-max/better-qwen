/* zip.js — مولّد ملفات ZIP بدون أي اعتماديات (طريقة التخزين STORE).
   يعرّف الدالة العامة buildZipFile(files) التي تُرجع Uint8Array.
   تُحمَّل هذه السلسلة من قِبَل سكربت المحتوى (content) وخدمة الخلفية (background). */

(function (global) {
  'use strict';

  // جدول CRC32
  const crcTable = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function concat(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  /**
   * @param {Array<{name:string, data:Uint8Array}>} files
   * @returns {Uint8Array}
   */
  function buildZipFile(files) {
    const encoder = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const data = file.data instanceof Uint8Array ? file.data : encoder.encode(String(file.data));
      const crc = crc32(data);
      const size = data.length;

      // رأس الملف المحلي (Local File Header)
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); // التوقيع
      local.setUint16(4, 20, true);         // إصدار مطلوب
      local.setUint16(6, 0x0800, true);     // الأعلام (UTF-8 للأسماء)
      local.setUint16(8, 0, true);          // الطريقة: 0 = تخزين
      local.setUint16(10, 0, true);         // وقت التعديل
      local.setUint16(12, 0, true);         // تاريخ التعديل
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);      // الحجم المضغوط
      local.setUint32(22, size, true);      // الحجم غير المضغوط
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);         // طول الإضافة

      chunks.push(new Uint8Array(local.buffer));
      chunks.push(nameBytes);
      chunks.push(data);

      // سجل الدليل المركزي (Central Directory)
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);             // إصدار الإنشاء
      c.setUint16(6, 20, true);             // إصدار مطلوب
      c.setUint16(8, 0x0800, true);         // الأعلام
      c.setUint16(10, 0, true);             // الطريقة
      c.setUint16(12, 0, true);
      c.setUint16(14, 0, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, size, true);
      c.setUint32(24, size, true);
      c.setUint16(28, nameBytes.length, true);
      c.setUint16(30, 0, true);
      c.setUint16(32, 0, true);
      c.setUint16(34, 0, true);
      c.setUint16(36, 0, true);
      c.setUint32(38, 0, true);
      c.setUint32(42, offset, true);        // إزاحة رأس الملف المحلي

      central.push({ header: new Uint8Array(c.buffer), name: nameBytes });

      offset += 30 + nameBytes.length + size;
    }

    const centralStart = offset;
    let centralSize = 0;
    for (const entry of central) {
      chunks.push(entry.header);
      chunks.push(entry.name);
      centralSize += entry.header.length + entry.name.length;
    }

    // نهاية الدليل المركزي (End of Central Directory)
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(4, 0, true);
    end.setUint16(6, 0, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, centralStart, true);
    end.setUint16(20, 0, true);

    chunks.push(new Uint8Array(end.buffer));

    return concat(chunks);
  }

  global.buildZipFile = buildZipFile;
})(typeof self !== 'undefined' ? self : this);
