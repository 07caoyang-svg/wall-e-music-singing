const { cloud } = require('../../utils/cloud');

Page({
    data: {
        authState: 'checking',
        records: [],
        loading: false,
        hasMore: true,
        page: 0,
        pageSize: 20,
        playingId: '', // 正在播放的音频记录 id（单例播放器，同时只播一条）
    },

    onShow() {
        this.syncTabBar();
        this.restore();
    },

    syncTabBar() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 3 });
        }
    },

    onUnload() {
        this.destroyAudio();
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
        this.setData({ records: [], page: 0, hasMore: true });
        await this.loadRecords(true);
    },

    async loadRecords(reset) {
        if (this.data.loading) return;
        const { data: session } = await getApp().ensureSession();
        if (!session || !session.user) return;
        this.setData({ loading: true });
        try {
            const page = reset ? 0 : this.data.page;
            const from = page * this.data.pageSize;
            const to = from + this.data.pageSize - 1;
            const { data, error } = await cloud.database
                .from('checkins')
                .select('*')
                .eq('owner_id', session.user.id)
                .order('created_at', { ascending: false })
                .range(from, to);
            if (error) {
                this.setData({ loading: false, hasMore: false });
                return;
            }
            const rows = Array.isArray(data) ? data : [];
            // 为每条记录加载点评
            const records = await this.attachComments(rows);
            this.setData({
                records: reset ? records : this.data.records.concat(records),
                page: page + 1,
                hasMore: rows.length === this.data.pageSize,
                loading: false,
            });
        } catch (err) {
            this.setData({ loading: false, hasMore: false });
        }
    },

    // 并发拉取每条记录的点评：原来是 for 循环里串行 await，
    // 20 条记录 = 21 次网络往返，列表会明显卡；改成并发后约等于 1 次往返的耗时。
    async attachComments(rows) {
        const ids = rows.map((row) => row.id).filter(Boolean);
        const commentMap = {};
        await Promise.all(
            ids.map(async (id) => {
                try {
                    const { data, error } = await cloud.database
                        .from('comments')
                        .select('content, created_at')
                        .eq('checkin_id', id)
                        .order('created_at', { ascending: true });
                    commentMap[id] = error ? [] : (Array.isArray(data) ? data : []);
                } catch (err) {
                    commentMap[id] = [];
                }
            })
        );
        return rows.map((row) => ({
            ...row,
            dateText: this.formatDate(row.checkin_date || row.created_at),
            fileTypeText: row.file_type === 'video' ? '视频' : '录音',
            comments: commentMap[row.id] || [],
        }));
    },

    formatDate(dateStr) {
        if (!dateStr) return '';
        const s = String(dateStr).slice(0, 10);
        const parts = s.split('-');
        if (parts.length === 3) {
            return `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日`;
        }
        return s;
    },

    async viewMedia(e) {
        const filePath = e.currentTarget.dataset.path;
        const type = e.currentTarget.dataset.type;
        const recordId = e.currentTarget.dataset.id;
        if (!filePath) return;

        try {
            const { data, error } = await cloud.storage.createSignedUrl(filePath, 3600);
            if (error || !data) {
                wx.showToast({ title: '文件暂不可用', icon: 'none' });
                return;
            }

            if (type === 'video') {
                this.setData({ previewUrl: data, previewType: type, showPreview: true });
                return;
            }

            // 音频：点同一条 = 停止；点另一条 = 换歌。全程只复用一个播放器实例
            if (this.data.playingId === recordId) {
                this.stopAudio();
                return;
            }
            this.stopAudio();
            const audio = wx.createInnerAudioContext();
            audio.src = data;
            audio.onEnded(() => this.setData({ playingId: '' }));
            audio.onError(() => {
                this.setData({ playingId: '' });
                wx.showToast({ title: '音频播放失败', icon: 'none' });
            });
            audio.play();
            this.audio = audio;
            this.setData({ playingId: recordId });
        } catch (err) {
            wx.showToast({ title: '文件暂不可用', icon: 'none' });
        }
    },

    stopAudio() {
        if (this.audio) {
            try {
                this.audio.stop();
                this.audio.destroy();
            } catch (e) {
                // 已销毁则忽略
            }
            this.audio = null;
        }
        if (this.data.playingId) {
            this.setData({ playingId: '' });
        }
    },

    destroyAudio() {
        this.stopAudio();
    },

    closePreview() {
        this.setData({ showPreview: false, previewUrl: '', previewType: '' });
    },

    loadMore() {
        if (this.data.hasMore) {
            this.loadRecords(false);
        }
    },

    onPullDownRefresh() {
        this.setData({ records: [], page: 0, hasMore: true });
        this.loadRecords(true).then(() => {
            wx.stopPullDownRefresh();
        });
    },
});
