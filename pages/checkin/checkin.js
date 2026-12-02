const { cloud } = require('../../utils/cloud');

const MAX_RECORD_SECONDS = 60;
const MAX_VIDEO_SECONDS = 30;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20MB，超过就别硬传了

Page({
    data: {
        authState: 'checking',
        scores: [],
        scoreIndex: -1,
        note: '',
        mediaType: '', // 'audio' | 'video' | ''
        mediaTempPath: '',
        mediaName: '',
        mediaSizeText: '',
        mediaDuration: 0,
        recording: false,
        recordSeconds: 0,
        previewing: false,
        submitting: false,
        uploadHint: '',
        error: '',
    },

    onLoad() {
        // 录音回调只在页面加载时注册一次。
        // 原代码写在 startRecord() 里，每录一次就多注册一份回调，
        // 录个三五次后 onStop 会被重复触发，表现为"一次录音弹好几次"。
        this.initRecorder();
    },

    onUnload() {
        this.clearRecordTimer();
        if (this.data.recording && this.recorder) {
            this.recorder.stop();
        }
        this.destroyPreviewAudio();
    },

    onShow() {
        this.restore();
    },

    initRecorder() {
        const recorder = wx.getRecorderManager();
        this.recorder = recorder;

        recorder.onStop((res) => {
            this.clearRecordTimer();
            this.setData({ recording: false });
            if (!res || !res.tempFilePath) {
                this.setData({ error: '没录到声音，请检查麦克风后再试' });
                return;
            }
            const seconds = Math.max(1, Math.round((res.duration || 0) / 1000));
            this.setData({
                mediaType: 'audio',
                mediaTempPath: res.tempFilePath,
                mediaName: `录音 ${seconds} 秒`,
                mediaDuration: seconds,
                error: '',
            });
            this.fillFileSize(res.tempFilePath);
        });

        recorder.onError((err) => {
            this.clearRecordTimer();
            this.setData({
                recording: false,
                error: (err && err.errMsg) || '录音失败，请重试',
            });
        });
    },

    async restore() {
        this.setData({ authState: 'checking' });
        const { data: session, error } = await getApp().ensureSession();
        if (error || !session || !session.user) {
            getApp().resetSession();
            this.setData({ authState: 'signed-out' });
            return;
        }
        this.setData({ authState: 'signed-in' });
        this.loadScores();
    },

    async loadScores() {
        try {
            const { data, error } = await cloud.database
                .from('scores')
                .select('id, title')
                .order('sort_order', { ascending: true });
            if (error) {
                this.setData({ scores: [] });
                return;
            }
            this.setData({ scores: Array.isArray(data) ? data : [] });
        } catch (err) {
            this.setData({ scores: [] });
        }
    },

    onScoreChange(e) {
        this.setData({ scoreIndex: Number(e.detail.value) });
    },

    onNoteInput(e) {
        this.setData({ note: e.detail.value });
    },

    // ---------------- 录音 ----------------
    chooseAudio() {
        wx.showActionSheet({
            itemList: ['现场录音', '从聊天记录选择'],
            success: (res) => {
                if (res.tapIndex === 0) this.startRecord();
                else if (res.tapIndex === 1) this.chooseMessageFile('audio');
            },
            fail: () => {},
        });
    },

    async startRecord() {
        const granted = await this.ensureRecordAuth();
        if (!granted) return;
        if (this.data.recording) return;
        this.setData({ recording: true, recordSeconds: 0, error: '' });
        this.startRecordTimer();
        this.recorder.start({
            duration: MAX_RECORD_SECONDS * 1000,
            format: 'mp3',
            sampleRate: 44100,
            encodeBitRate: 128000,
            numberOfChannels: 1,
        });
    },

    stopRecord() {
        if (this.recorder) this.recorder.stop();
    },

    startRecordTimer() {
        this.clearRecordTimer();
        this.recordTimer = setInterval(() => {
            const next = this.data.recordSeconds + 1;
            if (next >= MAX_RECORD_SECONDS) {
                this.stopRecord();
                return;
            }
            this.setData({ recordSeconds: next });
        }, 1000);
    },

    clearRecordTimer() {
        if (this.recordTimer) {
            clearInterval(this.recordTimer);
            this.recordTimer = null;
        }
    },

    // 麦克风权限：没授过就申请；曾被拒绝过就引导去设置页
    ensureRecordAuth() {
        return new Promise((resolve) => {
            wx.getSetting({
                success: (res) => {
                    const scope = res.authSetting['scope.record'];
                    if (scope === true) {
                        resolve(true);
                        return;
                    }
                    if (scope === false) {
                        this.askOpenSetting(resolve);
                        return;
                    }
                    wx.authorize({
                        scope: 'scope.record',
                        success: () => resolve(true),
                        fail: () => this.askOpenSetting(resolve),
                    });
                },
                fail: () => resolve(true),
            });
        });
    },

    askOpenSetting(resolve) {
        wx.showModal({
            title: '需要麦克风权限',
            content: '打卡需要录一段视唱音频，请在设置里打开"麦克风"权限。',
            confirmText: '去设置',
            success: (res) => {
                if (!res.confirm) {
                    resolve(false);
                    return;
                }
                wx.openSetting({
                    success: (s) => resolve(!!s.authSetting['scope.record']),
                    fail: () => resolve(false),
                });
            },
            fail: () => resolve(false),
        });
    },

    // ---------------- 视频 / 文件 ----------------
    chooseVideo() {
        wx.chooseMedia({
            count: 1,
            mediaType: ['video'],
            sourceType: ['album', 'camera'],
            maxDuration: MAX_VIDEO_SECONDS,
            camera: 'front',
            success: (res) => {
                const file = res.tempFiles && res.tempFiles[0];
                if (!file) return;
                if (file.size && file.size > MAX_UPLOAD_BYTES) {
                    this.setData({ error: '视频太大了（超过 20MB），请控制在 30 秒内重录' });
                    return;
                }
                const seconds = Math.round(file.duration || 0);
                this.setData({
                    mediaType: 'video',
                    mediaTempPath: file.tempFilePath,
                    mediaName: `视唱视频 ${seconds} 秒`,
                    mediaDuration: seconds,
                    error: '',
                });
                this.fillFileSize(file.tempFilePath);
            },
            fail: () => {},
        });
    },

    chooseMessageFile(type) {
        const extensions = type === 'audio' ? ['mp3', 'm4a', 'wav', 'aac'] : ['mp4'];
        wx.chooseMessageFile({
            count: 1,
            type: 'file',
            extension: extensions,
            success: (res) => {
                const file = res.tempFiles && res.tempFiles[0];
                if (!file) return;
                this.setData({
                    mediaType: type,
                    mediaTempPath: file.path,
                    mediaName: file.name || '已选文件',
                    error: '',
                });
                this.fillFileSize(file.path);
            },
            fail: () => {},
        });
    },

    fillFileSize(path) {
        try {
            const stat = wx.getFileSystemManager().statSync(path);
            const size = (stat && stat.size) || 0;
            this.setData({ mediaSizeText: this.formatSize(size), mediaBytes: size });
        } catch (e) {
            this.setData({ mediaSizeText: '', mediaBytes: 0 });
        }
    },

    formatSize(bytes) {
        if (!bytes) return '';
        if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
        return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    },

    // 试听（录音完成后先自己听一遍再提交）
    togglePreview() {
        const { mediaType, mediaTempPath, previewing } = this.data;
        if (mediaType !== 'audio' || !mediaTempPath) return;
        if (previewing) {
            this.destroyPreviewAudio();
            return;
        }
        const audio = wx.createInnerAudioContext();
        audio.src = mediaTempPath;
        audio.onEnded(() => this.setData({ previewing: false }));
        audio.onError(() => {
            this.setData({ previewing: false });
            wx.showToast({ title: '试听失败', icon: 'none' });
        });
        audio.play();
        this.previewAudio = audio;
        this.setData({ previewing: true });
    },

    destroyPreviewAudio() {
        if (this.previewAudio) {
            try {
                this.previewAudio.stop();
                this.previewAudio.destroy();
            } catch (e) {
                // 已销毁忽略
            }
            this.previewAudio = null;
        }
        if (this.data.previewing) this.setData({ previewing: false });
    },

    removeMedia() {
        this.destroyPreviewAudio();
        this.setData({
            mediaType: '',
            mediaTempPath: '',
            mediaName: '',
            mediaSizeText: '',
            mediaBytes: 0,
            mediaDuration: 0,
        });
    },

    // ---------------- 提交 ----------------
    async submit() {
        if (this.data.submitting) return;
        const { mediaType, mediaTempPath, note, scores, scoreIndex, mediaBytes } = this.data;

        if (!mediaType || !mediaTempPath) {
            this.setData({ error: '请先录一段音频或视频作为打卡证明' });
            return;
        }
        if (mediaBytes && mediaBytes > MAX_UPLOAD_BYTES) {
            this.setData({ error: '文件超过 20MB，请缩短时长后重录' });
            return;
        }

        this.setData({ submitting: true, error: '', uploadHint: '正在读取文件…' });

        try {
            const { data: session } = await getApp().ensureSession();
            if (!session || !session.user) {
                this.setData({ submitting: false, uploadHint: '', error: '登录已失效，请重新进入' });
                return;
            }
            const userId = session.user.id;

            const buffer = await this.readFile(mediaTempPath);
            const ext = this.getExt(mediaType, mediaTempPath);
            const contentType = mediaType === 'video' ? 'video/mp4' : 'audio/mpeg';
            const fileKey = `checkins/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
            const storagePath = cloud.storage.userPath(userId, fileKey);

            this.setData({ uploadHint: '正在上传打卡文件…' });
            const uploaded = await cloud.storage.upload(storagePath, buffer, {
                contentType,
                cacheControl: '3600',
            });
            if (uploaded.error) {
                this.setData({
                    submitting: false,
                    uploadHint: '',
                    error: uploaded.error.message || '上传失败，请检查网络后重试',
                });
                return;
            }

            this.setData({ uploadHint: '正在保存打卡记录…' });
            const scoreId = scoreIndex >= 0 && scores[scoreIndex] ? scores[scoreIndex].id : null;
            const today = this.todayStr();
            const insertPayload = {
                note: note || '',
                file_type: mediaType,
                file_path: storagePath,
                owner_name: session.user.name || session.user.email || null,
                checkin_date: today, // 显式写入，不再依赖数据库默认值
            };
            if (scoreId) insertPayload.score_id = scoreId;

            const { error: dbError } = await cloud.database.from('checkins').insert(insertPayload);
            if (dbError) {
                this.setData({
                    submitting: false,
                    uploadHint: '',
                    error: dbError.message || '打卡保存失败',
                });
                return;
            }

            this.setData({ submitting: false, uploadHint: '' });
            wx.showToast({ title: '打卡成功', icon: 'success' });
            setTimeout(() => {
                wx.switchTab({ url: '/pages/index/index' });
            }, 900);
        } catch (err) {
            this.setData({
                submitting: false,
                uploadHint: '',
                error: (err && err.message) || '打卡失败，请重试',
            });
        }
    },

    todayStr() {
        const d = new Date();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${d.getFullYear()}-${m}-${day}`;
    },

    readFile(filePath) {
        return new Promise((resolve, reject) => {
            wx.getFileSystemManager().readFile({
                filePath,
                success: (res) => resolve(res.data),
                fail: reject,
            });
        });
    },

    getExt(type, path) {
        const name = String(path || '');
        if (name.indexOf('.') > -1) {
            const ext = name.slice(name.lastIndexOf('.')).split('?')[0];
            if (ext.length > 1 && ext.length <= 6) return ext;
        }
        return type === 'video' ? '.mp4' : '.mp3';
    },
});
