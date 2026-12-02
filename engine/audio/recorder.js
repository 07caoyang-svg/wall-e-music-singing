// 麦克风 PCM 采集引擎
// ------------------------------------------------------------------
// 微信小程序 RecorderManager 的三个坑，这里统一处理：
//   1. frameSize 的单位是 KB，不是字节数，也不是采样数
//   2. 各机型实际回调的帧大小不一致 → 用「累积缓冲 + 固定窗口切分」
//   3. duration 达上限会触发 onStop → 在 onStop 里自动续录，实现连续监听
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

/**
 * 绑定微信录音器，输出固定窗口的 Float32 音频。
 * 回调：onWindow(Float32Array)、onState('idle'|'starting'|'running'|'error', detail)
 */
function createRecorderEngine(options) {
    const opts = Object.assign({ sampleRate: 44100, windowSize: 2048, overlap: 0 }, options || {});
    let manager = null;
    let splitter = null;
    let running = false;
    let wantRunning = false;

    function emit(state, detail) {
        if (typeof opts.onState === 'function') opts.onState(state, detail);
    }

    function ensureManager() {
        if (manager) return manager;
        manager = wx.getRecorderManager();
        manager.onStart(() => {
            running = true;
            emit('running');
        });
        manager.onFrameRecorded((res) => {
            if (!res || !res.frameBuffer) return;
            try {
                splitter.push(int16ToFloat32(res.frameBuffer));
            } catch (e) {
                // 单帧解析失败不影响后续帧
            }
        });
        manager.onStop(() => {
            running = false;
            if (wantRunning) {
                // 达到时长上限被系统停止：自动续录
                start();
            } else {
                emit('idle');
            }
        });
        manager.onError((err) => {
            running = false;
            wantRunning = false;
            emit('error', err);
        });
        manager.onInterruptionBegin(() => {
            running = false;
            emit('error', { errMsg: '录音被微信语音/视频占用而中断' });
        });
        manager.onInterruptionEnd(() => {
            if (wantRunning) start();
        });
        return manager;
    }

    function start() {
        const m = ensureManager();
        if (!splitter) {
            splitter = createWindowSplitter(opts.windowSize, (w) => {
                if (wantRunning && typeof opts.onWindow === 'function') opts.onWindow(w);
            }, opts.overlap);
        }
        splitter.reset();
        wantRunning = true;
        emit('starting');
        m.start({
            format: 'PCM',
            sampleRate: opts.sampleRate,
            numberOfChannels: 1,
            frameSize: Math.max(1, Math.round((opts.windowSize * 2) / 1024)), // 采样数 × 2 字节 → KB
            encodeBitRate: 128000,
            duration: 600000,
        });
    }

    function stop() {
        wantRunning = false;
        if (manager && running) manager.stop();
        running = false;
    }

    return {
        start: start,
        stop: stop,
        isRunning: () => running,
        get sampleRate() { return opts.sampleRate; },
        get windowSize() { return opts.windowSize; },
    };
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
