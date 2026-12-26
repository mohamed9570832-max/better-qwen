/* popup.js — نافذة الإضافة: أوامر سريعة + نسخ المخطط + حالة الاتصال */
(function () {
  'use strict';

  const QWEN_URL = /^https?:\/\/([^/]*\.)?(qwen\.ai|tongyi\.aliyun\.com)\//i;

  const statusEl = document.getElementById('status');
  const blueprintEl = document.getElementById('blueprint');
  const copyBtn = document.getElementById('copy');
  const openBtn = document.getElementById('openStudio');
  const extractBtn = document.getElementById('extract');
  const zipBtn = document.getElementById('zip');

  const shared = (window.QPB && window.QPB.shared) || null;
  blueprintEl.value = shared ? shared.buildBlueprint('full', '<اسم المشروع>') : '';

  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = 'chip' + (kind ? ' ' + kind : '');
  }

  function findQwenTab() {
    return new Promise((resolve) => {
      try {
        chrome.tabs.query({}, (tabs) => {
          const list = (tabs || []).filter((t) => t.url && QWEN_URL.test(t.url));
          resolve(list.find((t) => t.active) || list[0] || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  async function runCommand(command) {
    const tab = await findQwenTab();
    if (!tab) {
      setStatus('افتح chat.qwen.ai أولاً', 'err');
      return;
    }
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'qpb:command', command });
      window.close();
    } catch (e) {
      // السكربت لم يُحقن (تبويب مفتوح قبل التثبيت) — أعد التحميل ثم حاول
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['js/zip.js', 'js/parser.js', 'js/shared.js', 'js/editor.js', 'js/preview.js', 'js/content.js']
        });
        await chrome.tabs.sendMessage(tab.id, { type: 'qpb:command', command });
        window.close();
      } catch (err) {
        setStatus('أعد تحميل صفحة Qwen', 'err');
      }
    }
  }

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(blueprintEl.value);
      copyBtn.textContent = '✅ تم النسخ';
    } catch (e) {
      blueprintEl.select();
      document.execCommand('copy');
      copyBtn.textContent = '✅ تم النسخ';
    }
    setTimeout(() => { copyBtn.textContent = '📋 نسخ المخطط'; }, 1800);
  });

  openBtn.addEventListener('click', () => runCommand('toggle'));
  extractBtn.addEventListener('click', () => runCommand('extract'));
  zipBtn.addEventListener('click', () => runCommand('zip'));

  findQwenTab().then((tab) => {
    if (tab) setStatus('متصل بـ Qwen ✓', 'ok');
    else setStatus('Qwen غير مفتوح', 'err');
  });
})();
