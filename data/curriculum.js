// 21 天内置课程（三幕 × 7 天）
// ------------------------------------------------------------------
// 这是「默认课表」：产品方后续可通过曲库上传页导入 MusicXML 覆盖任意一天。
// 旋律以公有领域民歌/古典主题与自编练习为主。
// 每天结构：title / goal（可判定微目标）/ key（主音 midi，简谱用）/ bpm / melody / tip
//          newCards（今天进入间隔重复的新卡）/ boss（幕末关）
// ------------------------------------------------------------------

const { parseMelody } = require('../engine/data/notation');

function unit(day, act, title, goal, key, bpm, melody, tip, newCards, boss) {
    return {
        day: day,
        act: act,
        title: title,
        goal: goal,
        key: key,
        bpm: bpm,
        melody: parseMelody(melody),
        melodyText: melody,
        tip: tip,
        newCards: newCards || [],
        boss: !!boss,
    };
}

const ACTS = [
    { index: 1, name: '启程星港', stage: '兴趣期', days: [1, 7], color: '#4fd1c5' },
    { index: 2, name: '试炼废土', stage: '认真期', days: [8, 14], color: '#60a5fa' },
    { index: 3, name: '精通深空', stage: '投入期', days: [15, 21], color: '#c084fc' },
];

const C4 = 60; // C 大调主音

const CURRICULUM = [
    unit(1, 1, '第一次点火', 'C 大调上行音阶，连续 2 次唱准 8 个音', C4, 80,
        'C4:1 D4:1 E4:1 F4:1 G4:1 A4:1 B4:1 C5:2',
        '先听瓦力唱一遍，再跟着唱。每个音站稳了再唱下一个。',
        []),
    unit(2, 1, '返航', 'C 大调下行音阶，连续 2 次唱准 8 个音', C4, 80,
        'C5:1 B4:1 A4:1 G4:1 F4:1 E4:1 D4:1 C4:2',
        '下行容易越唱越低，心里先想好下一个音。',
        []),
    unit(3, 1, '第一次跳跃', '三度跳进（C–E–G）连续 3 次命中', C4, 80,
        'C4:1 E4:1 G4:1 E4:1 C4:1 E4:1 G4:2',
        '从 do 跳到 mi，先在心里「量」一下距离。',
        [{ type: 'interval-listen', payload: { semitones: 4 }, name: '大三度' }]),
    unit(4, 1, '小星星', '完整唱对《小星星》前半句，≥ 6 个音命中', C4, 90,
        'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2 F4:1 F4:1 E4:1 E4:1 D4:2 D4:1 C4:2',
        '纯五度（do→sol）是今天的关键跳进。',
        [{ type: 'interval-listen', payload: { semitones: 7 }, name: '纯五度' }, { type: 'interval-listen', payload: { semitones: 5 }, name: '纯四度' }]),
    unit(5, 1, '欢乐颂', '《欢乐颂》主题，≥ 12 个音命中', C4, 90,
        'E4:1 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1 E4:1.5 D4:0.5 D4:2',
        '注意结尾的附点节奏：长—短—长。',
        [{ type: 'interval-listen', payload: { semitones: 2 }, name: '大二度' }, { type: 'interval-listen', payload: { semitones: 1 }, name: '小二度' }]),
    unit(6, 1, '级进与跳进混合', '综合练习，≥ 7 个音命中', C4, 90,
        'C4:1 D4:1 E4:1 G4:1 E4:1 D4:1 E4:1 C4:2',
        '级进像走楼梯，跳进像跨一步。',
        [{ type: 'echo', payload: { midi: [60, 64, 67] }, name: 'do–mi–sol' }]),
    unit(7, 1, '星港关卡 · 启程', 'Boss：综合视唱，平均接近度 ≥ 70', C4, 84,
        'C4:1 E4:1 G4:1 C5:1 B4:1 A4:1 G4:1 F4:1 E4:1 D4:1 C4:2',
        '把这一周学的全部用上：音阶、三度、五度。',
        [], true),

    unit(8, 2, '新的燃料：G 大调', 'G 大调音阶（上–下），唱准 F♯，连续 2 次', 67, 84,
        'G4:1 A4:1 B4:1 C5:1 D5:1 C5:1 B4:1 A4:1 G4:1 F#4:1 G4:2',
        'F♯ 比 F 高半音，听瓦力的提示音找位置。',
        [{ type: 'interval-listen', payload: { semitones: 9 }, name: '大六度' }]),
    unit(9, 2, '废土风沙：F 大调', 'F 大调音阶（上–下），唱准 B♭，连续 2 次', 65, 84,
        'F4:1 G4:1 A4:1 Bb4:1 C5:1 D5:1 C5:1 Bb4:1 A4:1 G4:1 F4:2',
        'B♭ 比 B 低半音。',
        [{ type: 'interval-listen', payload: { semitones: 8 }, name: '小六度' }]),
    unit(10, 2, '加速引擎', '八分音符组合，≥ 10 个音命中', C4, 100,
        'C4:0.5 D4:0.5 E4:0.5 F4:0.5 G4:1 E4:0.5 F4:0.5 G4:0.5 A4:0.5 B4:1',
        '两个八分音要均匀，像小碎步。',
        []),
    unit(11, 2, '远距离跳跃', '六度与八度跳进，连续 3 次命中', C4, 84,
        'C4:1 A4:1 C4:1 C5:1 G4:1 C4:1 A4:2',
        '大跳之前先吸口气，心里先听到目标音。',
        [{ type: 'interval-listen', payload: { semitones: 12 }, name: '纯八度' }]),
    unit(12, 2, '暗面：a 小调', 'a 小调音阶（la–la），连续 2 次唱准', 69, 84,
        'A4:1 B4:1 C5:1 D5:1 E5:1 D5:1 C5:1 B4:1 A4:2',
        '小调的色彩更暗一点，la 是主音。',
        [{ type: 'interval-listen', payload: { semitones: 10 }, name: '小七度' }, { type: 'interval-listen', payload: { semitones: 11 }, name: '大七度' }]),
    unit(13, 2, '节奏 Dust Storm', '附点节奏组合，≥ 8 个音命中', C4, 88,
        'C4:1.5 D4:0.5 E4:1 G4:1.5 E4:0.5 D4:1 C4:2',
        '长—短—长的感觉：像「我 们 走」。',
        []),
    unit(14, 2, '废土关卡 · 试炼', 'Boss：G 大调综合视唱，平均接近度 ≥ 70', 67, 84,
        'G4:1 B4:1 D5:1 B4:1 A4:1 F#4:1 G4:1 A4:1 B4:1 D5:1 C5:1 B4:1 A4:1 G4:2',
        '本周的 F♯ 与大跳都在这里。',
        [], true),

    unit(15, 3, '深空 八度', '八度跳进与级进回旋，连续 2 次唱准', C4, 84,
        'C4:1 C5:1 B4:1 A4:1 G4:1 C4:1 G4:1 C5:1 B4:1 A4:1 G4:1 C5:2',
        '八度是最大的跳，先低后高，别喊。',
        [{ type: 'echo', payload: { midi: [60, 72, 71, 69, 67] }, name: '八度回旋' }]),
    unit(16, 3, '失重 切分', '切分节奏（短—长—短），≥ 8 个音命中', C4, 92,
        'C4:0.5 D4:1 E4:0.5 G4:1 E4:0.5 D4:1 C4:1',
        '切分就是重音「错位」，中间的长音要撑住。',
        []),
    unit(17, 3, '星云 变化音', 'C 大调里的 F♯ 与 B♭，连续 2 次唱准', C4, 84,
        'C4:1 D4:1 E4:1 F#4:1 G4:1 F4:1 E4:1 Bb4:1 A4:1 G4:1 C4:2',
        '变化音是「借用」别的调的音，先听提示再唱。',
        []),
    unit(18, 3, '双星 D 大调', 'D 大调音阶（F♯、C♯），连续 2 次', 62, 84,
        'D4:1 E4:1 F#4:1 G4:1 A4:1 B4:1 C#5:1 D5:2',
        '两个升号：F♯ 与 C♯。',
        []),
    unit(19, 3, '跃迁 转调', 'C 大调 → G 大调 转调句，≥ 10 个音命中', C4, 88,
        'C4:1 E4:1 G4:1 C5:1 B4:1 A4:1 G4:1 B4:1 D5:1 B4:1 A4:1 F#4:1 G4:2',
        '后半句 F♯ 出现，就进 G 大调了。',
        []),
    unit(20, 3, '长句航行', '16 音长句，≥ 12 个音命中', C4, 88,
        'C4:1 D4:1 E4:1 G4:1 A4:1 G4:1 E4:1 C4:1 D4:1 E4:1 F4:1 E4:1 D4:1 C4:1 D4:0.5 E4:0.5 C4:2',
        '长句要提前规划换气点。',
        []),
    unit(21, 3, '终局 · 深空汇报', 'Boss：完整视唱，平均接近度 ≥ 70', C4, 84,
        'C4:1 E4:1 G4:1 C5:1 B4:1 A4:1 G4:1 E4:1 F4:1 A4:1 C5:1 A4:1 G4:1 F4:1 E4:1 D4:0.5 E4:0.5 C4:2',
        '这是你的汇报演出：21 天的全部都在这一句里。',
        [], true),
];

function getDay(day) {
    return CURRICULUM[day - 1] || null;
}

function actOf(day) {
    return ACTS.find((a) => day >= a.days[0] && day <= a.days[1]) || null;
}

module.exports = { CURRICULUM: CURRICULUM, ACTS: ACTS, getDay: getDay, actOf: actOf };
