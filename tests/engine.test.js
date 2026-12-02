// 引擎单测：node tests/engine.test.js
// 纯 node 运行，无测试框架依赖。每条断言计数，最后输出汇总并非零退出表示失败。
const path = require('path');
const root = path.resolve(__dirname, '..');
const req = (m) => require(path.join(root, m));

const { detectPitch } = req('engine/pitch/yin');
const note = req('engine/pitch/note');
const { createTracker } = req('engine/pitch/tracker');
const { createWindowSplitter, int16ToFloat32 } = req('engine/audio/recorder');
const score = req('engine/assess/score');
const srs = req('engine/learning/srs');
const { createAdaptive, applyMethod } = req('engine/learning/adaptive');
const { buildQuest, actsProgress } = req('engine/learning/quest');
const P = req('engine/game/progress');
const { parseMusicXML } = req('engine/data/musicxml');
const { parseMelody } = req('engine/data/notation');
const { unitFromLesson } = req('engine/data/lessons');
const { CURRICULUM, ACTS, getDay, actOf } = req('data/curriculum');
const { pick, COPY } = req('engine/feedback/copy');

let pass = 0;
let fail = 0;
const failures = [];
function ok(cond, msg) {
    if (cond) { pass++; } else { fail++; failures.push(msg); }
}
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, `${msg} (got ${a}, want ${b}±${tol})`); }
function section(name) { console.log('\n# ' + name); }

// ---------------- YIN ----------------
section('YIN 音高检测');
{
    const SR = 44100, N = 2048;
    const sine = (f, harm) => { const b = new Float32Array(N); for (let i = 0; i < N; i++) { b[i] = 0.3 * Math.sin(2 * Math.PI * f * i / SR) + 0.3 * (harm || 0) * Math.sin(4 * Math.PI * f * i / SR); } return b; };
    let maxErr = 0;
    for (let m = 45; m <= 84; m++) {
        const f = 440 * Math.pow(2, (m - 69) / 12);
        const r = detectPitch(sine(f, 0.2), SR);
        maxErr = Math.max(maxErr, Math.abs(1200 * Math.log2(r.freq / f)));
    }
    near(maxErr, 0, 1.0, 'A2–C6 合成音最大误差 ≤ 1 音分');
    const det = 440 * Math.pow(2, 7 / 1200);
    const nb = sine(det, 0.3);
    for (let i = 0; i < N; i++) nb[i] += (Math.random() - 0.5) * 0.02;
    near(1200 * Math.log2(detectPitch(nb, SR).freq / 440), 7, 1.5, '失谐 +7 音分 + 噪声仍能测出');
    eq(detectPitch(new Float32Array(N), SR).freq, -1, '静音返回 -1');
    eq(detectPitch(new Float32Array(100), SR).freq, -1, '窗口过短返回 -1');
    const t0 = Date.now();
    for (let i = 0; i < 50; i++) detectPitch(sine(220, 0.2), SR);
    ok((Date.now() - t0) / 50 < 8, '单帧耗时 < 8ms（移动端余量）');
}

// ---------------- 音名 / 音分 ----------------
section('音名 / 音分 / 简谱');
{
    near(note.freqFromMidi(69), 440, 1e-9, 'A4 = 440Hz');
    eq(note.noteName(60), 'C4', 'midi 60 = C4');
    eq(note.noteName(61), 'C♯4', 'midi 61 = C♯4');
    near(note.centsAgainstMidi(440 * Math.pow(2, 10 / 1200), 69), 10, 0.01, '+10 音分');
    eq(note.centsAgainstMidi(880, 69), 50, '偏差 clamp 到 +50');
    eq(note.accuracyFromCents(0), 100, '0 音分 → 100');
    eq(note.accuracyFromCents(25), 50, '25 音分 → 50');
    eq(note.accuracyFromCents(-80), 0, '超范围 → 0');
    eq(note.jianpuDegree(60, 60).text, '1', 'C4 在 C 调 = 1');
    eq(note.jianpuDegree(62, 60).text, '2', 'D4 = 2');
    eq(note.jianpuDegree(72, 60), { text: '1', octave: 1, chromatic: false }, 'C5 = 高音 1');
    eq(note.jianpuDegree(59, 60).octave, -1, 'B3 = 低音 7');
    eq(note.jianpuDegree(61, 60).text, '♯1', 'C♯4 = ♯1');
    eq(note.jianpuDegree(67, 67).text, '1', 'G 调 do = G');
    eq(note.intervalName(7), '纯五度', '7 半音 = 纯五度');
}

// ---------------- 跟踪器 ----------------
section('音高平滑');
{
    const tr = createTracker();
    eq(tr.push({ freq: -1, confidence: 0, rms: 0 }, 0), null, '无声 → null');
    const c1 = tr.push({ freq: 261.6, confidence: 1, rms: 0.1 }, 50);
    eq(c1.midi, 60, 'C4 识别');
    const c2 = tr.push({ freq: -1, confidence: 0, rms: 0 }, 100);
    eq(c2 && c2.midi, 60, '短暂无声保持上一值');
    eq(c2 && c2.held, true, '保持标记 held');
    const c3 = tr.push({ freq: -1, confidence: 0, rms: 0 }, 400);
    eq(c3, null, '超过 holdMs 释放');
    const c4 = tr.push({ freq: 523.3, confidence: 0.7, rms: 0.1 }, 450); // 低置信度倍频跳变
    ok(c4 === null || c4.midi !== 72, '低置信度倍频跳变不直接跟随');
}

// ---------------- 采集缓冲 ----------------
section('PCM 缓冲切分');
{
    const out = [];
    const sp = createWindowSplitter(8, (w) => out.push(Array.from(w)));
    sp.push(new Float32Array([1, 2, 3]));
    eq(out.length, 0, '不足一个窗口不输出');
    sp.push(new Float32Array([4, 5, 6, 7, 8, 9, 10]));
    eq(out.length, 1, '凑满后输出 1 窗');
    eq(out[0], [1, 2, 3, 4, 5, 6, 7, 8], '窗口内容顺序正确');
    sp.push(new Float32Array([11, 12, 13, 14, 15, 16]));
    eq(out.length, 2, '累计输出 2 窗');
    eq(out[1], [9, 10, 11, 12, 13, 14, 15, 16], '第二窗从上次余量接续');
    const buf = new ArrayBuffer(6);
    new DataView(buf).setInt16(0, 32767, true);
    new DataView(buf).setInt16(2, -32768, true);
    new DataView(buf).setInt16(4, 0, true);
    const f = int16ToFloat32(buf);
    near(f[0], 0.99997, 1e-4, 'int16 → float 正');
    near(f[1], -1, 1e-6, 'int16 → float 负');
    near(f[2], 0, 1e-9, 'int16 → float 零');
}

// ---------------- 评分 ----------------
section('评分');
{
    const f = (midi, t) => ({ freq: note.freqFromMidi(midi), t });
    const hit = score.judgeNote(60, [f(60, 0), f(60, 60), f(60, 120), f(60, 180), f(60, 240), f(60, 300)]);
    ok(hit.hit && hit.accuracy >= 99, '站稳 300ms 命中');
    const off = score.judgeNote(60, [f(60.1, 0), f(60.1, 60), f(60.1, 120)]);
    ok(off.hit === false || off.accuracy < 100, '+10 音分有记录');
    const far = score.judgeNote(60, [f(64, 0), f(64, 60), f(64, 120), f(64, 180)]);
    eq(far.hit, false, '唱成大三度 → 未命中');
    eq(score.judgeNote(60, []).hit, false, '无声 → 未命中');
    const sum = score.summarizePhrase([{ hit: true, accuracy: 100, cents: 0 }, { hit: false, accuracy: 0, misses: 3 }, { hit: true, accuracy: 80, cents: 10 }]);
    eq(sum.pitchScore, 60, '音准分 = 均值');
    eq(sum.hits, 2, '命中数');
    eq(sum.weak, [1], '薄弱点索引');
    eq(score.bossPassed(70, null), true, 'Boss：70 分无节奏数据 → 通过');
    eq(score.bossPassed(69, null), false, 'Boss：69 分 → 不通过');
    eq(score.bossPassed(80, 60), false, 'Boss：节奏不达标 → 不通过');
    eq(score.rhythmScore([0, 100, 200], [0, 100, 200]), 100, '节奏满分');
    eq(score.rhythmScore([300, 100, 200], [0, 100, 200]), 67, '一次偏 300ms 拉低');
}

// ---------------- 间隔重复 ----------------
section('间隔重复');
{
    const c = srs.createCard('interval-listen', { semitones: 7 });
    ok(c.id && c.nextDue === null, '新卡未排期');
    let r = srs.review(c, true, '2026-12-02');
    eq(r.mastery, 1); eq(r.nextDue, '2026-12-03', '首次答对 → 明天');
    r = srs.review(r, true, '2026-12-03'); eq(r.nextDue, '2026-12-05', '二次 → +2 天');
    r = srs.review(r, true, '2026-12-05'); eq(r.nextDue, '2026-12-09', '三次 → +4 天');
    r = srs.review(r, false, '2026-12-06'); eq(r.mastery, 1); eq(r.nextDue, '2026-12-07', '答错 → 归 1，明天');
    eq(r.misses, 1, '失误计数');
    const due = srs.dueCards([
        Object.assign({}, c, { id: 'b', mastery: 3, nextDue: '2026-12-01' }),
        Object.assign({}, c, { id: 'a', mastery: 1, nextDue: '2026-12-02' }),
        Object.assign({}, c, { id: 'c', mastery: 2, nextDue: '2026-12-03' }),
    ], '2026-12-02', 5);
    eq(due.map((x) => x.id), ['a', 'b'], '到期卡按 mastery 升序，未到期不含');
    eq(srs.daysBetween('2026-12-02', '2026-12-05'), 3, '天数差');
}

// ---------------- 自适应 ----------------
section('难度自适应 / 换方法');
{
    const a = createAdaptive();
    eq(a.decide().action, 'keep', '样本不足保持');
    for (let i = 0; i < 5; i++) a.record(true);
    eq(a.decide().action, 'up', '5 连中 → 升档');
    for (let i = 0; i < 5; i++) a.record(false);
    const d = a.decide();
    eq(d.action, 'change-method', '全失误 → 换方法');
    eq(d.method, 'transpose', '首个方法 = 换调');
    const notes = parseMelody('C4:1 D4:1 E4:1 G4:1');
    const t = applyMethod(notes, 'transpose', { shift: -2 });
    eq(t.notes[0].midi, 58, '换调降大二度');
    const sp = applyMethod(notes, 'split');
    eq(sp.notes.length, 2, '拆句取前半');
    const sl = applyMethod(notes, 'slow', { bpm: 90 });
    eq(sl.bpm, 63, '降速 70%');
    eq(applyMethod(notes, 'visual').visual, true, '改呈现标记');
}

// ---------------- 进度 ----------------
section('游戏进度 / 徽章 / 连击');
{
    let s = P.createInitialState('2026-12-02');
    eq(s.day, 1); eq(s.streak, 0);
    let r = P.applyDailyResult(s, { day: 1, date: '2026-12-02', pitchScore: 80, hits: 7, total: 8, noteMisses: { 3: 1 }, cardsReviewed: [{ id: 'interval-listen:{"semitones":4}', correct: true, card: srs.review(srs.createCard('interval-listen', { semitones: 4 }), true, '2026-12-02') }], motifMidi: [60, 62, 64, 65, 67], melodyMidi: [60, 62, 64, 65, 67, 69, 71, 72], unitTitle: 'x' });
    ok(r.newBadges.includes('first-spark'), '第一天得「初鸣」');
    eq(r.state.day, 2, '推进到第 2 天');
    eq(r.state.streak, 1, '连击 1');
    ok(r.state.cards.some((c) => c.id === 'echo:day1' && c.nextDue === '2026-12-03'), '今日旋律 → 明天复习卡');
    ok(r.state.cards.some((c) => c.id === 'sing-note:day1:3'), '失误音 → 单音卡');
    eq(r.state.cards.find((c) => c.id.startsWith('interval-listen')).nextDue, '2026-12-03', '复习过的卡已排期');
    s = r.state;
    r = P.applyDailyResult(s, { day: 2, date: '2026-12-03', pitchScore: 85, hits: 8, total: 8, noteMisses: {}, motifMidi: [72, 71, 69, 67, 65], melodyMidi: [72, 71, 69, 67, 65, 64, 62, 60] });
    eq(r.state.streak, 2, '连续第 2 天');
    s = r.state;
    r = P.applyDailyResult(s, { day: 3, date: '2026-12-05', pitchScore: 70, hits: 5, total: 7, noteMisses: {}, motifMidi: [60, 64, 67, 64, 60], melodyMidi: [60, 64, 67, 64, 60, 64, 67] });
    ok(r.streakKept && r.state.streak === 3, '隔 1 天用补签卡保连击');
    eq(r.state.repairCards, 0, '补签卡消耗');
    s = r.state;
    r = P.applyDailyResult(s, { day: 4, date: '2026-12-09', pitchScore: 70, hits: 5, total: 7, noteMisses: {}, motifMidi: [60, 60, 67, 67, 69], melodyMidi: [60, 60, 67, 67, 69, 69, 67] });
    ok(!r.streakKept && r.state.streak === 1, '断签 4 天 → 连击重置为 1');
    eq(r.state.maxStreak, 3, '最长连击保留');
    eq(P.levelOf(r.state), 5, '等级 = 当前天');
    ok(P.flightDistance(r.state) > 0, '飞行距离为正');
    // Boss
    s = P.createInitialState('2026-12-02'); s.day = 7;
    r = P.applyDailyResult(s, { day: 7, date: '2026-12-02', pitchScore: 75, hits: 9, total: 11, noteMisses: {}, bossPassed: true, motifMidi: [60, 64, 67, 72, 71], melodyMidi: [60, 64, 67, 72] });
    ok(r.newBadges.includes('act-1'), 'Boss 通过 → 幕徽章');
    ok(r.expGained >= 100, 'Boss 经验');
    // 破茧
    s = P.createInitialState('2026-12-02');
    s.weakPoints = { '1:3': 3 };
    s.cards = [{ id: 'sing-note:day1:3', type: 'sing-note', payload: { midi: 65 }, mastery: 1, nextDue: '2026-12-02' }];
    r = P.applyDailyResult(s, { day: 2, date: '2026-12-02', pitchScore: 50, hits: 1, total: 1, noteMisses: {}, cardsReviewed: [{ id: 'sing-note:day1:3', correct: true }] });
    ok(r.newBadges.includes('breakthrough'), '薄弱音复习答对 → 破茧');
    // 音准侦探
    s = P.createInitialState('2026-12-02');
    s.cards = [{ id: 'interval-listen:{"semitones":7}', type: 'interval-listen', payload: { semitones: 7 }, mastery: 1, nextDue: '2026-12-02' }];
    s.cardStats = { 'interval-listen:{"semitones":7}': { streak: 4 } };
    r = P.applyDailyResult(s, { day: 1, date: '2026-12-02', pitchScore: 50, hits: 1, total: 1, noteMisses: {}, cardsReviewed: [{ id: 'interval-listen:{"semitones":7}', correct: true }] });
    ok(r.newBadges.includes('pitch-detective'), '同音程 5 连对 → 音准侦探');
}

// ---------------- 日任务 ----------------
section('日任务');
{
    let s = P.createInitialState('2026-12-02');
    let q = buildQuest(s, { today: '2026-12-02' });
    eq(q.day, 1); eq(q.unit.title, '第一次点火'); eq(q.reviewCards.length, 0, '第一天无复习卡');
    s.cards = [{ id: 'echo:day1', type: 'echo', payload: { midi: [1, 2, 3] }, mastery: 1, nextDue: '2026-12-03' }];
    s.day = 2;
    q = buildQuest(s, { today: '2026-12-03' });
    eq(q.reviewCards.length, 1, '第二天 1 张到期卡');
    eq(q.unit.day, 2, '第 2 天课程');
    q = buildQuest(s, { today: '2026-12-03', override: { day: 2, unit: unitFromLesson({ title: '上传曲', notes: parseMelody('C4:1 D4:1 E4:1'), tonic: 60, bpm: 100 }, 2) } });
    eq(q.unit.title, '上传曲', '上传课程覆盖');
    ok(q.unit.goal.includes('≥ 3'), '上传课程自动生成微目标');
    s.day = 14;
    q = buildQuest(s, { today: '2026-12-03' });
    ok(q.isBoss && q.act.index === 2, '第 14 天 = 第二幕 Boss');
    const acts = actsProgress(s);
    eq(acts.length, 3); eq(acts[0].nodes.length, 7); eq(acts[2].nodes[6].boss, true, '第 21 天 Boss');
}

// ---------------- 课程 ----------------
section('21 天课程');
{
    eq(CURRICULUM.length, 21, '21 天');
    eq(ACTS.length, 3, '三幕');
    for (const d of CURRICULUM) {
        ok(d.melody.length >= 6, `第 ${d.day} 天旋律 ≥ 6 音`);
        ok(d.melody.some((n) => !n.isRest), `第 ${d.day} 天有音`);
        ok(d.melody.filter((n) => !n.isRest).every((n) => n.midi >= 55 && n.midi <= 76), `第 ${d.day} 天音域在 G3–E5`);
        ok(d.goal && d.goal.length > 4, `第 ${d.day} 天有微目标`);
        eq(!!d.boss, d.day % 7 === 0, `第 ${d.day} 天 Boss 标记`);
        eq(actOf(d.day).index, Math.ceil(d.day / 7), `第 ${d.day} 天幕归属`);
    }
    eq(getDay(22), null, '越界返回 null');
    eq(parseMelody('F#4:0.5 Bb3:2 R:1 C4')[0].midi, 66, '记谱法 F#4');
    eq(parseMelody('F#4:0.5 Bb3:2 R:1 C4')[1].midi, 58, '记谱法 Bb3');
    eq(parseMelody('F#4:0.5 Bb3:2 R:1 C4')[2].isRest, true, '记谱法休止');
}

// ---------------- MusicXML ----------------
section('MusicXML 解析');
{
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.0"><work><work-title>测试曲</work-title></work>
<part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>1</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<direction><sound tempo="120"/></direction>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
<note><pitch><step>C</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type></note>
<note><rest/><duration>2</duration><voice>1</voice></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><tie type="start"/><notations><tied type="start"/></notations></note>
</measure>
<measure number="2"><note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><tie type="stop"/></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>2</voice></note></measure>
</part></score-partwise>`;
    const r = parseMusicXML(xml);
    eq(r.title, '测试曲', '标题');
    eq(r.bpm, 120, '速度');
    eq(r.tonic, 67, '1 个升号 → G 大调主音');
    eq(r.notes.map((n) => n.midi), [67, 73, null, 71], '音高序列（休止为 null，第 2 声部被过滤）');
    eq(r.notes[3].ql, 3, 'tie 延音合并时值 1 + 2 = 3');
    eq(r.notes[1].ql, 0.5, 'divisions=2 → 八分音符 0.5');
    ok(r.warnings.some((w) => w.includes('多声部')), '多声部警告');
    let threw = false;
    try { parseMusicXML('<html></html>'); } catch (e) { threw = true; }
    ok(threw, '非 MusicXML 抛错');
    threw = false;
    try { parseMusicXML('<score-partwise><part id="P1"><measure><attributes><divisions>1</divisions></attributes></measure></part></score-partwise>'); } catch (e) { threw = true; }
    ok(threw, '无音符抛错');
}

// ---------------- 文案 ----------------
section('文案');
{
    ok(Object.keys(COPY).length >= 12, '文案场景数');
    ok(!/没天赋|没有天赋|不够聪明|太笨/.test(JSON.stringify(COPY)), '文案不出现否定天赋的评判');
    ok(pick('start', { goal: 'X' }).length > 0, '文案可取');
    ok(pick('missRepeat', { label: '降速' }).includes('降速'), '占位符替换');
}

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'}  ${pass} passed, ${fail} failed`);
failures.forEach((f) => console.log('  ✗ ' + f));
process.exit(fail ? 1 : 0);
