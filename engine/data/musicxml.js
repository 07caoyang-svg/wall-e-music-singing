// MusicXML 极简解析器（正则实现，无 DOM 依赖）
// ------------------------------------------------------------------
// 目的：把产品方上传的 MusicXML 转成与内置课程同结构的 NoteEvent 列表，
//       供每日试炼直接使用。
// 支持：divisions、pitch(step/alter/octave)、duration、rest、tie、type/dot、
//       voice 1 过滤、chord 去重、grace 跳过、tempo(sound)、key(fifths)。
// 不支持（v1）：反复记号、多声部、谱号移调、歌词。
// ------------------------------------------------------------------

const STEP_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function stripComments(xml) {
    return String(xml || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
}

function tag(block, name) {
    const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block);
    return m ? m[1].trim() : null;
}

function selfClosing(block, name) {
    return new RegExp(`<${name}[^>]*/>`).test(block) || new RegExp(`<${name}[^>]*>\\s*</${name}>`).test(block);
}

/**
 * 由调号 fifths 推断主音 midi（落在 C4–B4），用于简谱显示
 * 大调：每多一个升号主音上移纯五度（C→G→D…），降号则下移纯五度（C→F→B♭…）
 * 小调：关系小调主音 = 大调主音上移小三度（C 大调 → a 小调）
 */
function tonicFromFifths(fifths, mode) {
    const f = Number(fifths || 0);
    const major = (((60 + 7 * f) % 12) + 12) % 12 + 60;
    return mode === 'minor' ? ((major + 9 - 60) % 12) + 60 : major;
}

/**
 * @returns {{ title:string, bpm:number, tonic:number, notes:Array, warnings:string[] }}
 */
function parseMusicXML(xmlText) {
    const xml = stripComments(xmlText);
    const warnings = [];
    if (!/<score-partwise|<score-timewise/.test(xml)) {
        throw new Error('这不是 MusicXML 文件（缺少 score-partwise 节点）');
    }

    const workTitle = tag(xml, 'work-title') || tag(xml, 'movement-title') || '';
    let divisions = 1;
    let bpm = 90;
    let tonic = 60;
    const notes = [];

    const partMatch = /<part\b[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/part>/.exec(xml);
    if (!partMatch) throw new Error('MusicXML 中没有 <part>');
    const part = partMatch[2];

    // 第一个 measure 里的 attributes（divisions / key / tempo）
    const firstMeasure = /<measure\b[^>]*>([\s\S]*?)<\/measure>/.exec(part);
    if (firstMeasure) {
        const div = tag(firstMeasure[1], 'divisions');
        if (div) divisions = Number(div) || 1;
        const fifths = tag(firstMeasure[1], 'fifths');
        const mode = tag(firstMeasure[1], 'mode');
        if (fifths !== null) tonic = tonicFromFifths(fifths, mode || 'major');
    }
    const tempoMatch = /<sound[^>]*tempo="([\d.]+)"/.exec(part);
    if (tempoMatch) bpm = Math.round(Number(tempoMatch[1])) || 90;

    // 逐小节、逐 note
    const measureRe = /<measure\b[^>]*>([\s\S]*?)<\/measure>/g;
    let m;
    let measureNo = 0;
    let sawVoiceTag = false;
    let pendingTieStart = false; // 上一个音是否 tie 开始（延音合并）

    while ((m = measureRe.exec(part))) {
        measureNo += 1;
        const body = m[1];
        if (/<backup[\s/]/.test(body)) {
            // 多声部：只取第一声部
            if (!warnings.some((w) => w.includes('多声部'))) warnings.push('检测到多声部，只取第 1 声部');
        }
        const noteRe = /<note\b[^>]*>([\s\S]*?)<\/note>|<note\b[^>]*\/>/g;
        let n;
        while ((n = noteRe.exec(body))) {
            const block = n[1] || '';
            if (/<grace\b/.test(block) || selfClosing(block, 'grace')) {
                warnings.push('跳过了装饰音');
                continue;
            }
            if (/<chord\b/.test(block) || selfClosing(block, 'chord')) continue; // 和弦音：只保留最低/第一个
            const voice = tag(block, 'voice');
            if (voice !== null) {
                sawVoiceTag = true;
                if (voice !== '1' && !/^P1$/.test(voice)) {
                    if (!warnings.some((w) => w.includes('多声部'))) warnings.push('检测到多声部，只取第 1 声部');
                    continue;
                }
            }
            const isRest = selfClosing(block, 'rest') || /<rest\b/.test(block);
            const durRaw = tag(block, 'duration');
            const ql = durRaw !== null ? Number(durRaw) / divisions : 0;
            let midi = null;
            if (!isRest) {
                const pitch = /<pitch\b[^>]*>([\s\S]*?)<\/pitch>/.exec(block);
                if (pitch) {
                    const step = tag(pitch[1], 'step');
                    const alter = Number(tag(pitch[1], 'alter') || 0);
                    const octave = Number(tag(pitch[1], 'octave'));
                    if (step && STEP_SEMI[step] !== undefined && !isNaN(octave)) {
                        midi = STEP_SEMI[step] + (octave + 1) * 12 + (isNaN(alter) ? 0 : alter);
                    }
                }
            }
            const tieTypes = [];
            const tieRe = /<tie\b[^>]*type="([^"]+)"/g;
            let t;
            while ((t = tieRe.exec(block))) tieTypes.push(t[1]);

            if (pendingTieStart && !isRest && notes.length && midi === notes[notes.length - 1].midi) {
                notes[notes.length - 1].ql += ql; // 延音：时值合并
            } else if (ql > 0 || !isRest) {
                notes.push({ midi: midi, ql: ql, isRest: isRest, measure: measureNo });
            }
            pendingTieStart = tieTypes.includes('start');
        }
    }

    if (!notes.length) throw new Error('没有解析到任何音符');
    if (sawVoiceTag === false) warnings.push('未标注声部，按单声部处理');

    const totalQl = notes.reduce((a, n) => a + (n.ql || 0), 0);
    return {
        title: workTitle || '未命名曲目',
        bpm: bpm,
        tonic: tonic,
        notes: notes.map((n) => ({ midi: n.midi, ql: n.ql, isRest: n.isRest })),
        totalQuarterLengths: Math.round(totalQl * 100) / 100,
        warnings: warnings,
    };
}

module.exports = { parseMusicXML: parseMusicXML, tonicFromFifths: tonicFromFifths };
