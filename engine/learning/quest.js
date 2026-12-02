// 日任务组装：今天复习什么、学什么、难度怎么调
// ------------------------------------------------------------------
// 输入：游戏状态 + 今天日期 +（可选）上传课程覆盖
// 输出 DailyQuest { day, act, unit, reviewCards, newCards, method, boss }
// ------------------------------------------------------------------

const { dueCards, createCard, todayStr } = require('./srs');
const { getDay, actOf, ACTS } = require('../../data/curriculum');

const REVIEW_LIMIT = 6;
const NEW_CARDS_PER_DAY = 2;

/**
 * @param {object} state 游戏状态
 * @param {object} opt { today?: 'YYYY-MM-DD', override?: { day, unit } }
 */
function buildQuest(state, opt) {
    const o = opt || {};
    const today = o.today || todayStr();
    const day = Math.min(21, Math.max(1, state.day || 1));
    const base = getDay(day);
    const act = actOf(day);
    const unit = (o.override && o.override.unit) || base;
    const isBoss = unit.boss || day % 7 === 0;

    // 1) 复习卡：到期卡优先；不足时用历史卡池里的生卡补齐；再不足用今天的新卡
    let review = dueCards(state.cards, today, REVIEW_LIMIT);
    const reviewIds = new Set(review.map((c) => c.id));
    if (review.length < 3) {
        const fresh = (state.cards || [])
            .filter((c) => c.nextDue === null && !reviewIds.has(c.id))
            .slice(0, 3 - review.length);
        review = review.concat(fresh);
    }

    // 2) 新卡：今天课程定义的新卡（尚未进入卡池的）
    const existing = new Set((state.cards || []).map((c) => c.id));
    const newCards = (unit.newCards || [])
        .map((n) => createCard(n.type, n.payload))
        .filter((c) => !existing.has(c.id))
        .slice(0, NEW_CARDS_PER_DAY);

    return {
        day: day,
        date: today,
        act: act,
        actIndex: act ? act.index : 1,
        unit: unit,
        isBoss: isBoss,
        reviewCards: review,
        newCards: newCards,
        method: null, // 由自适应在试炼中决定
        methodLabel: '',
    };
}

/** 把今天出现过的卡（复习 + 新卡）合并进卡池，去重 */
function mergeCards(cards, today) {
    const map = new Map();
    (cards || []).forEach((c) => map.set(c.id, c));
    return (incoming) => {
        (incoming || []).forEach((c) => map.set(c.id, c));
        return Array.from(map.values());
    };
}

function actsProgress(state) {
    return ACTS.map((a) => {
        const nodes = [];
        for (let d = a.days[0]; d <= a.days[1]; d++) {
            nodes.push({
                day: d,
                done: (state.completedDays || []).includes(d),
                current: d === state.day && !(state.completedDays || []).includes(d),
                boss: d % 7 === 0,
                title: (getDay(d) || {}).title || '',
            });
        }
        return Object.assign({}, a, { nodes: nodes });
    });
}

module.exports = {
    REVIEW_LIMIT: REVIEW_LIMIT,
    buildQuest: buildQuest,
    mergeCards: mergeCards,
    actsProgress: actsProgress,
};
