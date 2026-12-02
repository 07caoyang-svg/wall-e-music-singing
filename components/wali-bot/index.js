// 瓦力机器人：自创形象（与 Disney/Pixar 无关联），纯 CSS 绘制
// mood: idle | happy | think | cheer
Component({
    properties: {
        mood: { type: String, value: 'idle' },
        size: { type: Number, value: 120 }, // rpx
        say: { type: String, value: '' },
    },
});
