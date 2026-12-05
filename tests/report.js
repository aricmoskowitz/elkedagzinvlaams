// Report import and start block. Runs the parser on every fixture in tests/reports/, imports the
// FORMATS.md example through the real review screen, and checks EDZ-START v1 for all four modes.
const {openApp} = require('./page');
const fs = require('fs'); const path = require('path');
const DIR = path.join(__dirname, 'reports');
const fx = n => fs.readFileSync(path.join(DIR, n), 'utf8');
const fails = []; const ok = (cond, msg) => { if (!cond) fails.push(msg); console.log((cond ? '  ok   ' : '  FAIL ') + msg); };
(async () => {
  const {p, errs, close} = await openApp();
  await p.evaluate(() => { closeOverlay('welcome'); closeOverlay('tour'); S.coach = {tour: 1, pad: 1, praten: 1, plan: 1}; render(); });
  const parse = t => p.evaluate(t => { const r = parseReport(t); return r.error ? {error: r.error, hint: r.hint} : {hash: r.hash, d: r.data}; }, t);

  // ---- parser on the fixtures ----
  const valid = await parse(fx('valid.txt'));
  ok(valid.d && valid.d.modus === 'opdracht' && valid.d.plein === 'u7q2' && valid.d.corrections.length === 3 && valid.d.words.length === 1 && valid.d.goed.length === 1, 'valid: text around the block is ignored, all fields read');
  const smart = await parse(fx('smart-quotes.txt'));
  ok(smart.d && smart.d.corrections.length === 3 && smart.d.samenvatting.startsWith('Je vertelde'), 'smart quotes are straightened');
  const noEnd = await parse(fx('no-end-marker.txt'));
  ok(noEnd.d ? noEnd.d.corrections.length === 3 : /einde|EDZ-EINDE/i.test(noEnd.error), 'missing end marker: read when the JSON is complete, else a clear message');
  const unk = await parse(fx('unknown-ids.txt'));
  ok(unk.d && unk.d.corrections[0].plan === null && unk.d.corrections[1].plan === null && unk.d.goed[0].plan === null && unk.d.corrections[2].newTopic && unk.d.corrections[2].newTopic.town === 'u4', 'unknown square ids become null (Algemeen), newTopic kept');
  const broken = await parse(fx('broken-json.txt'));
  ok(broken.error && /JSON/.test(broken.error) && /geef het verslag opnieuw als geldige JSON/.test(broken.hint), 'invalid JSON: friendly error that says what to ask Claude');
  const wk = await parse(fx('words-known.txt'));
  ok(wk.d && wk.d.words.map(w => w.w).join(',') === 'ambetant,kraam' && wk.d.words[1].g === 'de' && wk.d.wordsKnown.length === 3, 'words already in the app are dropped (also plurals and verb forms); "de kraam" → kraam (de)');
  const fenced = await parse(fx('dagboek-fenced.txt'));
  ok(fenced.d && fenced.d.modus === 'dagboek' && fenced.d.tekst.startsWith('Vandaag') && fenced.d.samenvatting.includes('‘omdat’'), 'code fences stripped; curly apostrophes inside text survive');
  const foto = await parse(fx('foto.txt'));
  ok(foto.d && foto.d.modus === 'foto' && foto.d.bron && foto.d.words[0].w === 'whiteboard' && foto.d.words[0].g === 'het', 'foto report: bron, tekst, words');
  const none = await parse(fx('no-report.txt'));
  ok(none.error && /geen verslag/.test(none.error), 'no report in the text: friendly error');
  for (const junk of ['', 'EDZ-VERSLAG v1', 'EDZ-VERSLAG v1\n[1,2]\nEDZ-EINDE', 'EDZ-VERSLAG v1\n{"corrections":"x","words":{"a":1},"goed":null}\nEDZ-EINDE', 'EDZ-VERSLAG v1\n{"corrections":[null,1,{"wrong":5}],"plein":{"x":1}}\nEDZ-EINDE', '\u0000'.repeat(10)]) {
    const r = await p.evaluate(t => { try { const x = importReport(t); closeOverlay('proc'); return x.error ? 'error' : 'ok'; } catch (e) { return 'THROW ' + e.message; } }, junk);
    ok(!r.startsWith('THROW'), 'never crashes on ' + JSON.stringify(junk.slice(0, 40)) + ' → ' + r);
  }

  // ---- the FORMATS.md example through the real screen (acceptance 5) ----
  const before = await p.evaluate(() => ({fix: Object.keys(S.fix).length, custom: Object.keys(S.custom).length, extras: S.extras.length, geb: stepDone('u7q2', 'gebruik')}));
  await p.click('[data-act=verslag]'); await p.waitForTimeout(150);
  await p.fill('#rep-t', fx('valid.txt')); await p.click('#rep-go'); await p.waitForTimeout(250);
  ok(!!(await p.$('#proc')), 'Verwerk opens the review screen');
  const cards = await p.evaluate(() => $$('#proc .placecard .loc').map(x => x.textContent.trim()));
  console.log('  places:', JSON.stringify(cards));
  ok(cards.length >= 4 && cards.some(c => c.includes('Boog 1 · Stad 7')) && cards.some(c => /nieuw in je plan/.test(c)), 'review screen groups items by place (Boog · Stad · Plein), the new topic marked');
  if (process.env.SHOTS) await p.screenshot({path: path.join(process.env.SHOTS, 'r1_review.png')});
  await p.click('#proc-save'); await p.waitForTimeout(200);
  const after = await p.evaluate(() => { const fx = Object.values(S.fix); const nx = S.extras[S.extras.length - 1];
    return {fix: fx.length, custom: Object.keys(S.custom).length, extras: S.extras.length, geb: stepDone('u7q2', 'gebruik'), plans: fx.map(f => f.plan), newTopicPlan: nx && fx.some(f => f.plan === nx.id), nx: nx && nx.title + ' / ' + nx.town,
      set: (S.sets.find(s => /^Uit Claude – week \d+$/.test(s.name)) || {}).ids, talk: S.talks[0], imports: S.imports.length, sic: Object.keys(S.sic), srcs: fx.map(f => f.src)}; });
  console.log('  saved:', JSON.stringify(after));
  ok(after.fix - before.fix === 3 && after.newTopicPlan && after.extras - before.extras === 1, 'saving adds 3 corrections, one under a new topic');
  ok(after.custom - before.custom === 1 && after.set && after.set.length === 1, 'saving adds 1 word, in set "Uit Claude – week N"');
  ok(!before.geb && after.geb, 'saving marks the Gebruik house of u7q2 done');
  ok(after.talk && after.talk.src === 'claude' && after.talk.good.startsWith('Je vertelde') && after.imports === 1 && after.srcs.every(s => s === 'opdracht'), 'samenvatting in the history, import hash stored, corrections tagged with the mode');
  // duplicate
  await p.click('[data-act=verslag]'); await p.waitForTimeout(100); await p.fill('#rep-t', fx('valid.txt')); await p.click('#rep-go'); await p.waitForTimeout(150);
  ok(!(await p.$('#proc')) && /al verwerkt/.test(await p.textContent('#rep-err')), 'the same report twice is refused');
  // broken report in the sheet
  await p.fill('#rep-t', fx('broken-json.txt')); await p.click('#rep-go'); await p.waitForTimeout(100);
  ok(/geldige JSON/.test(await p.textContent('#rep-err')), 'broken report shows the message in the sheet'); if (process.env.SHOTS) await p.screenshot({path: path.join(process.env.SHOTS, 'r2_error.png')});
  await p.evaluate(() => closeSheet());
  // dagboek → log entry, foto → log entry with bron
  for (const f of ['dagboek-fenced.txt', 'foto.txt']) { await p.evaluate(t => importReport(t), fx(f)); await p.click('#proc-save'); await p.waitForTimeout(100); }
  ok(await p.evaluate(() => S.log[0].mode === 'foto' && S.log[0].bron && S.log[1].mode === 'dagboek' && S.log[1].text.startsWith('Vandaag')), 'tekst of dagboek and foto reports goes to the history');
  // the review card for the fixes
  ok(await p.evaluate(() => { const id = Object.keys(S.fix).find(k => S.fix[k].src === 'opdracht'); const ex = makeEx('c:' + id + ':fix'); return check(ex, ex.answer).ok && /opdracht met Claude/.test(ex.sub); }), 'imported corrections become review cards');
  // 2.26: the mistakes of a report are tied to the conversation saved with it
  ok(await p.evaluate(() => { const fx = Object.values(S.fix).filter(f => f.src === 'opdracht'); const t = S.talks.find(t => t.id === fx[0].talk); return fx.length >= 3 && fx.every(f => f.talk === fx[0].talk) && !!t && t.modus === 'opdracht'; }), 'imported mistakes remember the conversation they came from');
  // 2.23: every correction keeps its situation and what was meant, and the card shows them above the sentence
  ok(await p.evaluate(() => { const fx = Object.entries(S.fix).filter(([, f]) => f.src === 'opdracht'); return fx.length >= 3 && fx.every(([, f]) => f.ctx && f.meant) && fx.every(([k, f]) => { const ex = makeEx('c:' + k + ':fix'); return ex.prompt.includes('fixctx') && ex.prompt.includes(esc(f.ctx)) && ex.prompt.includes(esc(f.meant)) && ex.qtext === f.wrong; }); }), 'imported corrections keep context and meant; the Verbeter je zin card shows them');

  // ---- EDZ-START v1 for all four modes (acceptance 4) ----
  await p.evaluate(() => { S.seen.omdat = 1; S.seenAt.omdat = today(); S.seen.tram = 1; S.seenAt.tram = today() - 30; });
  const blocks = await p.evaluate(() => MODES.map(m => startBlock({mode: m[0]})).concat([startBlock({mode: 'opdracht', q: 'u7q2'}), startBlock({mode: 'opdracht', u: 'u7'})]));
  const need = {all: ['modus', 'datum', 'niveau', 'focus', 'taak', 'instellingen'], opdracht: ['scène', 'doel']};
  blocks.forEach((b, i) => {
    const L = b.split('\n'); const f = Object.fromEntries(L.slice(1, -1).map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
    const mode = f.modus; const fields = need.all.concat(mode === 'opdracht' ? need.opdracht : []);
    const good = L[0] === 'EDZ-START v1' && L[L.length - 1] === 'EDZ-EINDE' && fields.every(k => f[k]) && (mode === 'opdracht' || (!f['scène'] && !f.doel)) && /^A2 · Boog \d+ · Stad \d+ \S+ \(u\d+\) · (Plein \d+ \S+|Grote Markt) \(u\d+q\d+\)$/.test(f.niveau) && /^verbeteren (per beurt|op het einde)( · vinkje per gehaald doel \(laatste regel, bv\. ✓ 1 · 3\) · eerst vragen bij klaar als niet alle doelen gehaald zijn)? · beurten \S+$/.test(f.instellingen) && !/vertaling/.test(b);
    ok(good, `start block ${i}: ${mode}${i > 3 ? ' (' + f.niveau.split(' · ').pop() + ')' : ''}`);
    if (i === 0) console.log(b.replace(/^/gm, '      '));
  });
  ok(blocks[4].includes('(u7q2)') && blocks[4].includes('scène: sc-u7q2') && blocks[5].includes('scène: sc-u7q4') && /beurten (8–10|12–15)/.test(blocks[5]) && blocks[5].includes('Grote Markt (u7q4)'), 'opdracht from a square and from a Grote Markt: each has its own scene, the Grote Markt at least 8–10 turns');
  ok(/recent: .*omdat/.test(blocks[0]) && !/recent: .*\btram\b/.test(blocks[0]) && /recent: .*trappenhal/.test(blocks[0]), 'recent: words seen in the last 14 days plus own words');
  ok(/zwak: .*u1q2 inversie \(1×\)/.test(blocks[0]), 'zwak: open corrections grouped by square with counts');

  // ---- the sheet: settings remembered, copy, project link ----
  await p.evaluate(() => { TAB = 'pad'; PAD.lvl = 'arc'; render(); });
  await p.click('[data-act=praten]'); await p.waitForTimeout(150);
  await p.click('[data-pr=mode][data-v=dagboek]'); await p.click('[data-pr=beurten][data-v="12–15"]'); 
  const txt = await p.inputValue('#pr-block'); const noVert = !(await p.$('[data-pr=vertaling]'));
  ok(txt.includes('modus: dagboek') && txt.includes('instellingen: verbeteren op het einde · beurten 12–15') && !/vertaling/.test(txt) && noVert && !(await p.$('[data-pr=verbeteren]')), 'sheet: mode and settings change the block; no translation option, no vertaling, and corrections always op het einde');
  await p.fill('#pr-url', 'geen link'); await p.click('#pr-url-save'); ok(await p.isVisible('#pr-url-err'), 'project link: a bad link is refused');
  await p.fill('#pr-url', 'https://claude.ai/project/abc'); await p.click('#pr-url-save'); await p.waitForTimeout(100);
  ok((await p.getAttribute('#pr-open', 'href')) === 'https://claude.ai/project/abc', 'project link stored, Open Claude links to it');
  if (process.env.SHOTS) await p.screenshot({path: path.join(process.env.SHOTS, 'r3_praten.png')});
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(900); await p.reload(); await p.waitForTimeout(500);
  ok(await p.evaluate(() => S.settings.praten.mode === 'dagboek' && !('vertaling' in S.settings.praten) && S.settings.praten.beurten === '12–15' && S.settings.projectUrl.endsWith('/abc')), 'settings remembered after a reload');
  // Gebruik house opens the sheet in opdracht for that square
  await p.evaluate(() => { closeFeed && FEED && closeFeed(); closeOverlay('welcome'); closeOverlay('tour'); startStep('u7q1', 'gebruik'); }); await p.waitForTimeout(150);
  ok((await p.inputValue('#pr-block')).includes('modus: opdracht') && (await p.inputValue('#pr-block')).includes('(u7q1)'), 'Gebruik house opens the start block in opdracht for its square');
  ok((await p.inputValue('#pr-block')).includes('· vinkje per gehaald doel (laatste regel, bv. ✓ 1 · 3) · eerst vragen bij klaar als niet alle doelen gehaald zijn ·') && !(await p.evaluate(() => startBlock({mode: 'onderwerp'}))).includes('vinkje'), 'opdracht asks Claude for a ✓ line per goal part reached; other modes don\'t');

  await close();

  // ---- 2026-10-12 brief: moved words, gap words, new squares, EDZ-WOORDEN v1 ----
  const W = await openApp({wait: 400}); const q = W.p; errs.push(...W.errs);
  await q.evaluate(() => { closeOverlay('welcome'); closeOverlay('tour'); S.coach = {tour: 1, pad: 1, woorden: 1, cards: 1, sets: 1}; render(); });
  // 1. moves keep their review history (progress is stored per word id)
  await q.evaluate(() => { ['huis', 'verkoper', 'regenen'].forEach(id => { S.items['w:' + id + ':rec'] = {d: today() + 3, i: 3, e: 2.6, r: 2, l: 1, s: today()}; }); S.settings.startView = 'pad'; Store.flush(); });
  await q.reload(); await q.waitForTimeout(500);
  const mv = await q.evaluate(() => ({huis: SQ_OF_WORD.huis, verkoper: SQ_OF_WORD.verkoper, regenen: SQ_OF_WORD.regenen, oldGone: !SQ.u3q2.words.includes('huis') && !SQ.u2q2.words.includes('verkoper') && !SQ.u7q1.words.includes('regenen'),
    hist: ['huis', 'verkoper', 'regenen'].every(id => { const it = S.items['w:' + id + ':rec']; return it && it.r === 2 && it.l === 1 && it.i === 3; }), keys: squareKeys('u6q1').includes('w:huis:rec') && squareKeys('u2q1').includes('w:verkoper:rec') && squareKeys('u7q3').includes('w:regenen:conj')}));
  ok(mv.huis === 'u6q1' && mv.verkoper === 'u2q1' && mv.regenen === 'u7q3' && mv.oldGone, 'het huis → u6q1, de verkoper → u2q1, regenen → u7q3');
  ok(mv.hist && mv.keys, 'moved words keep their review history and count for their new square');
  // 2. the 15 gap words: in their squares or Algemeen, and they come up in drills
  const gap = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tests', 'gap-words.json'), 'utf8'));
  const gp = await q.evaluate(gap => gap.map(g => { const l = LEX.find(x => x.w === g.w); if (!l) return g.w + ': missing';
    const where = SQ_OF_WORD[l.id] || (ALGEMEEN_WORDS.includes(l.id) ? null : 'nowhere'); if (where !== g.plan) return g.w + ': in ' + where + ', wanted ' + g.plan;
    if ((l.g || null) !== (g.g || null) || l.d !== g.d || l.s !== g.s || l.en !== g.en) return g.w + ': fields differ';
    for (const k of lexKeys(l)) { for (let i = 0; i < 4; i++) { const ex = makeEx(k, i % 2 ? 'feed' : 'drill'); if (!check(ex, ex.answer).ok) return k + ' does not accept its answer'; } }
    return 'ok'; }), gap);
  ok(gp.every(x => x === 'ok'), '15 gap words in their squares (11) or Algemeen (4), same fields, every exercise accepts its answer' + (gp.every(x => x === 'ok') ? '' : ': ' + gp.filter(x => x !== 'ok').join('; ')));
  const drills = await q.evaluate(() => { S.items = {}; const out = [];
    ['u1q1', 'u1q2', 'u1q3', 'u4q2', 'u5q1', 'u7q1', 'u7q2', 'u7q3'].forEach(q => { for (let r = 0; r < 4; r++) { practiceKeys(q).forEach(k => introduce(k)); } out.push(q + ':' + SQ[q].words.filter(id => S.items['w:' + id + ':rec']).length + '/' + SQ[q].words.length); });
    const alg = []; reviewSet('alg'); SES.keys.forEach(k => alg.push(k.split(':')[1])); closeSession(); return {out, alg: uniq(alg).sort().join(',')}; });
  ok(drills.out.every(x => { const [a, b] = x.split(':')[1].split('/'); return a === b; }) && drills.alg === 'leren,les,nederlands,taal', 'gap words come up in Oefen; Algemeen words in "Herhaal: Algemeen · basiswoorden"');
  // 3. the two new squares
  const sq = await q.evaluate(() => ({a: PSQ.u12q4 && PSQ.u12q4.name + '/' + !!PSQ.u12q4.review, b: PSQ.u13q4 && PSQ.u13q4.name + '/' + !!PSQ.u13q4.review, m: marktId('u12') + ' ' + marktId('u13'), built: UNITS.filter(u => u.built).every(u => marktId(u.id) === u.id + 'q4'),
    rep: (() => { const r = parseReport('EDZ-VERSLAG v1\n{"v":1,"modus":"onderwerp","corrections":[{"wrong":"Ik weet hem.","right":"Ik ken hem.","why":"kennen for people","plan":"u12q4"}],"words":[{"w":"sleutel","p":"n","g":"de","d":"x","plan":"u13q4"}]}\nEDZ-EINDE'); return r.data.corrections[0].plan + ' ' + r.data.words[0].plan; })()}));
  ok(sq.a === 'Kennenplein/false' && sq.b === 'Hangplein/false' && sq.m === 'u12q5 u13q5' && sq.built, 'u12q4 Kennenplein and u13q4 Hangplein exist; only these unbuilt Grote Markten moved to q5');
  ok(sq.rep === 'u12q4 u13q4', 'a report item with "plan":"u12q4" no longer lands in Algemeen');
  // adjective forms for own words
  const adj = await q.evaluate(() => ['breed', 'zwaar', 'klaar', 'gewoon', 'voorspelbaar', 'scherp', 'gevaarlijk'].map(w => w + ':' + adjForms({w, p: 'adj'}).join('/')).join(' '));
  ok(adj === 'breed:breder/breedst zwaar:zwaarder/zwaarst klaar:klaarder/klaarst gewoon:gewoner/gewoonst voorspelbaar:voorspelbaarder/voorspelbaarst scherp:scherper/scherpst gevaarlijk:gevaarlijker/gevaarlijkst', 'adjective forms of own words follow the spelling rules: ' + adj);
  // 4. EDZ-WOORDEN v1: Mijn woorden 1
  await q.evaluate(() => { TAB = 'pad'; PAD.lvl = 'arc'; render(); });
  await q.click('[data-act=verslag]'); await q.waitForTimeout(100); await q.fill('#rep-t', fx('mijn-woorden-1.txt')); await q.click('#rep-go'); await q.waitForTimeout(250);
  const sum1 = (await q.textContent('#wi-sum')).replace(/\s+/g, ' ').trim();
  ok(sum1 === '94 nieuwe woorden · 0 al in de app · 0 aangevuld · 63 naar Algemeen' && !(await q.$('#wi-rej')), 'preview of mijn-woorden-1.txt: ' + sum1);
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'w1_preview.png')});
  await q.click('#wi-go'); await q.waitForTimeout(200);
  const after1 = await q.evaluate(() => { const s = S.sets.find(x => x.name === 'Mijn woorden 1'); const c = Object.values(S.custom);
    return {n: s && s.ids.length, custom: c.length, alg: c.filter(l => !l.plan).length, plans: c.filter(l => l.plan).length, kennen: (c.find(l => l.w === 'kennen') || {}).plan, onSquare: mineFor('u12q4').words.map(l => l.w).join(','), inHerhalen: s.ids.filter(id => S.items['w:' + id + ':rec']).length, waiting: S.drip.ids.length, maar: (c.find(l => l.w === 'maar') || {}).p, recent: startBlock({mode: 'onderwerp'}).includes('recent: ')}; });
  console.log('  imported:', JSON.stringify(after1));
  ok(after1.n === 94 && after1.custom === 94 && after1.alg === 63 && after1.plans === 31 && after1.kennen === 'u12q4' && after1.onSquare === 'kennen' && after1.maar === 'conj', 'after import, set "Mijn woorden 1" has 94 words; 31 on their square, 63 in Algemeen');
  ok(after1.inHerhalen === 12 && after1.waiting === 82, 'new words enter Herhalen 12 a day: 12 now, 82 waiting');
  const woordenMd = await q.evaluate(() => loadDict().then(() => DOCS['Woorden.md']()));
  ok(woordenMd === fs.readFileSync(path.join(__dirname, '..', 'praten-project', 'Woorden.md'), 'utf8'), 'Woorden.md generated after the import is the shared Woorden.md, set included');
  const snap = await q.evaluate(() => JSON.stringify([S.sets, S.custom, S.drip]));
  await q.click('[data-act=verslag]'); await q.waitForTimeout(100); await q.fill('#rep-t', fx('mijn-woorden-1.txt')); await q.click('#rep-go'); await q.waitForTimeout(250);
  const sum2 = (await q.textContent('#wi-sum')).replace(/\s+/g, ' ').trim();
  await q.click('#wi-go'); await q.waitForTimeout(150);
  ok(sum2.startsWith('0 nieuwe woorden · 94 al in de app') && snap === await q.evaluate(() => JSON.stringify([S.sets, S.custom, S.drip])), 'pasting it again changes nothing (' + sum2 + ')');
  // the next day 12 more; drilling the set releases them at once
  const drip = await q.evaluate(() => { S.drip.day = today() - 1; const a = dripRelease(); const w = S.drip.ids.length; reviewSet(S.sets.find(x => x.name === 'Mijn woorden 1').id); const k = SES.keys.length; const intro = SES.steps.filter(x => x.intro).length; closeSession(); return {a, w, after: S.drip.ids.length, k, intro}; });
  ok(drip.a === 12 && drip.w === 70 && drip.k === 15 && drip.after < 70 && drip.intro > 0, `next day 12 more (70 waiting); "Herhaal" on the set drills 15 and pulls waiting words in (${drip.after} left)`);
  // ---- 2.1: the Woorden tab by Soort · Stad · Thema · Set ----
  await q.click('#tabs [data-tab=woorden]'); await q.waitForTimeout(150);
  ok(!(await q.$('#main .btn:not(.line)')) && !(await q.$('[data-act=wseg]')) && !(await q.$('[data-act=wfilter]')), 'Woorden tab: no filled-green button, no old segments or filter chips');
  const views = await q.evaluate(() => { const n = allWords().length; const out = {n};
    ['soort', 'stad', 'thema', 'set'].forEach(v => { const gs = groupDefs(v); out[v] = gs.map(g => g.name + ':' + g.ids.length); out[v + 'Sum'] = gs.reduce((a, g) => a + g.ids.length, 0); });
    out.untagged = allWords().filter(l => !themeOf(l)).map(l => l.w); return out; });
  console.log('  views:', JSON.stringify({soort: views.soort, thema: views.thema, set: views.set, stad: views.stad.length + ' groups'}));
  ok(views.soortSum === views.n && views.stadSum === views.n && views.thema.length >= 15 && views.untagged.length === 0, `every word is in exactly one group per view (${views.n} words), and every word has a theme`);
  ok(views.stad.some(x => x.startsWith('Algemeen:')) && views.stad.some(x => /^Kennenplein|^Hemhaarhof/.test(x)) && views.set.some(x => x.startsWith('Mijn woorden 1:94')), 'Stad follows the curriculum (built and planned towns, Algemeen); Set lists your sets');
  await q.click('[data-act=wview][data-v=soort]'); await q.click('[data-act=wgroup][data-id="g:soort:n"]'); await q.waitForTimeout(100);
  const nn = await q.evaluate(() => $$('#wlist .wbody .li').length); await q.click('[data-act=wng][data-g=het]'); await q.waitForTimeout(100);
  ok(await q.evaluate(n => { const rows = $$('#wlist .wbody .li'); return rows.length < n && rows.every(r => r.querySelector('.art.het')); }, nn), 'opening the nouns shows them, and de/het filters only inside that group');
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'w3_soort.png')});
  await q.click('[data-act=wview][data-v=thema]'); await q.waitForTimeout(100);
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'w4_thema.png')});
  await q.click('[data-act=set-review][data-id="g:thema:eten"]'); await q.waitForTimeout(150);
  ok(await q.evaluate(() => SES && SES.keys.length > 0 && SES.keys.every(k => themeOf(LX(k.split(':')[1])) === 'eten')), 'Herhaal on the theme "Eten en drinken" drills only those words');
  await q.evaluate(() => closeSession());
  await q.click('[data-act=wview][data-v=set]'); await q.waitForTimeout(100);
  ok(await q.evaluate(() => { const g = [...document.querySelectorAll('.wgroup')].find(r => r.textContent.includes('Mijn woorden 1')); return !!g && /94 woorden · eigen lijst · 2026-10-12 · \d+ wachten/.test(g.textContent) && !!g.querySelector('[data-act=set-review]') && !!g.querySelector('.btn.line[data-act=cards]'); }), 'Set view shows "Mijn woorden 1" with Herhaal and Kaarten (both outlined)');
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'w2_sets.png')});
  // the set page: rename, export, re-import
  const setId = await q.evaluate(() => S.sets.find(x => x.name === 'Mijn woorden 1').id);
  await q.click(`[data-act=set-edit][data-id="${setId}"]`); await q.waitForTimeout(150);
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'w5_setpage.png')});
  await q.evaluate(() => { S.sets.push({id: 's-andere', name: 'Andere set', ids: []}); }); await q.click('[data-act=set-rename]'); await q.waitForTimeout(100); await q.fill('#rn-name', 'andere SET'); await q.click('#rn-form button[type=submit]'); await q.waitForTimeout(100);
  ok(/al een set met die naam/.test(await q.textContent('#rn-err')), 'rename: a name that is already used is refused');
  await q.fill('#rn-name', 'Woorden oktober 2026'); await q.click('#rn-form button[type=submit]'); await q.waitForTimeout(150);
  ok(await q.evaluate(id => S.sets.find(x => x.id === id).name === 'Woorden oktober 2026' && document.querySelector('#sp-name').textContent === 'Woorden oktober 2026', setId) && /## Set · Woorden oktober 2026 · eigen lijst/.test(await q.evaluate(() => DOCS['Woorden.md']())), 'rename a set; Woorden.md follows the new name');
  await q.click('[data-act=set-export]'); await q.waitForTimeout(100);
  const block = await q.inputValue('#ex-w'); await q.evaluate(() => closeSheet());
  const parsed = await q.evaluate(t => { const r = parseWords(t); return r.data ? {n: r.data.fresh.length, e: r.data.existing.length, rej: r.data.rejected.length, set: r.data.set} : r; }, block);
  ok(block.startsWith('EDZ-WOORDEN v1\n{"v":1,"set":"Woorden oktober 2026"') && block.trim().endsWith('EDZ-EINDE') && parsed.n === 0 && parsed.e === 94 && parsed.rej === 0, 'Deel als woordenlijst gives a valid EDZ-WOORDEN v1 block with all 94 words');
  // import under Ik, with a new name for the set
  await q.evaluate(() => closeOverlay('setpage')); await q.click('#tabs [data-tab=ik]'); await q.waitForTimeout(100);
  ok(await q.evaluate(() => { const b = document.querySelector('[data-act=word-import]'); const bk = [...document.querySelectorAll('.eyebrow')].find(e => e.textContent === 'Back-up'); return !!b && !!bk && b.closest('.stack').nextElementSibling === bk.closest('.stack'); }), 'Ik: "Verslag plakken" (word lists) sits right above Back-up');
  await q.click('[data-act=word-import]'); await q.waitForTimeout(100); await q.fill('#wim-t', block); await q.click('#wim-go'); await q.waitForTimeout(200);
  ok(await q.evaluate(() => $('#wi-name').value === 'Woorden oktober 2026' && !!$('input[name="wi-mode"][value=add]:checked')), 'same name as an existing set: preview offers "voeg toe" (default) or a new set');
  await q.fill('#wi-name', 'Week 41'); await q.waitForTimeout(50);
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'w6_import_name.png')});
  await q.click('#wi-go'); await q.waitForTimeout(150);
  const w41 = await q.evaluate(() => { const s = S.sets.find(x => x.name === 'Week 41'); return {n: s && s.ids.length, custom: Object.keys(S.custom).length}; });
  ok(w41.n === 94 && w41.custom === after1.custom, 'import under a new name: set "Week 41" links the same 94 words, no new copies');
  // a word list with themes; a word's theme can be changed on its card
  await q.evaluate(() => importWords('EDZ-WOORDEN v1\n{"v":1,"set":"Dieren","datum":"2026-10-12","words":[{"w":"egel","p":"n","g":"de","d":"een klein dier met stekels","s":"In de tuin woont een egel.","en":"hedgehog","plan":null,"thema":"Natuur en dieren"},{"w":"spin","p":"n","g":"de","d":"een klein dier met acht poten","s":"Er zit een spin in de hoek.","en":"spider","plan":null,"thema":"onzin"}]}\nEDZ-EINDE'));
  await q.click('#wi-go'); await q.waitForTimeout(100);
  ok(await q.evaluate(() => { const c = Object.values(S.custom); return themeOf(c.find(l => l.w === 'egel')) === 'natuur' && themeOf(c.find(l => l.w === 'spin')) === ''; }), '"thema" in a word list is read (by name or id); an unknown theme leaves the word "Zonder thema"');
  await q.evaluate(() => showWord('tram')); await q.click('[data-act=theme-pick]'); await q.waitForTimeout(100); await q.click('[data-act=theme-set][data-t=stad]'); await q.waitForTimeout(100);
  ok(await q.evaluate(() => S.themes.tram === 'stad' && groupDefs('thema').find(g => g.key === 'g:thema:stad').ids.includes('tram') && document.querySelector('#sheetback .wc-word') !== null), 'change a word\'s theme on its card');
  await q.evaluate(() => closeSheet());
  // delete a set: words stay
  await q.evaluate(() => { TAB = 'woorden'; render(); openSetPage(S.sets.find(x => x.name === 'Week 41').id); }); await q.click('#setpage [data-act=set-delete]'); await q.waitForTimeout(100);
  await q.evaluate(() => { [...document.querySelectorAll('#sheetback button')].find(x => x.textContent.trim() === 'Verwijder').click(); }); await q.waitForTimeout(100);
  ok(await q.evaluate(() => !S.sets.some(x => x.name === 'Week 41') && Object.values(S.custom).some(l => l.w === 'kennen') && !document.querySelector('#setpage')), 'delete a set: the set goes, its words stay');
  ok(await q.evaluate(() => { const l = Object.values(S.custom).find(x => x.w === 'breed'); showWord(l.id); const t = document.querySelector('.facts').textContent; closeSheet(); return t.includes('breder'); }), 'word card of breed shows breder');
  // 6. a block with broken entries imports the rest and lists the broken ones (smart quotes, article in w, file picker)
  await q.evaluate(() => { TAB = 'pad'; render(); }); await q.click('[data-act=verslag]'); await q.waitForTimeout(100);
  await q.setInputFiles('#rep-f', path.join(DIR, 'woorden-broken.txt')); await q.waitForTimeout(300);
  const sum3 = (await q.textContent('#wi-sum')).replace(/\s+/g, ' ').trim(); const rej = (await q.textContent('#wi-rej')).replace(/\s+/g, ' ');
  console.log('  broken block:', sum3, '|', rej);
  ok(sum3 === '3 nieuwe woorden · 2 al in de app · 0 aangevuld · 1 naar Algemeen · 3 niet ingelezen' && /3 niet ingelezen/.test(rej) && /zonder zin: ontbreekt: s/.test(rej) && /bureau: zelfstandig naamwoord zonder de\/het/.test(rej) && /Vliegen: staat twee keer/.test(rej), 'broken entries are listed, the rest is ready to import (.txt file picker)');
  await q.click('#wi-go'); await q.waitForTimeout(150);
  ok(await q.evaluate(() => { const s = S.sets.find(x => x.name === 'Testset'); const k = Object.values(S.custom).find(l => l.w === 'kraanvogel'); return s.ids.length === 5 && k && k.g === 'de' && k.plan === 'u2q3' && s.ids.includes('tram') && !S.custom.tram; }), 'imported: kraanvogel (de, from "de kraanvogel"), vliegen, onder + linked tram and want, nothing overwritten');
  for (const bad of ['EDZ-WOORDEN v1\n{"set":"x","words":[]}\nEDZ-EINDE', 'EDZ-WOORDEN v1\n{"words":[{"w":"a"}]}\nEDZ-EINDE', 'EDZ-WOORDEN v1\n{kapot\nEDZ-EINDE', 'EDZ-WOORDEN v1\n{"set":"x","words":[null,5,"x",{"w":{}}]}\nEDZ-EINDE']) {
    const r = await q.evaluate(t => { try { const x = importWords(t); closeOverlay('wimport'); return x.error || 'preview'; } catch (e) { return 'THROW ' + e.message; } }, bad);
    ok(!r.startsWith('THROW'), 'word list never crashes: ' + r);
  }
  // ---- 2.2: cards ----
  const ft = await q.evaluate(() => [['Morgen ik neem de tram.', 'Morgen neem ik de tram.'], ['Ik zie de huis.', 'Ik zie het huis.'], ['Hij neem de tram.', 'Hij neemt de tram.'], ['Ik woon in Antwerpn.', 'Ik woon in Antwerpen.'], ['Een mooi stad.', 'Een mooie stad.'], ['Ik neem de bus.', 'Ik neem de trein.']].map(([wrong, right]) => fixType({wrong, right})).join(',') + '|' + fixType({wrong: 'a', right: 'b', type: 'verb form'}));
  ok(ft === 'word order,article,verb form,spelling,adjective,word choice|verb form', 'kind of mistake: from the report, or worked out from the two sentences (' + ft + ')');
  await q.evaluate(() => { closeOverlay('proc'); closeSheet(); S.fix.ftest = {wrong: 'Morgen ik neem de tram.', right: 'Morgen neem ik de tram.', why: 'Time in slot 1, so the verb comes next.', type: 'word order', src: 'onderwerp', date: '2026-10-12', plan: 'u1q2'}; startSession({keys: ['c:ftest:fix'], intros: false}); });
  await q.waitForTimeout(150);
  const fc = await q.evaluate(() => ({sub: $('#ses-body .ex-sub').textContent.replace(/\s+/g, ' '), d: $$('#ses-body .fx.d').map(x => x.textContent)}));
  ok(/Woordvolgorde · Tramplein · inversie/.test(fc.sub) && /uit je gesprek met Claude, 12 okt/.test(fc.sub) && fc.d.length >= 1, 'Verbeter de zin shows the kind of mistake, the square and where it came from: ' + fc.sub.trim());
  ok(!(await q.evaluate(() => !!$('#ses-body .fixw.hint'))), 'the hint is hidden until asked');
  await q.click('[data-act=fix-hint]'); await q.waitForTimeout(80);
  ok(await q.evaluate(() => !!$('#ses-body .fixw.hint') && getComputedStyle($('#ses-body .fx.d')).textDecorationLine === 'none' && getComputedStyle($('#ses-body .fx.d')).backgroundColor !== 'rgba(0, 0, 0, 0)' && !$('[data-act=fix-hint]')), 'Hint marks the words that are wrong (a tint, not an underline: underline is for tappable words): ' + fc.d.join(', '));
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'c1_fix.png')});
  await q.fill('#ex-in', 'Morgen neem ik de tram'); await q.click('#ex-form button'); await q.waitForTimeout(80);
  ok(await q.evaluate(() => $('#fb .fb.ok') !== null), 'the corrected sentence is accepted');
  await q.evaluate(() => closeSession());
  // conjugation in a sentence: Herhalen (type) alongside the bare drill
  const cs = await q.evaluate(() => { introduce('w:nemen:conj'); const kinds = new Set(); for (let i = 0; i < 40; i++) kinds.add(makeEx('w:nemen:conj', 'drill').label); const ex = conjSentEx('w:nemen:conj', LX('nemen'), conjSentences(LX('nemen'))[0], 'drill'); return {kinds: [...kinds].sort().join(','), sub: ex.sub, prompt: ex.prompt}; });
  ok(cs.kinds === 'conj,conjS' && /\(nemen · (nu|verleden tijd)\)/.test(cs.sub) && /blank/.test(cs.prompt), 'Herhalen: conjugation comes both as the bare drill and inside a sentence, with infinitive and tense');
  // Scroll: synonym/antonym, definition and conjugation cards
  await q.evaluate(() => { ['duur', 'groot', 'vaak', 'links', 'mooi', 'vertrekken'].forEach(id => { S.seen[id] = 1; introduce('w:' + id + ':rec'); }); introduce('w:nemen:conj'); introduce('w:komen:conj'); TAB = 'pad'; render(); openFeed(); });
  await q.waitForTimeout(300);
  const fk = await q.evaluate(() => Object.values(FC).filter(c => FEED && $(`.fcard[data-fid="${c.fid}"]`)).map(c => c.ex ? c.ex.label : c.kind));
  console.log('  scroll cards:', fk.join(' '));
  ok(fk.includes('syn') || fk.includes('ant'), 'Scroll has synonym/antonym cards'); ok(fk.includes('def'), 'Scroll has "welk woord is het?" definition cards'); ok(fk.includes('conjS'), 'Scroll has conjugation-in-a-sentence cards (multiple choice)');
  const fa = await q.evaluate(() => { const c = Object.values(FC).find(c => c.kind === 'r' && c.ex); const before = S.items[c.ex.key].r; feedAnswer(c.fid, c.ex.answer); return {ok: !!$(`.fcard[data-fid="${c.fid}"] .fb.ok`), counted: S.items[c.ex.key].r === before + 1, key: c.ex.key}; });
  ok(fa.ok && fa.counted && /:rec$/.test(fa.key), 'answering a synonym/antonym card counts for that word\'s "recognise" review');
  await q.evaluate(() => { const c = Object.values(FC).find(c => c.kind === 'r'); $(`.fcard[data-fid="${c.fid}"]`).scrollIntoView(); }); await q.waitForTimeout(200);
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'c2_scroll_rel.png')});
  await q.evaluate(() => { const c = Object.values(FC).find(c => c.ex && c.ex.label === 'conjS'); $(`.fcard[data-fid="${c.fid}"]`).scrollIntoView(); }); await q.waitForTimeout(200);
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'c3_scroll_conj.png')});
  await q.evaluate(() => closeFeed());
  // synonyms and antonyms on the word card, also for own words and from a word list
  await q.evaluate(() => showWord('duur')); const wc = (await q.textContent('#sheetback .rel')).replace(/\s+/g, ' ');
  if (process.env.SHOTS) await q.screenshot({path: path.join(process.env.SHOTS, 'c4_wordcard.png')});
  await q.evaluate(() => { closeSheet(); showWord(Object.values(S.custom).find(l => l.w === 'lachen').id); }); const wc2 = (await q.textContent('#sheetback .rel')).replace(/\s+/g, ' '); await q.evaluate(() => closeSheet());
  ok(/tegenovergestelde: goedkoop/.test(wc) && /tegenovergestelde: wenen/.test(wc2), 'word card: "' + wc.trim() + '"; own word lachen: "' + wc2.trim() + '"');
  await q.evaluate(() => importWords('EDZ-WOORDEN v1\n{"v":1,"set":"Gevoelens","datum":"2026-10-12","words":[{"w":"blij","p":"adj","d":"in een goede stemming","s":"Ik ben blij dat je er bent.","en":"happy, glad","syn":"vrolijk, opgewekt","ant":["verdrietig"],"plan":null}]}\nEDZ-EINDE')); await q.click('#wi-go'); await q.waitForTimeout(100);
  const bl = await q.evaluate(() => { const l = Object.values(S.custom).find(x => x.w === 'blij'); const set = S.sets.find(x => x.name === 'Gevoelens'); return {r: relOf(l), out: wordsBlock(set.id)}; });
  ok(bl.r.syn.join('/') === 'vrolijk/opgewekt' && bl.r.ant.join('/') === 'verdrietig' && /"syn":\["vrolijk","opgewekt"\],"ant":\["verdrietig"\]/.test(bl.out), 'a word list can bring "syn" and "ant" (list or text); Deel als woordenlijst writes them back');

  // 7. a report still works exactly as before in the same box
  await q.click('[data-act=verslag]'); await q.waitForTimeout(100); await q.fill('#rep-t', fx('valid.txt')); await q.click('#rep-go'); await q.waitForTimeout(250);
  ok(!!(await q.$('#proc #proc-save')) && !(await q.$('#wimport')), 'pasting an EDZ-VERSLAG v1 block still opens the report review');
  await W.close();

  // ---- 2.7 (brief 2): themes for words already in the app, reports with thema, Woorden.md, backup, mistakes ----
  const T = await openApp(); const t = T.p;
  await t.evaluate(() => { closeOverlay('welcome'); closeOverlay('tour'); S.coach = {tour: 1, pad: 1, praten: 1, plan: 1, woorden: 1}; render(); });
  const THEMA = ['thema-oranje-boek.txt', 'thema-quizlet-1.txt', 'thema-quizlet-2.txt', 'thema-quizlet-3.txt', 'thema-doggie.txt'];
  // The user's state before: the five sets imported earlier, without a thema
  for (const f of THEMA) await t.evaluate(txt => { const r = parseWords(txt.replace(/,"thema":"[a-z]+"/g, '')).data; saveWords(r); }, fx(f));
  const noThemeBefore = await t.evaluate(() => Object.values(S.custom).filter(l => !themeOf(l)).length);
  // pasting quizlet-1 through the real import screen
  await t.evaluate(() => { TAB = 'ik'; render(); }); await t.click('[data-act=word-import]'); await t.waitForTimeout(100);
  await t.fill('#wim-t', fx('thema-quizlet-1.txt')); await t.click('#wim-go'); await t.waitForTimeout(200);
  const q1 = (await t.textContent('#wi-sum')).replace(/\s+/g, ' ').trim();
  const lexIn1 = await t.evaluate(txt => parseWords(txt).data.existing.filter(x => !LX(x.id).custom).length, fx('thema-quizlet-1.txt'));
  console.log('  quizlet-1 preview:', q1, '· app words among them (they keep their app theme):', lexIn1);
  ok(q1.startsWith('0 nieuwe woorden · 150 al in de app · ' + (150 - lexIn1) + ' aangevuld'), 'thema-quizlet-1: 0 new · 150 existing · every own word without a theme gets one (aangevuld)');
  await t.click('#wi-go'); await t.waitForTimeout(150);
  const q1set = await t.evaluate(() => { const set = S.sets.find(x => x.name === 'Import - Quizlet 1'); return {n: set.ids.length, themed: set.ids.filter(id => themeOf(LX(id))).length}; });
  ok(q1set.n === 150 && q1set.themed === 150, 'after importing: all 150 words of the set have a theme (' + q1set.themed + ')');
  const again = await t.evaluate(txt => parseWords(txt).data.existing.filter(x => Object.keys(x.fill).length).length, fx('thema-quizlet-1.txt'));
  ok(again === 0, 'pasting it again: 0 aangevuld');
  for (const f of THEMA) await t.evaluate(txt => saveWords(parseWords(txt).data), fx(f));
  const all = await t.evaluate(() => { const ids = [...new Set(S.sets.filter(x => x.name.startsWith('Import - ')).flatMap(x => x.ids))]; const per = S.sets.filter(x => x.name.startsWith('Import - ')).reduce((a, x) => a + x.ids.length, 0);
    const byTheme = THEMES.reduce((a, th) => a + ids.filter(id => themeOf(LX(id)) === th.id).length, 0); return {per, unique: ids.length, none: ids.filter(id => !themeOf(LX(id))).map(id => LX(id).w), byTheme}; });
  console.log('  five sets:', JSON.stringify({entries: all.per, uniqueWords: all.unique, withoutTheme: all.none.length, noThemeBefore}));
  ok(all.per === 678 && all.none.length === 0 && all.byTheme === all.unique, 'after all five files: all 678 entries have a theme, none "Zonder thema", every word shows under one theme');
  // a theme that is already there stays
  const keep = await t.evaluate(() => { const l = Object.values(S.custom).find(x => x.w === 'kalk'); const th0 = themeOf(l);
    saveWords(parseWords('EDZ-WOORDEN v1\n{"v":1,"set":"Test","datum":"2026-10-12","words":[{"w":"kalk","p":"n","g":"de","d":"x","s":"Kalk is wit.","en":"lime","thema":"eten"}]}\nEDZ-EINDE').data); return [th0, themeOf(l)]; });
  ok(keep[0] === 'wonen' && keep[1] === 'wonen', 'a word that has a theme keeps it when a block brings another thema (' + keep.join(' → ') + ')');
  // EDZ-VERSLAG: a new word with "thema":"wonen", syn and ant; and a known word gets its empty theme
  const rep = 'EDZ-VERSLAG v1\n{"v":1,"modus":"onderwerp","datum":"2026-10-12","onderwerp":"Thuis","beurten":6,"samenvatting":"Je vertelde over je huis.","words":[{"w":"vensterbank","p":"n","g":"de","pl":"vensterbanken","dim":"","d":"de plank onder een raam","s":"De plant staat op de vensterbank.","en":"windowsill","plan":null,"thema":"wonen","syn":["vensterblad"]}]}\nEDZ-EINDE';
  await t.evaluate(r => { importReport(r); }, rep); await t.waitForTimeout(150); await t.click('#proc-save'); await t.waitForTimeout(150);
  const vb = await t.evaluate(() => { const l = Object.values(S.custom).find(x => x.w === 'vensterbank'); return l && [themeOf(l), relOf(l).syn.join()]; });
  ok(vb && vb[0] === 'wonen' && vb[1] === 'vensterblad', 'EDZ-VERSLAG: a new word with "thema":"wonen" (and syn) saves them');
  // Woorden.md
  await t.evaluate(() => { S.sets.push({id: 'sdel', name: 'Uit de les – week 40', src: 'woorden', ids: [Object.keys(S.custom)[0]]}); deleteSet('sdel'); }); await t.waitForTimeout(80); await t.click('#cf-yes'); await t.waitForTimeout(80);
  const md = await t.evaluate(() => loadDict().then(() => DOCS['Woorden.md']()));
  // every entry is "de/het lemma (gloss)" or, in the Woordenboek, "de/het lemma"; a lemma may repeat only as a different part of speech (dat: pronoun and conjunction)
  const entries = md.split('\n').filter(l => !l.startsWith('#') && /\S/.test(l) && !/^[A-Z]/.test(l)).flatMap(l => l.includes(' (') ? [...l.matchAll(/(?:^|; )((?:de |het )?[^;()\[\]]+?) \(/g)].map(m => m[1]) : l.split('; ')).map(e => e.replace(/^(de|het) /, '').trim());
  const nP = await t.evaluate(() => { const m = {}; LEX.concat(Object.values(S.custom), DICT).forEach(l => { const k = norm(l.w); (m[k] = m[k] || new Set()).add(l.p); }); return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.size])); });
  const cnt = {}; entries.forEach(e => { cnt[e] = (cnt[e] || 0) + 1; });
  const dup = Object.keys(cnt).filter(e => cnt[e] > (nP[e.toLowerCase()] || 1));
  ok(md.startsWith('# Woorden — Elke Dag Zin\n') && /\n## Woordenboek · /.test(md) && !dup.length && /\[(u\d+q\d+|—) · (eten|natuur|lichaam|wonen)\]/.test(md) && !/Uit de les – week 40/.test(md),
    'Woorden.md: starts with "# Woorden", has a Woordenboek section, no duplicate lemmas' + (dup.length ? ' (' + dup.slice(0, 5).join(', ') + ')' : '') + ', themes in the set sections, a deleted set is gone');
  // backup summary: plein_nu is always S.cur; klaar = the app's own rule (Ontdek, Oefen, Luister gehaald or tested out), Lees and Gebruik not needed
  const bk = await t.evaluate(() => { S.sq = {u1q1: {steps: {ontdek: 1, oefen: 100, luister: 90}}, u1q2: {steps: {ontdek: 1, oefen: 'test', luister: 'test'}}, u1q3: {steps: {ontdek: 1, oefen: 100, lees: 100, gebruik: 1}}}; S.cur = 'u2q1';
    const h = backupHeader().samenvatting; return {h, same: Object.keys(S.sq).every(q => pleinKlaar(q) === sqComplete(q))}; });
  const ids = bk.h.pleinen_klaar.map(x => x.split(' ')[0]);
  ok(bk.h.plein_nu.startsWith('u2q1 ') && ids.join() === 'u1q1,u1q2' && bk.same, 'backup summary: plein_nu is S.cur (' + bk.h.plein_nu + '); klaar without Lees or Gebruik, a test-out counts, a plein without Luister is not klaar (' + ids.join() + ')');
  // mistakes: a misheard name is not stored; a stored mistake can be deleted
  const mk = await t.evaluate(() => { const n0 = Object.keys(S.fix).length; addFix({wrong: 'op de meer', right: 'op de Meir', why: 'x'}, 'onderwerp', null); const n1 = Object.keys(S.fix).length;
    addFix({wrong: 'Ik heb gaan naar de markt.', right: 'Ik ben naar de markt gegaan.', why: 'zijn'}, 'onderwerp', 'u5q3'); const id = Object.keys(S.fix).find(k => S.fix[k].right.startsWith('Ik ben')); return {n0, n1, id, item: !!S.items['c:' + id + ':fix']}; });
  await t.evaluate(id => deleteFix(id), mk.id); await t.waitForTimeout(80); await t.click('#cf-yes'); await t.waitForTimeout(80);
  const gone = await t.evaluate(id => !S.fix[id] && !S.items['c:' + id + ':fix'], mk.id);
  ok(mk.n1 === mk.n0 && mk.item && gone, 'a dictated slip like "op de meer → op de Meir" is not stored; a stored mistake can be deleted (and leaves Herhalen)');
  // 2.8: the opdracht shows its goal and how it is scored before copying; the report gives Gebruik a score like Oefen
  const op = await t.evaluate(() => { S.sq.u2q2 = {steps: {ontdek: 1}}; openPraten({mode: 'opdracht', q: 'u2q2'}); const c = document.querySelector('.opdr'); const txt = c ? c.textContent : ''; const blk = startBlock({mode: 'opdracht', q: 'u2q2'}); closeSheet();
    const C = n => Array.from({length: n}, () => ({wrong: 'ik zoekt', right: 'ik zoek', why: 'x'}));
    const base = {modus: 'opdracht', plein: 'u2q2', beurten: 8};
    const full = gebruikScore({...base, doelen: [1, true], corrections: C(2)}), part = gebruikScore({...base, doelen: [0.33, 0], corrections: C(6), beurten: 4}),
      old = gebruikScore({...base, doelBereikt: true, corrections: []}), many = gebruikScore({...base, doelen: [1, 1], corrections: C(6)});
    const html = reportStatus({...base, doelen: [0.33, 0], corrections: C(6), beurten: 4});
    // saving: a pass stores the score, a fail stores nothing, the best score stays, a legacy 1 stays
    saveReport({...base, datum: '2026-10-14', onderwerp: 'x', doelen: [0.33, 0], corrections: C(6), beurten: 4, words: [], fill: []}, 'h1'); const afterFail = S.sq.u2q2.steps.gebruik;
    saveReport({...base, datum: '2026-10-14', onderwerp: 'x', doelen: [1, 1], corrections: C(2), words: [], fill: []}, 'h2'); const afterPass = S.sq.u2q2.steps.gebruik;
    saveReport({...base, datum: '2026-10-14', onderwerp: 'x', doelen: [1, 1], corrections: C(4), words: [], fill: []}, 'h3'); const afterLower = S.sq.u2q2.steps.gebruik;
    const lv = houseLevel('u2q2', 'gebruik'); S.sq.u2q3 = {steps: {gebruik: 1}}; const legacy = houseLevel('u2q3', 'gebruik');
    return {txt, items: c ? c.querySelectorAll('ul.doel li').length : 0, doelLine: blk.split('\n').find(l => l.startsWith('doel:')), full: full.score, part: part.score, old: old.score, many: many.score, html, afterFail, afterPass, afterLower, lv, legacy}; });
  // 2.25: a small mistake (ernst klein: u/je, an adjective -e, spelling) counts for a quarter of a real one; an old report's spelling counts as klein
  const er = await t.evaluate(() => { const base = {modus: 'opdracht', plein: 'u2q2', beurten: 8, doelen: [1, 1]};
    const K = n => Array.from({length: n}, () => ({wrong: 'Kan jij me helpen?', right: 'Kan u me helpen?', why: 'u for a stranger', ernst: 'klein'}));
    const F = n => Array.from({length: n}, () => ({wrong: 'ik zoekt', right: 'ik zoek', why: 'x', ernst: 'fout'}));
    const small = gebruikScore({...base, corrections: K(4)}), real = gebruikScore({...base, corrections: F(4)}), mix = gebruikScore({...base, corrections: K(4).concat(F(1))}),
      oldSp = gebruikScore({...base, corrections: [{wrong: 'I ga', right: 'Ik ga', why: 'x', type: 'spelling'}]}), oldWo = gebruikScore({...base, corrections: [{wrong: 'ik zoekt', right: 'ik zoek', why: 'x', type: 'verb form'}]});
    const r = parseReport('EDZ-VERSLAG v1\n{"v":1,"modus":"opdracht","plein":"u2q2","beurten":8,"doelen":[1,1],"corrections":[{"wrong":"Wil jij","right":"Wilt u","why":"u","ernst":"klein"},{"wrong":"Ik heb gaan","right":"Ik ben gegaan","why":"zijn","ernst":"onzin"},{"wrong":"I ga","right":"Ik ga","why":"x","type":"spelling"}]}\nEDZ-EINDE').data;
    const html = reportStatus({...base, corrections: K(4).concat(F(1))});
    return {small: small.score, real: real.score, mix: mix.score, oldSp: oldSp.score, oldWo: oldWo.score, ernst: r.corrections.map(c => c.ernst).join(','), line: /1 fout en 4 kleine foutjes/.test(html)}; });
  ok(er.small === 96 && er.real === 85 && er.mix === 93 && er.oldSp === 99 && er.oldWo === 96 && er.ernst === 'klein,fout,klein' && er.line,
    'Gebruik: 4 small mistakes in 8 beurten cost a quarter of 4 real ones; the report keeps ernst (unknown = fout, old spelling = klein); the review says "1 fout en 4 kleine foutjes" (' + JSON.stringify(er) + ')');
  ok(/Plein 2 Theaterplein/.test(op.txt) && /Om te slagen/.test(op.txt) && /vriendin/.test(op.txt) && /80%/.test(op.txt) && op.items === 2 && op.doelLine === 'doel: 1) Begin 2 zinnen met een tijd plus een scheidbaar werkwoord (Om zeven uur haal ik je op, Daarna komen we aan) · 2) Stel 1 vraag met een scheidbaar werkwoord (Bel je me nog op?)',
    'opdracht: the Praten sheet shows the plein, the role, the pass conditions and the 80% rule; the start block numbers the goals (' + op.doelLine + ')');
  ok(op.full === 93 && op.part === 12 && op.old === 100 && op.many === 78 && /Gebruik: 12%/.test(op.html) && /nog niet gehaald/.test(op.html) && /6 fouten in 4 beurten/.test(op.html),
    'Gebruik score: all goals + 2 fouten in 8 beurten = 93%, a third of one goal + 6 in 4 = 12%, an old report with doelBereikt = 100%, all goals + 6 in 8 = 78%, not gehaald (' + [op.full, op.part, op.old, op.many] + ')');
  ok(op.afterFail === undefined && op.afterPass === 93 && op.afterLower === 93 && op.lv === 1 && op.legacy === 2,
    'Gebruik saves: below 80% nothing, a pass stores its %, the best score stays, a done Gebruik from before scores counts as 100% (' + [op.afterFail, op.afterPass, op.afterLower, op.lv, op.legacy] + ')');
  // 2.9: Spreken or Schrijven on the goal card; the Ik meters Lezen, Spreken and Schrijven use the best scores
  const km = await t.evaluate(() => {
    S.sq = {}; const n = SQUARES.filter(q => UNIT[q.u].built).length + UNITS.filter(u => u.built).length, nr = SQUARES.filter(q => UNIT[q.u].built && READ[q.id]).length;
    const zero = [meterStat('lees'), meterStat('spreken'), meterStat('schrijven')];
    openPraten({mode: 'opdracht', q: 'u2q2'}); document.querySelector('[data-pr=kanaal][data-v=schrijven]').click(); const blk = document.querySelector('#pr-block').value; const hint = document.querySelector('.opdr').textContent; closeSheet();
    const C = k => Array.from({length: k}, () => ({wrong: 'ik zoekt', right: 'ik zoek', why: 'x'}));
    const rep = (kanaal, doelen, c) => cleanReport({v: 1, modus: 'opdracht', datum: '2026-10-16', onderwerp: 'x', plein: 'u2q2', beurten: 8, kanaal, doelen, corrections: C(c)});
    const r1 = rep('schrijven', [1, 1], 0), r2 = rep(undefined, [0.5, 0], 4); saveReport({...r1, words: [], fill: []}, 'k1'); saveReport({...r2, words: [], fill: []}, 'k2');
    S.sq.u1q1 = {steps: {lees: 80}, best: {lees: 80}}; S.sq.u1q2 = {steps: {}, best: {lees: 60}}; S.sq.u1q3 = {steps: {gebruik: 1}};
    const m = [meterStat('lees'), meterStat('spreken'), meterStat('schrijven')]; S.settings.praten.kanaal = 'spreken';
    const ik = (TAB = 'ik', render(), document.body.textContent);
    return {zero, blk: /\nkanaal: schrijven\n/.test(blk), hint: /Telt voor Schrijven/.test(hint), k1: r1.kanaal, k2: r2.kanaal, best: S.sq.u2q2.best, m, exp: [140 / 100 / nr, (100 + 33) / 100 / n, 100 / 100 / n], later: /later/.test(document.querySelector('.bar') ? $$('.bar').map(b => b.textContent).join() : 'later')}; });
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  ok(km.zero.every(x => x === 0) && km.blk && km.hint && km.k1 === 'schrijven' && km.k2 === 'spreken' && km.best.schrijven === 100 && km.best.spreken === 33 && km.m.every((x, i) => near(x, km.exp[i])) && !km.later,
    'Spreken/Schrijven: the goal card chooses the kanaal, the start block and report carry it (missing = spreken), the best score per kanaal is kept (' + JSON.stringify(km.best) + '); Ik shows Lezen, Spreken and Schrijven as % (' + km.m.map(x => Math.round(x * 100)) + ')');
  await T.close();
  if (T.errs.length) { console.log('PAGE ERRORS (brief 2)', T.errs); fails.push('page errors (brief 2)'); }
  if (errs.length) { console.log('PAGE ERRORS', errs); fails.push('page errors'); }
  console.log(fails.length ? `FAIL: ${fails.length}` : 'OK: report import and start block');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
