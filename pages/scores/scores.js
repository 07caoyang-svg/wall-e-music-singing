const { cloud } = require('../../utils/cloud');

Page({
    data: {
        authState: 'checking',
        scores: [],
        isTeacher: false,
        loading: false,
    },

    onShow() {
        this.syncTabBar();
        this.restore();
    },

    syncTabBar() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 2 });
        }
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
        await this.loadScores();
        this.setData({ isTeacher: !!getApp().globalData.isTeacher });
    },

    async loadScores() {
        this.setData({ loading: true });
        try {
            const { data, error } = await cloud.database
                .from('scores')
                .select('*')
                .order('sort_order', { ascending: true })
                .order('id', { ascending: false });
            if (error) {
                this.setData({ scores: [], loading: false });
                return;
            }
            const rows = (Array.isArray(data) ? data : []).map((row) => {
                return {
                    ...row,
                    fileTypeText: row.file_type === 'video' ? '视频' : '乐谱',
                };
            });
            this.setData({ scores: rows, loading: false });
        } catch (err) {
            this.setData({ scores: [], loading: false });
        }
    },

    goDetail(e) {
        const id = e.currentTarget.dataset.id;
        wx.navigateTo({ url: `/pages/score-detail/score-detail?id=${id}` });
    },

    goTeacher() {
        // teacher 不在 tabBar 里，必须用 navigateTo；原先的 switchTab 会静默失败
        wx.navigateTo({ url: '/pages/teacher/teacher' });
    },
});
