// 音高平滑跟踪器
// ------------------------------------------------------------------
// 输入 YIN 的逐帧原始结果，输出稳定、可显示的音高：
//   · 中值滤波（窗口 3）抑制单帧毛刺
//   · 倍频跳变抑制：相邻帧相差 ≈ 12 半音且置信度不高时，不跟随
//   · 无声保持：短暂丢失（< holdMs）沿用上一个有声值，避免仪表闪烁
// ------------------------------------------------------------------

function createTracker(options) {
    const opts = Object.assign({ medianWindow: 3, holdMs: 150, minConfidence: 0.6 }, options || {});
    const history = []; // { freq, confidence, t }
    let lastVoiced = null; // { freq, midi, cents, name, t }
    let current = null;

    function median(arr) {
        const a = arr.slice().sort((x, y) => x - y);
        const m = Math.floor(a.length / 2);
        return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
    }

    function reset() {
        history.length = 0;
        lastVoiced = null;
        current = null;
    }

    /**
     * @param {{freq:number, confidence:number, rms:number}} raw  YIN 单帧结果
     * @param {number} nowMs 当前时间戳
     */
    function push(raw, nowMs) {
        const voiced = raw && raw.freq > 0 && raw.confidence >= opts.minConfidence;
        if (voiced && lastVoiced) {
            const semis = Math.abs(12 * Math.log2(raw.freq / lastVoiced.freq));
            if (Math.abs(semis - 12) < 0.8 && raw.confidence < 0.85) {
                // 倍频跳变且置信度不高：按上一帧的倍频关系折回
                const folded = raw.freq > lastVoiced.freq ? raw.freq / 2 : raw.freq * 2;
                raw = Object.assign({}, raw, { freq: folded });
            }
        }
        if (voiced) {
            history.push(raw.freq);
            if (history.length > opts.medianWindow) history.shift();
        } else {
            history.length = 0; // 无声帧不参与中值，避免拖住换音
        }

        if (history.length) {
            const freq = median(history);
            const midiFloat = 69 + 12 * Math.log2(freq / 440);
            const midi = Math.round(midiFloat);
            lastVoiced = { freq: freq, midi: midi, cents: (midiFloat - midi) * 100, t: nowMs };
            current = Object.assign({}, lastVoiced);
        } else if (lastVoiced && nowMs - lastVoiced.t <= opts.holdMs) {
            current = Object.assign({}, lastVoiced, { held: true });
        } else {
            current = null;
        }
        return current;
    }

    return { push: push, reset: reset, get current() { return current; } };
}

module.exports = { createTracker };
