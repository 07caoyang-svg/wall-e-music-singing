const { cloud } = require('../../utils/cloud');

Page({
    data: {
        loading: true,
        score: null,
        fileUrl: '',
        error: '',
        mediaError: false, // 文件取不到时不再显示破图 / 黑屏，给一个明确占位
    },

    onLoad(options) {
        this.scoreId = options.id;
        this.loadScore();
    },

    async loadScore() {
        this.setData({ loading: true, error: '' });
        try {
            const { data, error } = await cloud.database
                .from('scores')
                .select('*')
                .eq('id', this.scoreId)
                .maybeSingle();
            if (error || !data) {
                this.setData({ loading: false, error: '曲目不存在或已删除' });
                return;
            }
            this.setData({ score: data, loading: false });
            await this.loadFileUrl(data.file_path);
        } catch (err) {
            this.setData({ loading: false, error: '加载失败，请重试' });
        }
    },

    async loadFileUrl(filePath) {
        if (!filePath) {
            this.setData({ fileUrl: '' });
            return;
        }
        try {
            const { data, error } = await cloud.storage.createSignedUrl(filePath, 3600);
            if (error || !data) {
                this.setData({ fileUrl: '' });
                return;
            }
            this.setData({ fileUrl: data });
        } catch (err) {
            this.setData({ fileUrl: '' });
        }
    },

    onMediaError() {
        this.setData({ mediaError: true });
    },

    goCheckin() {
        wx.navigateTo({ url: '/pages/checkin/checkin' });
    },
});
