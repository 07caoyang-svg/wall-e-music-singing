// 本地存档（单机阶段）：wx storage，node 测试时退化为内存
// ------------------------------------------------------------------
// 键：wali_game_v1（进度）、wali_lessons_v1（上传的课程）
// 第二步接入匿名互听时，上传课程与成绩可同步到云端，这里保持接口不变。
// ------------------------------------------------------------------

const KEYS = {
    game: 'wali_game_v1',
    lessons: 'wali_lessons_v1',
};

const memory = {};
const hasWx = () => typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function';

function read(key, fallback) {
    try {
        const v = hasWx() ? wx.getStorageSync(key) : memory[key];
        return v === '' || v === undefined || v === null ? fallback : v;
    } catch (e) {
        return fallback;
    }
}

function write(key, value) {
    try {
        if (hasWx()) {
            wx.setStorageSync(key, value);
        } else {
            memory[key] = JSON.parse(JSON.stringify(value));
        }
        return true;
    } catch (e) {
        return false;
    }
}

function remove(key) {
    try {
        if (hasWx()) wx.removeStorageSync(key);
        else delete memory[key];
    } catch (e) {
        /* ignore */
    }
}

function loadGame(fallback) {
    return read(KEYS.game, fallback);
}

function saveGame(state) {
    return write(KEYS.game, state);
}

function resetGame() {
    remove(KEYS.game);
}

function loadLessons() {
    return read(KEYS.lessons, []);
}

function saveLesson(lesson) {
    const list = loadLessons();
    const idx = list.findIndex((l) => l.id === lesson.id);
    if (idx >= 0) list[idx] = lesson;
    else list.push(lesson);
    write(KEYS.lessons, list);
    return list;
}

function removeLesson(id) {
    write(KEYS.lessons, loadLessons().filter((l) => l.id !== id));
}

function lessonForDay(day) {
    return loadLessons().find((l) => l.day === day) || null;
}

module.exports = {
    KEYS: KEYS,
    loadGame: loadGame,
    saveGame: saveGame,
    resetGame: resetGame,
    loadLessons: loadLessons,
    saveLesson: saveLesson,
    removeLesson: removeLesson,
    lessonForDay: lessonForDay,
};
