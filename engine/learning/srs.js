// 间隔重复排期（简化 SM-2）
// ------------------------------------------------------------------
// 每张卡维护 mastery(1–6) 与 nextDue('YYYY-MM-DD')：
//   答对 → mastery+1，间隔 = INTERVALS[mastery-1] 天（首次 1 天，之后 2/4/7/15/30）
//   答错 → mastery 归 1，间隔 1 天
// 每日复习卡 = nextDue ≤ 今天，按 mastery 升序取前 N 张（越生的越先复习）。
// ------------------------------------------------------------------

const INTERVALS = [1, 2, 4, 7, 15, 30];
const MAX_MASTERY = 6;

function pad(n) {
    return String(n).padStart(2, '0');
}

function toDateStr(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function todayStr(now) {
    return toDateStr(now ? new Date(now) : new Date());
}

function parseDate(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
}

function addDays(s, n) {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
}

function daysBetween(a, b) {
    return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}

/** 新建卡片 */
function createCard(type, payload, id) {
    return {
        id: id || `${type}:${JSON.stringify(payload)}`,
        type: type, // 'interval-listen' | 'sing-note' | 'echo'
        payload: payload || {},
        mastery: 0,
        nextDue: null, // null = 未进入排期
        streak: 0, // 连续答对次数
        misses: 0, // 累计失误
        lastResult: null,
    };
}

/** 复习后更新卡片 */
function review(card, correct, today) {
    const next = Object.assign({}, card);
    next.lastResult = correct ? 'ok' : 'miss';
    next.lastReviewed = today;
    if (correct) {
        next.mastery = Math.min(MAX_MASTERY, (card.mastery || 0) + 1);
        next.streak = (card.streak || 0) + 1;
        next.nextDue = addDays(today, INTERVALS[next.mastery - 1]);
    } else {
        next.mastery = 1;
        next.streak = 0;
        next.misses = (card.misses || 0) + 1;
        next.nextDue = addDays(today, 1);
    }
    return next;
}

/** 今天到期的卡，mastery 升序，取前 limit 张；可排除指定 id */
function dueCards(cards, today, limit, excludeIds) {
    const ex = new Set(excludeIds || []);
    return (cards || [])
        .filter((c) => c && c.nextDue && c.nextDue <= today && !ex.has(c.id))
        .sort((a, b) => (a.mastery || 0) - (b.mastery || 0) || String(a.nextDue).localeCompare(String(b.nextDue)))
        .slice(0, limit || 8);
}

module.exports = {
    INTERVALS: INTERVALS,
    todayStr: todayStr,
    addDays: addDays,
    daysBetween: daysBetween,
    createCard: createCard,
    review: review,
    dueCards: dueCards,
};
