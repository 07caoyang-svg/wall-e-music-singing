// YIN 基频检测（de Cheveigné & Kawahara, 2002）
// ------------------------------------------------------------------
// 流程：RMS 门限 → 差分函数 → 累积均值归一化 → 阈值取 τ 并下探局部最小
//       → 抛物线插值得到亚样本精度 → freq = sampleRate / τ'
// 纯函数，不依赖 wx，可在 node 中直接单测。
// ------------------------------------------------------------------

const DEFAULTS = {
    threshold: 0.15, // 归一化差分阈值，越小越严格
    minFreq: 70, // 人声最低约 E2(82Hz)，留一点余量
    maxFreq: 1200, // 人声泛音基频上限足够
    minRms: 0.003, // 低于此能量视为静音
};

function detectPitch(buffer, sampleRate, options) {
    const opts = Object.assign({}, DEFAULTS, options || {});
    const n = buffer.length;
    const tauMin = Math.max(2, Math.floor(sampleRate / opts.maxFreq));
    const tauMax = Math.min(Math.floor(sampleRate / opts.minFreq), Math.floor(n / 2));

    // 1. RMS 门限
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
        sumSq += buffer[i] * buffer[i];
    }
    const rms = Math.sqrt(sumSq / n);
    if (rms < opts.minRms || tauMax <= tauMin + 2) {
        return { freq: -1, confidence: 0, rms: rms };
    }

    // 2. 差分函数 d(τ) = Σ (x[i] − x[i+τ])²，窗口 W = N/2
    //    从 τ=1 起算（而非 tauMin），否则累积均值分母过小，高音区 d' 被抬高导致倍频误判
    const w = Math.floor(n / 2);
    const d = new Float64Array(tauMax + 1);
    for (let tau = 1; tau <= tauMax; tau++) {
        let s = 0;
        for (let i = 0; i < w; i++) {
            const delta = buffer[i] - buffer[i + tau];
            s += delta * delta;
        }
        d[tau] = s;
    }

    // 3. 累积均值归一化差分 d'(τ) = d(τ)·τ / Σ_{1..τ} d(j)
    const dp = new Float64Array(tauMax + 1);
    dp[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
        running += d[tau];
        dp[tau] = running > 0 ? (d[tau] * tau) / running : 1;
    }

    // 4. 首个低于阈值的 τ，然后向下找局部最小
    let tauEstimate = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
        if (dp[tau] < opts.threshold) {
            while (tau + 1 <= tauMax && dp[tau + 1] < dp[tau]) {
                tau++;
            }
            tauEstimate = tau;
            break;
        }
    }
    if (tauEstimate < 0) {
        // 没有低于阈值：取全局最小，置信度由 dp 值体现
        let best = tauMin;
        for (let tau = tauMin + 1; tau <= tauMax; tau++) {
            if (dp[tau] < dp[best]) best = tau;
        }
        tauEstimate = best;
    }

    // 5. 抛物线插值
    const betterTau = parabolicInterpolate(dp, tauEstimate, tauMin, tauMax);
    const freq = sampleRate / betterTau;
    const confidence = Math.max(0, Math.min(1, 1 - dp[tauEstimate]));
    if (!isFinite(freq) || freq <= 0) {
        return { freq: -1, confidence: 0, rms: rms };
    }
    return { freq: freq, confidence: confidence, rms: rms };
}

function parabolicInterpolate(arr, tau, lo, hi) {
    const s0 = tau - 1 >= lo ? arr[tau - 1] : arr[tau];
    const s1 = arr[tau];
    const s2 = tau + 1 <= hi ? arr[tau + 1] : arr[tau];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (denom === 0) return tau;
    const shift = (s2 - s0) / denom;
    if (!isFinite(shift) || Math.abs(shift) > 1) return tau;
    return tau + shift;
}

module.exports = { detectPitch, DEFAULTS };
