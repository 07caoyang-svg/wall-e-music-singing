const { cloud, isDemoMode } = require('../../utils/cloud');

const TOTAL_DAYS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(n) {
    return String(n).padStart(2, '0');
}

// iOS 对 new Date('2026-10-29') 兼容性不稳，手动拆
function parseDate(str) {
    const parts = String(str || '').split('-').map(Number);
    if (parts.length === 3 && parts[0] > 0) {
        return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
}

function fmtDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addDays(d, n) {
    return new Date(d.getTime() + n * DAY_MS);
}

function diffDays(from, to) {
    return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

Page({
    data: {
        authState: 'checking', // checking / signed-out / signed-in / error
        demoMode: isDemoMode,
        user: null,
        totalDays: TOTAL_DAYS,
        startDate: '',
        currentDay: 1,
        doneDays: 0,
        doneToday: 0,
        progressPercent: 0,
        streak: 0,
        todayChecked: false,
        todayNote: '',
        calendarDays: [],
        ended: false, // 21 天已过完
        loginError: '',
        loggingIn: false,
        isTeacher: false,
        loadError: '',
    },

    onShow() {
        this.syncTabBar();
        this.restore();
    },

    syncTabBar() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 1 });
        }
    },

    async restore() {
        this.setData({ authState: 'checking', loginError: '', loadError: '' });
        try {
            const { data: session, error } = await getApp().ensureSession();
            if (error || !session || !session.user) {
                getApp().resetSession();
                this.setData({ authState: 'signed-out', user: null, calendarDays: [] });
                return;
            }
            getApp().globalData.user = session.user;
            await getApp().checkIsTeacher();
            this.setData({
                authState: 'signed-in',
                user: session.user,
                isTeacher: !!getApp().globalData.isTeacher,
            });
            await this.loadCheckins();
        } catch (err) {
            this.setData({
                authState: 'error',
                loadError: (err && err.message) || '网络不太顺畅',
            });
        }
    },

    async loadCheckins() {
        const { data: session } = await getApp().ensureSession();
        if (!session || !session.user) return;
        try {
            const { data, error } = await cloud.database
                .from('checkins')
                .select('checkin_date, note')
                .eq('owner_id', session.user.id)
                .order('checkin_date', { ascending: false });
            if (error) {
                this.setData({ loadError: error.message || '打卡记录读取失败' });
                return;
            }
            const rows = Array.isArray(data) ? data : [];
            const dateSet = {};
            const dates = [];
            rows.forEach((row) => {
                const d = row.checkin_date ? String(row.checkin_date).slice(0, 10) : '';
                if (d && !dateSet[d]) {
                    dateSet[d] = true;
                    dates.push(d);
                }
            });
            this.applyProgress(dates, dateSet, rows);
        } catch (err) {
            this.setData({ loadError: '打卡记录读取失败' });
        }
    },

    // 核心：21 天训练营是「固定窗口」——从开营日为第 1 天，
    // 而不是原来那种"永远显示最近 21 天"的滚动窗口（第 30 天就看不全了）
    applyProgress(dates, dateSet, rows) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStr = fmtDate(today);

        // 开营日 = 第一次打卡的日期；还没打过卡就从今天开营
        let startDate = todayStr;
        if (dates.length) {
            const sorted = dates.slice().sort();
            startDate = sorted[0];
        }
        const start = parseDate(startDate);

        const passedDays = diffDays(start, today) + 1; // 今天是第几天
        const currentDay = Math.min(TOTAL_DAYS, Math.max(1, passedDays));
        const ended = passedDays > TOTAL_DAYS;

        const calendarDays = [];
        let windowChecked = 0;
        for (let i = 0; i < TOTAL_DAYS; i += 1) {
            const d = addDays(start, i);
            const dateStr = fmtDate(d);
            const checked = !!dateSet[dateStr];
            if (checked) windowChecked += 1;
            const isToday = dateStr === todayStr;
            let state = 'future';
            if (checked) state = 'done';
            else if (isToday) state = 'today';
            else if (dateStr < todayStr) state = 'missed';
            calendarDays.push({
                dayNo: i + 1,
                dateStr,
                label: `${d.getMonth() + 1}/${d.getDate()}`,
                state,
                checked,
                isToday,
            });
        }

        // 连续打卡：从今天（今天没打则从昨天）往前数
        let cursor = dateSet[todayStr] ? today : addDays(today, -1);
        let streak = 0;
        while (dateSet[fmtDate(cursor)]) {
            streak += 1;
            cursor = addDays(cursor, -1);
        }

        const todayChecked = !!dateSet[todayStr];
        const todayNote = todayChecked
            ? ((rows.find((r) => String(r.checkin_date).slice(0, 10) === todayStr) || {}).note || '')
            : '';

        this.setData({
            startDate,
            currentDay,
            ended,
            doneDays: windowChecked,
            doneToday: dates.length,
            progressPercent: Math.min(100, Math.round((windowChecked / TOTAL_DAYS) * 100)),
            streak,
            todayChecked,
            todayNote,
            calendarDays,
            loadError: '',
        });
    },

    async onWechatLogin() {
        this.setData({ loggingIn: true, loginError: '' });
        try {
            await getApp().wechatLogin();
            this.setData({ loggingIn: false });
            await this.restore();
        } catch (error) {
            this.setData({
                loggingIn: false,
                loginError: (error && error.message) || '登录失败，请重试',
            });
        }
    },

    retry() {
        getApp().resetSession();
        this.restore();
    },

    goScores() {
        wx.switchTab({ url: '/pages/scores/scores' });
    },

    goCheckin() {
        wx.navigateTo({ url: '/pages/checkin/checkin' });
    },

    goHistory() {
        wx.switchTab({ url: '/pages/history/history' });
    },

    goTeacher() {
        wx.navigateTo({ url: '/pages/teacher/teacher' });
    },

    goPurchase() {
        wx.navigateTo({ url: '/pages/purchase/purchase' });
    },

    onShareAppMessage() {
        const day = this.data.currentDay || 1;
        return {
            title: `我在「视唱打卡」练到第 ${day} 天了，一起练出好音准`,
            path: '/pages/index/index',
        };
    },
});
