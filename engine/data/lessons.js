// 上传课程 → 日任务单元 的转换
// ------------------------------------------------------------------
// 上传的 MusicXML 课程（存于 wali_lessons_v1）在指定天数覆盖内置课表。
// ------------------------------------------------------------------

function unitFromLesson(lesson, day) {
    const notes = lesson.notes || [];
    const pitched = notes.filter((n) => !n.isRest && n.midi !== null && n.midi !== undefined);
    const need = Math.max(3, Math.ceil(pitched.length * 0.7));
    return {
        day: day,
        act: null, // 由 buildQuest 按 day 推断
        title: lesson.title || '上传曲目',
        goal: `完整唱对《${lesson.title || '曲目'}》，≥ ${need} 个音命中`,
        key: lesson.tonic || 60,
        bpm: lesson.bpm || 90,
        melody: notes,
        melodyText: '',
        tip: '这是上传的曲目，先听一遍示范再跟唱。',
        newCards: [],
        boss: day % 7 === 0,
        fromUpload: true,
    };
}

module.exports = { unitFromLesson: unitFromLesson };
