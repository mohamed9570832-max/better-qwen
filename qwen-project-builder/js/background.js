/* background.js — عامل الخدمة (service worker) الخاص بالإضافة.
   يستقبل بيانات ZIP ويُنزّلها عبر واجهة chrome.downloads. */

// تضمين مولّد ZIP (يُعرّف buildZipFile عالمياً)
importScripts('zip.js');

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'download') return;

  try {
    const bytes = msg.data; // Uint8Array
    const blob = new Blob([bytes], { type: 'application/zip' });
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      chrome.downloads.download(
        { url: dataUrl, filename: msg.filename || 'qwen-project.zip', saveAs: true },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            sendResponse({ ok: true, id: downloadId });
          }
        }
      );
    };
    reader.onerror = () => sendResponse({ ok: false, error: 'read error' });
    reader.readAsDataURL(blob);
  } catch (e) {
    sendResponse({ ok: false, error: String(e) });
  }

  return true; // نردّ asynchronously عبر sendResponse
});
