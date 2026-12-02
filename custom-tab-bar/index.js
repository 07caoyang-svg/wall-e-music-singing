Component({
    data: {
        selected: 0,
        list: [
            { pagePath: '/pages/world/world', text: '星图', icon: '🪐' },
            { pagePath: '/pages/index/index', text: '打卡', icon: '🎤' },
            { pagePath: '/pages/scores/scores', text: '曲库', icon: '🎼' },
            { pagePath: '/pages/history/history', text: '记录', icon: '📋' },
            { pagePath: '/pages/ranking/ranking', text: '排行', icon: '🏆' },
        ],
    },

    methods: {
        switchTab(e) {
            const { index, path } = e.currentTarget.dataset;
            if (index === this.data.selected) return;
            this.setData({ selected: index });
            wx.switchTab({ url: path });
        },
    },
});
