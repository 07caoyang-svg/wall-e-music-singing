// 每日循环：签到 → 热身复习 → 新知试炼 → 回响挑战 → 结算
// ------------------------------------------------------------------
// 实时音高链路：RecorderManager PCM 帧 → 固定窗口 → YIN → 平滑 → 仪表 + 判定
// 判定采用「逐音模式」：唱到目标音并站稳 ≥250ms 即命中；8 秒未命中记失误。
// ------------------------------------------------------------------
const store = require('../../engine/game/store');
const progress = require('../../engine/game/progress');
const { buildQuest } = require('../../engine/learning/quest');
const { review } = require('../../engine/learning/srs');
const { todayStr } = require('../../engine/learning/srs');
const { detectPitch } = require('../../engine/pitch/yin');
const { createTracker } = require('../../engine/pitch/tracker');
const { noteName, jianpuDegree, intervalName } = require('../../engine/pitch/note');
const { createRecorderEngine, requestMicrophonePermission } = require('../../engine/audio/recorder');
const { createTonePlayer } = require('../../engine/audio/tone');
const { judgeNote, summarizePhrase, bossPassed, THRESHOLDS } = require('../../engine/assess/score');
const { createAdaptive, applyMethod } = require('../../engine/learning/adaptive');
const { unitFromLesson } = require('../../engine/data/lessons');
const { pick } = require('../../engine/feedback/copy');

const MODES = [
    { id: 'demo', name: '演示', desc: '听瓦力唱' },
    { id: 'follow', name: '跟唱', desc: '带提示音' },
    { id: 'solo', name: '独立', desc: '无提示评分' },
    { id: 'free', name: '自由', desc: '不评分' },
];
const MAX_TRIAL_ATTEMPTS = 3;
function durOf(ql) {
    const q = Number(ql) || 1;
    return q < 1 ? 'short' : q > 1 ? 'long' : 'mid';
}
const INTERVAL_OPTIONS = [1, 2, 3, 4, 5, 7, 8, 9, 12];

Page({
    data: {
        stage: 'intro', // intro | review | trial | echo | summary
        // 任务
        day: 1,
        actName: '',
        unitTitle: '',
        goal: '',
        tip: '',
        bpm: 90,
        isBoss: false,
        practice: false,
        botSay: '',
        micState: 'idle', // idle | starting | running | denied | error
        micError: '',
        audioSupported: true,
        // 复习
        reviewTotal: 0,
        reviewIndex: 0,
        card: null,
        cardKind: '',
        cardPrompt: '',
        cardOptions: [],
        cardResult: '', // '' | ok | miss
        cardFeedback: '',
        cardShowHint: false,
        cardHint: '',
        // 试炼 / 回响
        phase: 'trial', // trial | echo
        mode: 'follow',
        modes: MODES,
        notes: [],
        noteIndex: 0,
        targetMidi: null,
        targetName: '',
        targetJianpu: '',
        pitch: null,
        methodLabel: '',
        attempt: 1,
        message: '',
        hits: 0,
        misses: 0,
        progressText: '',
        gaugeValue: 0,
        // 结算
        summary: null,
        badgesNew: [],
        streak: 0,
        growth: [],
    },

    // ---------------- 生命周期 ----------------
    onLoad() {
        const today = todayStr();
        const state = store.loadGame(null) || progress.createInitialState(today);
        const lesson = store.lessonForDay(Math.min(21, state.day));
        const unit = lesson ? unitFromLesson(lesson, state.day) : null;
        const quest = buildQuest(state, { today, override: unit ? { day: state.day, unit } : null });
        const practice = (state.completedDays || []).length >= 21;

        this._state = state;
        this._quest = quest;
        this._today = today;
        this._reviewQueue = quest.reviewCards.concat(quest.newCards);
        this._cardsReviewed = [];
        this._tones = createTonePlayer();
        this._tracker = createTracker();
        this._adaptive = createAdaptive();
        this._frames = [];
        this._noteResults = [];
        this._noteMisses = {};
        this._noteHits = [];
        this._echoResults = [];
        this._lastSet = 0;
        this._timer = null;
        this._demoTimer = null;
        this._finished = false;

        const notes = this.decorateNotes(quest.unit.melody, quest.unit.key);
        this.setData({
            day: quest.day,
            actName: quest.act ? quest.act.name : '',
            unitTitle: quest.unit.title,
            goal: quest.unit.goal,
            tip: quest.unit.tip,
            bpm: quest.unit.bpm,
            isBoss: quest.isBoss,
            practice: practice,
            botSay: pick('start', { goal: quest.unit.goal }),
            reviewTotal: this._reviewQueue.length,
            notes: notes,
            audioSupported: this._tones.supported,
        });
    },

    onShow() {
        this._tones.resume();
    },

    onHide() {
        this.stopMic();
        this._tones.stopAll();
        this.clearTimers();
    },

    onUnload() {
        this.stopMic();
        this._tones.stopAll();
        this.clearTimers();
    },

    clearTimers() {
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        if (this._demoTimer) { clearTimeout(this._demoTimer); this._demoTimer = null; }
    },

    // ---------------- 阶段流转 ----------------
    begin() {
        if (this._reviewQueue.length) {
            this.setData({ stage: 'review', botSay: '先热身：把前几天学的东西捞回来。' });
            this.showCard(0);
        } else {
            this.enterTrial();
        }
    },

    enterTrial() {
        this.setData({ stage: 'trial', phase: 'trial', botSay: '现在学新东西。先跟着提示音唱，站稳了再唱下一个。' });
        this.startNote(0, 'follow');
    },

    enterEcho() {
        this.stopDemo();
        this._noteResults = [];
        this._frames = [];
        this.setData({
            stage: 'echo',
            phase: 'echo',
            mode: 'solo',
            methodLabel: '',
            botSay: '回响挑战：没有提示音，独立唱一遍。这一遍才算数。',
        });
        this.startNote(0, 'solo');
    },

    goSummary(result) {
        this.stopMic();
        const unit = this._quest.unit;
        const melodyMidi = unit.melody.map((n) => (n.isRest ? null : n.midi));
        const motifMidi = melodyMidi.filter((m) => m !== null).slice(0, 5);
        const reviewRate = this._cardsReviewed.length
            ? this._cardsReviewed.filter((c) => c.correct).length / this._cardsReviewed.length
            : null;

        let summary = result;
        let newBadges = [];
        let streak = this._state.streak;
        let growth = (this._state.history || []).slice(-7).map((h) => h.pitchScore);

        if (!this.data.practice) {
            const r = {
                day: this._quest.day,
                date: this._today,
                pitchScore: result.pitchScore,
                hits: result.hits,
                total: result.total,
                noteMisses: this._noteMisses,
                noteHits: this._noteHits,
                cardsReviewed: this._cardsReviewed,
                reviewRate: reviewRate,
                bossPassed: this._quest.isBoss ? result.bossPassed : false,
                motifMidi: motifMidi,
                melodyMidi: melodyMidi,
                unitTitle: unit.title,
            };
            const out = progress.applyDailyResult(this._state, r);
            store.saveGame(out.state);
            this._state = out.state;
            summary = Object.assign({}, result, { expGained: out.expGained });
            newBadges = out.newBadges.map(progress.badgeInfo).filter(Boolean);
            streak = out.state.streak;
            growth = (out.state.history || []).slice(-7).map((h) => h.pitchScore);
        }
        this._finished = true;

        let say = pick('dayDone');
        if (this._quest.isBoss) say = result.bossPassed ? pick('bossPass') : pick('bossFail');
        else if (result.hits === result.total) say = pick('allHits');
        else say = pick('partial', { hits: result.hits, total: result.total });

        this.setData({
            stage: 'summary',
            summary: Object.assign({}, summary, { bossPassed: result.bossPassed, isBoss: this._quest.isBoss }),
            badgesNew: newBadges,
            streak: streak,
            growth: growth,
            botSay: say,
        });
    },

    // ---------------- 热身复习 ----------------
    showCard(index) {
        if (index >= this._reviewQueue.length) {
            this.stopMic();
            this.enterTrial();
            return;
        }
        const card = this._reviewQueue[index];
        this._card = card;
        this._cardFrames = [];
        this._cardIndex = index;
        this._cardEchoIndex = 0;
        this._cardEchoFrames = [];
        const base = {
            reviewIndex: index,
            card: card,
            cardResult: '',
            cardFeedback: '',
            cardShowHint: false,
            pitch: null,
            targetMidi: null,
        };
        const root = 55 + Math.floor(Math.random() * 8); // G3–C4 随机根音
        if (card.type === 'interval-listen') {
            const semi = card.payload.semitones;
            const name = card.name || intervalName(semi);
            const distract = INTERVAL_OPTIONS.filter((s) => s !== semi && Math.abs(s - semi) > 0);
            const opts = this.shuffle(distract).slice(0, 3).concat(semi);
            this.setData(Object.assign(base, {
                cardKind: 'interval-listen',
                cardPrompt: '听两个音，第二个比第一个高多少？',
                cardOptions: this.shuffle(opts).map((s) => ({ semi: s, name: intervalName(s) })),
                cardHint: `先记住第一个音，第二个音出现后比较距离。`,
                cardTargetName: name,
            }));
            this.playInterval(root, semi);
        } else if (card.type === 'sing-note') {
            const midi = card.payload.midi;
            this._reviewCatch = { list: [midi], index: 0, frames: [], hits: 0, total: 1 };
            this.setData(Object.assign(base, {
                cardKind: 'sing-note',
                cardPrompt: '唱出这个音（听一遍提示后再唱）',
                cardOptions: [],
                cardHint: '听着提示音，在脑子里记住它的高度，然后再开口。',
                targetMidi: midi,
                targetName: noteName(midi),
            }));
            this.startMic().then((ok) => {
                this._tones.playNote(midi, 1.2);
                this.armReviewTimeout(ok);
            });
        } else if (card.type === 'echo') {
            const motif = card.payload.midi;
            this._reviewCatch = { list: motif, index: 0, frames: [], hits: 0, total: motif.length };
            this.setData(Object.assign(base, {
                cardKind: 'echo',
                cardPrompt: `听这段旋律（${motif.length} 个音），然后唱出来`,
                cardOptions: [],
                cardHint: '可以多点几次「再听一遍」。',
                targetMidi: motif[0],
                targetName: noteName(motif[0]),
            }));
            this.startMic().then((ok) => {
                this.playReference(motif, this.data.bpm, 1);
                this.armReviewTimeout(ok);
            });
        }
    },

    armReviewTimeout(enabled) {
        if (this._timer) clearTimeout(this._timer);
        if (!enabled) return;
        this._timer = setTimeout(() => this.onReviewTimeout(), THRESHOLDS.noteTimeoutMs + 2000);
    },

    onReviewTimeout() {
        this._timer = null;
        const rc = this._reviewCatch;
        if (!rc || this.data.stage !== 'review') return;
        if (rc.total === 1) {
            this.setData({ cardFeedback: '时间到。听一遍提示音，下一张卡再试。' });
            this.finishCard(false, true);
        } else if (rc.index < rc.total - 1) {
            rc.index += 1;
            rc.frames = [];
            this.setData({ targetMidi: rc.list[rc.index], targetName: noteName(rc.list[rc.index]) });
            this.armReviewTimeout(true);
        } else {
            this.finishReviewEcho();
        }
    },

    /** 复习阶段的音高捕获：单音卡命中即过；模唱卡逐音推进，≥70% 命中算过 */
    handleReviewPitch(cur, now) {
        const rc = this._reviewCatch;
        if (!rc || this.data.cardResult) return;
        const target = rc.list[rc.index];
        const freq = 440 * Math.pow(2, (target - 69) / 12);
        const cents = Math.abs(1200 * Math.log2(cur.freq / freq));
        rc.frames.push({ freq: cur.freq, t: now });
        if (cents <= THRESHOLDS.hitCents && rc.frames.length >= 3) {
            rc.hits += 1;
            rc.frames = [];
            this._tones.playNote(target + 12, 0.12, { gain: 0.15 }); // 轻提示音：这个音对了
            if (rc.total === 1) {
                this.setData({ cardResult: 'ok', cardFeedback: '唱准了。' });
                this.finishCard(true, true);
                return;
            }
            rc.index += 1;
            if (rc.index >= rc.total) {
                this.finishReviewEcho();
            } else {
                this.setData({ targetMidi: rc.list[rc.index], targetName: noteName(rc.list[rc.index]), cardFeedback: `${rc.index} / ${rc.total}` });
                this.armReviewTimeout(true);
            }
        }
    },

    finishReviewEcho() {
        const rc = this._reviewCatch;
        const ok = rc.hits / rc.total >= 0.7;
        this.setData({ cardResult: ok ? 'ok' : 'miss', cardFeedback: ok ? `${rc.hits} / ${rc.total} 个音唱对了。` : `${rc.hits} / ${rc.total}，再听一遍记住它。` });
        this.finishCard(ok, true);
    },

    playInterval(root, semi) {
        if (!this._tones.supported) return;
        this._tones.playNote(root, 0.9);
        this._tones.playNote(root + semi, 1.2, { at: 1.1 });
    },

    replayCard() {
        const card = this._card;
        if (!card || !this._tones.supported) return;
        const root = 55 + Math.floor(Math.random() * 8);
        if (card.type === 'interval-listen') this.playInterval(root, card.payload.semitones);
        if (card.type === 'sing-note') this._tones.playNote(card.payload.midi, 1.2);
        if (card.type === 'echo') this.playReference(card.payload.midi, this.data.bpm, 1);
    },

    chooseInterval(e) {
        if (this.data.cardResult) return;
        const semi = Number(e.currentTarget.dataset.semi);
        const correct = this._card.payload.semitones === semi;
        this.setData({
            cardResult: correct ? 'ok' : 'miss',
            cardFeedback: correct ? `对，${intervalName(semi)}。` : `这是${intervalName(this._card.payload.semitones)}，再听一遍记住它。`,
        });
        if (!correct && this._tones.supported) this.playInterval(55 + Math.floor(Math.random() * 8), this._card.payload.semitones);
        this.finishCard(correct, true);
    },

    toggleHint() {
        this.setData({ cardShowHint: !this.data.cardShowHint });
    },

    skipCard() {
        this.finishCard(false, false);
    },

    finishCard(correct, autoNext) {
        const id = this._card.id;
        if (this._cardsReviewed.some((c) => c.id === id)) return;
        this._cardsReviewed.push({ id: id, correct: correct, card: Object.assign({}, review(Object.assign({}, base), correct, this._today)) });
        const idx = this._state.cards.findIndex((c) => c.id === id);
        const base = idx >= 0 ? this._state.cards[idx] : this._card;
        const updated = review(Object.assign({}, base), correct, this._today);
        if (idx >= 0) this._state.cards[idx] = updated;
        else this._state.cards.push(updated);
        if (autoNext) {
            this._timer = setTimeout(() => this.showCard(this._cardIndex + 1), correct ? 700 : 1600);
        } else {
            this.showCard(this._cardIndex + 1);
        }
    },

    // ---------------- 试炼 / 回响 ----------------
    decorateNotes(melody, key) {
        let active = 0;
        return (melody || []).map((n, i) => {
            if (n.isRest || n.midi === null || n.midi === undefined) {
                return { index: i, activeIndex: -1, rest: true, name: '休', jianpu: '0', dur: durOf(n.ql), state: '' };
            }
            const jp = jianpuDegree(n.midi, key);
            const mark = jp.octave > 0 ? "'" : jp.octave < 0 ? ',' : '';
            const myActive = active;
            active += 1;
            return {
                index: i,
                activeIndex: myActive,
                rest: false,
                midi: n.midi,
                name: noteName(n.midi),
                jianpu: jp.text + mark,
                dur: durOf(n.ql),
                state: '', // '' | current | hit | miss | weak
            };
        });
    },

    activeNotes() {
        return this.data.notes.filter((n) => !n.rest);
    },

    startNote(index, mode) {
        this.clearTimers();
        this._frames = [];
        const list = this.activeNotes();
        if (index >= list.length) {
            this.finishPass();
            return;
        }
        const notes = this.data.notes.map((n) => (n.state === 'current' ? Object.assign({}, n, { state: '' }) : n));
        const target = list[index];
        notes[target.index].state = 'current';
        this._activeIndex = index;
        this._attempt = 1;
        this._passStart = Date.now();
        this._closing = false;
        this.setData({
            notes: notes,
            noteIndex: index,
            totalActive: list.length,
            targetMidi: target.midi,
            targetName: target.name,
            targetJianpu: target.jianpu,
            pitch: null,
            attempt: 1,
            message: '',
            progressText: `${index + 1} / ${list.length}`,
        });
        this._tracker.reset();

        const m = this.data.phase === 'echo' ? 'solo' : mode || this.data.mode;
        if (m === 'demo') {
            this.stopMic();
            this.runDemo(index);
            return;
        }
        this.startMic().then((ok) => {
            if (!ok) return;
            if (m === 'follow') this.playReference([target.midi], this.data.bpm, 1);
            this.armTimeout(this.data.phase === 'echo' ? 6000 : THRESHOLDS.noteTimeoutMs);
        });
    },

    runDemo(index) {
        const list = this.activeNotes();
        const bpm = this.data.bpm || 90;
        let t = 0;
        const beat = 60 / bpm;
        this._tones.playSequence(list.map((n) => ({ midi: n.midi, ql: n.ql })), bpm, { legato: 0.9 });
        list.forEach((n, i) => {
            this._demoTimer = setTimeout(() => {
                this.highlight(i);
            }, t * 1000);
            t += (n.ql || 1) * beat;
        });
        this._demoTimer = setTimeout(() => {
            if (this.data.mode === 'demo') {
                this.setData({ botSay: '演示结束。切到「跟唱」开始你自己唱。' });
            }
        }, t * 1000 + 300);
        if (index === 0) this.highlight(0);
    },

    highlight(activeIndex) {
        const notes = this.data.notes.map((n) => {
            if (n.rest) return n;
            const isCur = n.state === 'current' || n.state === '';
            return Object.assign({}, n, { state: isCur && n.index === this.activeNotes()[activeIndex].index ? 'current' : n.state === 'current' ? '' : n.state });
        });
        this.setData({ notes: notes });
    },

    stopDemo() {
        if (this._demoTimer) { clearTimeout(this._demoTimer); this._demoTimer = null; }
        this._tones.stopAll();
    },

    armTimeout(ms) {
        if (this._timer) clearTimeout(this._timer);
        this._timer = setTimeout(() => this.onNoteTimeout(), ms);
    },

    onNoteTimeout() {
        this._timer = null;
        if (this.data.mode === 'free' && this.data.phase !== 'echo') return; // 自由模式不限时
        this.registerMiss('timeout');
    },

    skipNote() {
        this.clearTimers();
        this.registerMiss('skip');
    },

    registerMiss() {
        if (this._finished) return;
        const idx = this._activeIndex;
        const phase = this.data.phase;
        const judge = judgeNote(this.data.targetMidi, this._frames, THRESHOLDS);
        if (phase === 'trial' && this.data.mode !== 'solo' && this._attempt < MAX_TRIAL_ATTEMPTS) {
            this._attempt += 1;
            this._frames = [];
            this._tracker.reset();
            this.setData({
                attempt: this._attempt,
                message: this._attempt === 2 ? pick('missOnce') : '别急，先听一下提示音，再来一次。',
                botSay: this._attempt === 2 ? pick('missOnce') : '别急，听一下提示音再来。',
            });
            if (this.data.mode === 'follow') this.playReference([this.data.targetMidi], this.data.bpm, 1);
            this.armTimeout(THRESHOLDS.noteTimeoutMs);
            return;
        }
        this.closeNote(Object.assign(judge, { hit: false, accuracy: Math.min(judge.accuracy, 40) }), 'miss');
    },

    closeNote(result, stateName) {
        if (this._closing) return; // 已在结算本音，忽略延时窗口内继续到来的帧
        this._closing = true;
        this.clearTimers();
        this._frames = [];
        const idx = this._activeIndex;
        const notes = this.data.notes.map((n) => (n.state === 'current' ? Object.assign({}, n, { state: stateName }) : n));
        const hit = !!result.hit;
        const record = Object.assign({}, result, { misses: this._attempt - 1 });
        if (this.data.phase === 'echo') {
            this._echoResults.push(record);
            if (!hit) this._noteMisses[idx] = (this._noteMisses[idx] || 0) + 1;
            if (hit) this._noteHits.push(idx);
        } else {
            this._noteResults[idx] = record;
            if (!hit) this._noteMisses[idx] = (this._noteMisses[idx] || 0) + 1;
            if (hit) this._noteHits.push(idx);
            this._adaptive.record(hit);
            const decision = this._adaptive.decide();
            if (decision.action === 'change-method') {
                this.applyChangeMethod(decision.method);
            } else if (decision.action === 'up' && this.data.mode === 'follow') {
                this.setData({ message: '唱得很稳，升级：去掉提示音试试。', mode: 'solo' });
            }
        }
        const patch = {
            notes: notes,
            hits: this.data.hits + (hit ? 1 : 0),
            misses: this.data.misses + (hit ? 0 : 1),
            pitch: null,
            message: this.data.phase === 'echo' ? '' : hit ? (result.accuracy >= 90 ? '很准！' : '对了，再稳一点更好。') : this.data.message,
        };
        this.setData(patch);
        if (this.data.mode !== 'demo') this._timer = setTimeout(() => this.startNote(idx + 1), hit ? 450 : 900);
    },

    applyChangeMethod(method) {
        const unit = this._quest.unit;
        const melody = (this.data.methodApplied ? this.data.notes.map((n) => (n.rest ? { midi: null, ql: n.ql, isRest: true } : { midi: n.midi, ql: n.ql })) : unit.melody);
        const applied = applyMethod(melody, method, { bpm: this.data.bpm, shift: -2 });
        const notes = this.decorateNotes(applied.notes, unit.key + (method === 'transpose' ? -2 : 0));
        const doneStates = {};
        this.data.notes.forEach((n) => { doneStates[n.index] = n.state; });
        this.setData({
            notes: notes,
            methodLabel: applied.label,
            bpm: applied.bpm || this.data.bpm,
            botSay: `换个方法：${applied.label}`,
            message: '',
        });
        this._methodApplied = true;
        // 从头开始这一遍
        this._timer = setTimeout(() => this.startNote(0), 900);
    },

    finishPass() {
        this.clearTimers();
        const phase = this.data.phase;
        if (phase === 'trial') {
            this.stopDemo();
            if (this.data.mode === 'demo' || this.data.mode === 'free') {
                this.setData({ botSay: '演示/自由模式不计分。切到「跟唱」或「独立」唱一遍，再进入回响挑战。' });
                this.setData({ mode: 'follow' });
                this.startNote(0, 'follow');
                return;
            }
            this._timer = setTimeout(() => this.enterEcho(), 600);
        } else {
            const sum = summarizePhrase(this._echoResults);
            const passed = bossPassed(sum.pitchScore, null);
            this.goSummary({ pitchScore: sum.pitchScore, hits: sum.hits, total: sum.total, bossPassed: passed, stability: sum.stability });
        }
    },

    switchMode(e) {
        const mode = e.currentTarget.dataset.mode;
        this.stopDemo();
        this.setData({ mode: mode, message: '', botSay: mode === 'demo' ? '听瓦力唱一遍，注意每个音的位置。' : mode === 'free' ? '自由模式：不评分，随便唱，仪表会跟着你。' : mode === 'solo' ? '独立模式：没有提示音，你自己来。' : '跟唱模式：先听提示音，再唱出来。' });
        this.startNote(this._activeIndex || 0, mode);
    },

    replayReference() {
        const target = this.data.targetMidi;
        if (target !== null && this._tones.supported) this.playReference([target], this.data.bpm, 1);
    },

    playReference(motif, bpm, count) {
        if (!this._tones.supported) {
            this.setData({ message: '当前环境无法播放提示音，看音名自己唱。' });
            return;
        }
        for (let i = 0; i < (count || 1); i++) {
            this._tones.playSequence(motif.map((m) => ({ midi: m, ql: 1 })), bpm, { at: i * 1.4 });
        }
    },

    // ---------------- 麦克风与实时音高 ----------------
    startMic() {
        if (this._mic && this._mic.isRunning()) return Promise.resolve(true);
        return requestMicrophonePermission()
            .then(() => {
                if (!this._mic) {
                    this._mic = createRecorderEngine({
                        sampleRate: 44100,
                        windowSize: 2048,
                        onWindow: (w) => this.onWindow(w),
                        onState: (s, detail) => {
                            const map = { starting: 'starting', running: 'running', idle: 'idle', error: 'error' };
                            this.setData({
                                micState: map[s] || 'idle',
                                micError: s === 'error' ? ((detail && (detail.errMsg || detail.message)) || '录音失败') : '',
                            });
                        },
                    });
                }
                this.setData({ micState: 'starting', micError: '' });
                this._mic.start();
                return true;
            })
            .catch((err) => {
                this.setData({ micState: 'denied', micError: (err && err.errMsg) || '需要麦克风权限' });
                this.setData({ botSay: pick('micDenied') });
                return false;
            });
    },

    stopMic() {
        if (this._mic) this._mic.stop();
        if (this.data.micState !== 'idle') this.setData({ micState: 'idle' });
    },

    openMicSetting() {
        wx.openSetting({});
    },

    onWindow(buf) {
        const now = Date.now();
        const raw = detectPitch(buf, 44100);
        const cur = this._tracker.push(raw, now);
        const target = this.data.targetMidi;
        if (this.data.stage === 'review') {
            if (cur) this.handleReviewPitch(cur, now);
        } else if (cur && target !== null && this.data.mode !== 'demo' && !this._closing) {
            this._frames.push({ freq: cur.freq, t: now });
            const cents = 1200 * Math.log2(cur.freq / (440 * Math.pow(2, (target - 69) / 12)));
            if (Math.abs(cents) <= THRESHOLDS.hitCents && this.inTuneRun(now)) {
                const judge = judgeNote(target, this._frames, THRESHOLDS);
                if (judge.hit) {
                    this.closeNote(judge, 'hit');
                    return;
                }
            }
        }
        if (now - this._lastSet > 80) {
            this._lastSet = now;
            this.setData({ pitch: cur ? { midi: cur.midi, cents: cur.cents, freq: cur.freq } : null });
        }
    },

    /** 最近 ≥250ms 内持续在命中带内（或已有 ≥3 帧） */
    inTuneRun(now) {
        let count = 0;
        for (let i = this._frames.length - 1; i >= 0; i--) {
            const f = this._frames[i];
            if (now - f.t > 400) break;
            count++;
        }
        return count >= 3;
    },

    // ---------------- 工具 ----------------
    shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
    },

    // ---------------- 导航 ----------------
    backToWorld() {
        wx.switchTab({ url: '/pages/world/world' });
    },

    goCheckin() {
        wx.switchTab({ url: '/pages/index/index' });
    },

    restartEcho() {
        this._finished = false;
        this._noteResults = [];
        this._frames = [];
        this._noteMisses = {};
        this._noteHits = [];
        this._echoResults = [];
        this._cardsReviewed = [];
        const notes = this.decorateNotes(this._quest.unit.melody, this._quest.unit.key);
        // 结算后的重练不重复计分，避免同一天多次累计经验与连击
        this.setData({ practice: true, notes: notes, hits: 0, misses: 0, methodLabel: '' });
        this.begin();
    },
});
