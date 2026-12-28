/* اختبار: يخطئ القارئ في كلمة فتُعلَّم، ثم يعيد الآية صحيحة فتُصحَّح، ويمكنه إعادة آية بعيدة ثم المتابعة،
 * وإذا أكّد أن كلمة صحيحة يتعلّم التطبيق ما يكتبه جهازه مكانها.   node tests/reread-test.js [سورة=55] */
const path = require('path'); const R = require(path.join(__dirname, '..', 'recite.js'));
const data = require(path.join(__dirname, '..', 'warshData_v10.json'));
const strip = w => w.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '').replace(/ٱ/g, 'ا');
const words = a => a.aya_text.split(/[ \u00a0]+/).filter(w => w && w !== '۞' && !/^[\u0660-\u0669]+$/.test(w) && R.skel(w));
const sura = +(process.argv[2] || 55);
const raw = data.filter(a => a.sura_no === sura).flatMap(words), S = raw.map(strip);
const F = (arr, c) => ({ alts: [{ t: arr.join(' '), c: c || 0.9 }], final: true });
let fails = 0; const ok = (name, cond, info) => { if (!cond) fails++; console.log((cond ? '✓ ' : '✗ ') + name + (info ? '  ' + info : '')); };
const flagged = T => [...T.st].map((s, j) => (s === R.ST.BAD || s === R.ST.MISS) ? j : -1).filter(j => j >= 0);

// المرشّحة: كلمة مميّزة قرابة الموضع 30
let J = 28; while (R.skel(raw[J]).length < 3 || R.skel(raw[J]) === R.skel('الذين')) J++;
{ // 1) خطأ ثم إعادة الآية فتُصحَّح
  const T = new R.Tracker(raw, { start: 0 }); const results = [];
  const said = S.slice(0, 40); said[J] = 'الذين';
  results.push(F(said)); T.update(results);
  ok('الكلمة المبدّلة عُلّمت خطأً', T.st[J] === R.ST.BAD, 'الكلمة ' + J);
  results.push(F(S.slice(J - 6, J + 9)));                       // يعيد الآية صحيحة
  T.update(results);
  ok('إعادة القراءة الصحيحة صحّحتها', T.st[J] === R.ST.OK || T.st[J] === R.ST.NEAR, 'الحالة ' + Object.keys(R.ST)[T.st[J]]);
  ok('أبعد موضع بلغه القارئ لم يتراجع', T.hi >= 40, 'hi=' + T.hi);
  results.push(F(S.slice(40, 52))); T.update(results);          // ثم يتابع من حيث وصل
  ok('المتابعة بعد الإعادة من حيث وقف', T.base === 52 && flagged(T).length === 0, 'base=' + T.base + ' أخطاء=' + flagged(T).length);
}
{ // 2) يعيد آية بعيدة (قبل 120 كلمة) ثم يتابع بعد نهاية ما أعاده
  const T = new R.Tracker(raw, { start: 0 }); const results = [F(S.slice(0, 150))]; T.update(results);
  results.push(F(S.slice(20, 34))); T.update(results);
  ok('إعادة آية بعيدة: يرجع المؤشر إليها', Math.abs(T.base - 34) <= 1, 'base=' + T.base);
  results.push(F(S.slice(34, 46))); T.update(results);
  ok('ثم يكمل تسلسلًا بلا أخطاء', T.base === 46 && flagged(T).length === 0, 'base=' + T.base);
  results.push(F(S.slice(150, 162))); T.update(results);         // يقفز إلى حيث كان
  ok('ثم يعود لما بعد آخر ما قرأ (قفزة للأمام)', T.base === 162 && flagged(T).length === 0, 'base=' + T.base + ' أخطاء=' + flagged(T).length);
}
{ // 3) تعلّم ما يكتبه الجهاز: يكتب دائمًا «الذين» مكان هذه الكلمة، فيؤكد القارئ أنها صحيحة
  const T = new R.Tracker(raw, { start: 0 }); const said = S.slice(0, 40); said[J] = 'الذين';
  T.update([F(said)]); const key = T.learn(J);
  ok('عُلّمت كلمة جهازه', !!key, key);
  const T2 = new R.Tracker(raw, { start: 0, alias: T.alias }); T2.update([F(said)]);
  ok('المرة التالية لا تُعدّ خطأً', T2.st[J] === R.ST.OK && flagged(T2).length === 0, 'الحالة ' + Object.keys(R.ST)[T2.st[J]]);
}
console.log(fails ? '\nفشل ' + fails : '\nنجح كل شيء'); process.exit(fails ? 1 : 0);
