/* اختبار محاكاة لمحرك التسميع: قراءة صحيحة مع أخطاء محرك الصوت، ثم قراءة فيها أخطاء حقيقية.
 * node tests/recite-sim.js [نسبة_خطأ_المحرك=0.2] [سور...]   مثال: node tests/recite-sim.js 0.25 55 77 2
 * يقيس: تقدّم المؤشر عن القارئ أو تأخره، وعدد الأخطاء الوهمية، ونسبة التقاط الأخطاء الحقيقية. */
const path = require('path');
const R = require(path.join(__dirname, '..', 'recite.js'));
const data = require(path.join(__dirname, '..', 'warshData_v10.json'));

let seed = +(process.env.SEED || 12345); const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = a => a[Math.floor(rnd() * a.length)];
const words = a => a.aya_text.split(/[ \u00a0]+/).filter(w => w && w !== '۞' && !/^[\u0660-\u0669]+$/.test(w) && R.skel(w));
const COMMON = ['الله', 'من', 'في', 'ما', 'لا', 'ان', 'الذين', 'على', 'ربك', 'قال', 'يوم', 'كان'];
const SWAP = { 'ث': 'س', 'س': 'ث', 'ص': 'س', 'ذ': 'ز', 'ظ': 'ز', 'ض': 'د', 'ط': 'ت', 'ق': 'ك', 'ك': 'ق', 'ح': 'ه', 'غ': 'خ', 'ع': 'ا', 'ت': 'ط', 'د': 'ض' };

/* ما يكتبه محرك الصوت لكلمة صحيحة، بنسبة خطأ e */
function noisy(w, e) {
  let t = R.skel(w); const plain = w.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '').replace(/ٱ/g, 'ا').replace(/ے/g, 'ي');
  if (rnd() >= e) return plain;
  const x = rnd();
  if (x < 0.40) { const cs = [...plain], idx = cs.map((c, i) => SWAP[c] ? i : -1).filter(i => i >= 0); if (idx.length) { const i = pick(idx); cs[i] = SWAP[cs[i]]; return cs.join(''); } }
  if (x < 0.65) { const cs = [...plain]; if (cs.length > 3) cs.splice(Math.floor(rnd() * cs.length), 1); else cs.push('ن'); return cs.join(''); }
  return pick(COMMON);                                         // المحرك يستبدل الكلمة النادرة بكلمة شائعة
}
function idghamPair(a, b) {                                      // قاعدة الإدغام كما في علامات النص
  const la = [...a], lb = [...b]; const lastIdx = (() => { let i = la.length - 1; while (i > 0 && /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/.test(la[i])) i--; return i; })();
  const lastMarks = la.slice(lastIdx + 1).join(''); const fMarks = (() => { let s = ''; for (let i = 1; i < lb.length && /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/.test(lb[i]); i++) s += lb[i]; return s; })();
  return fMarks.includes('\u0651') && !/[\u064e\u064f\u0650\u064b-\u064d\u0656\u0657\u065e]/.test(lastMarks) && !/^[ٱا]$/.test(la[lastIdx]);
}
function strip(w) { return w.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '').replace(/ٱ/g, 'ا').replace(/ے/g, 'ي'); }

/* يحوّل كلمات ما يقرؤه القارئ فعلًا إلى ما يسمعه المحرك: يدمج الإدغام، وقد يحذف أو يدمج أو يقسّم */
function hear(spoken, e) {
  const out = []; const truthIdx = [];            // truthIdx[k] = رقم آخر كلمة مقروءة تغطيها الكلمة k
  for (let i = 0; i < spoken.length; i++) {
    const w = spoken[i].w;
    if (i + 1 < spoken.length && idghamPair(w, spoken[i + 1].w) && rnd() < 0.7) {   // ينطقها القارئ مدغمة والمحرك يكتبها كلمة واحدة
      const A = [...strip(w)]; A.pop(); out.push(A.join('') + noisy(spoken[i + 1].w, e)); truthIdx.push(spoken[i + 1].i); i++; continue;
    }
    const x = rnd();
    if (x < e * 0.12) { truthIdx.push(spoken[i].i); continue; }                      // المحرك أسقط الكلمة
    if (x < e * 0.22 && i + 1 < spoken.length) { out.push(noisy(w, e * 0.3) + noisy(spoken[i + 1].w, e * 0.3)); truthIdx.push(spoken[i + 1].i); i++; continue; }  // دمج
    if (x < e * 0.27 && strip(w).length > 5) { const p = strip(w); const c = 2 + Math.floor(rnd() * (p.length - 4)); out.push(p.slice(0, c), p.slice(c)); truthIdx.push(spoken[i].i, spoken[i].i); continue; }  // تقسيم
    out.push(noisy(w, e)); truthIdx.push(spoken[i].i);
  }
  if (process.env.DEBUG) out.forEach((o, k) => (global.HEARD[truthIdx[k]] = global.HEARD[truthIdx[k]] || []).push(o));
  return { out, truthIdx };
}

/* يبني تدفق نتائج المحرك لقراءة واحدة: جمل بينها توقف، وكل جملة تنمو كلمةً كلمة ثم تنتهي ببدائل */
function* stream(truth, spoken, e, o) {
  const results = []; let i = 0;
  while (i < spoken.length) {
    const len = Math.min(spoken.length - i, 4 + Math.floor(rnd() * (o.maxSeg || 22)));
    const seg = spoken.slice(i, i + len); i += len;
    const h = hear(seg, e);
    const cur = { alts: [{ t: '', c: 0.85 }], final: false }; results.push(cur);
    const upto = seg[seg.length - 1].i;
    for (let k = 1; k <= h.out.length; k++) {
      const partialLast = rnd() < 0.5 ? h.out[k - 1].slice(0, 1 + Math.floor(rnd() * h.out[k - 1].length)) : h.out[k - 1];
      cur.alts = [{ t: [...h.out.slice(0, k - 1), partialLast].join(' '), c: 0.85 }];
      yield { results: results.map(r => ({ alts: r.alts.slice(), final: r.final })), spokenIdx: h.truthIdx[k - 1], seg: false };
    }
    // الجملة تنتهي: البديل الأول ما سمعه المحرك، والباقي نسخ أخرى (أحيانًا الصحيح)
    const alts = [{ t: h.out.join(' '), c: 0.55 + rnd() * 0.4 }];
    for (let q = 0; q < 3; q++) alts.push({ t: hear(seg, e).out.join(' '), c: 0.3 + rnd() * 0.3 });
    if (rnd() < 0.3) alts.push({ t: seg.map(s => strip(s.w)).join(' '), c: 0.3 });
    cur.alts = alts; cur.final = true;
    yield { results: results.map(r => ({ alts: r.alts.slice(), final: r.final })), spokenIdx: upto, seg: true };
  }
}

function run(name, raw, e, mistakes) {
  global.HEARD = [];
  const truth = raw.map(w => w);
  // القراءة: كل الكلمات بالترتيب، وفيها أخطاء حقيقية اختيارية: إبدال كلمة بأخرى مختلفة، أو ترك كلمة
  const spoken = [], injected = new Set(), skipped = new Set();
  for (let i = 0; i < truth.length; i++) {
    if (mistakes && rnd() < mistakes) {
      if (rnd() < 0.5) { let j; do { j = Math.floor(rnd() * truth.length); } while (R.skel(truth[j]).slice(0, 2) === R.skel(truth[i]).slice(0, 2) || R.cost(R.skel(truth[j]), R.skel(truth[i])) < 0.9); spoken.push({ w: truth[j], i }); injected.add(i); }
      else if (R.skel(truth[i]).length >= 3) { skipped.add(i); }
      else spoken.push({ w: truth[i], i });
    } else spoken.push({ w: truth[i], i });
  }
  const T = new R.Tracker(truth, { start: process.env.NOSTART ? null : 0 });
  let ahead = 0, behind = 0, checks = 0, worst = 0, lagSum = 0, lagN = 0;
  const t0 = Date.now();
  for (const ev of stream(truth, spoken, e, {})) {
    const v = T.update(ev.results);
    if (ev.seg) {                                                  // عند نهاية كل جملة: أين المؤشر وأين القارئ؟
      checks++; const d = T.base - (ev.spokenIdx + 1);
      if (d > 3) ahead++; else if (d < -6) behind++; worst = Math.max(worst, Math.abs(d));
    } else if (v.locked) { lagSum += (ev.spokenIdx + 1) - (v.cur); lagN++; }
  }
  const ms = Date.now() - t0;
  const st = T.st; let ok = 0, bad = 0, miss = 0, falseBad = 0, falseMiss = 0, hitBad = 0, hitMiss = 0;
  for (let j = 0; j < truth.length; j++) {
    const s = st[j];
    if (s === R.ST.OK || s === R.ST.NEAR) ok++;
    if (s === R.ST.BAD) { bad++; if (injected.has(j)) hitBad++; else falseBad++; }
    if (s === R.ST.MISS) { miss++; if (skipped.has(j)) hitMiss++; else falseMiss++; }
  }
  if (process.env.DEBUG) for (let j = 0; j < truth.length; j++) { const q = st[j]; if ((q === R.ST.BAD && !injected.has(j)) || (q === R.ST.MISS && !skipped.has(j))) console.log(name, q === R.ST.BAD ? 'BAD' : 'MISS', j, strip(truth[j]), '← سمع المحرك:', (global.HEARD[j] || ['(لا شيء)']).join(' | ')); }
  if (process.env.DEBUG2) for (const j of [...injected, ...skipped].sort((x, y) => x - y)) if (!(st[j] === R.ST.BAD || st[j] === R.ST.MISS)) console.log(name, injected.has(j) ? 'بُدِّلت' : 'تُركت', j, strip(truth[j]), 'الحالة', Object.keys(R.ST)[st[j]], '| سمع:', (global.HEARD[j] || ['-']).join(' | '));
  return { name, words: truth.length, e, ahead, behind, checks, worst, lag: lagN ? +(lagSum / lagN).toFixed(2) : 0, covered: +(ok / truth.length * 100).toFixed(1),
    falseFlags: falseBad + falseMiss, falsePer1000: +((falseBad + falseMiss) / truth.length * 1000).toFixed(2),
    injected: injected.size, caught: hitBad, skippedN: skipped.size, caughtSkip: hitMiss, ms };
}

const e = +(process.argv[2] || 0.2), suras = (process.argv.slice(3).length ? process.argv.slice(3) : ['55', '77', '1', '112', '36']).map(Number);
const mist = process.env.MISTAKES ? +process.env.MISTAKES : 0;
const rows = suras.map(s => { const raw = data.filter(a => a.sura_no === s).flatMap(words); return run('سورة ' + s, raw, e, mist); });
console.table(rows.map(r => ({ ...r, name: r.name })));
const tot = rows.reduce((a, r) => ({ w: a.w + r.words, ahead: a.ahead + r.ahead, behind: a.behind + r.behind, checks: a.checks + r.checks, ff: a.ff + r.falseFlags, inj: a.inj + r.injected + r.skippedN, caught: a.caught + r.caught + r.caughtSkip }), { w: 0, ahead: 0, behind: 0, checks: 0, ff: 0, inj: 0, caught: 0 });
console.log(`المجموع: ${tot.w} كلمة | سبق المؤشر القارئ ${tot.ahead}/${tot.checks} مرة | تأخر ${tot.behind}/${tot.checks} | أخطاء وهمية ${tot.ff} (${(tot.ff / tot.w * 1000).toFixed(2)} لكل ألف كلمة)` + (tot.inj ? ` | أخطاء حقيقية التُقط ${tot.caught}/${tot.inj}` : ''));
