// 实时音高仪表：目标线 + 实时指针 + 音分读数
// ------------------------------------------------------------------
// 属性：target（目标 midi）、current（{midi, cents, freq} 或 null）、range（显示半音范围，默认 ±5）
// 约束：canvas 2d，父级需给定高度。
// ------------------------------------------------------------------
const { noteName } = require('../../engine/pitch/note');

Component({
    properties: {
        target: { type: Number, value: 60 },
        current: { type: Object, value: null },
        range: { type: Number, value: 5 },
    },

    observers: {
        'current, target': function () {
            this.scheduleDraw();
        },
    },

    lifetimes: {
        ready() {
            this.initCanvas();
        },
        detached() {
            if (this._timer) clearTimeout(this._timer);
        },
    },

    methods: {
        initCanvas() {
            const query = this.createSelectorQuery();
            query
                .select('#gauge')
                .fields({ node: true, size: true })
                .exec((res) => {
                    if (!res || !res[0] || !res[0].node) return;
                    const canvas = res[0].node;
                    const dpr = (wx.getSystemInfoSync() || {}).pixelRatio || 2;
                    canvas.width = res[0].width * dpr;
                    canvas.height = res[0].height * dpr;
                    const ctx = canvas.getContext('2d');
                    ctx.scale(dpr, dpr);
                    this._canvas = canvas;
                    this._ctx = ctx;
                    this._w = res[0].width;
                    this._h = res[0].height;
                    this.draw();
                });
        },

        scheduleDraw() {
            if (this._timer) return;
            this._timer = setTimeout(() => {
                this._timer = null;
                this.draw();
            }, 40); // 约 25fps，足够顺滑又不拖累主线程
        },

        draw() {
            const ctx = this._ctx;
            if (!ctx) return;
            const w = this._w;
            const h = this._h;
            const target = this.data.target;
            const cur = this.data.current;
            const range = this.data.range;

            ctx.clearRect(0, 0, w, h);

            // 背景轨道
            ctx.fillStyle = '#0f1530';
            ctx.fillRect(w / 2 - 22, 8, 44, h - 16);

            // 半音刻度
            ctx.strokeStyle = '#2a3566';
            ctx.lineWidth = 1;
            ctx.font = '10px sans-serif';
            ctx.fillStyle = '#8a93c8';
            ctx.textAlign = 'right';
            for (let s = -range; s <= range; s++) {
                const y = this.yFor(s);
                ctx.beginPath();
                ctx.moveTo(w / 2 - 30, y);
                ctx.lineTo(w / 2 - 24, y);
                ctx.stroke();
                if (s !== 0) {
                    ctx.fillText(noteName(target + s), w / 2 - 34, y + 3);
                }
            }

            // 命中带（±20 音分）
            const bandTop = this.yFor(-0.2);
            const bandBottom = this.yFor(0.2);
            ctx.fillStyle = 'rgba(79, 209, 197, 0.22)';
            ctx.fillRect(w / 2 - 22, bandTop, 44, bandBottom - bandTop);

            // 目标线
            ctx.strokeStyle = '#4fd1c5';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(w / 2 - 34, this.yFor(0));
            ctx.lineTo(w / 2 + 34, this.yFor(0));
            ctx.stroke();

            // 目标音名
            ctx.fillStyle = '#e6ecff';
            ctx.font = '600 16px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(noteName(target), w / 2 + 40, this.yFor(0) + 6);

            // 实时指针
            if (cur && cur.midi !== null && cur.midi !== undefined) {
                const offset = cur.midi - target + (cur.cents || 0) / 100; // 相对目标的半音数
                const clamped = Math.max(-range, Math.min(range, offset));
                const y = this.yFor(clamped);
                const centsAbs = Math.abs(cur.cents || 0);
                const color = centsAbs <= 20 ? '#4fd1c5' : centsAbs <= 50 ? '#f6c453' : '#f472b6';
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(w / 2 - 22, y);
                ctx.lineTo(w / 2 - 12, y - 6);
                ctx.lineTo(w / 2 - 12, y + 6);
                ctx.closePath();
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(w / 2 + 22, y);
                ctx.lineTo(w / 2 + 12, y - 6);
                ctx.lineTo(w / 2 + 12, y + 6);
                ctx.closePath();
                ctx.fill();

                ctx.font = '12px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText(`${noteName(cur.midi)}  ${cur.cents >= 0 ? '+' : ''}${Math.round(cur.cents)}¢`, w / 2 + 40, y - 10);
            }
        },

        /** 半音偏移 → y 坐标：正方向在上，每半音等距 */
        yFor(semitones) {
            const h = this._h;
            const range = this.data.range;
            const usable = h - 24;
            return h / 2 - (semitones / range) * (usable / 2);
        },
    },
});
