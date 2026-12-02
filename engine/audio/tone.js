// 参考音播放（演示 / 跟唱提示 / 节拍器）
// ------------------------------------------------------------------
// 使用 wx.createWebAudioContext()（基础库 2.19.0+）的 OscillatorNode 合成，
// 不依赖任何音频文件。环境不支持时返回 supported=false，页面据此降级为纯视觉提示。
// ------------------------------------------------------------------

function createTonePlayer() {
    let ctx = null;
    let master = null;
    const live = new Set(); // 正在播放的节点，stopAll 时统一停止

    function ensure() {
        if (ctx) return true;
        if (typeof wx === 'undefined' || typeof wx.createWebAudioContext !== 'function') return false;
        try {
            ctx = wx.createWebAudioContext();
            master = ctx.createGain();
            master.gain.value = 0.5;
            master.connect(ctx.destination);
            return true;
        } catch (e) {
            ctx = null;
            return false;
        }
    }

    function midiToFreq(midi) {
        return 440 * Math.pow(2, (midi - 69) / 12);
    }

    /**
     * 播放一个音
     * @param {number} midi
     * @param {number} durationSec
     * @param {{wave?:string, gain?:number, at?:number}} opt  at 为相对当前的延迟（秒）
     */
    function playNote(midi, durationSec, opt) {
        if (!ensure()) return false;
        const o = opt || {};
        const t0 = ctx.currentTime + (o.at || 0);
        const dur = Math.max(0.05, durationSec || 0.5);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = o.wave || 'sine';
        osc.frequency.value = midiToFreq(midi);
        const peak = o.gain === undefined ? 0.6 : o.gain;
        const attack = Math.min(0.03, dur / 4);
        const release = Math.min(0.08, dur / 3);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(peak, t0 + attack);
        g.gain.setValueAtTime(peak, t0 + dur - release);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
        live.add(osc);
        osc.onended = () => live.delete(osc);
        return true;
    }

    /** 按「四分音符 = bpm」依次播放一段旋律，返回总时长（秒） */
    function playSequence(notes, bpm, opt) {
        if (!ensure()) return 0;
        const o = opt || {};
        const beat = 60 / (bpm || 90);
        let t = 0;
        const withSound = [];
        (notes || []).forEach((n) => {
            const dur = (n.ql || 1) * beat;
            if (!n.isRest && n.midi !== null && n.midi !== undefined) {
                playNote(n.midi, dur * (o.legato || 0.9), { at: t, wave: o.wave, gain: o.gain });
                withSound.push(n);
            }
            t += dur;
        });
        return t;
    }

    /** 节拍器 click，accent 为强拍 */
    function click(accent, at) {
        if (!ensure()) return false;
        return playNote(accent ? 88 : 84, 0.05, { wave: 'square', gain: accent ? 0.25 : 0.15, at: at || 0 });
    }

    function stopAll() {
        if (!ctx) return;
        live.forEach((n) => {
            try { n.stop(); } catch (e) { /* 已停止 */ }
        });
        live.clear();
    }

    return {
        playNote: playNote,
        playSequence: playSequence,
        click: click,
        stopAll: stopAll,
        get supported() { return ensure(); },
        resume() { if (ctx && ctx.resume && ctx.state === 'suspended') ctx.resume(); },
    };
}

module.exports = { createTonePlayer };
