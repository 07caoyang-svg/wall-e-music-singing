# wall-e-music-singing · 瓦力宇宙视唱练耳

> 21 天游戏化视唱练耳微信小程序：每天 10 分钟，一个「复习 → 新学 → 输出」的闯关循环，麦克风向玩家实时反馈音高。

**形象声明**：本项目的机器人形象「瓦力」为自创角色，与 Disney / Pixar 的 WALL·E 无任何关联；仓库名仅沿用项目内部代号。

## 它是什么

- **游戏是主视角**：玩家驾驶瓦力在三段航程（启程星港 → 试炼废土 → 精通深空）里飞 21 天，每天一个节点，每幕末一个 Boss 关。
- **每天 10 分钟**：签到 → 热身复习 3′ → 新知试炼 5′ → 回响挑战 2′ → 结算。
- **实时音高反馈是硬要求**：麦克风 PCM 采集 → YIN 基频检测 → 音分偏差 → 实时音高仪表，唱的每个音都即时可见。
- **学习引擎藏在游戏背后**：间隔重复排期、心流难度自适应、卡住时「换方法而不是加难度」、功力导向徽章、成长型干预文案。

设计依据见仓库 docs/ 下的框架文档，核心原则来自刻意练习、自我决定理论、心流、注意盲视等研究，并对游戏化的成瘾风险设置了护栏。

## 技术路线

| 环节 | 方案 | 位置 |
|---|---|---|
| 麦克风采集 | `wx.getRecorderManager()` PCM / 44.1kHz / 单声道，`onFrameRecorded` → 累积缓冲 + 2048 样本固定窗口，`onStop` 自动续录 | `engine/audio/recorder.js` |
| 基频检测 | YIN（de Cheveigné 2002）：RMS 门限 → 差分函数 → 累积均值归一化 → 抛物线插值。E2–D6 合成音误差 < 0.5 音分，单帧 ≈ 0.6ms | `engine/pitch/yin.js` |
| 平滑 | 中值滤波 + 倍频跳变抑制 + 无声保持 | `engine/pitch/tracker.js` |
| 评分 | 逐音模式：站稳 ≥250ms 且 \|cents\| ≤ 20 命中；接近度 0–100 连续值 | `engine/assess/score.js` |
| 间隔重复 | 简化 SM-2：1 / 2 / 4 / 7 / 15 / 30 天 | `engine/learning/srs.js` |
| 自适应 | 最近 5 次命中率 ≥80% 升档、<40% 换方法（换调 / 拆句 / 降速 / 改呈现） | `engine/learning/adaptive.js` |
| 曲库 | 内置 21 天课程 + MusicXML 上传覆盖任意一天（正则解析，无 DOM 依赖） | `data/curriculum.js`、`engine/data/musicxml.js` |
| 提示音 | `wx.createWebAudioContext()` 振荡器合成，无音频文件 | `engine/audio/tone.js` |

## 目录

```
app.json / app.js / app.wxss      小程序入口
pages/world/                       星图（游戏首页）
pages/daily/                       每日循环（复习 → 试炼 → 回响 → 结算）
pages/upload/                      MusicXML 曲库上传
pages/index|scores|history|ranking|checkin|...   打卡训练营原有页面（录音打卡、曲库、记录、排行、老师后台）
components/pitch-gauge/            实时音高仪表（canvas）
components/wali-bot/               瓦力机器人（纯 CSS）
engine/                            游戏引擎（纯 JS，可在 node 中单测）
data/curriculum.js                 21 天内置课程
cloudfunctions/                    虚拟支付云函数（微信云开发）
docs/                              框架与知识库文档
tests/                             node 单测与工程静态校验
```

## 运行

1. 微信开发者工具 → 导入项目 → 选择本目录。`project.config.json` 里 `appid` 为 `touristappid` 时自动进入**演示模式**（数据存本机，不连云）；换成真实 AppID 后自动切回云服务。
2. 首次进入今日试炼会请求麦克风权限；实时音高反馈依赖真机或开发者工具的麦克风。
3. 若 `miniprogram_npm/` 不存在：在开发者工具里「工具 → 构建 npm」（依赖 `@tencent-ai/workbuddy-cloud-sdk`）。

## 测试与校验

```bash
node tests/engine.test.js   # 引擎单测：YIN 精度、音分、SRS、自适应、徽章、MusicXML…
node tests/validate.js      # 工程静态校验：JSON、页面四件套、组件路径、require、tabBar、事件处理函数
```

## 进度

- [x] 每日五阶段循环、实时音高反馈、间隔重复、三幕星图、徽章与连击、MusicXML 上传
- [ ] 匿名同伴互听（微信云开发：云存储录音 + 匹配队列）
- [ ] 节拍模式（节奏分）、上传曲库同步云端
- [ ] 用真实用户数据校准判定阈值（当前为宽松默认值）
