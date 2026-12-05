// Flow test for 2.0: tour → Pad → square → session → Lees → Grote Markt → Gebruik → Woorden/Kaarten
// → Naslag search → backup / restore (a 1.5 backup too) → saved across reload. Fails on any page error.
// Screenshots go to $SHOTS when it is set.
const {openApp} = require('./page');
const fs = require('fs'); const path = require('path');
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, {recursive: true});
const fails = []; const ok = (cond, msg) => { if (!cond) fails.push(msg); console.log((cond ? '  ok   ' : '  FAIL ') + msg); };
(async () => {
  const {p, errs, close} = await openApp();
  const shot = async (n, pg = p) => { if (SHOTS) await pg.screenshot({path: path.join(SHOTS, n + '.png')}); };
  ok(await p.evaluate(() => typeof window.claude === 'undefined' && !document.documentElement.outerHTML.includes('window.claude')), 'no window.claude in the page');

  // first run: the welcome screen (restore or start new), then the tour, then Pad
  ok(!!(await p.$('#welcome #mig-go')) && !(await p.$('#tour')), 'first run offers "Zet je back-up uit de oude app terug"'); await shot('00_welcome');
  await p.click('#mig-new'); await p.waitForTimeout(150);
  ok(!!(await p.$('#tour')), '"Ik begin nieuw" starts the tour'); await shot('01_tour');
  await p.click('[data-act=tour-end]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => TAB === 'pad' && !!document.querySelector('#world')), 'Pad with the world map'); await shot('02_pad');

  // Documenten voor Claude: the generator writes exactly praten-project/*.md (no own words yet)
  await p.evaluate(() => loadDict());
  const cutWb = t => t.split('\n## Woordenboek ·')[0].replace(/\n*$/, '\n'); // the woordenboek part depends on own words: report.js checks the whole file
  const docs = await p.evaluate(() => Object.fromEntries(Object.keys(DOCS).map(n => [n, DOCS[n]()])));
  // Woorden.md in the repo also lists the imported set "Mijn woorden 1" (report.js checks that part)
  const docFile = n => { const t = fs.readFileSync(path.join(require('./page').ROOT, 'praten-project', n), 'utf8'); return n === 'Woorden.md' ? cutWb(t.split('\n## Set ·')[0]) : t; };
  for (const n of Object.keys(docs)) ok((n === 'Woorden.md' ? cutWb(docs[n]) : docs[n]) === docFile(n), `${n} generated from the app matches praten-project/${n}`);

  // the maps: no road crosses another, none runs over a square, every road meets a square at the middle of a side
  const mp = await p.evaluate(() => {
    const check = (roads, sqs) => { const inSq = (x, y, m) => sqs.some(q => { const [cx, cy] = sqCenter(q); return Math.abs(x - cx) < q.h * TS - m && Math.abs(y - cy) < q.h * TS - m; });
      const own = roads.map(pts => new Set(pts.filter(([x, y]) => !sqs.some(q => { const [cx, cy] = sqCenter(q); return Math.abs(x - cx) < q.h * TS + 8 && Math.abs(y - cy) < q.h * TS + 8; })).map(([x, y]) => Math.round(x / 4) + ',' + Math.round(y / 4))));
      let cross = 0; for (let i = 0; i < own.length; i++) for (let j = i + 1; j < own.length; j++) cross += [...own[i]].filter(k => own[j].has(k)).length;
      return {cross, over: roads.reduce((a, pts) => a + pts.filter(([x, y]) => inSq(x, y, 2)).length, 0)}; };
    if (!WORLD) buildWorld(); const w = check(WORLD.roads, WORLD.squares);
    const towns = UNITS.filter(u => u.built).map(u => { const t = buildTown(u.id); return check(t.roads, t.squares); });
    const ends = WROADS.every((r, k) => { const a = WORLD.roads[k][0], b = WORLD.roads[k][WORLD.roads[k].length - 1], A = sqSide(WSQ[r.from], r.out), B = sqSide(WSQ[r.to], r.in); return Math.hypot(a[0] - A[0], a[1] - A[1]) < 1 && Math.hypot(b[0] - B[0], b[1] - B[1]) < 1; });
    return {w, towns, ends, kinds: [...new Set(WROADS.map(r => r.kind))].sort().join(',')}; });
  ok(mp.w.cross === 0 && mp.w.over === 0 && mp.towns.every(t => t.cross === 0 && t.over === 0) && mp.ends, 'maps: no road crosses another or runs over a square; roads meet squares at the middle of a side');
  ok(mp.kinds === 'L,curve,line', 'world map mixes straight roads, 90° turns and curves');
  const rideT = await p.evaluate(async () => { PAD.lvl = 'arc'; render(); await new Promise(r => setTimeout(r, 100)); const t0 = performance.now(); const seen = new Set();
    const pr = ride(WORLD.legs[3].slice()); const iv = setInterval(() => seen.add(/scale\(-/.test($('#hero').getAttribute('transform')) ? 'left' : 'right'), 50); await pr; clearInterval(iv); return {ms: Math.round(performance.now() - t0), seen: [...seen].sort().join(',')}; });
  ok(rideT.seen.includes('left') && rideT.ms < 1800, `the cyclist faces left when riding left, and rides a road in ${rideT.ms} ms`);

  // reload: opens in Scroll by default, state saved in edz.v2 (800 ms debounce, flushed on pagehide)
  await p.waitForTimeout(900);
  ok(await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('edz.v2') || 'null'); return !!(s && s.v === 3 && s.coach.tour); }), 'state saved in localStorage edz.v2 with v 3');
  await p.reload(); await p.waitForTimeout(700);
  ok(!!(await p.$('#feed')) && !(await p.$('#tour')), 'second start opens Scroll, no tour');
  await p.evaluate(() => closeFeed());

  // a square: Ontdek → Oefen session, answering everything correctly
  await p.evaluate(() => { S.settings.test = true; S.coach = {tour: 1, pad: 1, town: 1, square: 1, lees: 1, markt: 1, plan: 1, woorden: 1, naslag: 1, cards: 1, ontdek: 1}; TAB = 'pad'; PAD.lvl = 'sq'; PAD.q = 'u1q1'; PAD.u = 'u1'; render(); });
  await shot('03_square');
  await p.evaluate(() => startStep('u1q1', 'ontdek')); await p.waitForTimeout(200);
  ok(!!(await p.$('#lesson')), 'Ontdek lesson opens'); await shot('04_lesson');
  await p.click('[data-act="lesson-done"]'); await p.waitForTimeout(200);
  const answerAll = () => p.evaluate(() => { for (let i = 0; i < 200; i++) { if (!SES || SES.finished) break; const st = SES.steps[SES.i]; if (!st) { sesRender(); break; } if (st.intro) { sesNext(); continue; } const ex = SES.ex; if (ex.type === 'order') ex.type = 'type'; submitAnswer(ex.answer); sesNext(); } return SES && SES.finished; });
  ok(await answerAll(), 'Oefen session runs to the end'); await shot('05_session_end');
  ok(await p.evaluate(() => (S.sq.u1q1.steps.oefen || 0) >= 80), 'Oefen checkpoint stored');
  // 2.18: below 80% the guild house stays grey and the plein shows the best attempt for Oefen and Gebruik
  const bt = await p.evaluate(() => { const ss = sqstate('u1q2'); const keep = JSON.stringify(ss); ss.tried = {oefen: 60, luister: 55}; ss.best = {spreken: 44, schrijven: 30, lees: 0};
    const h = viewSquare('u1q2'); const tmp = document.createElement('div'); tmp.innerHTML = h;
    const line = st => (tmp.querySelector(`.tapline[data-step=${st}]`) || {}).textContent || ''; const r = {oefen: line('oefen'), gebruik: line('gebruik'), luister: line('luister'), lees: line('lees'), ontdek: line('ontdek')};
    S.sq.u1q2 = JSON.parse(keep); return r; });
  ok(bt.oefen.includes('Oefen · beste poging 60% · 80% nodig') && bt.gebruik.includes('Gebruik · beste poging 44% · 80% nodig') && bt.luister.includes('Luister · beste poging 55% · 80% nodig') && bt.lees.includes('Lees · beste poging 0% · 80% nodig') && !bt.ontdek.includes('beste poging'), 'a guild house below 80% shows its best attempt (Oefen, Luister, Lees, Gebruik; also 0%)');
  // 2.22: a tried guild house below 80% gets the white dotted flag, on the plein and on the stad map; none on untried or gehaald ones
  const tf = await p.evaluate(() => { const ss = sqstate('u1q2'); const keep = JSON.stringify(ss); ss.tried = {oefen: 60}; ss.best = {schrijven: 44, lees: 0};
    const box = h => { const d = document.createElement('div'); d.innerHTML = `<svg>${h}</svg>`; return d; };
    const pl = box(squareOverlay('u1q2')), town = box(townOverlay('u1'));
    const r = {plein: pl.querySelectorAll('.tried').length, stad: town.querySelectorAll(`[data-q=u1q2] .tried`).length, other: town.querySelectorAll(`[data-q=u1q1] .tried`).length,
      label: pl.querySelector('[data-step=gebruik]').getAttribute('aria-label'), legend: progressLegend().includes('stippelvlag')};
    ss.steps.oefen = 85; r.passed = box(squareOverlay('u1q2')).querySelectorAll('.tried').length;
    S.sq.u1q2 = JSON.parse(keep); return r; });
  ok(tf.plein === 3 && tf.stad === 3 && tf.other === 0 && tf.passed === 2 && tf.label === 'Gebruik, geprobeerd' && tf.legend, 'a tried guild house below 80% shows the dotted flag on the plein and the stad map, also at 0% (' + JSON.stringify(tf) + ')');
  await p.evaluate(() => closeSession());
  // 2.23: a wrong question comes back at most twice more, a session grows by at most 10; the counter counts them all and
  // never runs past its total; the end shows every wrong question with its correction
  const rq = await p.evaluate(() => { const keys = SQ.u1q1.sents.concat(SQ.u1q2.sents).slice(0, 8).map(id => 's:' + id + ':tr'); const snap = JSON.stringify(S.items);
    const run = (ks, rightOnRetry) => { startSession({keys: ks, intros: false}); const counts = [];
      for (let i = 0; i < 60 && !SES.finished; i++) { const st = SES.steps[SES.i]; if (!st) { sesRender(); break; } counts.push($('#ses-count').textContent);
        submitAnswer(st.retry && rightOnRetry ? SES.ex.answer : 'xxx qqq'); sesNext(); }
      const nums = counts.map(c => c.split(' / ').map(Number)); const rv = Array.from(document.querySelectorAll('#ses-body .sesrev .rv'));
      const r = {steps: SES.steps.length, over: nums.some(([n, t]) => n > t), maxTotal: Math.max(...nums.map(x => x[1])), last: counts[counts.length - 1], rev: rv.length,
        later: rv.filter(x => /later juist/.test(x.textContent)).length, juist: rv.every(x => /Juist:/.test(x.textContent))}; closeSession(); return r; };
    const three = run(keys.slice(0, 3), false), eight = run(keys, false), fixed = run(keys.slice(0, 2), true);
    S.items = JSON.parse(snap); return {three, eight, fixed}; });
  ok(rq.three.steps === 9 && rq.three.last === '9 / 9' && !rq.three.over && rq.eight.steps === 18 && rq.eight.maxTotal === 18 && !rq.eight.over && rq.fixed.steps === 4 && rq.fixed.last === '4 / 4',
    'Herhalen counter: a wrong question repeats at most twice more, at most 10 extra per session, the counter never passes its total (' + JSON.stringify(rq) + ')');
  ok(rq.three.rev === 3 && rq.three.juist && rq.eight.rev === 8 && rq.fixed.rev === 2 && rq.fixed.later === 2, 'the end of a session lists every wrong question once with its correction (and "later juist" when a repeat was right)');
  // an older mistake without context takes the situation from the opdracht it came from
  const oc = await p.evaluate(() => { const keepT = S.talks.slice(); S.talks.unshift({id: 't-x', src: 'claude', date: '2026-10-10', modus: 'opdracht', title: 'De weg vragen', q: 'u1q2', msgs: []});
    S.fix.fold = {wrong: 'Wet jij welke tram mag ik nemen?', right: 'Weet u welke tram ik moet nemen?', why: 'x', type: 'word order', src: 'opdracht', date: '2026-10-10', plan: 'u7q2'};
    S.fix.fnone = {wrong: 'Ik heb gaan.', right: 'Ik ben gegaan.', why: 'x', type: 'verb form', src: 'dagboek', date: '2025-01-01', plan: null};
    const a = makeEx('c:fold:fix').prompt, b = makeEx('c:fnone:fix').prompt; delete S.fix.fold; delete S.fix.fnone; S.talks = keepT;
    return {a: /fixctx/.test(a) && a.includes(esc(sceneOf('u1q2').role)), b: !/fixctx/.test(b)}; });
  ok(oc.a && oc.b, 'an older mistake without context gets the scene of its opdracht (role and goal); none when nothing is known');
  // 2.26: two opdrachten that day: the one on the mistake's plein, or none at all (never the wrong one); a mistake saved with a report keeps its conversation
  const oc2 = await p.evaluate(() => { const keepT = S.talks.slice(); const ctx = q => esc(sceneOf(q).role);
    S.talks.unshift({id: 't-a', src: 'claude', date: '2026-10-14', modus: 'opdracht', title: 'Planten kopen', q: 'u2q1', msgs: []}, {id: 't-b', src: 'claude', date: '2026-10-14', modus: 'opdracht', title: 'Afspreken', q: 'u2q2', msgs: []});
    const mk = plan => ({wrong: 'Heb jij een zakje?', right: 'Hebt u een zakje?', why: 'x', type: 'word choice', src: 'opdracht', date: '2026-10-14', plan});
    S.fix.f1 = mk('u27q1'); S.fix.f2 = mk('u2q1'); S.fix.f3 = {...mk('u27q1'), talk: 't-a'};
    const r = {none: !/fixctx/.test(makeEx('c:f1:fix').prompt), plan: makeEx('c:f2:fix').prompt.includes(ctx('u2q1')) && !makeEx('c:f2:fix').prompt.includes(ctx('u2q2')), linked: makeEx('c:f3:fix').prompt.includes(ctx('u2q1'))};
    ['f1', 'f2', 'f3'].forEach(k => delete S.fix[k]); S.talks = keepT; return r; });
  ok(oc2.none && oc2.plan && oc2.linked, 'an older mistake never borrows the wrong conversation: two that day and none on its plein gives no situation (' + JSON.stringify(oc2) + ')');
  ok(await p.evaluate(() => nextStep('u1q1') === 'lees'), 'after Oefen the next guild house (and the cyclist) is Lees, not Luister');

  // Lees: five questions, 4 of 5 is gehaald, the speaker can stop the reading
  await p.evaluate(() => { const fake = {speaking: false, speak(u) { this.u = u; }, cancel() { if (this.u && this.u.onend) { const u = this.u; this.u = null; u.onend(); } }, getVoices: () => []};
    Object.defineProperty(window, 'speechSynthesis', {value: fake, configurable: true}); });
  await p.evaluate(() => { PAD.lvl = 'sq'; PAD.q = 'u7q1'; PAD.u = 'u7'; render(); startStep('u7q1', 'lees'); }); await p.waitForTimeout(200);
  ok(await p.evaluate(() => $$('#read [id^=rq-]').length === 5), 'Lees shows five questions');
  await p.click('#read .speak'); const playing = await p.evaluate(() => $('#read .speak').classList.contains('playing') && $('#read .speak').getAttribute('aria-label') === 'Stop');
  await p.click('#read .speak'); const stopped = await p.evaluate(() => !$('#read .speak').classList.contains('playing') && !speechSynthesis.u);
  ok(playing && stopped, 'Lees: the speaker turns into a stop button while it reads; tapping it again stops the reading');
  await p.evaluate(() => READ.u7q1.qs.forEach((q, i) => readAnswer(i, i === 4 ? (q.a + 1) % 3 : q.a))); await shot('06_read');
  ok(await p.evaluate(() => S.sq.u7q1.steps.lees === 80 && /gehaald/.test($('#read-end').textContent)), 'Lees: 4 of 5 right is gehaald (80%)');
  await p.click('[data-act=read-close]');

  // 2.6 woordenboek: a word without a card opens a filled-in card; one tap adds it
  await p.evaluate(() => loadDict()); await p.evaluate(() => { PAD.lvl = 'sq'; PAD.q = 'u3q3'; PAD.u = 'u3'; render(); startStep('u3q3', 'lees'); }); await p.waitForTimeout(200);
  await p.click('#read [data-act=word-look][data-w=citroenen]'); await p.waitForTimeout(200);
  const dc = await p.evaluate(() => ({w: ($('.sheet .wc-word') || {}).textContent, pill: !!$('.sheet .dictpill'), add: !!$('#dc-add')})); await shot('06b_woordenboek');
  await p.click('#dc-add'); await p.waitForTimeout(150);
  const dadd = await p.evaluate(() => { const c = Object.values(S.custom).find(x => x.w === 'citroen'); return c && c.g === 'de' && c.pl === 'citroenen' && c.src === 'woordenboek' && !!S.items['w:' + c.id + ':rec']; });
  await p.click('#read [data-act=word-look][data-w=citroenen]'); await p.waitForTimeout(200);
  const again = await p.evaluate(() => !$('#dc-add') && /mijn woord/.test($('.sheet').textContent)); await p.evaluate(() => closeSheet());
  ok(/citroen/.test(dc.w) && dc.pill && dc.add && dadd && again, 'woordenboek: tapping "citroenen" in Lees opens "de citroen" filled in; one tap adds it to my words and Herhalen; tapping again shows my card');
  const form = await p.evaluate(() => new Promise(res => { wordForm(null, ''); const i = $('#nw-w'); i.value = 'kast'; i.dispatchEvent(new Event('input', {bubbles: true}));
    setTimeout(() => { res({d: $('#nw-d').value, pl: $('#nw-pl').value, het: $('input[name=nw-g]:checked').value, note: !!$('#nw-dict')}); closeSheet(); }, 600); }));
  ok(form.d && form.pl === 'kasten' && form.het === 'de' && form.note, 'Nieuw woord: typing "kast" fills in the card from the woordenboek');
  const miss = await p.evaluate(() => { lookupWord('xyzzyq'); const t = $('.sheet').textContent; closeSheet(); return /niet in het woordenboek/.test(t) && /Claude/.test(t); });
  ok(miss, 'a word that is not in the woordenboek either: the sheet says so and offers the question for Claude');
  await p.evaluate(() => { const o = $('#read'); if (o) closeOverlay('read'); });

  // Scroll: the listening card asks what the sentence means; every card has a clear label
  const lis = await p.evaluate(() => { const c = {kind: 'l', s: SENT.find(x => x.id === 'u1s2'), fid: 'ftest'}; FC.ftest = c;
    const sec = document.createElement('section'); sec.className = 'fcard'; sec.dataset.fid = 'ftest'; sec.innerHTML = fcardHTML(c); document.body.appendChild(sec);
    const n = $$('[data-act=flis]', sec).length; const hidden = $('.fback', sec).hidden; const k = $('.kind', sec); const pill = getComputedStyle(k).fontWeight === '600' && parseFloat(getComputedStyle(k).borderTopLeftRadius) > 10;
    feedListen('ftest', c.opts.indexOf(c.s.en)); const r = {n, hidden, pill, right: !!$('.opt.right', sec), shown: !$('.fback', sec).hidden, ok: /Juist/.test($('.ffb', sec).textContent)}; sec.remove(); return r; });
  ok(lis.n === 3 && lis.hidden && lis.shown && lis.right && lis.ok && lis.pill, 'Scroll Luister: three meanings to choose from, then the sentence; the card label is a clear pill');
  // 2.8: an accepted other order is shown as the learner wrote it, with the model as "Ook juist"
  const oo = await p.evaluate(() => { const ex = makeEx('s:u2s8:ord'); const val = 'Ik stap aan de Groenplaats uit.'; const res = check(ex, val);
    const box = document.createElement('div'); box.id = 'ses-body'; box.innerHTML = '<div id="fb"></div>'; document.body.appendChild(box); showFeedback(ex, res, val); Audio.stop();
    const r = {ok: res.ok, ans: $('#fb .answer').textContent.trim(), also: /Ook juist: Aan de Groenplaats stap ik uit\./.test($('#fb').textContent), v1: $('#fb .slot.s1 .box').textContent}; box.remove(); return r; });
  ok(oo.ok && oo.ans === 'Ik stap aan de Groenplaats uit.' && oo.also && oo.v1 === 'Ik', 'Zet in de juiste volgorde: a correct subject-first order is shown as written (slot 1: ' + oo.v1 + '), the inverted model as "Ook juist"');
  const tr = await p.evaluate(() => { const ex = makeEx('s:u1s2:tr'); return {sub: ex.sub, ok: check(ex, ex.answer).ok, sv: check(ex, 'Ik neem morgen de tram.').kind}; });
  ok(/Begin met <b>de tijd<\/b>/.test(tr.sub) && !/Morgen/i.test(tr.sub) && /inversie/.test(tr.sub) && tr.ok && tr.sv === 'order', 'Vertaal asks for inversion (the kind of slot 1, not its words) when the sentence has it, and subject-first is "Andere volgorde": ' + tr.sub.replace(/<[^>]+>/g, ''));

  // Grote Markt review + Gebruik sheet (no tutor any more)
  await p.evaluate(() => { PAD.lvl = 'markt'; PAD.u = 'u7'; render(); }); await shot('07_markt');
  ok(!(await p.$('[data-act=talk-start]')) && !(await p.$('[data-act=markt-write]')), 'Grote Markt has no in-app tutor or writing lines');
  await p.click('[data-act=markt-review]'); await p.waitForTimeout(200);
  ok(await answerAll(), 'Grote Markt review runs'); ok(await p.evaluate(() => S.markt.u7 >= 80), 'Grote Markt score stored');
  await p.evaluate(() => closeSession());
  await p.evaluate(() => startStep('u7q1', 'gebruik')); await p.waitForTimeout(150);
  ok(!!(await p.$('#sheetback')), 'Gebruik opens a sheet'); await shot('08_gebruik'); await p.evaluate(() => closeSheet());

  // Woorden, word card, Kaarten with a swipe
  await p.click('#tabs [data-tab=woorden]'); await p.waitForTimeout(150); await shot('09_woorden');
  await p.evaluate(() => showWord('nemen')); await p.waitForTimeout(100);
  ok(!(await p.$('[data-act=zeg]')), 'word card has no Zeg het anders'); await shot('10_word'); await p.evaluate(() => closeSheet());
  await p.click('[data-act=wview][data-v=soort]'); await p.click('[data-act=cards][data-set="g:soort:v"]'); await p.waitForTimeout(100);
  ok(await p.inputValue('#cd-deck') === 'g:soort:v', 'Kaarten on the Werkwoorden group opens the cards with that group'); await p.click('#cd-go'); await p.waitForTimeout(150);
  const box = await (await p.$('#fcard')).boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + 100); await p.mouse.down(); await p.mouse.move(box.x + box.width / 2 + 160, box.y + 110, {steps: 8}); await p.mouse.up(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => CARDS.known.length === 1), 'swipe right counts as known');
  // 2.16: a mistaken swipe can be undone; known is kept in four parts (eenvoudig/volledig × NL/EN in front)
  const kd = await p.evaluate(() => { const id = CARDS.ids[0], part = KAART_PART(CARDS.mode, CARDS.faces[0].dir), had = S.kaart[id][part];
    document.querySelector('[data-act=card-undo]').click(); return {id, part, had, now: S.kaart[id][part], i: CARDS.i, n: CARDS.known.length}; });
  ok(kd.had === 1 && kd.now === undefined && kd.i === 0 && kd.n === 0, '↶ Vorige kaart undoes the swipe: the card is back and its status is gone'); await shot('11_cards_undo');
  const parts = await p.evaluate(id => { CARDS.mode = 'simple'; CARDS.faces = [{...cardFaces2(LX(id), 'en'), dir: 'en'}]; cardRender(); cardGrade(false);
    const k = S.kaart[id]; return {k: JSON.stringify(k), simpleEn: kaartKnownFor(id, 'simple', 'en'), fullNl: kaartKnownFor(id, 'full', 'nl')}; }, kd.id);
  ok(parts.k === '{"se":0}' && !parts.simpleEn && !parts.fullNl, 'each kind of card and each side keeps its own status ' + parts.k);
  await p.evaluate(() => closeOverlay('cards'));

  // quick add a word from a lesson sentence (no Claude draft button)
  await p.evaluate(() => { TAB = 'pad'; render(); openLesson('u7q1', true); }); await p.waitForTimeout(150);
  const nw = await p.$('#lesson .rw.new');
  if (nw) await nw.click(); else await p.evaluate(() => { closeOverlay('lesson'); quickAdd('ambetant'); });
  await p.waitForTimeout(100); await p.click('#qa-go'); await p.waitForTimeout(100);
  ok(!(await p.$('#nw-draft')), 'word form has no Claude draft'); await p.fill('#nw-d', 'test uitleg'); await p.click('#wform button[type=submit]');
  ok(await p.evaluate(() => Object.keys(S.custom).length >= 1), 'own word saved'); await p.evaluate(() => closeOverlay('lesson'));

  // Naslag search
  await p.click('#tabs [data-tab=naslag]'); await p.waitForTimeout(200);
  await p.fill('#nsearch', 'verkleinwoord'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => $$('#ncur details.nsq:not([hidden])').length > 0), 'Naslag search finds squares'); await shot('11_naslag');

  // Ik: backup buttons, no usage meter
  await p.click('#tabs [data-tab=ik]'); await p.waitForTimeout(150); await shot('12_ik');
  ok(!(await p.$('[data-en="Claude usage this week"]')), 'Ik has no Claude usage meter');
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3000}).catch(() => null), p.click('[data-act=export]')]);
  let backup = null; if (dl) backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  ok(backup && backup.v === 3 && backup.items && /^elkedagzin-backup-\d{4}-\d\d-\d\d-\d{4}\.json$/.test(dl.suggestedFilename()), 'Bewaar back-up downloads a 2.0 backup, date and time in the name: ' + (dl && dl.suggestedFilename()));
  ok(backup && backup.backup && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(backup.backup.gemaakt) && Array.isArray(backup.backup.samenvatting.pleinen_klaar) && Object.keys(backup)[0] === 'backup', 'the backup starts with when it was made and a summary for Claude: ' + (backup && backup.backup.gemaakt));
  ok(await p.evaluate(b => { const r = parseBackup(JSON.stringify(b)); return r.data && !r.data.backup; }, backup), 'restoring ignores that header');
  ok(await p.evaluate(() => S.settings.lastBackup > 0), 'last backup time stored');
  await p.click('[data-act=export-text]'); await p.waitForTimeout(100); ok(await p.evaluate(() => JSON.parse($('#exp-t').value).v === 3), 'Kopieer als tekst shows the backup'); await p.evaluate(() => closeSheet());

  // Documenten voor Claude screen: Woorden.md now carries the own word
  await p.click('[data-act=docs]'); await p.waitForTimeout(150); await shot('12b_docs');
  const [dd] = await Promise.all([p.waitForEvent('download', {timeout: 3000}).catch(() => null), p.click('[data-act=doc-save][data-id="Woorden.md"]')]);
  const wtxt = dd ? fs.readFileSync(await dd.path(), 'utf8') : '';
  const ownW = await p.evaluate(() => Object.values(S.custom)[0].w);
  ok(dd && dd.suggestedFilename() === 'Woorden.md' && wtxt.includes('## Eigen woorden') && wtxt.split('## Eigen woorden')[1].includes(ownW), 'Woorden.md downloads with the own words');
  await p.evaluate(() => closeOverlay('docs'));

  // backup reminder on Pad after 14 days
  await p.evaluate(() => { S.settings.lastBackup = Date.now() - 15 * 864e5; TAB = 'pad'; PAD.lvl = 'arc'; render(); });
  ok(await p.evaluate(() => !!document.querySelector('#main [data-act=export]')), 'backup reminder on Pad after 14 days'); await shot('13_reminder');
  await p.evaluate(() => { S.settings.lastBackup = Date.now(); render(); });
  ok(await p.evaluate(() => !document.querySelector('#main [data-act=export]')), 'no reminder right after a backup');

  // restore a 1.5 backup (v 2, the 1.5 shape: no seenAt, imports or praten settings)
  const old = {v: 2, savedAt: 1760000000000, items: {'w:station:rec': {d: 20000, i: 3, e: 2.5, r: 2, l: 0, s: 19990}}, sq: {u1q1: {steps: {ontdek: 1, oefen: 90, luister: 85}}, u1q2: {steps: {ontdek: 1}}}, cur: 'u1q2', seen: {station: 1}, activity: {'2026-10-01': {n: 12, m: 4}},
    sets: [{id: 's-1', name: 'Uit de les – week 40', ids: ['u-1']}], custom: {'u-1': {id: 'u-1', custom: true, u: 0, w: 'ambetant', p: 'adj', d: 'vervelend', s: '', en: 'annoying', plan: 'u7q1'}},
    coach: {tour: 1}, settings: {rate: 0.85, cap: 90, voice: '', autoAudio: false, test: false, talkAudio: true, startView: 'pad'}, mission: {}, log: [{id: 'l1', date: '2026-09-20', mode: 'reflect', source: 'les', text: 'Ik heb geleerd...', status: 'done'}],
    talks: [{id: 't1', date: '2026-09-21', sc: 'sc-free', msgs: [{who: 'me', text: 'Hallo'}]}], fix: {f1: {wrong: 'omdat het is oud', right: 'omdat het oud is', why: 'verb last', type: 'word order', src: 'talk', date: '2026-09-21', plan: 'u7q1'}},
    extras: [], sic: {}, markt: {u1: 85}, usage: {'20000': {calls: 3, tok: 100, k: {}}}};
  const f = path.join(require('os').tmpdir(), 'edz-old-backup.json'); fs.writeFileSync(f, JSON.stringify(old));
  await p.evaluate(() => { TAB = 'ik'; render(); });
  await p.setInputFiles('#imp-file', f); await p.waitForTimeout(200); await shot('14_restore_confirm');
  await p.evaluate(() => { const yes = [...document.querySelectorAll('#sheetback button')].find(x => x.textContent.trim() === 'Vervang'); yes.click(); }); await p.waitForTimeout(300);
  const after = await p.evaluate(() => ({v: S.v, oefen: S.sq.u1q1.steps.oefen, cur: S.cur, item: !!S.items['w:station:rec'], custom: S.custom['u-1'] && S.custom['u-1'].w, sets: S.sets.length, fix: S.fix.f1 && S.fix.f1.plan, markt: S.markt.u1, cap: S.settings.cap, rate: S.settings.rate, start: S.settings.startView, test: S.settings.test, log: S.log.length, talks: S.talks.length, praten: S.settings.praten && S.settings.praten.mode, imports: Array.isArray(S.imports), seenAt: typeof S.seenAt, usage: !!S.usage}));
  console.log('  restored', JSON.stringify(after));
  ok(after.v === 3 && after.oefen === 90 && after.cur === 'u1q2' && after.item && after.custom === 'ambetant' && after.sets === 1 && after.fix === 'u7q1' && after.markt === 85, '1.5 backup restores progress, review items, own words, sets, corrections with places, Grote Markt');
  ok(after.cap === 90 && after.rate === 0.85 && after.start === 'pad' && after.test === false && after.log === 1 && after.talks === 1 && after.usage, '1.5 backup restores settings, log, talks and keeps usage');
  ok(after.praten === 'onderwerp' && after.imports && after.seenAt === 'object', 'migrate adds the 2.0 fields');

  // a broken file never crashes
  fs.writeFileSync(f, '{not json'); await p.setInputFiles('#imp-file', f); await p.waitForTimeout(200);
  ok(await p.evaluate(() => S.custom['u-1'] && !document.querySelector('#sheetback')), 'broken backup file is refused with a message');

  // the restored state survives a reload
  await p.reload(); await p.waitForTimeout(700);
  ok(await p.evaluate(() => S.sq.u1q1.steps.oefen === 90 && S.custom['u-1'] && TAB === 'pad' && !document.querySelector('#feed')), 'restored state survives a reload (start view Pad)');
  await shot('15_after_reload');

  await close();

  // ---- first run with a 1.5 backup (MIGRATION.md §C) ----
  const f2 = path.join(require('os').tmpdir(), 'edz-old-backup-2.json'); fs.writeFileSync(f2, JSON.stringify(old));
  const M = await openApp({wait: 400});
  await M.p.setInputFiles('#mig-file', f2); await M.p.waitForTimeout(300); await shot('17_migrated', M.p);
  const mig = await M.p.evaluate(() => ({h: (document.querySelector('#welcome h1') || {}).textContent, n: $$('#welcome .big-num').map(x => +x.textContent), oefen: S.sq.u1q1 && S.sq.u1q1.steps.oefen, own: S.custom['u-1'] && S.custom['u-1'].w, tour: !!document.querySelector('#tour'), saved: !!localStorage.getItem('edz.v2')}));
  ok(mig.h === 'Je voortgang is hier' && mig.oefen === 90 && mig.own === 'ambetant' && !mig.tour && mig.saved, 'first run: restoring the old backup brings the progress, no tour');
  ok(mig.n.length === 8 && mig.n[0] === 1 && mig.n[3] === 1 && mig.n[5] === 1, 'summary counts: 1 plein klaar, 1 eigen woord, 1 correctie');
  await M.p.click('#welcome [data-act=docs]'); await M.p.waitForTimeout(150);
  ok(!!(await M.p.$('#docs')), 'summary leads to Documenten voor Claude');
  await M.p.reload(); await M.p.waitForTimeout(500);
  ok(await M.p.evaluate(() => !document.querySelector('#welcome') && S.custom['u-1']), 'after the restore the next start goes straight to the app');
  fs.writeFileSync(f, '{"hallo":1}'); const M2 = await openApp({wait: 400});
  await M2.p.setInputFiles('#mig-file', f); await M2.p.waitForTimeout(200);
  ok(/geen back-up/.test(await M2.p.textContent('#mig-out')), 'a wrong file on the welcome screen gets a clear message');
  errs.push(...M.errs, ...M2.errs); await M.close(); await M2.close();

  // ---- 2.4: progress you can see ----
  const G = await openApp({wait: 400}); const g = G.p;
  await g.evaluate(() => { closeOverlay('welcome'); closeOverlay('tour'); S.coach = {tour: 1, pad: 1, town: 1, town2: 1, square: 1, markt: 1}; S.settings.test = false; render(); });
  const lv = await g.evaluate(() => {
    const all = (q, sc, r) => { sqstate(q).steps = {ontdek: 1, oefen: sc, lees: sc, luister: sc, gebruik: 1}; sqstate(q).rounds = {oefen: r}; };
    all('u1q1', 100, 3); sqstate('u1q2').steps = {ontdek: 1, oefen: 90, lees: 67, luister: 85}; sqstate('u1q2').rounds = {oefen: 2};
    sqstate('u1q3').steps = {ontdek: 1, oefen: 85, luister: 'test'}; sqstate('u1q3').rounds = {oefen: 3}; S.markt = {u1: 90};
    const a = pleinProgress('u1q1'), b = pleinProgress('u1q2'), c = pleinProgress('u1q3');
    return {a: [a.done, a.top, a.ronde, a.perfect], b: [b.done, b.top, b.ronde, b.perfect, b.levels.join('')], c: [c.done, c.ronde, c.perfect, c.levels.join('')], t: townProgress('u1')}; });
  ok(JSON.stringify(lv.a) === '[5,5,3,true]' && JSON.stringify(lv.b) === '[4,1,2,false,"21110"]' && JSON.stringify(lv.c) === '[3,3,false,"21010"]', 'progress per guild house: 100% → star, 80–99% and test-out → gehaald; rounds and "perfect" per plein');
  ok(lv.t.complete === 3 && lv.t.perfectPleinen === 1 && lv.t.marktDone && !lv.t.perfect, 'progress per town: pleinen klaar, perfect pleinen, Grote Markt, not yet perfect');
  await g.evaluate(() => { TAB = 'pad'; PAD.lvl = 'town'; PAD.u = 'u1'; render(); }); await g.waitForTimeout(300);
  const tm = await g.evaluate(() => { const svg = $('#townmap svg'); const pl = j => svg.querySelector(`[data-q="u1q${j}"]`);
    const stars = el => el.innerHTML.split('M5.4,0.7').length - 1, flags = el => el.innerHTML.split('width="1.4" height="11"').length - 1;
    return {f: [1, 2, 3].map(j => flags(pl(j))), s: [1, 2, 3].map(j => stars(pl(j))), b: [1, 2, 3].map(j => { const x = pl(j).querySelector('.bunting'); return x ? (x.classList.contains('gold') ? 'gold' : 'colour') : '-'; }),
      sp: [1, 2, 3].map(j => pl(j).querySelectorAll('.sparkle').length), markt: !!svg.querySelector('[data-act=markt] .bunting'), legend: !!$('#main .legend'), goal: $$('#main .goal .gr').length, marktline: !!$('#main .marktline'), mbox: !!$('#main .mbox') }; });
  ok(tm.f.join() === '5,4,3' && tm.s.join() === '5,1,1', 'stad map: one flag per guild house done, a star on each 100% house (' + tm.f + ' / ' + tm.s + ')');
  ok(tm.b.join() === 'gold,colour,gold' && tm.sp[0] >= 2 && tm.sp[1] === 0 && tm.sp[2] === 1 && tm.markt, 'stad map: Ronde 2 colourful flags, Ronde 3 gold flags with sparkles, perfect plein shines, Grote Markt bunting');
  ok(!tm.legend && tm.goal === 3 && !tm.marktline && tm.mbox, 'stad page: goal card with three rows, no legend, no Grote Markt line, the opdracht box');
  if (SHOTS) await g.screenshot({path: path.join(SHOTS, '19_stad_progress.png'), fullPage: true});
  const pv = await g.evaluate(() => { PAD.lvl = 'sq'; PAD.q = 'u1q2'; render(); const b = $('#sqmap svg .bunting'); const r2 = b && !b.classList.contains('gold');
    PAD.q = 'u1q1'; render(); const b3 = $('#sqmap svg .bunting.gold'); return {r2, r3: !!b3, sp: $$('#sqmap svg .sparkle').length}; });
  ok(pv.r2 && pv.r3 && pv.sp >= 2, 'plein: Ronde 2 flags across the guild houses, Ronde 3 gold with sparkles');
  // the opdracht: one per town, the same box on the stad page and the Grote Markt
  await g.evaluate(() => { PAD.lvl = 'town'; PAD.u = 'u1'; render(); }); await g.click('#main .mbox'); await g.waitForTimeout(100);
  const ms = await g.evaluate(() => { const on1 = S.missions.u1; PAD.lvl = 'markt'; PAD.u = 'u1'; render(); const onMarkt = $('#main .mbox').getAttribute('aria-checked');
    missionToggle('u2'); const both = !!S.missions.u1 && !!S.missions.u2;
    S.mission = {[String(weekStartDay() - 7)]: 'u3'}; S.missions = {}; migrate(); return {on1: !!on1, onMarkt, both, migrated: !!S.missions.u3}; });
  ok(ms.on1 && ms.onMarkt === 'true' && ms.both && ms.migrated, 'opdracht: checked on the stad page shows on the Grote Markt; each town keeps its own; older weekly entries move to their town');
  // the Pad: three plein houses and a town hall per town
  const pad = await g.evaluate(() => { S.missions = {}; TAB = 'pad'; PAD.lvl = 'arc'; render(); const hs = worldHouses(); const r = worldRoles(0);
    const grey = h => hs.find(x => x.x === h.x && x.y === h.y).grey;
    const before = {pleinen: r.pleinen.map(grey), hall: grey(r.hall), bunting: !!$('#world [data-u="u1"] .bunting')};
    ['u2q1', 'u2q2', 'u2q3'].forEach(q => { sqstate(q).steps = {ontdek: 1, oefen: 100, lees: 100, luister: 100, gebruik: 1}; sqstate(q).rounds = {oefen: 3}; }); S.markt.u2 = 100; S.missions.u2 = '2026-10-05'; S.settings.test = true; render();
    return {before, perfect: townProgress('u2').perfect, gold: !!$('#world [data-u="u2"] .bunting.gold'), sparkle: !!$('#world [data-u="u2"] .sparkle'), roles: WORLD.spots.map((_, i) => !!worldRoles(i).hall && worldRoles(i).pleinen.length === 3).every(Boolean)}; });
  ok(pad.roles && pad.before.pleinen.every(x => !x) && !pad.before.hall && pad.before.bunting, 'Pad: every town has a town hall and three plein houses; done pleinen and Grote Markt in colour, with bunting');
  ok(pad.perfect && pad.gold && pad.sparkle, 'Pad: a perfect town turns gold and sparkles');
  if (SHOTS) await g.screenshot({path: path.join(SHOTS, '20_pad_progress.png')});
  // what the flags mean: in Ik → Hoe werkt Elke Dag Zin?
  await g.evaluate(() => { TAB = 'ik'; render(); openHelp(); }); await g.waitForTimeout(100);
  ok(await g.evaluate(() => $$('#help .legend .lg').length === 9 && /stippelvlag/.test($('#help .legend').textContent) && /thema/.test($('#help .legend').textContent) && /Ronde 2/.test($('#help .legend').textContent) && /Ronde 3/.test($('#help .legend').textContent)), 'Ik → Hoe werkt Elke Dag Zin? explains the flags and the theme landmark');
  errs.push(...G.errs); await G.close();

  // ---- Home Screen app: manifest, icons, service worker, offline, update toast ----
  const A = await openApp({sw: true, wait: 300});
  const P = A.p;
  const man = await P.evaluate(async () => { const r = await fetch(document.querySelector('link[rel=manifest]').href); return r.json(); });
  ok(man.name === 'Elke Dag Zin' && man.short_name === 'Dagzin' && man.display === 'standalone' && man.background_color === '#FFFFFF' && man.theme_color === '#FFFFFF', 'manifest: names, standalone, white');
  const sizes = await P.evaluate(async icons => Promise.all(icons.map(i => new Promise(res => { const im = new Image(); im.onload = () => res(i.sizes === im.width + 'x' + im.height); im.onerror = () => res(false); im.src = i.src; }))), man.icons);
  ok(sizes.every(Boolean) && man.icons.some(i => i.purpose === 'maskable') && ['180x180', '192x192', '512x512'].every(z => man.icons.some(i => i.sizes === z)), 'manifest icons 180/192/512 + maskable load at their sizes');
  ok(await P.evaluate(() => { const v = document.querySelector('meta[name=viewport]').content; return v.includes('viewport-fit=cover') && document.querySelector('meta[name=apple-mobile-web-app-capable]').content === 'yes' && !!document.querySelector('link[rel=apple-touch-icon]'); }), 'iOS meta tags and viewport-fit=cover');
  ok(await P.evaluate(() => { const css = document.querySelector('style').textContent; return /#tabs\{[^}]*safe-area-inset-bottom/.test(css) && /#main\{[^}]*safe-area-inset-top/.test(css); }), 'safe areas: top padding on #main, bottom padding on the tab bar');
  await P.evaluate(() => navigator.serviceWorker.ready); await P.reload(); await P.waitForTimeout(500);
  ok(await P.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page');
  await A.ctx.setOffline(true); await P.reload(); await P.waitForTimeout(600);
  ok(await P.evaluate(() => typeof S === 'object' && !!document.querySelector('#tabs')), 'works offline after the first visit');
  ok(await P.evaluate(() => loadDict().then(d => d.length >= 1000 && !!dictFind('kiest'), () => false)), 'the woordenboek works offline too (1,000+ words; kiest → kiezen)');
  await A.ctx.setOffline(false);
  ok(!(await P.$('#update')), 'no update toast without a new version');
  A.server.overrides['/sw.js'] = require('fs').readFileSync(require('path').join(require('./page').ROOT, 'sw.js'), 'utf8').replace(/edz-[0-9a-f]+/, 'edz-test-next');
  await P.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update())); await P.waitForTimeout(1200);
  ok(!!(await P.$('#update')), 'update toast "Nieuwe versie · Herlaad" when a new version waits'); await shot('16_update', P);
  await Promise.all([P.waitForEvent('load', {timeout: 5000}).catch(() => null), P.click('#update button')]); await P.waitForTimeout(600);
  ok(await P.evaluate(async () => (await caches.keys()).includes('edz-test-next') && !document.querySelector('#update')), 'Herlaad activates the new version and reloads');
  const cdp = await A.ctx.newCDPSession(P);
  const inst = await cdp.send('Page.getInstallabilityErrors');
  ok(inst.installabilityErrors.length === 0, 'Chrome says the app is installable' + (inst.installabilityErrors.length ? ': ' + JSON.stringify(inst.installabilityErrors) : ''));
  // iPhone with a notch: 47px on top, 34px home indicator
  const pads = await P.evaluate(() => { const st = document.querySelector('style'); st.textContent = st.textContent.replace(/env\(safe-area-inset-top,0px\)/g, '47px').replace(/env\(safe-area-inset-bottom,0px\)/g, '34px');
    const cs = el => getComputedStyle(document.querySelector(el)); const tb = document.querySelector('#tabs').getBoundingClientRect();
    return {main: cs('#main').paddingTop, tabs: cs('#tabs').paddingBottom, tabsBottom: Math.round(tb.bottom), h: innerHeight}; });
  await shot('18_notch', P);
  ok(pads.main === '67px' && pads.tabs === '34px' && pads.tabsBottom === pads.h, 'with a notch: content starts below it, tab bar sits above the home indicator');
  const weight = require('fs').statSync(require('path').join(require('./page').ROOT, 'index.html')).size;
  ok(weight < 1024 * 1024, `page weight ${Math.round(weight / 1024)} KB < 1 MB`);
  errs.push(...A.errs); await A.close();
  // 2.15 Onthoud in the Speelfort: menu easiest first, rounds open in order, word bank in text order, round 5 typed; 100% in gold
  const O = await openApp(); const op = O.p;
  await op.click('#mig-new'); await op.waitForTimeout(150); await op.click('[data-act=tour-end]'); await op.waitForTimeout(150);
  await op.evaluate(() => { TAB = 'pad'; PAD.lvl = 'fort'; render(); }); await op.click('.list [data-act=game][data-g=onthoud]'); await op.waitForTimeout(150);
  const lvls = await op.$$eval('[data-act=mg-text]', b => b.map(x => MX(x.dataset.id).lvl));
  ok(lvls.length === await op.evaluate(() => MEMO.length) && lvls.every((l, i) => !i || l >= lvls[i - 1]), 'Onthoud: every text in the menu, easiest first'); await shot('19_onthoud', op);
  await op.click('[data-act=mg-text][data-id=m22]'); await op.waitForTimeout(150);
  ok(await op.$$eval('#mg-body .tapline[disabled]', b => b.length) === 4, 'Onthoud: only round 1 is open at first');
  for (let k = 0; k < 4; k++) {
    await op.click('#mg-body .btn.block[data-act=mg-round]'); await op.waitForTimeout(80);
    if (k === 0) { const wrong = await op.evaluate(() => { const w = memoKey(MG.toks[MG.gaps[0]].w); return MG.bank.findIndex(b => memoKey(b.w) !== w); });
      await op.click(`[data-act=mg-pick][data-j="${wrong}"]`); ok(await op.evaluate(() => MG.at === 0 && MG.miss === 1), 'Onthoud: a word out of order is a mistake and stays in the bank'); await shot('20_onthoud_round1', op); }
    while (await op.evaluate(() => MG.at < MG.gaps.length && !!document.querySelector('[data-act=mg-pick]'))) {
      const j = await op.evaluate(() => { const w = memoKey(MG.toks[MG.gaps[MG.at]].w); return MG.bank.findIndex(b => !b.used && memoKey(b.w) === w); }); await op.click(`[data-act=mg-pick][data-j="${j}"]`); }
  }
  ok(await op.evaluate(() => S.memo.m22.r.slice(0, 4).every(x => x != null) && MG.gaps.length === memoToks(MX('m22')).length), 'Onthoud: round 4 puts back every word');
  await op.click('#mg-body .btn.block[data-act=mg-round]'); await op.fill('#mg-in', await op.evaluate(() => MX('m22').nl.toLowerCase())); await op.click('#mg-form button'); await op.waitForTimeout(100);
  ok(await op.evaluate(() => memoScore('m22') === 100 && !!document.querySelector('#mg-body .mg-score.gold')), 'Onthoud: five rounds and a perfect round 5 give 100% in gold'); await shot('21_onthoud_gold', op);
  errs.push(...O.errs); await O.close();
  if (errs.length) { console.log('PAGE ERRORS', errs); fails.push('page errors'); }
  console.log(fails.length ? `FAIL: ${fails.length}` : 'OK: flows passed, no page errors');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
