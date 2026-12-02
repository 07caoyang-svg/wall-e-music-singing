// 音名 / 音分 / 接近度 / 简谱级数换算
// ------------------------------------------------------------------
// 全部基于十二平均律，A4 = 440Hz。
// 约定：midi 69 = A4，midi 60 = C4。
// ------------------------------------------------------------------

const NOTE_NAMES_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const NOTE_NAMES_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
// 大调音阶：音级 → 距主音的半音数
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const JIANPU_DEGREE = ['1', '2', '3', '4', '5', '6', '7'];

const A4_MIDI = 69;
const A4_FREQ = 440;
const CENT_SPAN = 50; // 一个半音的一半：接近度在此范围内线性衰减到 0

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

function freqFromMidi(midi) {
    return A4_FREQ * Math.pow(2, (midi - A4_MIDI) / 12);
}

function midiFromFreq(freq) {
    if (!freq || freq <= 0 || !isFinite(freq)) return null;
    return A4_MIDI + 12 * Math.log2(freq / A4_FREQ);
}

/** 频率 → 最近音符与相对该音符的音分偏差 */
function nearestNote(freq) {
    const midiFloat = midiFromFreq(freq);
    if (midiFloat === null) return null;
    const midi = Math.round(midiFloat);
    return {
        midi: midi,
        cents: (midiFloat - midi) * 100,
        name: noteName(midi),
        freq: freqFromMidi(midi),
    };
}

/** 实际频率相对目标 midi 的音分偏差，clamp 到 ±50 */
function centsAgainstMidi(freq, targetMidi) {
    const target = freqFromMidi(targetMidi);
    return clamp(1200 * Math.log2(freq / target), -CENT_SPAN, CENT_SPAN);
}

/** 音分 → 接近度 0–100（连续值，非二元） */
function accuracyFromCents(cents) {
    return clamp(100 * (1 - Math.abs(cents) / CENT_SPAN), 0, 100);
}

function noteName(midi, preferFlat) {
    if (midi === null || midi === undefined || !isFinite(midi)) return '--';
    const table = preferFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
    const pc = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    return table[pc] + octave;
}

/** midi → 简谱级数（首调，相对 tonic），带八度点数：+1 高八度，-1 低八度 */
function jianpuDegree(midi, tonicMidi) {
    if (midi === null || midi === undefined) return { text: '-', octave: 0 };
    let rel = midi - tonicMidi;
    let octave = 0;
    while (rel < 0) {
        rel += 12;
        octave -= 1;
    }
    while (rel >= 12) {
        rel -= 12;
        octave += 1;
    }
    let exact = MAJOR_SCALE.indexOf(rel);
    if (exact >= 0) {
        return { text: JIANPU_DEGREE[exact], octave: octave, chromatic: false };
    }
    // 变化音：归到最近的音级，用 ♯/♭ 标记
    let best = 0;
    let bestDist = 99;
    let bestSign = '♯';
    for (let i = 0; i < MAJOR_SCALE.length; i++) {
        const d = rel - MAJOR_SCALE[i];
        if (Math.abs(d) < Math.abs(bestDist)) {
            bestDist = d;
            best = i;
            bestSign = d > 0 ? '♯' : '♭';
        }
    }
    return { text: bestSign + JIANPU_DEGREE[best], octave: octave, chromatic: true };
}

/** 半音数 → 音程名 */
const INTERVAL_NAMES = {
    0: '纯一度', 1: '小二度', 2: '大二度', 3: '小三度', 4: '大三度', 5: '纯四度',
    6: '三全音', 7: '纯五度', 8: '小六度', 9: '大六度', 10: '小七度', 11: '大七度', 12: '纯八度',
};

function intervalName(semitones) {
    const s = Math.abs(semitones);
    if (s <= 12) return INTERVAL_NAMES[s] || (s + ' 半音');
    return INTERVAL_NAMES[s - 12] + '以上';
}

module.exports = {
    A4_FREQ: A4_FREQ,
    CENT_SPAN: CENT_SPAN,
    clamp: clamp,
    freqFromMidi: freqFromMidi,
    midiFromFreq: midiFromFreq,
    nearestNote: nearestNote,
    centsAgainstMidi: centsAgainstMidi,
    accuracyFromCents: accuracyFromCents,
    noteName: noteName,
    jianpuDegree: jianpuDegree,
    intervalName: intervalName,
};
