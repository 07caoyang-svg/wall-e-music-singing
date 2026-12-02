// 曲库上传：MusicXML → 解析 → 预览 → 指定天数 → 保存
// ------------------------------------------------------------------
// 入口留给产品方后续批量上传曲库；v1 存本地（wali_lessons_v1），
// 接入云端后只需把 store 的 lessons 读写换成云数据库，页面不用改。
// 两种导入方式：从聊天选文件 / 粘贴 XML 文本（开发者工具里方便）。
// ------------------------------------------------------------------
const store = require('../../engine/game/store');
const { parseMusicXML } = require('../../engine/data/musicxml');
const { noteName, jianpuDegree } = require('../../engine/pitch/note');
const { ACTS, getDay } = require('../../data/curriculum');

const DAY_OPTIONS = Array.from({ length: 21 }, (_, i) => i + 1);

Page({
    data: {
        days: DAY_OPTIONS,
        dayIndex: 0,
        title: '',
        source: '', // 'file' | 'paste'
        parsing: false,
        error: '',
        parsed: null, // { title, bpm, noteCount, range, warnings, preview: [...] }
        lessons: [],
        allActs: ACTS,
    },

    onLoad() {
        this.setData({ dayIndex: 0 });
        this.refreshLessons();
    },

    refreshLessons() {
        const lessons = store.loadLessons().map((l) => Object.assign({}, l, {
            actName: (getDay(l.day) || {}).title ? `${Math.ceil(l.day / 7)} 幕 · 第 ${l.day} 天` : `第 ${l.day} 天`,
            builtIn: (getDay(l.day) || {}).title || '',
            previewNames: (l.notes || []).filter((n) => !n.isRest).slice(0, 6).map((n) => noteName(n.midi)).join(' '),
        }));
        this.setData({ lessons: lessons.sort((a, b) => a.day - b.day) });
    },

    onPickFile() {
        wx.chooseMessageFile({
            count: 1,
            type: 'file',
            extension: ['xml', 'musicxml'],
            success: (res) => {
                const f = res.tempFiles && res.tempFiles[0];
                if (!f) return;
                this.setData({ source: 'file', error: '' });
                try {
                    const text = wx.getFileSystemManager().readFileSync(f.path, 'utf8');
                    this.parse(text, f.name);
                } catch (e) {
                    this.setData({ error: '读取文件失败：' + ((e && e.errMsg) || e), parsing: false });
                }
            },
            fail: () => this.setData({ error: '没有选择文件（请从聊天记录里选 .xml / .musicxml 文件）' }),
        });
    },

    onPasteInput(e) {
        this._pasteText = e.detail.value;
    },

    onParsePaste() {
        const text = (this._pasteText || '').trim();
        if (!text) {
            this.setData({ error: '请先粘贴 MusicXML 文本' });
            return;
        }
        this.setData({ source: 'paste', error: '' });
        this.parse(text, '粘贴内容');
    },

    parse(text, filename) {
        this.setData({ parsing: true });
        try {
            const r = parseMusicXML(text);
            const pitched = r.notes.filter((n) => !n.isRest && n.midi !== null);
            const midis = pitched.map((n) => n.midi);
            const preview = pitched.slice(0, 16).map((n) => {
                const jp = jianpuDegree(n.midi, r.tonic);
                return { name: noteName(n.midi), jianpu: jp.text + (jp.octave > 0 ? "'" : jp.octave < 0 ? ',' : ''), ql: n.ql };
            });
            this._xml = text;
            this.setData({
                parsing: false,
                parsed: {
                    title: r.title,
                    bpm: r.bpm,
                    noteCount: pitched.length,
                    total: r.notes.length,
                    range: midis.length ? `${noteName(Math.min.apply(null, midis))} – ${noteName(Math.max.apply(null, midis))}` : '--',
                    warnings: r.warnings,
                    preview: preview,
                    filename: filename,
                },
                title: r.title === '未命名曲目' ? filename.replace(/\.(xml|musicxml)$/i, '') : r.title,
            });
        } catch (e) {
            this.setData({ parsing: false, error: '解析失败：' + ((e && e.message) || e), parsed: null });
        }
    },

    onTitleInput(e) {
        this.setData({ title: e.detail.value });
    },

    onDayChange(e) {
        this.setData({ dayIndex: Number(e.detail.value) });
    },

    onSave() {
        if (!this.data.parsed) return;
        const day = DAY_OPTIONS[this.data.dayIndex];
        const r = parseMusicXML(this._xml);
        const title = (this.data.title || '').trim() || r.title;
        const lesson = {
            id: `upload:day${day}`,
            day: day,
            title: title,
            bpm: r.bpm,
            tonic: r.tonic,
            notes: r.notes,
            source: 'musicxml',
            createdAt: Date.now(),
        };
        const doSave = () => {
            store.saveLesson(lesson);
            wx.showToast({ title: `已保存到第 ${day} 天`, icon: 'success' });
            this.refreshLessons();
        };
        const existing = store.lessonForDay(day);
        if (existing) {
            wx.showModal({
                title: '覆盖这一天的曲目？',
                content: `第 ${day} 天已经有上传曲目《${existing.title}》，保存会覆盖它。`,
                confirmText: '覆盖',
                success: (res) => { if (res.confirm) doSave(); },
            });
        } else {
            doSave();
        }
    },

    onRemove(e) {
        const id = e.currentTarget.dataset.id;
        wx.showModal({
            title: '删除上传曲目？',
            content: '删除后这一天恢复为内置课程。',
            confirmText: '删除',
            confirmColor: '#f472b6',
            success: (res) => {
                if (res.confirm) {
                    store.removeLesson(id);
                    this.refreshLessons();
                }
            },
        });
    },
});
