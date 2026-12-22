// 화면 언어 번역표 점검: 소스에서 화면에 보일 수 있는 한글 문구를 모아 번역표(src/i18n/locales)에 없는 것을 보여 준다.
//   node scripts/i18n-extract.cjs            → 언어별 빠진 문구 수와 앞부분
//   node scripts/i18n-extract.cjs keys.json  → 모은 문구 전체를 파일로 (번역할 때 쓴다)
// 새 화면 문구를 넣었으면 이것으로 빠진 문구를 찾아 locales/*.json 네 개에 같이 넣는다.
// - 문자열·JSX 글자: 그대로 키
// - 템플릿 문자열 `a${x}b`: 'a{0}b' 무늬 키 (화면에서 실제 값과 맞춰 본다)
// - JSX 자식이 글자와 {식}만 섞이면: 'a{0}b' 무늬 키 (자식을 이어 붙여 맞춰 본다). 요소가 끼면 글자 조각마다 키
const fs = require('fs'), path = require('path');
const ts = require('typescript');
// JSX 글자의 HTML 기호(&gt; 등)는 화면에선 실제 글자라 키도 그렇게
const ent = (t) => t.replace(/&(gt|lt|amp|quot|#39|apos|nbsp);/g, (_, e) => ({ gt: '>', lt: '<', amp: '&', quot: '"', '#39': "'", apos: "'", nbsp: ' ' })[e]);
const root = path.join(__dirname, '..', 'src');
const SKIP = new Set(['overlay', 'assets', 'chat']);
const SKIP_FILES = new Set(['api/mockData.ts', 'api/widgetProbe.ts', 'api/widgetApis.ts', 'api/adminMock.ts', 'api/mock.ts', 'lib/i18n.ts', 'studio/testWidgets.ts', 'i18n/index.ts', 'i18n/lang.ts', 'i18n/translateProps.ts', 'i18n/jsx-runtime.ts', 'i18n/jsx-dev-runtime.ts']);
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (!SKIP.has(f)) walk(p); } else if (/\.tsx?$/.test(f) && !/\.test\./.test(f) && !SKIP_FILES.has(path.relative(root, p))) files.push(p); } })(root);
const HAN = /[가-힣]/;
const out = new Map();
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const add = (s, file, kind) => { s = norm(s); if (!s || !HAN.test(s)) return; if (!out.has(s)) out.set(s, { files: new Set(), kind }); out.get(s).files.add(path.relative(root, file)); };
for (const file of files) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (n) => {
    // 개발자용 기록(console.*)은 화면에 안 나오므로 뺀다
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'console') return;
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      const kids = n.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces) && !(ts.isJsxExpression(c) && !c.expression));
      const texts = kids.filter((c) => ts.isJsxText(c));
      const onlyTextExpr = kids.every((c) => ts.isJsxText(c) || ts.isJsxExpression(c));
      const hasExpr = kids.some((c) => ts.isJsxExpression(c));
      if (texts.length && onlyTextExpr && hasExpr) {
        // 글자 + {식}: 무늬 하나 (식이 그냥 문자열이면 그 문자열도 따로 번역된다)
        let i = 0;
        const pat = kids.map((c) => (ts.isJsxText(c) ? ent(c.text) : `{${i++}}`)).join('');
        add(pat, file, 'pattern');
        kids.forEach((c) => { if (ts.isJsxExpression(c)) visit(c); });
        return;
      }
    }
    if (ts.isJsxText(n)) add(ent(n.text), file, 'text');
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) add(n.text, file, 'text');
    else if (ts.isTemplateExpression(n)) {
      const pat = n.head.text + n.templateSpans.map((s, i) => `{${i}}` + s.literal.text).join('');
      add(pat, file, 'pattern');
      n.templateSpans.forEach((s) => visit(s.expression));
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
}
const entries = [...out].map(([k, v]) => ({ k, files: [...v.files], pattern: /\{\d+\}/.test(k) }));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(entries, null, 0));
console.log('문구', entries.length, '(무늬', entries.filter((e) => e.pattern).length + ')');
for (const lang of ['en', 'ja', 'zh-TW', 'zh-CN']) {
  const file = path.join(root, 'i18n', 'locales', lang + '.json');
  const have = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const missing = entries.filter((e) => !(e.k in have));
  console.log(`${lang}: 빠짐 ${missing.length}`, missing.slice(0, 10).map((e) => `${e.k} (${e.files[0]})`).join(' | '));
}
