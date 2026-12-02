// 紧凑旋律记谱法
// ------------------------------------------------------------------
// 课程里的旋律用文本写，省去手写对象数组：
//   "C4:1 D4:1 E4:0.5 R:1 F#4:2 Bb3:0.5"
//   音名 + 八度 : 四分音符长度（1 = 四分，0.5 = 八分，2 = 二分）；R = 休止
// 解析结果与 MusicXML 解析器输出同一结构：{ midi, ql, isRest }
// ------------------------------------------------------------------

const STEP_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteTokenToEvent(token) {
    const [name, qlRaw] = token.split(':');
    const ql = qlRaw === undefined ? 1 : Number(qlRaw);
    if (name === 'R' || name === 'r') {
        return { midi: null, ql: ql, isRest: true };
    }
    const m = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(name);
    if (!m) return null;
    let midi = STEP_SEMI[m[1].toUpperCase()] + (Number(m[3]) + 1) * 12;
    if (m[2] === '#' || m[2] === '♯') midi += 1;
    if (m[2] === 'b' || m[2] === '♭') midi -= 1;
    return { midi: midi, ql: ql, isRest: false };
}

function parseMelody(text) {
    return String(text || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(noteTokenToEvent)
        .filter(Boolean);
}

module.exports = { parseMelody: parseMelody };
