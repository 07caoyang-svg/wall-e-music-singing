// 星图页：游戏主视角首页
// ------------------------------------------------------------------
// 展示三幕航程 × 7 节点、连击、徽章、今日任务卡；入口：今日试炼 / 打卡日历 / 曲库上传
// ------------------------------------------------------------------
const store = require('../../engine/game/store');
const progress = require('../../engine/game/progress');
const { buildQuest, actsProgress } = require('../../engine/learning/quest');
const { todayStr } = require('../../engine/learning/srs');
const { pick } = require('../../engine/feedback/copy');
const { unitFromLesson } = require('../../engine/data/lessons');

Page({
    data: {
        acts: [],
        day: 1,
        level: 1,
        streak: 0,
        maxStreak: 0,
        exp: 0,
        distance: 0,
        pitchSkill: null,
        badges: [],
        allBadges: [],
        badgesCount: 0,
        todayTitle: '',
        todayGoal: '',
        todayAct: '',
        todayBpm: 90,
        isBoss: false,
        lessonTitle: '',
        botSay: '',
        completed: 0,
        finished: false,
        demoMode: false,
    },

    onShow() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 0 });
        }
        this.refresh();
    },

    refresh() {
        const today = todayStr();
        const state = store.loadGame(null) || progress.createInitialState(today);
        const lesson = store.lessonForDay(Math.min(21, state.day));
        const unit = lesson ? unitFromLesson(lesson, state.day) : null;
        const quest = buildQuest(state, { today, override: unit ? { day: state.day, unit } : null });
        const acts = actsProgress(state);
        const completed = (state.completedDays || []).length;
        const botSay = completed === 0
            ? pick('intro')
            : state.streak >= 2
                ? pick('streak', { streak: state.streak })
                : pick('start', { goal: quest.unit.goal });

        this.setData({
            acts: acts,
            day: state.day,
            level: progress.levelOf(state),
            streak: state.streak,
            maxStreak: state.maxStreak,
            exp: state.exp,
            distance: progress.flightDistance(state),
            pitchSkill: state.skills && state.skills.pitch,
            badges: (state.badges || []).map(progress.badgeInfo).filter(Boolean),
            allBadges: progress.BADGES.map((b) => Object.assign({}, b, { unlocked: (state.badges || []).includes(b.id) })),
            badgesCount: (state.badges || []).length,
            todayTitle: quest.unit.title,
            todayGoal: quest.unit.goal,
            todayAct: quest.act ? quest.act.name : '',
            todayBpm: quest.unit.bpm,
            isBoss: quest.isBoss,
            lessonTitle: lesson ? lesson.title : '',
            botSay: botSay,
            completed: completed,
            finished: completed >= 21,
            demoMode: !!(getApp().globalData && getApp().globalData.demoMode),
        });
        this._state = state;
    },

    startToday() {
        wx.navigateTo({ url: '/pages/daily/daily' });
    },

    goCheckin() {
        wx.switchTab({ url: '/pages/index/index' });
    },

    goUpload() {
        wx.navigateTo({ url: '/pages/upload/upload' });
    },

    resetProgress() {
        wx.showModal({
            title: '重置航程？',
            content: '会清空 21 天的进度、连击与徽章（上传的曲目保留）。此操作不可恢复。',
            confirmText: '重置',
            confirmColor: '#f472b6',
            success: (res) => {
                if (res.confirm) {
                    store.resetGame();
                    this.refresh();
                }
            },
        });
    },
});
