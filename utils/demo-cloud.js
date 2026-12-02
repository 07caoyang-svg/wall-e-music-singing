// 本地演示云（Demo Cloud）
// ------------------------------------------------------------------
// 用 wx.storage 模拟 WorkBuddy 云服务的数据库 / storage / auth 接口，
// 让页面代码**一行都不用改**就能在没 AppID（游客模式）时完整跑通。
//
// 已实现的接口（与真实 SDK 保持同构，返回 { data, error }）：
//   database.from(t).select(cols).eq(c,v).order(c,{ascending}).range(a,b)
//                .maybeSingle() / .single() / .insert(row) / .update(row)
//                .delete() / .limit(n)  → await 后得 { data, error }
//   storage.userPath(u,k) / storage.upload(path, buffer, opts) / storage.createSignedUrl(path, ttl)
//   auth.getSession() / signInWithWechat() / signOut() / sendOtp() / verifyOtp()
//   llm.models.list() / llm.chat.completions.create()
//
// 数据写在本地缓存，卸载重装或清缓存会重置为种子数据。
// ------------------------------------------------------------------

const { DEMO_USER } = require('./config');

const DB_KEY = 'shichang_demo_db_v4';
const DB_VERSION = 4;

// ---------------- 工具 ----------------
function pad(n) {
    return String(n).padStart(2, '0');
}

function dateStr(offsetDays) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + (offsetDays || 0));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isoAt(offsetDays, hour) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + (offsetDays || 0));
    d.setHours(hour || 20, 0, 0, 0);
    return d.toISOString();
}

let idSeq = 0;
function newId(prefix) {
    idSeq += 1;
    return `${prefix}_${Date.now().toString(36)}${idSeq}`;
}

// 模拟网络延迟，让加载态 / 骨架屏是真的在跑，而不是一闪而过
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms || 60));
}

// ---------------- 种子数据 ----------------
function seedScores() {
    return [
        {
            id: 'score-1',
            title: 'C 大调音阶与琶音',
            description: '每天第一条：上下行音阶 + 主三和弦琶音，先把音准垫稳。',
            file_type: 'image',
            file_path: 'demo/scores/scale-c.png',
            sort_order: 1,
        },
        {
            id: 'score-2',
            title: '《小星星》变奏视唱',
            description: '熟悉的旋律，重点练换气位置和尾音收束。',
            file_type: 'image',
            file_path: 'demo/scores/twinkle.png',
            sort_order: 2,
        },
        {
            id: 'score-3',
            title: '《欢乐颂》主题',
            description: '四度、五度跳进较多，注意大跳后不要滑音。',
            file_type: 'image',
            file_path: 'demo/scores/ode-to-joy.png',
            sort_order: 3,
        },
        {
            id: 'score-4',
            title: '《茉莉花》片段（江苏民歌）',
            description: '装饰音与连音为主，练气息的连贯。',
            file_type: 'image',
            file_path: 'demo/scores/jasmine.png',
            sort_order: 4,
        },
        {
            id: 'score-5',
            title: '《送别》二声部视唱',
            description: '进阶：找一个同学分声部，练和声听觉。',
            file_type: 'video',
            file_path: 'demo/scores/farewell.mp4',
            sort_order: 5,
        },
        {
            id: 'score-6',
            title: '节奏视唱 No.1（附点与切分）',
            description: '先打拍子念节奏，再加入音高。',
            file_type: 'image',
            file_path: 'demo/scores/rhythm-1.png',
            sort_order: 6,
        },
    ];
}

function seedCheckins() {
    const rows = [];

    // 当前用户：最近 6 天里打卡 5 天（今天故意留空，方便体验完整打卡流程）
    const selfDays = [-1, -2, -3, -5, -6];
    const selfNotes = [
        '今天把音阶上下行各练了 5 遍，高音区还是有点飘。',
        '换气位置调整后连贯多了。',
        '跟着节拍器 60 的速度走，稳。',
        '嗓子有点累，只练了 15 分钟。',
        '第一次打卡，先从最简单的音阶开始。',
    ];
    selfDays.forEach((offset, i) => {
        rows.push({
            id: `demo-ck-self-${i}`,
            owner_id: DEMO_USER.id,
            owner_name: DEMO_USER.name,
            checkin_date: dateStr(offset),
            note: selfNotes[i],
            file_type: 'audio',
            file_path: 'demo/media/sample-self.wav',
            rating: offset === -1 ? 4 : null,
            ai_score: offset === -1 ? 82 : null,
            created_at: isoAt(offset, 20),
        });
    });

    // 同学 A/B/C：让排行榜和老师后台有真实感
    const classmates = [
        { id: 'demo-u2', name: '林晓', days: 9, rating: 5, ai: 88 },
        { id: 'demo-u3', name: '陈默', days: 6, rating: 4, ai: 79 },
        { id: 'demo-u4', name: '周雨桐', days: 4, rating: 3, ai: 71 },
    ];
    classmates.forEach((c) => {
        for (let i = 0; i < c.days; i += 1) {
            const offset = -i;
            rows.push({
                id: `demo-ck-${c.id}-${i}`,
                owner_id: c.id,
                owner_name: c.name,
                checkin_date: dateStr(offset),
                note: i === 0 ? '今天的练习录完了，请老师听听。' : '',
                file_type: 'audio',
                file_path: 'demo/media/sample-other.wav',
                rating: i === 0 ? c.rating : null,
                ai_score: i === 0 ? c.ai : null,
                created_at: isoAt(offset, 19),
            });
        }
    });

    return rows;
}

function seedComments() {
    return [
        {
            id: 'demo-cm-1',
            checkin_id: 'demo-ck-self-0',
            content: '气息比上周稳了，注意第二小节的高音不要用力顶，用气息托上去会更好听。',
            created_at: isoAt(-1, 21),
        },
    ];
}

function seed() {
    return {
        __v: DB_VERSION,
        scores: seedScores(),
        checkins: seedCheckins(),
        comments: seedComments(),
        teachers: [{ id: 'demo-teacher-1', owner_id: DEMO_USER.id }],
    };
}

// ---------------- 数据读写 ----------------
let memoryDB = null;

function loadDB() {
    if (memoryDB) return memoryDB;
    try {
        const raw = wx.getStorageSync(DB_KEY);
        if (raw && raw.__v === DB_VERSION) {
            memoryDB = raw;
            return memoryDB;
        }
    } catch (e) {
        // 忽略，走重建
    }
    memoryDB = seed();
    saveDB();
    return memoryDB;
}

function saveDB() {
    try {
        wx.setStorageSync(DB_KEY, memoryDB);
    } catch (e) {
        // 存储写满等异常不影响本次会话
    }
}

function resetDB() {
    memoryDB = seed();
    saveDB();
    return memoryDB;
}

// ---------------- 查询构建器 ----------------
function matchRow(row, filters) {
    return filters.every((f) => {
        if (f.op === 'eq') return row[f.column] === f.value;
        if (f.op === 'neq') return row[f.column] !== f.value;
        if (f.op === 'in') return Array.isArray(f.value) && f.value.indexOf(row[f.column]) >= 0;
        if (f.op === 'is_null') return row[f.column] === null || row[f.column] === undefined;
        return true;
    });
}

function projectRow(row, columns) {
    if (!columns || columns === '*') return row;
    const cols = String(columns)
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
    const out = {};
    cols.forEach((c) => {
        out[c] = row[c];
    });
    return out;
}

function sortRows(rows, orders) {
    if (!orders.length) return rows;
    const sorted = rows.slice();
    // 从最后一个排序条件往前排，保证多字段排序稳定
    for (let i = orders.length - 1; i >= 0; i -= 1) {
        const { column, ascending } = orders[i];
        sorted.sort((a, b) => {
            const av = a[column];
            const bv = b[column];
            if (av === bv) return 0;
            if (av === null || av === undefined) return 1;
            if (bv === null || bv === undefined) return -1;
            const result = av > bv ? 1 : -1;
            return ascending === false ? -result : result;
        });
    }
    return sorted;
}

class DemoQuery {
    constructor(table) {
        this.table = table;
        this.action = 'select';
        this.columns = '*';
        this.filters = [];
        this.orders = [];
        this.rangeStart = null;
        this.rangeEnd = null;
        this.maxRows = null;
        this.rowPayload = null;
        this.wantSingle = false;
        this.wantMaybeSingle = false;
    }

    select(columns) {
        if (this.action === 'select') this.columns = columns || '*';
        return this;
    }

    eq(column, value) {
        this.filters.push({ op: 'eq', column, value });
        return this;
    }

    neq(column, value) {
        this.filters.push({ op: 'neq', column, value });
        return this;
    }

    in(column, value) {
        this.filters.push({ op: 'in', column, value });
        return this;
    }

    is(column, value) {
        if (value === null) this.filters.push({ op: 'is_null', column });
        return this;
    }

    order(column, options) {
        this.orders.push({ column, ascending: !(options && options.ascending === false) });
        return this;
    }

    range(from, to) {
        this.rangeStart = from;
        this.rangeEnd = to;
        return this;
    }

    limit(n) {
        this.maxRows = n;
        return this;
    }

    maybeSingle() {
        this.wantMaybeSingle = true;
        return this;
    }

    single() {
        this.wantSingle = true;
        return this;
    }

    insert(row) {
        this.action = 'insert';
        this.rowPayload = row;
        return this;
    }

    update(row) {
        this.action = 'update';
        this.rowPayload = row;
        return this;
    }

    delete() {
        this.action = 'delete';
        return this;
    }

    // 支持 await（thenable），页面里 `await cloud.database.from(...)` 直接可用
    then(onFulfilled, onRejected) {
        return this.exec().then(onFulfilled, onRejected);
    }

    async exec() {
        await delay(this.action === 'select' ? 80 : 40);
        const db = loadDB();
        if (!db[this.table]) db[this.table] = [];

        if (this.action === 'insert') {
            const now = new Date().toISOString();
            const row = Object.assign({}, this.rowPayload);
            row.id = row.id || newId('row');
            row.created_at = row.created_at || now;
            row.checkin_date = row.checkin_date || dateStr(0);
            // 真云端由 RLS 策略自动补 owner_id（auth.uid()），本地演示层要手动补，
            // 否则页面提交时不传 owner_id，插进去的记录谁也查不到。
            if (row.owner_id === undefined || row.owner_id === null) {
                row.owner_id = DEMO_USER.id;
            }
            db[this.table].push(row);
            saveDB();
            return { data: projectRow(row, '*'), error: null };
        }

        if (this.action === 'update') {
            const targets = db[this.table].filter((r) => matchRow(r, this.filters));
            targets.forEach((r) => Object.assign(r, this.rowPayload));
            saveDB();
            return { data: targets.map((r) => projectRow(r, '*')), error: null };
        }

        if (this.action === 'delete') {
            const keep = db[this.table].filter((r) => !matchRow(r, this.filters));
            const removed = db[this.table].length - keep.length;
            db[this.table] = keep;
            saveDB();
            return { data: { deleted: removed }, error: null };
        }

        // select
        let rows = db[this.table].filter((r) => matchRow(r, this.filters));
        rows = sortRows(rows, this.orders);
        if (this.rangeStart !== null) {
            rows = rows.slice(this.rangeStart, this.rangeEnd + 1);
        }
        if (this.maxRows !== null) {
            rows = rows.slice(0, this.maxRows);
        }
        const data = rows.map((r) => projectRow(r, this.columns));
        if (this.wantMaybeSingle) {
            return { data: data.length ? data[0] : null, error: null };
        }
        if (this.wantSingle) {
            return data.length
                ? { data: data[0], error: null }
                : { data: null, error: { message: '没有找到记录' } };
        }
        return { data, error: null };
    }
}

// ---------------- 存储 ----------------
const MEDIA_DIR = 'demo-media';

function ensureMediaDir() {
    try {
        const fs = wx.getFileSystemManager();
        const dir = `${wx.env.USER_DATA_PATH}/${MEDIA_DIR}`;
        try {
            fs.accessSync(dir);
        } catch (e) {
            fs.mkdirSync(dir, true);
        }
        return dir;
    } catch (e) {
        return null;
    }
}

function localFileOf(storagePath) {
    const key = String(storagePath || '').split('/').pop();
    return `${wx.env.USER_DATA_PATH}/${MEDIA_DIR}/${key}`;
}

// 演示模式没有真录音文件。这里现场合成一段 2 秒的正弦波 WAV，
// 让"点播放"是真的能出声，而不是报"文件不可用"。
function buildToneWav(seconds, freq) {
    const sampleRate = 8000;
    const total = sampleRate * seconds;
    const dataSize = total * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    function writeStr(offset, str) {
        for (let i = 0; i < str.length; i += 1) {
            view.setUint8(offset + i, str.charCodeAt(i));
        }
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // 单声道
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    for (let i = 0; i < total; i += 1) {
        // 简单的渐弱，听起来像一声"啊——"
        const decay = 1 - i / total;
        const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.3 * decay * 32767;
        view.setInt16(44 + i * 2, sample, true);
    }
    return buffer;
}

const toneReady = {};

function ensureDemoTone(localPath) {
    if (toneReady[localPath]) return true;
    try {
        const fs = wx.getFileSystemManager();
        try {
            fs.accessSync(localPath);
            toneReady[localPath] = true;
            return true;
        } catch (e) {
            // 不存在则合成
        }
        ensureMediaDir();
        fs.writeFileSync(localPath, buildToneWav(2, 440), 'binary');
        toneReady[localPath] = true;
        return true;
    } catch (e) {
        return false;
    }
}

const storage = {
    userPath(userId, key) {
        return `demo/${userId}-${key}`;
    },

    sharedPath(key) {
        return `demo/shared-${key}`;
    },

    upload(storagePath, buffer, options) {
        return new Promise((resolve) => {
            const dir = ensureMediaDir();
            if (!dir) {
                resolve({ data: null, error: { message: '本地演示存储不可用' } });
                return;
            }
            const target = localFileOf(storagePath);
            try {
                const fs = wx.getFileSystemManager();
                fs.writeFileSync(target, buffer, 'binary');
                resolve({
                    data: { path: storagePath, localPath: target, contentType: (options && options.contentType) || '' },
                    error: null,
                });
            } catch (e) {
                resolve({ data: null, error: { message: e.message || '保存失败' } });
            }
        });
    },

    // 演示模式下，"签名链接" 就是本地文件路径，InnerAudioContext / video 都能直接播
    async createSignedUrl(storagePath) {
        const local = localFileOf(storagePath);
        const name = String(storagePath || '');
        // 音频：不存在就现场合成一段，保证点了真能听到声
        if (/\.(wav|mp3|m4a|aac)$/i.test(name)) {
            if (!ensureDemoTone(local)) {
                return { data: null, error: { message: '演示音频生成失败' } };
            }
            return { data: local, error: null };
        }
        // 图片 / 视频：演示库里没有真实素材，返回 null 让页面走占位态
        return { data: null, error: null };
    },
};

// ---------------- 账号 ----------------
const auth = {
    async getSession() {
        await delay(40);
        return { data: { user: DEMO_USER, access_token: 'demo-token' }, error: null };
    },

    async signInWithWechat() {
        await delay(120);
        return { data: { user: DEMO_USER, access_token: 'demo-token' }, error: null };
    },

    async signOut() {
        return { data: { ok: true }, error: null };
    },

    async sendOtp() {
        await delay(80);
        return { data: { ok: true }, error: null };
    },

    async verifyOtp() {
        await delay(80);
        return { data: { user: DEMO_USER, access_token: 'demo-token' }, error: null };
    },
};

// 演示模式不调用真实大模型：返回空模型列表，相关功能会自动跳过
const llm = {
    models: {
        async list() {
            return [];
        },
    },
    chat: {
        completions: {
            async create() {
                return {
                    choices: [{ message: { role: 'assistant', content: '80' } }],
                };
            },
        },
    },
};

function createDemoCloud() {
    // 首次调用时确保种子数据落盘
    loadDB();
    return {
        __demo: true,
        database: {
            from(table) {
                return new DemoQuery(table);
            },
        },
        storage,
        auth,
        llm,
        reset: resetDB,
    };
}

module.exports = { createDemoCloud, resetDB };
