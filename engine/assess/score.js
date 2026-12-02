// 评分引擎：逐音比对 → 接近度 / 音准分 / 节奏分
// ------------------------------------------------------------------
// 「逐音模式」（v1 默认，适合入门）：每个目标音独立判定——
//   持续 ≥ holdMs 且 |cents| ≤ hitCents 即命中；取有声帧的 cents 中位数作为该音偏差。
// 「节拍模式」（预留）：按 bpm 推进，用起音偏差算节奏分。
// 阈值全部走 THRESHOLDS，宽松默认，后续用真实用户数据校准。
// ------------------------------------------------------------------

const { centsAgainstMidi, accuracyFromCents, clamp } = require('../pitch/note');

const THRESHOLDS = {
    hitCents: 20, // |cents| ≤ 20 视为命中
    missCents: 50, // 超出 clamp 范围即为完全偏离
    holdMs: 250, // 持续发声多久才算「站稳」
    noteTimeoutMs: 8000, // 单音最长等待
    weakAfterMisses: 3, // 同一目标连续失误 N 次记为「薄弱点」
    bossPassAccuracy: 70, // Boss 关通关线：平均接近度 ≥ 70
    bossPassRhythm: 70, // Boss 关通关线：节奏分 ≥ 70（节拍模式）
    onsetToleranceMs: 300, // 节拍模式：起音偏差 ≥300ms 记 0 分
};

/**
 * 单音判定的纯函数：给定该音期间收集到的帧，返回结果
 * @param {Array<{freq:number, t:number}>} frames 有声帧
 */
function judgeNote(targetMidi, frames, thresholds) {
    const th = Object.assign({}, THRESHOLDS, thresholds || {});
    if (!frames || !frames.length) {
        return { hit: false, cents: null, accuracy: 0, heldMs: 0, voicedFrames: 0 };
    }
    const samples = frames
        .map((f) => ({ c: centsAgainstMidi(f.freq, targetMidi), t: f.t }))
        .filter((s) => Math.abs(s.c) <= th.missCents);
    if (!samples.length) {
        return { hit: false, cents: null, accuracy: 0, heldMs: 0, voicedFrames: frames.length };
    }
    const sorted = samples.map((s) => s.c).sort((a, b) => a - b);
    const cents = sorted[Math.floor(sorted.length / 2)];
    // 最长连续「命中带」时长
    let longest = 0;
    let runStart = null;
    let prev = null;
    samples.forEach((s) => {
        if (Math.abs(s.c) <= th.hitCents) {
            if (runStart === null) runStart = s.t;
            if (prev !== null) longest = Math.max(longest, s.t - runStart);
            prev = s.t;
        } else {
            runStart = null;
            prev = null;
        }
    });
    const accuracy = accuracyFromCents(cents);
    const hit = Math.abs(cents) <= th.hitCents && (longest >= th.holdMs || samples.length >= 3);
    return { hit: hit, cents: cents, accuracy: accuracy, heldMs: longest, voicedFrames: frames.length };
}

/** 整句汇总：音准分 = 各音接近度均值；另给出稳定性（cents 标准差） */
function summarizePhrase(noteResults) {
    const list = noteResults || [];
    const total = list.length;
    if (!total) return { pitchScore: 0, hits: 0, total: 0, stability: 0, weak: [] };
    let accSum = 0;
    let hits = 0;
    const centsList = [];
    const weak = [];
    list.forEach((r, i) => {
        accSum += r.accuracy || 0;
        if (r.hit) hits++;
        if (r.cents !== null && r.cents !== undefined) centsList.push(r.cents);
        if (!r.hit && (r.misses || 0) >= THRESHOLDS.weakAfterMisses) weak.push(i);
    });
    const mean = centsList.length ? centsList.reduce((a, b) => a + b, 0) / centsList.length : 0;
    const variance = centsList.length
        ? centsList.reduce((a, b) => a + (b - mean) * (b - mean), 0) / centsList.length
        : 0;
    return {
        pitchScore: Math.round(accSum / total),
        hits: hits,
        total: total,
        stability: Math.round(clamp(100 - Math.sqrt(variance) * 2.5, 0, 100)),
        weak: weak,
    };
}

/** 节拍模式：起音偏差 → 节奏分（预留接口） */
function rhythmScore(onsets, expectedOnsets, thresholds) {
    const th = Object.assign({}, THRESHOLDS, thresholds || {});
    if (!expectedOnsets || !expectedOnsets.length) return 0;
    let sum = 0;
    expectedOnsets.forEach((e, i) => {
        const actual = onsets && onsets[i];
        if (actual === undefined || actual === null) {
            return; // 漏音记 0
        }
        sum += clamp(100 * (1 - Math.abs(actual - e) / th.onsetToleranceMs), 0, 100);
    });
    return Math.round(sum / expectedOnsets.length);
}

function bossPassed(pitchScore, rhythm, thresholds) {
    const th = Object.assign({}, THRESHOLDS, thresholds || {});
    const rhythmOk = rhythm === undefined || rhythm === null ? true : rhythm >= th.bossPassRhythm;
    return pitchScore >= th.bossPassAccuracy && rhythmOk;
}

module.exports = {
    THRESHOLDS: THRESHOLDS,
    judgeNote: judgeNote,
    summarizePhrase: summarizePhrase,
    rhythmScore: rhythmScore,
    bossPassed: bossPassed,
};
