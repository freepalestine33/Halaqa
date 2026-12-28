/* محرك التسميع: يتتبع القارئ في نص ورش كلمةً كلمة ويتحمّل أخطاء محرك الصوت.
 *
 * الفكرة: لا نطابق كل كلمة مسموعة مع «الكلمة التالية» فقط (فهذا يضيع حين تتكرر الكلمات بعد آية أو آيتين،
 * أو حين يخطئ المحرك في كلمة)، بل نحاذي كل ما سمعناه منذ آخر موضع مؤكد مع النص كله بأقل كلفة:
 *   تطابق كامل 0 | قريب في مخرج الحرف 0.15 | شبيه 0.2–0.55 | كلمة مختلفة 1.2
 *   كلمة زائدة (كلمة المحرك لا مقابل لها) 0.9 | كلمة متروكة 1.3 | قفز بعيد 1.8+ | رجوع للخلف 1.0+
 * فالقراءة المتتابعة أرخص دائمًا من القفز إلى موضع مشابه، ولا يقفز المؤشر إلا إذا ثبت ذلك بعدّة كلمات.
 * ملف واحد بلا اعتماد على المتصفح، ليُختبر في Node ويُدمج في الصفحة. */
(function (root) {
  'use strict';
  const INF = 1e9;
  const MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g;

  /* هيكل الحروف الساكنة: بلا تشكيل ولا علامات، وبلا ا و ي ء (فيتساهل مع المدود والهمزات وكتابة المحرك) */
  function skel(w) {
    let s = String(w || '').replace(MARKS, '').replace(/[ٱأإآءؤئ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىےۓ]/g, 'ي')
      .replace(/[^\u0621-\u064a]/g, '');
    const t = s.replace(/[اوي]/g, '');
    return t || s;
  }
  const skelC = w => skel(w).replace(/[اوي]/g, '');          // حروفه الساكنة فقط (قد تكون فارغة)
  /* حروف يخلط المحرك أو اللسان بينها كثيرًا */
  const FOLD = { 'ث': 'س', 'ص': 'س', 'ذ': 'ز', 'ظ': 'ز', 'ض': 'د', 'ط': 'ت', 'ق': 'ك', 'ح': 'ه', 'غ': 'خ', 'ع': 'ا' };
  const fold = s => s.replace(/[ثصذظضطقحغع]/g, c => FOLD[c]);

  function lev(a, b) {
    if (a === b) return 0;
    const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
    let prev = new Array(m + 1), cur = new Array(m + 1);
    for (let j = 0; j <= m; j++) prev[j] = j;
    for (let i = 1; i <= n; i++) {
      cur[0] = i;
      for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      [prev, cur] = [cur, prev];
    }
    return prev[m];
  }

  /* كلفة اعتبار الكلمة المسموعة a هي الكلمة المنتظرة b (هيكلان) */
  const memo = new Map();
  function cost(a, b) {
    if (a === b) return 0;
    const key = a + '|' + b, hit = memo.get(key); if (hit !== undefined) return hit;
    let c;
    if (fold(a) === fold(b)) c = 0.15;
    else {
      const L = Math.max(a.length, b.length), d = lev(a, b), nd = d / L;
      if (L <= 2) c = d <= 1 && a[0] === b[0] ? 0.7 : 1.2;
      else if (nd <= 0.34) c = 0.2 + nd;
      else c = Math.min(1.2, 0.6 + nd);
    }
    if (memo.size > 50000) memo.clear();
    memo.set(key, c); return c;
  }

  /* تجهيز النص المنتظر: raw = كلمات ورش بعلاماتها. أي كلمة بلا حروف تُهمل (علامات وقف منفردة) */
  function prepare(raw) {
    const sk = raw.map(skel), n = raw.length;
    const byKey = new Map();
    const add = (k, j) => { let a = byKey.get(k); if (!a) byKey.set(k, a = []); a.push(j); };
    for (let j = 0; j < n; j++) { add(sk[j], j); const f = fold(sk[j]); if (f !== sk[j]) add('~' + f, j); }
    const P = { n, raw, sk, byKey, merged: new Array(n) };
    P.merge = j => P.merged[j] || (P.merged[j] = mergeForms(raw, sk, j));
    P.cands = w => { const a = byKey.get(w), b = byKey.get('~' + fold(w)); return a && b ? a.concat(b) : (a || b || []); };
    return P;
  }

  /* صور نطق الكلمتين j و j+1 موصولتين، كما يكتبهما محرك الصوت ككلمة واحدة */
  const MK = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/;
  function letters(w) { const o = []; for (const c of w) { if (MK.test(c)) { if (o.length) o[o.length - 1].m += c; } else o.push({ c, m: '' }); } return o; }
  function mergeForms(raw, sk, j) {
    const out = [sk[j] + sk[j + 1]];
    const la = letters(raw[j]), lb = letters(raw[j + 1]);
    if (!la.length || !lb.length) return out;
    const last = la[la.length - 1], first = lb[0], pre2 = skelC(la.slice(0, -1).map(x => x.c).join(''));
    // الإدغام: أول حرف في الكلمة التالية عليه شدّة وآخر حرف في الأولى بلا حركة (مَن يَّقُولُ ← «ميقول»، أَن يَّضْرِبَ ← «أيضرب»)
    if (first.m.includes('\u0651') && !/[\u064e\u064f\u0650\u064b-\u064d\u0656\u0657\u065e]/.test(last.m) && !/^[ٱا]$/.test(last.c)) out.push(pre2 + sk[j + 1]);
    // الإقلاب: نون عليها ميم صغيرة قبل الباء (مِنۢ بَعْدِ) تُنطق ميمًا
    if (last.c === 'ن' && last.m.includes('\u06e2') && first.c === 'ب') out.push(pre2 + 'م' + sk[j + 1]);
    return out;
  }

  /* المحاذاة: hyp = الكلمات المسموعة، o.base = آخر موضع مؤكد (null إذا لم نعرف أين يقرأ بعد) */
  function align(P, hyp, o) {
    o = o || {};
    const n = P.n, hs = hyp.map(skel), m = hs.length, interim = !!o.interim;
    const located = o.base != null, base = located ? o.base : 0;
    const al = o.alias, cst = (w, e) => al && al.size && al.has(w + '|' + e) ? 0.1 : cost(w, e);   // ما تعلّمناه من جهاز القارئ: «كلمة يكتبها جهازه هكذا دائمًا»
    const lo = located ? Math.max(0, base - (o.back == null ? 300 : o.back)) : 0;
    const hi = located ? Math.min(n, base + (o.fwd == null ? 140 : o.fwd) + m) : n;
    const W = hi - lo + 1, N = (m + 1) * W;
    const f = new Float64Array(N).fill(INF), bp = new Int32Array(N).fill(-1), op = new Uint8Array(N);
    // op: 1 تطابق/إبدال، 2 دمج كلمتين، 3 تقسيم، 4 كلمة متروكة، 5 كلمة زائدة، 6 قفز
    const OP = { M: 1, MM: 2, SP: 3, D: 4, I: 5, J: 6 };
    const relax = (ni, nj, c, from, code) => { const k = ni * W + nj; if (c < f[k]) { f[k] = c; bp[k] = from; op[k] = code; } };
    if (located) f[base - lo] = 0; else for (let j = 0; j < W; j++) f[j] = 0.0005 * j;   // بلا موضع معروف: نفضّل البداية

    for (let i = 0; i <= m; i++) {
      const w = i < m ? hs[i] : '', last = interim && i === m - 1;
      for (let jj = 0; jj < W; jj++) {
        const cur = f[i * W + jj]; if (cur >= INF) continue;
        const j = lo + jj, from = i * W + jj;
        if (j < hi) relax(i, jj + 1, cur + (P.sk[j].length <= 2 ? 0.8 : 1.3), from, OP.D);          // كلمة متروكة
        if (i >= m) continue;
        if (j < n) {
          let c;
          if (last) c = P.sk[j].startsWith(w) ? 0.05 : Math.min(cst(w, P.sk[j]), 0.5) * 0.6;           // آخر كلمة مؤقتة قد تكون ناقصة
          else c = cst(w, P.sk[j]);
          relax(i + 1, jj + 1, cur + c, from, OP.M);
          if (j + 1 < n && w.length >= 3) {                                                            // كلمتان جمعهما المحرك
            for (const f2 of P.merge(j)) { if (f2 === w) { relax(i + 1, jj + 2, cur + 0.15, from, OP.MM); break; } if (w.length >= 5 && Math.abs(f2.length - w.length) <= 1 && lev(f2, w) <= 1) relax(i + 1, jj + 2, cur + 0.5, from, OP.MM); }
          }
          if (i + 1 < m) {                                                                              // كلمة قسّمها المحرك إلى اثنتين
            const jn = w + hs[i + 1];
            if (jn === P.sk[j]) relax(i + 2, jj + 1, cur + 0.15, from, OP.SP);
            else if (jn.length >= 4 && lev(jn, P.sk[j]) <= 1) relax(i + 2, jj + 1, cur + 0.5, from, OP.SP);
          }
        }
        relax(i + 1, jj, cur + (last ? 0.1 : (j > 0 && w === P.sk[j - 1] ? 0.25 : 0.9)), from, OP.I);   // كلمة زائدة أو إعادة لما قبلها
        if (!last && w.length >= 3) {                                                                  // قفز أو رجوع إلى موضع آخر
          for (const j2 of P.cands(w)) {
            if (j2 < lo || j2 >= hi) continue;
            const d = j2 - j; if (d >= 0 && d <= 3) continue;
            const c0 = cst(w, P.sk[j2]); if (c0 > 0.2) continue;
            const jc = d < 0 ? 1.0 + 0.012 * -d : 1.8 + 0.04 * d;
            relax(i + 1, j2 - lo + 1, cur + jc + c0, from, OP.J);
          }
        }
      }
    }
    let best = -1, bc = INF;
    for (let jj = 0; jj < W; jj++) { const c = f[m * W + jj] + 1e-6 * jj; if (c < bc) { bc = c; best = jj; } }
    if (best < 0) return { end: located ? base : 0, cost: INF, ops: [], pos: [], m };
    // نستخرج المسار
    const ops = []; let k = m * W + best;
    while (bp[k] >= 0) {
      const pk = bp[k], i = Math.floor(pk / W), jj = pk % W, ni = Math.floor(k / W), nj = k % W;
      ops.push({ t: op[k], i, j: lo + jj, ni, nj: lo + nj, c: f[k] - f[pk] });
      k = pk;
    }
    ops.reverse();
    // pos[i] = الموضع المنتظر بعد استهلاك i كلمة مسموعة
    const pos = new Array(m + 1).fill(null); pos[0] = located ? base : (ops.length ? ops[0].j : 0);
    for (const x of ops) if (x.ni > x.i) pos[x.ni] = x.nj;
    for (let i = 1; i <= m; i++) if (pos[i] == null) pos[i] = pos[i - 1];
    return { end: lo + best, cost: bc, ops, pos, m, OP };
  }

  /* هل آخر كلمة مسموعة جزء من كلمة لم تكتمل بعد؟ (يعرض الواجهة تقدّم الحروف داخل الكلمة) */
  function interimPartial(op, m, P, lw) {
    if (!op || op.t !== 1 || op.ni !== m || !lw) return false;
    const e = P.sk[op.j]; return !!e && e.length > lw.length && e.startsWith(lw);
  }
  /* حالات الكلمة المنتظرة بعد المحاذاة */
  const ST = { NONE: 0, OK: 1, NEAR: 2, UNSURE: 3, BAD: 4, MISS: 5, PASS: 6 };

  /* المتتبّع: يستقبل نتائج المحرك المتراكمة (كل الجمل منذ بدء الجلسة) ويحدّث الحالات.
   * results = [{ alts:[{t:'نص', c:ثقة}], final:true|false }] */
  class Tracker {
    constructor(raw, opts) {
      opts = opts || {};
      this.P = prepare(raw);
      this.n = raw.length;
      this.st = new Uint8Array(this.n);
      this.base = opts.start == null ? null : opts.start;     // آخر موضع مؤكد
      this.located = this.base != null;
      this.seen = new Uint8Array(this.n);
      this.segs = [];                                        // لكل نتيجة: كم كلمة اعتُمدت منها
      this.finalDone = 0;
      this.prevWords = null;
      this.view = { cur: this.base || 0, ratio: 0, tent: new Map(), locked: this.located, hi: 0 };
      this.errors = 0;
      this.alias = opts.alias instanceof Set ? opts.alias : new Set();   // «ما يسمعه جهاز القارئ|الكلمة الصحيحة»
      this.heard = new Map();                                // آخر ما سمعه المحرك مكان الكلمة j حين عُدّت مختلفة
      this.hist = [];                                        // آخر نسخ مؤقتة لكل نتيجة (تُضاف بدائلَ عند انتهائها)
      this.hi = this.base || 0;                              // أبعد موضع بلغه القارئ (لا يتراجع عند إعادة آية)
      this.pend = new Map();                                 // كلمات مشتبه بها ينقصها تأكيد ما بعدها: j → 'B' (بدّل) أو 'M' (ترك)
    }
    newSession() { this.segs = []; this.finalDone = 0; this.prevWords = null; this.hist = []; }
    /* القارئ أكّد أن كلمة j صحيحة: نتذكر ما كتبه جهازه مكانها فلا نعدّه خطأً بعد الآن. يُرجع المفتاح للحفظ */
    learn(j) { const h = this.heard.get(j); if (!h || h === this.P.sk[j]) return null; const k = h + '|' + this.P.sk[j]; this.alias.add(k); return k; }
    setBase(p) { this.base = p; this.located = true; }
    words(t) { return String(t || '').split(/\s+/).filter(x => skel(x)); }

    /* يطبّق نتيجة محاذاة على الحالات المؤكدة. upTo = عدد الكلمات المسموعة التي تُعتمد (الباقي مؤقت) */
    commit(a, hyp, upTo, conf, others, soft) {
      const P = this.P; let matched = 0;
      const mt = a.ops.filter(x => (x.t === 1 && x.c < 0.6 || x.t === 6) && x.ni <= upTo).length;
      if (!this.located && mt < 2) return false;                // لم نتأكد من موضعه بعد
      const ops = a.ops.filter(x => x.t === 4 ? x.i < upTo : x.ni <= upTo);
      // الكلمات المتروكة تُعتمد فقط إذا تلتها كلمتان مطابقتان داخل المقطع المعتمد
      const goodAfter = idx => { let c = 0; for (let q = idx + 1; q < ops.length; q++) { const o = ops[q]; if ((o.t === 1 && o.c < 0.6) || o.t === 2 || o.t === 3 || o.t === 6) c++; if (c >= 2) return true; } return false; };
      ops.forEach((x, idx) => {
        if (x.t === 1) {
          const j = x.j; if (j >= this.n) return;
          if (x.c < 0.1) { this.st[j] = ST.OK; matched++; }
          else if (x.c < 0.6) { this.st[j] = x.c < 0.17 ? ST.OK : ST.NEAR; matched++; }
          else {                                                  // كلمة مختلفة
            if (hyp[x.i] != null) this.heard.set(j, skel(hyp[x.i]));
            const base0 = !soft && (conf == null || conf >= 0.45) && P.sk[j].length >= 3 && x.c >= 1.0;   // الحكم بالخطأ للنتيجة النهائية فقط
            const rescued = others && others.some(s => s.has(j));  // بديل آخر من المحرك يطابقها: لا نتهم القارئ
            const confident = base0 && goodAfter(idx);
            this.st[j] = confident && !rescued ? ST.BAD : ST.UNSURE;
            if (base0 && !confident && !rescued) this.pend.set(j, 'B');   // ننتظر الجملة التالية لتؤكد أن القارئ تابع بعدها
          }
        } else if (x.t === 6) {
          if (x.nj - 1 < this.n) { this.st[x.nj - 1] = ST.OK; matched++; }
          // قفز للأمام: الكلمات التي تجاوزها ولم يقرأها من قبل تُعدّ متروكة (يُحكم بذلك في النتيجة النهائية بعد تأكّد ما بعدها)
          const to = x.nj - 1; if (to - x.j > 0 && to - x.j <= 120 && x.j >= 0) for (let q = x.j; q < to && q < this.n; q++) {
            if (this.st[q] === ST.OK || this.st[q] === ST.NEAR) continue;
            this.st[q] = !soft && P.sk[q].length >= 3 && goodAfter(idx) && (conf == null || conf >= 0.45) ? ST.MISS : ST.PASS;
          }
        } else if (x.t === 2) { this.st[x.j] = ST.OK; if (x.j + 1 < this.n) this.st[x.j + 1] = ST.OK; matched++; }
        else if (x.t === 3) { this.st[x.j] = ST.OK; matched++; }
        else if (x.t === 4) {
          const j = x.j; if (j >= this.n) return;
          if (this.st[j] === ST.OK || this.st[j] === ST.NEAR) return;
          const base0 = !soft && P.sk[j].length >= 3 && (conf == null || conf >= 0.45);
          this.st[j] = base0 && goodAfter(idx) ? ST.MISS : ST.PASS;
          if (base0 && !goodAfter(idx)) this.pend.set(j, 'M');
        }
      });
      this.base = a.pos[upTo]; this.located = true; if (this.base > this.hi) this.hi = this.base;
      if (!soft) this.resolvePending();
      return true;
    }
    /* كلمة مشتبه بها صارت مؤكدة إذا تلتها كلمتان مقروءتان صحيحتين؛ وتسقط الشبهة إن ابتعد الموضع دون تأكيد */
    resolvePending() {
      const good = q => q === ST.OK || q === ST.NEAR;
      for (const [j, k] of [...this.pend]) {
        const a1 = j + 1 >= this.n || good(this.st[j + 1]), a2 = j + 2 >= this.n || good(this.st[j + 2]);
        if (j + 1 < this.n && a1 && a2 && (this.st[j] === ST.UNSURE || this.st[j] === ST.PASS)) { this.st[j] = k === 'B' ? ST.BAD : ST.MISS; this.pend.delete(j); }
        else if ((this.base != null && this.base > j + 6) || (this.st[j] !== ST.UNSURE && this.st[j] !== ST.PASS)) this.pend.delete(j);
      }
    }
    okSet(a) { const s = new Set(); for (const x of a.ops) { if (x.t === 6) s.add(x.nj - 1); else if (x.t === 1 && x.c < 0.6) s.add(x.j); else if (x.t === 2) { s.add(x.j); s.add(x.j + 1); } else if (x.t === 3) s.add(x.j); } return s; }

    update(results) {
      const P = this.P, v = this.view;
      // 1) الجمل المنتهية: نعتمدها مرة واحدة، ونختار أفضل بدائل المحرك
      for (let r = this.finalDone; r < results.length; r++) {
        const res = results[r]; if (!res.final) break;
        const seg = this.segs[r] || (this.segs[r] = { used: 0 });
        let best = null;
        const cands = [];
        const extra = (this.hist[r] || []).filter(t => !res.alts.some(a => a.t === t)).map(t => ({ t, c: null, extra: true }));   // ما سمعه المحرك أثناء النطق قد يصحّح نسخته النهائية
        const alts = res.alts.concat(extra);
        for (const alt of alts) {
          let hyp = this.words(alt.t); hyp = this.dedupe(hyp, r);
          if (seg.start == null) hyp = hyp.slice(seg.used);       // لم يُثبَّت شيء من هذه الجملة: نبدأ من الموضع الحالي
          const a = align(P, hyp, { base: seg.start == null ? this.base : seg.start, interim: false, alias: this.alias });
          cands.push({ a, hyp, c: alt.c, extra: alt.extra });
          if (!alt.extra && (!best || a.cost < best.a.cost - 1e-9)) best = cands[cands.length - 1];   // النسخ المؤقتة تنقذ الكلمات فقط ولا تُختار أساسًا
        }
        if (best && best.hyp.length) {
          const others = cands.filter(x => x !== best).map(x => this.okSet(x.a));
          this.commit(best.a, best.hyp, best.hyp.length, best.c, others);
        }
        this.prevWords = this.words((best && alts[cands.indexOf(best)] || alts[0]).t);
        this.finalDone = r + 1;
      }
      // 2) الجملة الجارية: محاذاة مؤقتة تتحدث مع كل كلمة، وتُعتمد منها المقدمة المستقرة
      v.tent = new Map(); v.ratio = 0; v.hi = this.hi;
      const act = results.length > this.finalDone ? results[results.length - 1] : null;
      if (act && !act.final) {
        const r = results.length - 1, seg = this.segs[r] || (this.segs[r] = { used: 0 });
        this.hist[r] = act.alts.map(a => a.t);
        let hyp = this.words(act.alts[0].t); hyp = this.dedupe(hyp, r); hyp = hyp.slice(seg.used);
        if (hyp.length) {
          let a = align(P, hyp, { base: this.base, interim: true, alias: this.alias });
          if (hyp.length > 14 && (this.located || a.ops.filter(x => x.t === 1 && x.c < 0.6).length >= 3)) {   // مقدمة مستقرة: نعتمدها ونُبقي آخر 6 كلمات مؤقتة
            const k = hyp.length - 6;
            const b0 = this.base;
            if (this.commit(a, hyp, k, act.alts[0].c, null, true)) { if (seg.start == null) seg.start = b0; seg.used += k; hyp = hyp.slice(k); a = align(P, hyp, { base: this.base, interim: true, alias: this.alias }); }
          }
          const good = x => (x.t === 1 && x.c < 0.6) || x.t === 6;
          const lockedNow = this.located || a.ops.filter(good).length >= 2;
          if (lockedNow) {
            const lw = skel(hyp[hyp.length - 1]);
            const lastOp = a.ops.filter(x => x.t !== 4).pop();
            let partial = -1;
            if (interimPartial(lastOp, hyp.length, P, lw)) partial = lastOp.j;
            for (const x of a.ops) {
              if (x.t === 1 && x.j < this.n) { if (x.j !== partial) v.tent.set(x.j, x.c < 0.6 ? 1 : 3); }
              else if (x.t === 6) v.tent.set(x.nj - 1, 1);
              else if (x.t === 2) { v.tent.set(x.j, 1); v.tent.set(x.j + 1, 1); }
              else if (x.t === 3) v.tent.set(x.j, 1);
            }
            if (partial >= 0) { v.curWord = partial; v.ratio = Math.min(0.95, lw.length / P.sk[partial].length); } else { v.curWord = a.end; v.ratio = 0; }
            v.cur = a.end; v.locked = true;
          }
        }
      }
      if (!act || act.final) { v.cur = this.base == null ? 0 : this.base; v.curWord = v.cur; }
      return v;
    }

    /* يزيل من أول الجملة كلمات الجملة السابقة إن كررها المحرك (خلل معروف في Chrome على أندرويد) */
    dedupe(hyp, r) {
      const p = this.prevWords; if (!p || r === 0 || p.length < 3 || hyp.length <= p.length) return hyp;
      for (let i = 0; i < p.length; i++) if (skel(p[i]) !== skel(hyp[i])) return hyp;
      return hyp.slice(p.length);
    }
  }

  const api = { skel, skelC, fold, lev, cost, prepare, align, Tracker, ST };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Recite = api;
})(typeof self !== 'undefined' ? self : this);
