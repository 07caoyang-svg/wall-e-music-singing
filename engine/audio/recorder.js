// 麦克风 PCM 采集引擎
// ------------------------------------------------------------------
// 微信小程序 RecorderManager 的四个坑，这里统一处理：
//   1. frameSize 的单位是 KB，不是字节数，也不是采样数
//   2. 各机型实际回调的帧大小不一致 → 用「累积缓冲 + 固定窗口切分」
//   3. duration 达上限会触发 onStop → 在 onStop 里自动续录，实现连续监听
//   4. getRecorderManager() 是全局单例：监听器只能注册一次，页面实例通过「所有权」
//      共用它；旧实例的 stop() 不会误杀新实例的录音；onStart 迟迟不来则看门狗重试
// 纯逻辑部分（WindowSplitter / int16ToFloat32）不依赖 wx，可单测。
// ------------------------------------------------------------------

function int16ToFloat32(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const len = Math.floor(view.byteLength / 2);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
        out[i] = view.getInt16(i * 2, true) / 32768;
    }
    return out;
}

/** 把不定长的 Float32 帧流切成固定长度窗口（可带重叠） */
function createWindowSplitter(windowSize, onWindow, overlap) {
    let pending = new Float32Array(0);
    const hop = overlap ? Math.max(1, Math.floor(windowSize * (1 - overlap))) : windowSize;

    function push(chunk) {
        if (!chunk || !chunk.length) return;
        const merged = new Float32Array(pending.length + chunk.length);
        merged.set(pending, 0);
        merged.set(chunk, pending.length);
        let start = 0;
        let end = windowSize;
        while (end <= merged.length) {
            onWindow(merged.slice(start, end));
            start += hop;
            end += hop;
        }
        pending = merged.slice(start);
    }

    function reset() {
        pending = new Float32Array(0);
    }

    return { push: push, reset: reset };
}

// ---------------- 全局单例 ----------------
let shared = null;

function getShared() {
    if (shared) return shared;
    const manager = wx.getRecorderManager();
    const s = {
        manager: manager,
        owner: null, // 当前持有录音的引擎实例
        wantRunning: false,
        running: false,
        watchdog: null,
        retries: 0,
        config: null,
        emit: function (state, detail) {
            if (s.owner && typeof s.owner._onState === 'function') s.owner._onState(state, detail);
        },
        rawStart: function () {
            if (!s.config) return;
            m_start(s.manager, s.config);
        },
    };
    function m_start(m, cfg) {
        m.start({
            format: 'PCM',
            sampleRate: cfg.sampleRate,
            numberOfChannels: 1,
            frameSize: Math.max(1, Math.round((cfg.windowSize * 2) / 1024)), // 采样数 × 2 字节 → KB
            encodeBitRate: 128000,
            duration: 600000,
        });
    }
    manager.onStart(() => {
        s.running = true;
        s.retries = 0;
        if (s.watchdog) { clearTimeout(s.watchdog); s.watchdog = null; }
        s.emit('running');
    });
    manager.onFrameRecorded((res) => {
        if (!res || !res.frameBuffer || !s.owner) return;
        try {
            s.owner._onFrame(res.frameBuffer);
        } catch (e) {
            // 单帧解析失败不影响后续帧
        }
    });
    manager.onStop(() => {
        s.running = false;
        if (s.wantRunning && s.owner) {
            // 达到时长上限被系统停止：自动续录
            s.rawStart();
        } else {
            s.emit('idle');
        }
    });
    manager.onError((err) => {
        s.running = false;
        s.wantRunning = false;
        if (s.watchdog) { clearTimeout(s.watchdog); s.watchdog = null; }
        s.emit('error', err);
    });
    manager.onInterruptionBegin(() => {
        s.running = false;
        s.emit('error', { errMsg: '录音被微信语音/视频占用而中断' });
    });
    manager.onInterruptionEnd(() => {
        if (s.wantRunning && s.owner) s.rawStart();
    });
    shared = s;
    return s;
}

/**
 * 创建一个采集引擎实例（可随页面创建/销毁，底层录音器全局共享）
 * 回调：onWindow(Float32Array)、onState('idle'|'starting'|'running'|'error', detail)
 */
function createRecorderEngine(options) {
    const opts = Object.assign({ sampleRate: 44100, windowSize: 2048, overlap: 0, watchdogMs: 1500 }, options || {});
    const self = {
        _onFrame: null,
        _onState: null,
        start: start,
        stop: stop,
        isRunning: isRunning,
    };
    let splitter = null;

    function ensureSplitter() {
        if (!splitter) {
            splitter = createWindowSplitter(opts.windowSize, (w) => {
                if (typeof opts.onWindow === 'function') opts.onWindow(w);
            }, opts.overlap);
        }
        return splitter;
    }

    function emit(state, detail) {
        if (typeof opts.onState === 'function') opts.onState(state, detail);
    }

    function start() {
        const s = getShared();
        s.owner = self;
        s.config = { sampleRate: opts.sampleRate, windowSize: opts.windowSize };
        s.wantRunning = true;
        self._onFrame = (arrayBuffer) => ensureSplitter().push(int16ToFloat32(arrayBuffer));
        self._onState = emit;
        ensureSplitter().reset();
        s.retries = 0;
        emit('starting');
        s.rawStart();
        armWatchdog();
    }

    /** onStart 迟迟不来（被系统吞掉 / 与上一实例的 stop 竞争）→ 有限次重试 */
    function armWatchdog() {
        const s = getShared();
        if (s.watchdog) clearTimeout(s.watchdog);
        s.watchdog = setTimeout(() => {
            s.watchdog = null;
            if (!s.wantRunning || s.owner !== self || s.running) return;
            if (s.retries >= 3) {
                s.wantRunning = false;
                emit('error', { errMsg: '麦克风启动失败，请重试' });
                return;
            }
            s.retries += 1;
            try { s.manager.stop(); } catch (e) { /* 尚未开始时 stop 可能报错，忽略 */ }
            s.rawStart();
            armWatchdog();
        }, opts.watchdogMs);
    }

    function stop() {
        const s = getShared();
        if (s.owner !== self) return; // 不是当前持有者：不误杀别人的录音
        s.wantRunning = false;
        if (s.watchdog) { clearTimeout(s.watchdog); s.watchdog = null; }
        if (s.running) {
            try { s.manager.stop(); } catch (e) { /* ignore */ }
        }
        s.running = false;
        s.owner = null;
        emit('idle');
    }

    function isRunning() {
        const s = getShared();
        return s.owner === self && s.running;
    }

    return self;
}

/** 请求麦克风权限：resolve(true) 已授权；reject 时附带引导信息 */
function requestMicrophonePermission() {
    return new Promise((resolve, reject) => {
        wx.getSetting({
            success: (res) => {
                if (res.authSetting['scope.record']) {
                    resolve(true);
                    return;
                }
                wx.authorize({
                    scope: 'scope.record',
                    success: () => resolve(true),
                    fail: () => reject({ needOpenSetting: true, errMsg: '需要麦克风权限才能实时识别音高' }),
                });
            },
            fail: (err) => reject({ errMsg: (err && err.errMsg) || '读取授权状态失败' }),
        });
    });
}

module.exports = {
    int16ToFloat32: int16ToFloat32,
    createWindowSplitter: createWindowSplitter,
    createRecorderEngine: createRecorderEngine,
    requestMicrophonePermission: requestMicrophonePermission,
};
