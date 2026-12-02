const { cloud } = require('../../utils/cloud');

Page({
    data: {
        authState: 'checking',
        activeTab: 'days', // days / score
        myRank: null,
        dayRanking: [], // 打卡天数榜
        scoreRanking: [], // 评分榜
        loading: false,
    },

    onShow() {
        this.syncTabBar();
        this.restore();
    },

    syncTabBar() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 4 });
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
        this.setData({ authState: 'signed-in', myUserId: session.user.id });
        await this.loadRanking();
    },

    switchTab(e) {
        this.setData({ activeTab: e.currentTarget.dataset.tab });
    },

    async loadRanking() {
        this.setData({ loading: true });
        try {
            const { data: checkins } = await cloud.database
                .from('checkins')
                .select('owner_id, owner_name, checkin_date, rating, ai_score, created_at');
            const rows = Array.isArray(checkins) ? checkins : [];

            // 按学生聚合
            const studentMap = {};
            rows.forEach((r) => {
                if (!r.owner_id) return;
                if (!studentMap[r.owner_id]) {
                    studentMap[r.owner_id] = {
                        owner_id: r.owner_id,
                        name: r.owner_name || '同学',
                        dateSet: new Set(),
                        ratingSum: 0,
                        ratingCount: 0,
                        aiScoreSum: 0,
                        aiScoreCount: 0,
                    };
                }
                const s = studentMap[r.owner_id];
                const d = r.checkin_date ? String(r.checkin_date).slice(0, 10) : '';
                if (d) s.dateSet.add(d);
                if (r.rating != null) {
                    s.ratingSum += r.rating;
                    s.ratingCount += 1;
                }
                if (r.ai_score != null) {
                    s.aiScoreSum += Number(r.ai_score);
                    s.aiScoreCount += 1;
                }
            });

            const students = Object.values(studentMap).map((s) => {
                const days = s.dateSet.size;
                const avgRating = s.ratingCount > 0 ? s.ratingSum / s.ratingCount : 0;
                const avgAi = s.aiScoreCount > 0 ? s.aiScoreSum / s.aiScoreCount : 0;
                // 综合评分 = 打卡天数(占40%) + 老师评分(占30%) + AI评分(占30%)
                const dayScore = Math.min(days, 21) / 21 * 100;
                const ratingScore = avgRating / 5 * 100;
                const aiScore = avgAi;
                const composite = Math.round(dayScore * 0.4 + ratingScore * 0.3 + aiScore * 0.3);
                return {
                    owner_id: s.owner_id,
                    name: s.name,
                    days,
                    avgRating: avgRating > 0 ? avgRating.toFixed(1) : '—',
                    composite: composite,
                };
            });

            const dayRanking = students
                .slice()
                .sort((a, b) => b.days - a.days)
                .map((s, i) => ({ ...s, rank: i + 1 }));

            const scoreRanking = students
                .slice()
                .sort((a, b) => b.composite - a.composite)
                .map((s, i) => ({ ...s, rank: i + 1 }));

            const myUserId = this.data.myUserId;
            const myDayRank = dayRanking.find((s) => s.owner_id === myUserId);
            const myScoreRank = scoreRanking.find((s) => s.owner_id === myUserId);

            this.setData({
                dayRanking,
                scoreRanking,
                myDayRank: myDayRank ? myDayRank.rank : null,
                myScoreRank: myScoreRank ? myScoreRank.rank : null,
                myDays: myDayRank ? myDayRank.days : 0,
                myComposite: myScoreRank ? myScoreRank.composite : 0,
                loading: false,
            });
        } catch (err) {
            this.setData({ loading: false, dayRanking: [], scoreRanking: [] });
        }
    },
});
