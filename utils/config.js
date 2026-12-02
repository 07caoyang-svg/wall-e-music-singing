// 全局配置：演示模式（Demo Mode）开关
// ------------------------------------------------------------------
// 为什么需要它：
//   游客模式（touristappid）下 wx.login 拿不到有效 code，WorkBuddy 云服务
//   无法建立会话，登录必然失败。演示模式用本地存储模拟整套云端接口，
//   让页面在没有 AppID 时也能完整走通（首页 / 曲库 / 打卡 / 记录 / 排行）。
//
// 拿到自己的 AppID 后：
//   1. 把 project.config.json 里的 appid 换成你自己的
//   2. 这里什么都不用改 —— isDemoMode() 会自动变回 false，走真实云服务
// ------------------------------------------------------------------

const DEMO_APPID = 'touristappid';

// null = 自动判断（推荐）| true = 强制开启演示模式 | false = 强制使用真实云服务
const FORCE_DEMO = null;

// 演示模式下的虚拟账号（数据只存在这台电脑/手机的本地缓存里）
const DEMO_USER = {
    id: 'demo-self',
    name: '小音',
    email: 'demo@local',
    created_at: '2026-10-01T00:00:00.000Z',
};

function readAppId() {
    try {
        const info = wx.getAccountInfoSync();
        return (info && info.miniProgram && info.miniProgram.appId) || '';
    } catch (e) {
        return '';
    }
}

function isDemoMode() {
    if (FORCE_DEMO === true) return true;
    if (FORCE_DEMO === false) return false;
    const appid = readAppId();
    return !appid || appid === DEMO_APPID;
}

module.exports = {
    isDemoMode,
    readAppId,
    DEMO_USER,
    DEMO_APPID,
};
