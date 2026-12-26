/* =============================================================================
 * background.js — عامل الخدمة (MV3)
 * -----------------------------------------------------------------------------
 * مسؤولياته:
 *   - تنزيل الأرشيف كخطة بديلة (base64 → data URL) لأن service worker لا يستطيع
 *     إنشاء blob URLs. المسار الأساسي للتنزيل يتم داخل الصفحة نفسها.
 *   - تمرير اختصار لوحة المفاتيح (Alt+Q) وأوامر النافذة المنبثقة إلى تبويب Qwen.
 *
 * ملاحظة مهمة: لا تُمرِّر Uint8Array عبر chrome.runtime.sendMessage — الواجهة
 * تُسلسل الرسائل بـ JSON فيصل الكائن كـ {"0":80,...} وتُكتب في الملف كنص
 * "[object Object]" (هذا هو سبب تلف ملفات ZIP في الإصدار 1.0). الحل: base64.
 * ========================================================================== */

importScripts('zip.js');

const QWEN_HOSTS = /^https?:\/\/([^/]*\.)?(qwen\.ai|tongyi\.aliyun\.com)\//i;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'qpb:download') {
    try {
      const bytes = QPB.zip.base64ToBytes(msg.base64 || '');
      const mime = msg.mime || 'application/zip';
      // تحقق من الأرشيف فقط عندما تكون البيانات ZIP فعلاً
      const looksZip = mime.includes('zip') || (bytes[0] === 0x50 && bytes[1] === 0x4b);
      let entries = 0;
      if (looksZip) {
        const check = QPB.zip.verify(bytes);
        if (!check.ok) {
          sendResponse({ ok: false, error: 'archive-invalid: ' + check.error });
          return;
        }
        entries = check.entries;
      }
      // data URL — الطريقة الوحيدة المتاحة داخل service worker
      const dataUrl = 'data:' + mime + ';base64,' + msg.base64;
      chrome.downloads.download(
        {
          url: dataUrl,
          filename: msg.filename || 'qwen-project.zip',
          saveAs: false,
          conflictAction: 'uniquify'
        },
        (id) => {
          if (chrome.runtime.lastError) {
            sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            sendResponse({ ok: true, id, entries });
          }
        }
      );
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
    return true;
  }

  if (msg.type === 'qpb:command') {
    forwardToQwen(msg.command)
      .then((ok) => sendResponse({ ok }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-studio') forwardToQwen('toggle');
});

async function forwardToQwen(command) {
  const tabs = await chrome.tabs.query({});
  const candidates = tabs.filter((t) => t.url && QWEN_HOSTS.test(t.url));
  if (!candidates.length) return false;
  const tab = candidates.find((t) => t.active) || candidates[0];
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'qpb:command', command });
    return true;
  } catch (e) {
    // السكربت غير محقون بعد (تبويب قديم) — نحقنه يدوياً ثم نعيد المحاولة
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['js/zip.js', 'js/parser.js', 'js/shared.js', 'js/editor.js', 'js/preview.js', 'js/content.js']
      });
      await chrome.tabs.sendMessage(tab.id, { type: 'qpb:command', command });
      return true;
    } catch (err) {
      return false;
    }
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.storage.local.set({ 'qpb.installed': Date.now() });
    console.info('[Qwen Vibe Studio] تم التثبيت — افتح chat.qwen.ai واضغط Alt+Q');
  }
});
