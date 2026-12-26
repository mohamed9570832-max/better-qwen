/* =============================================================================
 * selftest.mjs — اختبارات ذاتية بلا أي اعتماديات (node tests/selftest.mjs)
 * تتحقق من: مولّد ZIP (بايت-ببايت + عبر unzip/python)، محلّل ردود Qwen،
 * باني المعاينة، وتنقية المسارات.
 * ========================================================================== */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '..');

/* ------------------------------ بيئة وهمية ------------------------------- */
const sandbox = {
  console,
  TextEncoder,
  TextDecoder,
  btoa,
  atob,
  Blob,
  URL,
  setTimeout,
  clearTimeout,
  document: undefined,
  window: undefined
};
sandbox.self = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const file of ['js/zip.js', 'js/parser.js', 'js/shared.js', 'js/preview.js']) {
  const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
}

const { QPB } = sandbox;

/* ------------------------------- إطار بسيط ------------------------------- */
let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✅ ' + name);
  } catch (e) {
    failures.push({ name, error: e });
    console.log('  ❌ ' + name + '\n     ' + (e && e.message));
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function eq(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error((msg || 'values differ') + `\n     expected: ${JSON.stringify(expected)}\n     actual:   ${JSON.stringify(actual)}`);
  }
}

console.log('\n📦 ZIP generator');
/* ------------------------------------------------------------------------- */

const sampleFiles = [
  { path: 'index.html', data: '<!doctype html><html><body>مرحبا</body></html>\n' },
  { path: 'styles/main.css', data: 'body { color: #fff; }\n' },
  { path: 'src/components/Button.jsx', data: 'export default function Button(){ return null; }\n' },
  { path: 'empty.txt', data: '' },
  { path: 'arabic/ملف عربي.md', data: '# عنوان\n\nنص عربي\n' },
  { path: 'weird/a:b?c*.js', data: 'console.log(1);\n' },
  { path: '../../etc/evil.sh', data: 'echo hacked\n' },
  { path: 'CON.js', data: 'reserved name\n' },
  { path: 'dup.js', data: 'first\n' },
  { path: 'dup.js', data: 'second\n' }
];

let zipBytes;
let zipCheck;

test('build() يُنتج بايتات ZIP صالحة', () => {
  zipBytes = QPB.zip.build(sampleFiles, { date: new Date('2026-12-26T12:00:00Z') });
  // ملاحظة: داخل vm تختلف هوية Uint8Array بين السياقين، لذلك نفحص البنية لا الهوية
  assert(ArrayBuffer.isView(zipBytes), 'المخرج يجب أن يكون مصفوفة بايتات');
  assert(Object.prototype.toString.call(zipBytes) === '[object Uint8Array]', 'النوع غير صحيح');
  assert(zipBytes.length > 200, 'الأرشيف أصغر من المتوقع: ' + zipBytes.length);
});

test('verify() يمرّ بلا أخطاء', () => {
  zipCheck = QPB.zip.verify(zipBytes);
  assert(zipCheck.ok, 'verify فشل: ' + zipCheck.error);
  assert(zipCheck.entries >= sampleFiles.length, 'عدد السجلات غير متوقع: ' + zipCheck.entries);
});

test('verify() يكتشف الأرشيف التالف (خطأ الإصدار 1.0)', () => {
  const corrupted = new TextEncoder().encode('[object Object]');
  const res = QPB.zip.verify(corrupted);
  assert(!res.ok, 'كان يجب أن يرفض الأرشيف التالف');
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qpb-zip-'));
const zipPath = path.join(tmpDir, 'project.zip');
fs.writeFileSync(zipPath, Buffer.from(zipBytes));

test('unzip -t يقبل الأرشيف (اختبار مستقل)', () => {
  let out;
  try {
    out = execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
  } catch (e) {
    throw new Error('unzip فشل: ' + (e.stdout || e.message));
  }
  assert(/No errors detected/i.test(out), 'unzip لم يقل "No errors detected":\n' + out);
});

test('unzip -l يُظهر المجلدات والملفات', () => {
  const out = execFileSync('unzip', ['-l', zipPath], { encoding: 'utf8' });
  assert(out.includes('index.html'), 'index.html مفقود من القائمة');
  assert(out.includes('styles/'), 'سجل المجلد styles/ مفقود');
  assert(out.includes('src/components/'), 'سجل المجلد المتداخل مفقود');
});

test('python zipfile يقرأ كل الملفات بلا أخطاء', () => {
  const script = `
import json, zipfile, sys
z = zipfile.ZipFile(${JSON.stringify(zipPath)})
bad = z.testzip()
names = z.namelist()
print(json.dumps({"bad": bad, "names": names, "count": len(names)}))
`;
  const out = execFileSync('python3', ['-c', script], { encoding: 'utf8' });
  const data = JSON.parse(out);
  eq(data.bad, null, 'python وجد ملفاً تالفاً: ' + data.bad);
  assert(data.names.includes('index.html'), 'index.html مفقود');
  const arabic = data.names.find((n) => n.includes('ملف عربي'));
  assert(arabic, 'اسم الملف العربي مفقود');
});

test('استعادة المحتوى العربي بدقة (UTF-8)', () => {
  // unzip يفسّر الأسماء حسب لغة النظام، لذا نستخدم python للتحقق الصارم
  const script = `
import zipfile
z = zipfile.ZipFile(${JSON.stringify(zipPath)})
name = [n for n in z.namelist() if 'ملف عربي' in n][0]
print(z.read(name).decode('utf-8'))
print([hex(i.flag_bits) for i in z.infolist()])
`;
  const out = execFileSync('python3', ['-c', script], { encoding: 'utf8' });
  assert(out.includes('نص عربي'), 'المحتوى العربي تلف — وُجد: ' + out);
  assert(out.includes('0x800'), 'علم UTF-8 غير مضبوط في السجلات');
});

test('المسارات تُنقّى: لا مطلق/خارجي/محجوز', () => {
  const names = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8', env: { ...process.env, LANG: 'C.UTF-8' } }).trim().split('\n');
  for (const n of names) {
    assert(!n.startsWith('/'), 'مسار مطلق: ' + n);
    assert(!n.includes('..'), 'مسار خارجي: ' + n);
    assert(!/[<>:"|?*]/.test(n), 'محارف ممنوعة في: ' + n);
  }
  assert(names.some((n) => n.startsWith('_CON.js')), 'الاسم المحجوز CON.js لم يُعالج: ' + names.join(', '));
  assert(names.includes('dup.js') && names.includes('dup-2.js'), 'تكرار الأسماء لم يُعالج: ' + names.join(', '));
});

test('sanitizePath ينظّف الحالات الشائعة', () => {
  eq(QPB.zip.sanitizePath('src\\app.js'), 'src/app.js');
  eq(QPB.zip.sanitizePath('/etc/passwd'), 'etc/passwd');
  eq(QPB.zip.sanitizePath('../../a.js'), 'a.js');
  eq(QPB.zip.sanitizePath('C:\\Users\\x\\file.ts'), 'Users/x/file.ts');
  eq(QPB.zip.sanitizePath('bad:name?.js'), 'bad_name_.js');
  eq(QPB.zip.sanitizePath('trailing. '), 'trailing');
  eq(QPB.zip.sanitizePath(''), 'file.txt');
});

test('أرشيف فارغ يظل صالحاً', () => {
  const empty = QPB.zip.build([], {});
  const res = QPB.zip.verify(empty);
  assert(res.ok, 'الأرشيف الفارغ غير صالح: ' + res.error);
  eq(res.entries, 0);
});

console.log('\n🧠 Parser — ردود Qwen');

const CASE_TAG = `إليك المشروع كاملاً.

[FILE: src/index.html]
\`\`\`html
<!doctype html>
<html><body>مرحبا</body></html>
\`\`\`

[FILE: src/app.js]
\`\`\`js
console.log('hi');
\`\`\`

[FILE: README.md]
\`\`\`md
# مشروع
\`\`\`
`;

test('يقرأ وسوم [FILE:] مع كتل الكود', () => {
  const { files, method } = QPB.parse.filesFromText(CASE_TAG);
  eq(files.length, 3, 'عدد الملفات');
  eq(method, 'tags');
  const paths = files.map((f) => f.path).sort();
  eq(paths.join(','), 'README.md,src/app.js,src/index.html');
  const html = files.find((f) => f.path === 'src/index.html');
  assert(html.content.includes('مرحبا'), 'محتوى HTML تالف');
  assert(!html.content.includes('```'), 'أسوار الكود لم تُزل');
});

const CASE_HEADINGS = `## هيكل المشروع

### index.html
\`\`\`html
<h1>heading style</h1>
\`\`\`

### styles/app.css
\`\`\`css
body { margin: 0; }
\`\`\`
`;

test('يقرأ العناوين ### file.ext', () => {
  const { files } = QPB.parse.filesFromText(CASE_HEADINGS);
  eq(files.length, 2, 'عدد الملفات: ' + files.map((f) => f.path).join(','));
  assert(files.some((f) => f.path === 'index.html'));
  assert(files.some((f) => f.path === 'styles/app.css'));
});

const CASE_BOLD = `**File:** src/config.json
\`\`\`json
{ "port": 3000 }
\`\`\`

**File:** src/server.js
\`\`\`js
const port = 3000;
\`\`\`
`;

test('يقرأ صيغة **File:**', () => {
  const { files } = QPB.parse.filesFromText(CASE_BOLD);
  eq(files.length, 2, 'عدد الملفات: ' + files.map((f) => f.path).join(','));
  eq(files[0].path, 'src/config.json');
});

const CASE_INFO = `\`\`\`js title="app.js"
console.log('one');
\`\`\`

\`\`\`css
body { color: red; }
\`\`\`
`;

test('يستنتج الأسماء من معلومات الكتلة (title="app.js")', () => {
  const { files, method } = QPB.parse.filesFromText(CASE_INFO);
  eq(method, 'fences');
  assert(files.some((f) => f.path === 'app.js'), 'app.js مفقود: ' + files.map((f) => f.path).join(','));
  assert(files.some((f) => f.path.endsWith('.css')), 'ملف CSS مفقود');
});

const CASE_UNCLOSED = `[FILE: index.html]
\`\`\`html
<div>مقطوع</div>
`;

test('يتعامل مع كتلة كود غير مغلقة (رد مقطوع)', () => {
  const { files, warnings } = QPB.parse.filesFromText(CASE_UNCLOSED);
  eq(files.length, 1);
  assert(files[0].content.includes('مقطوع'), 'المحتوى مفقود');
  assert(warnings.length > 0, 'لم يُصدر تحذيراً');
});

const CASE_NOFILE = `[FILE: a:b?.js]
\`\`\`js
x
\`\`\`
`;

test('ينظّف أسماء الملفات غير الصالحة', () => {
  const { files } = QPB.parse.filesFromText(CASE_NOFILE);
  eq(files.length, 1);
  assert(!/[<>:"|?*]/.test(files[0].path), 'المسار ما زال يحتوي محارف ممنوعة: ' + files[0].path);
});

test('لا يخلط الملفات عندما يتكرر الوسم', () => {
  const text = `[FILE: a.js]\n\`\`\`js\nconst a = 1;\n\`\`\`\n[FILE: b.js]\n\`\`\`js\nconst b = 2;\n\`\`\``;
  const { files } = QPB.parse.filesFromText(text);
  eq(files.length, 2);
  assert(files.find((f) => f.path === 'a.js').content.includes('const a'));
  assert(files.find((f) => f.path === 'b.js').content.includes('const b'));
});

test('يتجاهل الوسوم داخل كتل الكود (لا يلتقط كوداً كعنوان)', () => {
  const text = `[FILE: main.js]\n\`\`\`js\nconst s = "[FILE: fake.js]";\n\`\`\``;
  const { files } = QPB.parse.filesFromText(text);
  eq(files.length, 1);
  eq(files[0].path, 'main.js');
});

test('mergeFiles: دمج / جديد فقط / استبدال', () => {
  const existing = [{ path: 'a.js', content: 'old' }, { path: 'keep.js', content: 'k' }];
  const incoming = [{ path: 'a.js', content: 'new' }, { path: 'b.js', content: 'b' }];

  const merged = QPB.parse.mergeFiles(existing, incoming, 'merge');
  eq(merged.files.length, 3);
  eq(merged.files.find((f) => f.path === 'a.js').content, 'new');
  eq(merged.updated.length, 1);
  eq(merged.added.length, 1);

  const onlyNew = QPB.parse.mergeFiles(existing, incoming, 'only-new');
  eq(onlyNew.files.find((f) => f.path === 'a.js').content, 'old');
  eq(onlyNew.skipped.length, 1);

  const replaced = QPB.parse.mergeFiles(existing, incoming, 'replace');
  eq(replaced.files.length, 2);
  assert(!replaced.files.some((f) => f.path === 'keep.js'), 'replace لم يحذف الملفات القديمة');
});

test('detectLang يغطي الامتدادات الشائعة', () => {
  eq(QPB.parse.detectLang('a/b.tsx'), 'tsx');
  eq(QPB.parse.detectLang('Dockerfile'), 'dockerfile');
  eq(QPB.parse.detectLang('README.md'), 'markdown');
  eq(QPB.parse.detectLang('x.unknown'), 'text');
});

console.log('\n🖥️  Preview builder');

const PREVIEW_FILES = [
  { path: 'index.html', content: '<!doctype html><html><head><link rel="stylesheet" href="styles/main.css"></head><body><div id="app">hi</div><script src="scripts/app.js"></script></body></html>' },
  { path: 'styles/main.css', content: 'body{background:#000;color:#fff}' },
  { path: 'scripts/app.js', content: 'console.log("boot");' }
];

test('يضمّن CSS و JS النسبيين داخل المستند', () => {
  const { html, entry, warnings } = QPB.preview.buildPreviewDoc(PREVIEW_FILES);
  eq(entry, 'index.html');
  assert(!html.includes('href="styles/main.css"'), 'رابط CSS لم يُضمَّن');
  assert(html.includes('body{background:#000'), 'محتوى CSS مفقود');
  assert(html.includes('console.log("boot")'), 'محتوى JS مفقود');
  assert(!/<script[^>]*\ssrc=/.test(html), 'وسم script ما زال يشير لملف خارجي');
  assert(warnings.length === 0, 'تحذيرات غير متوقعة: ' + warnings.join(';'));
});

test('يحقن جسر الطرفية قبل السكربتات', () => {
  const { html } = QPB.preview.buildPreviewDoc(PREVIEW_FILES);
  const bridge = html.indexOf('__qpbConsole');
  const userScript = html.indexOf('console.log("boot")');
  assert(bridge > -1, 'الجسر مفقود');
  assert(bridge < userScript, 'الجسر يجب أن يسبق سكربت المستخدم');
});

test('يحمي من </script> داخل الكود المضمّن', () => {
  const files = [
    { path: 'index.html', content: '<html><body><script src="a.js"></script></body></html>' },
    { path: 'a.js', content: 'const s = "</script>";' }
  ];
  const { html } = QPB.preview.buildPreviewDoc(files);
  const inner = html.split('data-qpb-src="a.js"')[1] || '';
  assert(inner.includes('<\\/script>'), 'لم يتم تهريب وسم الإغلاق');
});

test('يولّد قائمة ملفات عند غياب HTML', () => {
  const { html } = QPB.preview.buildPreviewDoc([{ path: 'data.json', content: '{}' }]);
  assert(html.includes('data.json'), 'القائمة لا تعرض الملفات');
});

test('HTML واحد للتصدير يحتوي كل شيء', () => {
  const html = QPB.preview.buildSingleHtml(PREVIEW_FILES, 'index.html');
  assert(html.includes('body{background:#000'), 'CSS غير مضمّن في التصدير');
  assert(html.includes('console.log("boot")'), 'JS غير مضمّن في التصدير');
});

console.log('\n📝 Shared');
test('buildVibePrompt يتضمّن الطلب وشجرة الملفات والسياق', () => {
  const prompt = QPB.shared.buildVibePrompt({
    request: 'أضف وضع داكن',
    projectName: 'demo',
    mode: 'feature',
    files: [{ path: 'index.html', content: '<h1>hi</h1>' }]
  });
  assert(prompt.includes('أضف وضع داكن'), 'الطلب مفقود');
  assert(prompt.includes('index.html'), 'شجرة الملفات مفقودة');
  assert(prompt.includes('[FILE: index.html]'), 'سياق الملف مفقود');
});

test('buildBlueprint يعمل لكل الأوضاع', () => {
  for (const mode of Object.keys(QPB.shared.BLUEPRINTS)) {
    const txt = QPB.shared.buildBlueprint(mode, 'x');
    assert(txt.includes('[FILE:'), 'الوضع ' + mode + ' بلا قواعد وسوم');
  }
});

test('formatBytes و fileIcon', () => {
  eq(QPB.shared.formatBytes(0), '0 B');
  eq(QPB.shared.formatBytes(1536), '1.5 KB');
  eq(QPB.shared.fileIcon('a/b/package.json'), '📦');
  eq(QPB.shared.fileIcon('x/y.tsx'), '⚛️');
});

/* -------------------------------- الملخّص -------------------------------- */

fs.rmSync(tmpDir, { recursive: true, force: true });

console.log('\n' + '─'.repeat(54));
if (failures.length) {
  console.log(`❌ ${failures.length} فشل من ${passed + failures.length} اختبار\n`);
  for (const f of failures) console.log(' • ' + f.name + '\n   ' + (f.error && f.error.stack || f.error));
  process.exit(1);
} else {
  console.log(`✅ نجحت كل الاختبارات (${passed})\n`);
}
