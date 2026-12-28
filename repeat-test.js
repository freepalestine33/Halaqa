/* اختبار المشكلة التي ذكرها المستخدم: كلمات تتكرر بعد آية أو آيتين (سورة الرحمن) فيسبق المؤشرُ القارئ */
const path = require('path'); const R = require(path.join(__dirname, '..', 'recite.js'));
const data = require(path.join(__dirname, '..', 'warshData_v10.json'));
const strip = w => w.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '').replace(/ٱ/g, 'ا');
const words = a => a.aya_text.split(/[ \u00a0]+/).filter(w => w && w !== '۞' && !/^[\u0660-\u0669]+$/.test(w) && R.skel(w));
const sura = +(process.argv[2] || 55);
const raw = data.filter(a => a.sura_no === sura).flatMap(words);
let fails = 0, total = 0;
for (let start = 0; start < raw.length - 40; start += 7) {
  // القارئ يقرأ 25 كلمة ثم يتوقف ويعيد آخر كلمتين فقط (يكرّر "فبأي ءالاء ربكما" المتشابهة)، ثم يكمل
  const T = new R.Tracker(raw, { start });
  const said = raw.slice(start, start + 25).map(strip);
  const results = [{ alts: [{ t: said.join(' '), c: 0.9 }], final: true }];
  T.update(results);
  const again = raw.slice(start + 23, start + 25).map(strip), next = raw.slice(start + 25, start + 31).map(strip);
  results.push({ alts: [{ t: [...again, ...next].join(' '), c: 0.9 }], final: true });
  T.update(results);
  total++; const d = T.base - (start + 31);
  if (Math.abs(d) > 1) { fails++; if (fails <= 5) console.log('خلل عند', start, 'الفرق', d); }
  for (let j = start; j < start + 31; j++) if (T.st[j] === R.ST.BAD || T.st[j] === R.ST.MISS) { fails++; console.log('علامة خطأ وهمية', j); break; }
}
console.log(`سورة ${sura}: ${total} حالة، فشل ${fails}`);
