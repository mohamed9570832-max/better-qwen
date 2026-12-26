/* =============================================================================
 * pack.mjs — يبني نسخة ZIP قابلة للتوزيع من مجلد الإضافة.
 * يستخدم نفس مولّد ZIP الموجود في الإضافة (dogfooding) ثم يتحقق منه.
 *
 *   node tools/pack.mjs
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '..');
const SRC = path.join(ROOT, 'qwen-project-builder');

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
const OUT = path.join(ROOT, `qwen-vibe-studio-${manifest.version}.zip`);

const SKIP_DIRS = new Set(['tests', 'node_modules', '.git']);
const SKIP_FILES = new Set(['.DS_Store']);

function walk(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue;
    const rel = base ? base + '/' + entry.name : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...walk(full, rel));
    } else {
      if (SKIP_FILES.has(entry.name)) continue;
      out.push({ path: rel, data: fs.readFileSync(full) });
    }
  }
  return out;
}

// تحميل مولّد ZIP
const sandbox = { console, TextEncoder, TextDecoder, btoa, atob, Blob, URL };
sandbox.self = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(SRC, 'js/zip.js'), 'utf8'), sandbox, { filename: 'zip.js' });
const { QPB } = sandbox;

const files = walk(SRC);
const bytes = QPB.zip.build(files, { date: new Date(), comment: `Qwen Vibe Studio v${manifest.version}` });
const check = QPB.zip.verify(bytes);
if (!check.ok) {
  console.error('❌ فشل التحقق من الأرشيف:', check.error);
  process.exit(1);
}

fs.writeFileSync(OUT, Buffer.from(bytes));

console.log(`✅ ${path.basename(OUT)}`);
console.log(`   ملفات: ${files.length}  ·  سجلات: ${check.entries}  ·  الحجم: ${(bytes.length / 1024).toFixed(1)} KB`);
console.log('   تحقق مستقل:  unzip -t "' + path.basename(OUT) + '"');
