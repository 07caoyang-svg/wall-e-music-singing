// 游戏进度：经验 / 等级 / 连击 / 徽章 / 技能值
// ------------------------------------------------------------------
// 设计原则（来自知识库）：
//   · 功力导向：徽章奖励「努力与进步」，不设反面成就
//   · 等级 = 天数：第 N 天 ≈ N 级，玩家一眼知道自己在哪
//   · 断签不羞辱：不清零历史，保留 maxStreak，给 1 张补签卡
//   · 技能值是 EMA（指数移动平均），体现「近期水平」而非累计分数
// ------------------------------------------------------------------

const { daysBetween, addDays } = require('../learning/srs');

const EXP = { reviewCard: 5, noteHit: 3, echo: 40, boss: 100 };
const BADGES = [
    { id: 'first-spark', name: '初鸣', desc: '完成第一天的试炼', icon: '✦' },
    { id: 'pitch-detective', name: '音准侦探', desc: '同一音程连续 5 次听辨正确', icon: '⟡' },
    { id: 'steady-rock', name: '稳如磐石', desc: '节奏分连续 3 天 ≥ 95', icon: '◆' },
    { id: 'breakthrough', name: '破茧', desc: '攻克一个曾经连续失误的难点', icon: '❋' },
    { id: 'companion', name: '同行者', desc: '完成一次匿名同伴互听', icon: '⚭' },
    { id: 'act-1', name: '启程者', desc: '通过启程星港关卡', icon: '◐' },
    { id: 'act-2', name: '试炼者', desc: '通过试炼废土关卡', icon: '◑' },
    { id: 'act-3', name: '深空领航员', desc: '完成终局汇报', icon: '●' },
];

function createInitialState(today) {
    return {
        version: 1,
        createdAt: today,
        day: 1, // 当前进行到的天数 1–21
        exp: 0,
        streak: 0,
        maxStreak: 0,
        repairCards: 1,
        lastCompletedDay: null, // 'YYYY-MM-DD'
        completedDays: [], // [1,2,3...]
        badges: [], // id 列表
        skills: { pitch: null, representation: null, rhythm: null }, // EMA，null = 尚无数据
        weakPoints: {}, // key `${day}:${noteIndex}` → 连续失误次数
        breakthroughCandidates: {}, // 曾薄弱的 key → true，攻克时触发「破茧」
        cards: [], // 间隔重复卡池
        cardStats: {}, // cardId → { streak }
        history: [], // 每日结算记录 { day, date, pitchScore, hits, total, expGained }
        adaptive: { level: 0, method: null },
        uploads: {}, // day → 上传课程 id
        peerListens: 0,
    };
}

function ema(prev, value, alpha) {
    if (prev === null || prev === undefined) return Math.round(value);
    return Math.round(prev * (1 - alpha) + value * alpha);
}

/**
 * 结算一天的成绩，返回 { state, expGained, newBadges, streakKept }
 * @param {object} result { day, date, pitchScore, hits, total, noteMisses:{index:count}, cardsReviewed:[{id, correct}], rhythmScore? }
 */
function applyDailyResult(prevState, result) {
    const s = JSON.parse(JSON.stringify(prevState));
    const r = result;
    let exp = 0;
    const newBadges = [];

    // 复习卡经验 + 音程侦探
    s.cards = s.cards || [];
    (r.cardsReviewed || []).forEach((c) => {
        exp += EXP.reviewCard;
        // 卡片以调用方传来的最新状态为准入池（含新卡），不依赖调用顺序
        if (c.card && c.card.id) {
            const i = s.cards.findIndex((x) => x.id === c.card.id);
            if (i >= 0) s.cards[i] = c.card;
            else s.cards.push(c.card);
        }
        const st = s.cardStats[c.id] || { streak: 0 };
        st.streak = c.correct ? st.streak + 1 : 0;
        s.cardStats[c.id] = st;
        const card = s.cards.find((x) => x.id === c.id);
        if (card && card.type === 'interval-listen' && st.streak >= 5 && !s.badges.includes('pitch-detective')) {
            s.badges.push('pitch-detective');
            newBadges.push('pitch-detective');
        }
        // 薄弱音单音卡在复习中答对 → 攻克难点
        const weak = /^sing-note:day(\d+):(\d+)$/.exec(c.id);
        if (c.correct && weak && (s.weakPoints[`${weak[1]}:${weak[2]}`] || 0) >= 3 && !s.badges.includes('breakthrough')) {
            s.badges.push('breakthrough');
            newBadges.push('breakthrough');
        }
    });
    exp += (r.hits || 0) * EXP.noteHit;

    // 技能值 EMA
    s.skills.pitch = ema(s.skills.pitch, r.pitchScore || 0, 0.4);
    if (r.reviewRate !== undefined && r.reviewRate !== null) {
        s.skills.representation = ema(s.skills.representation, Math.round(r.reviewRate * 100), 0.4);
    }
    if (r.rhythmScore !== undefined && r.rhythmScore !== null) {
        s.skills.rhythm = ema(s.skills.rhythm, r.rhythmScore, 0.4);
    }

    // 薄弱点与「破茧」
    const dayKey = String(r.day);
    Object.keys(r.noteMisses || {}).forEach((idx) => {
        const key = `${dayKey}:${idx}`;
        const misses = (s.weakPoints[key] || 0) + (r.noteMisses[idx] > 0 ? 1 : 0);
        s.weakPoints[key] = misses;
        if (misses >= 3) s.breakthroughCandidates[key] = true;
    });
    (r.noteHits || []).forEach((idx) => {
        const key = `${dayKey}:${idx}`;
        if (s.breakthroughCandidates[key]) {
            delete s.breakthroughCandidates[key];
            s.weakPoints[key] = 0;
            if (!s.badges.includes('breakthrough')) {
                s.badges.push('breakthrough');
                newBadges.push('breakthrough');
            }
        }
    });

    // Boss 经验与幕徽章
    const isBoss = r.day % 7 === 0;
    if (isBoss && r.bossPassed) {
        exp += EXP.boss;
        const actBadge = `act-${Math.ceil(r.day / 7)}`;
        if (!s.badges.includes(actBadge)) {
            s.badges.push(actBadge);
            newBadges.push(actBadge);
        }
    }

    // 连击：按「完成日」的日历天数计算，断签保留历史、可用补签卡
    let streakKept = false;
    if (s.lastCompletedDay) {
        const gap = daysBetween(s.lastCompletedDay, r.date);
        if (gap === 1) {
            s.streak += 1;
            streakKept = true;
        } else if (gap > 1) {
            if (s.repairCards > 0 && gap === 2) {
                s.repairCards -= 1;
                s.streak += 1;
                streakKept = true;
            } else {
                s.streak = 1;
            }
        }
    } else {
        s.streak = 1;
    }
    s.maxStreak = Math.max(s.maxStreak, s.streak);
    s.lastCompletedDay = r.date;

    // 完成记录
    if (!s.completedDays.includes(r.day)) s.completedDays.push(r.day);
    s.completedDays.sort((a, b) => a - b);

    // 今天练的旋律 → 明天的复习卡（间隔重复的入口）
    s.cards = s.cards || [];
    const motif = (r.motifMidi || []).filter((m) => m !== null && m !== undefined).slice(0, 5);
    if (motif.length >= 3) {
        const id = `echo:day${r.day}`;
        s.cards = s.cards.filter((c) => c.id !== id);
        s.cards.push({
            id: id,
            type: 'echo',
            payload: { midi: motif, name: r.unitTitle || `第 ${r.day} 天旋律` },
            mastery: 1,
            nextDue: addDays(r.date, 1),
            streak: 0,
            misses: 0,
            lastResult: null,
        });
    }
    // 曾失误的音 → 单音卡
    Object.keys(r.noteMisses || {}).forEach((idx) => {
        if (!r.noteMisses[idx]) return;
        const midi = (r.melodyMidi || r.motifMidi || [])[Number(idx)];
        if (midi === null || midi === undefined) return;
        const id = `sing-note:day${r.day}:${idx}`;
        if (!s.cards.some((c) => c.id === id)) {
            s.cards.push({
                id: id,
                type: 'sing-note',
                payload: { midi: midi },
                mastery: 1,
                nextDue: addDays(r.date, 1),
                streak: 0,
                misses: 0,
                lastResult: null,
            });
        }
    });
    s.history.push({
        day: r.day,
        date: r.date,
        pitchScore: r.pitchScore,
        hits: r.hits,
        total: r.total,
        expGained: exp,
    });

    // 初鸣
    if (!s.badges.includes('first-spark')) {
        s.badges.push('first-spark');
        newBadges.push('first-spark');
    }

    s.exp += exp;
    if (r.day >= s.day && s.day < 21) s.day = r.day + 1;

    return { state: s, expGained: exp, newBadges: newBadges, streakKept: streakKept };
}

function badgeInfo(id) {
    return BADGES.find((b) => b.id === id) || null;
}

/** 等级 = 已完成天数 + 1（上限 21），与星图节点对齐 */
function levelOf(state) {
    return Math.min(21, state.day);
}

/** 飞行距离 = 累计音准接近度，用于把成长可视化为「飞了多远」 */
function flightDistance(state) {
    const h = state.history || [];
    if (!h.length) return 0;
    const total = h.reduce((a, r) => a + (r.pitchScore || 0), 0);
    return Math.round(total * 10); // 1 点接近度 = 10 光年
}

module.exports = {
    EXP: EXP,
    BADGES: BADGES,
    createInitialState: createInitialState,
    applyDailyResult: applyDailyResult,
    badgeInfo: badgeInfo,
    levelOf: levelOf,
    flightDistance: flightDistance,
};
