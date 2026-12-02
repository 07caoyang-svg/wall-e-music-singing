// 难度自适应（心流）+ 瓶颈「换方法」
// ------------------------------------------------------------------
// 最近 5 次命中率：
//   ≥ 80% → 难度 +1 档（取更难的变体）
//   40–80% → 保持
//   < 40% → 触发「换方法」：换调 / 拆句 / 降速 / 改呈现（刻意练习：不是更难，而是不同）
// ------------------------------------------------------------------

const METHODS = ['transpose', 'split', 'slow', 'visual'];

function createAdaptive(options) {
    const opts = Object.assign({ window: 5, upRate: 0.8, downRate: 0.4, maxLevel: 3 }, options || {});
    const results = []; // true/false
    let level = 0; // 0 基线，+1/+2/+3 更难
    let methodIndex = -1; // -1 = 未触发换方法
    let methodApplied = null;

    function record(hit) {
        results.push(!!hit);
        if (results.length > opts.window) results.shift();
        return rate();
    }

    function rate() {
        if (!results.length) return null;
        return results.filter(Boolean).length / results.length;
    }

    /** 根据当前命中率返回动作指令 */
    function decide() {
        const r = rate();
        if (r === null || results.length < opts.window) return { action: 'keep', level: level };
        if (r >= opts.upRate) {
            if (level < opts.maxLevel) {
                level += 1;
                results.length = 0; // 升档后重新观察
                return { action: 'up', level: level };
            }
            return { action: 'keep', level: level };
        }
        if (r < opts.downRate) {
            methodIndex = (methodIndex + 1) % METHODS.length;
            const method = METHODS[methodIndex];
            results.length = 0;
            return { action: 'change-method', method: method, level: level };
        }
        return { action: 'keep', level: level };
    }

    function reset() {
        results.length = 0;
        level = 0;
        methodIndex = -1;
        methodApplied = null;
    }

    return {
        record: record,
        decide: decide,
        rate: rate,
        reset: reset,
        get level() { return level; },
        get method() { return methodIndex >= 0 ? METHODS[methodIndex] : null; },
    };
}

/**
 * 把「换方法」应用到一段旋律上，返回新旋律与说明
 * @param {Array<{midi:number, ql:number, isRest?:boolean}>} notes
 * @param {string} method transpose | split | slow | visual
 */
function applyMethod(notes, method, opt) {
    const o = opt || {};
    const list = notes || [];
    switch (method) {
        case 'transpose': {
            const shift = o.shift || -2; // 默认降大二度，人声更舒适
            return {
                notes: list.map((n) => Object.assign({}, n, { midi: n.isRest || n.midi === null ? n.midi : n.midi + shift })),
                label: '换调：整体降一个大二度，先用舒服的音高唱准',
                bpm: o.bpm,
            };
        }
        case 'split': {
            const half = Math.ceil(list.length / 2);
            return { notes: list.slice(0, half), label: '拆句：先只练前半句', bpm: o.bpm };
        }
        case 'slow':
            return { notes: list, label: '降速：节拍放慢，先把每个音站稳', bpm: Math.round((o.bpm || 90) * 0.7) };
        case 'visual':
            return { notes: list, label: '改呈现：先看音高阶梯图，心里默唱一遍再开口', bpm: o.bpm, visual: true };
        default:
            return { notes: list, label: '', bpm: o.bpm };
    }
}

module.exports = { createAdaptive: createAdaptive, applyMethod: applyMethod, METHODS: METHODS };
