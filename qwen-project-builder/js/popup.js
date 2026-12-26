/* popup.js — منطق نافذة الـ popup: تعبئة المخطط وزر النسخ. */
(function () {
  'use strict';
  const ta = document.getElementById('blueprint');
  const copyBtn = document.getElementById('copyBtn');
  const status = document.getElementById('status');

  ta.value = (typeof QPB_BLUEPRINT !== 'undefined')
    ? QPB_BLUEPRINT
    : '';

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(ta.value);
      copyBtn.textContent = '✅ تم النسخ';
      setTimeout(() => { copyBtn.textContent = '📋 نسخ المخطط'; }, 1800);
    } catch (e) {
      ta.select();
      document.execCommand('copy');
      copyBtn.textContent = '✅ تم النسخ';
      setTimeout(() => { copyBtn.textContent = '📋 نسخ المخطط'; }, 1800);
    }
  });

  // تحقق سريع من وجود تبويب Qwen مفتوح
  try {
    chrome.tabs.query({}, (tabs) => {
      const onQwen = (tabs || []).some(t => t.url && /qwen\.ai|tongyi\.aliyun\.com/.test(t.url));
      status.textContent = onQwen ? 'افتح الدردشة وستظهر الأيقونة 🛠️' : 'ادخل chat.qwen.ai لتظهر الأيقونة';
    });
  } catch (e) { /* تجاهل */ }
})();
