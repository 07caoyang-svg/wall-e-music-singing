// 云服务客户端（唯一实例，全项目复用）
// ------------------------------------------------------------------
// 自动二选一：
//   · 有真实 AppID  → WorkBuddy 云服务 SDK（真数据库 / 真存储 / 真微信登录）
//   · 游客模式      → 本地演示云（utils/demo-cloud.js），接口完全同构
// 页面代码不需要判断自己在哪个模式。
// ------------------------------------------------------------------

const { isDemoMode } = require('./config');

const publicConfig = {
    endpoint: 'https://mp-api.app.workbuddy.host',
    publishableKey: 'wbpk_5Hmgb4U4ZlD2xBdjhrsDqT_uzgbLuxRdu6smBAWDpGrSIv7YZCSRR0o',
    workBuddyOAuthClientId: 'cb_jq6QyEPkOkJXPcpz0JxS_wbapp_5Hmgb4U4ZlD2xBdjhrsDqT',
};

function createRealCloud() {
    const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram');
    const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics');

    return createMiniProgramWorkBuddyCloud({
        endpoint: publicConfig.endpoint,
        publishableKey: publicConfig.publishableKey,
        workBuddyOAuthClientId: publicConfig.workBuddyOAuthClientId,
        wx: createDiagnosticWx(wx),
    });
}

const demo = isDemoMode();

// 演示模式下不加载真实 SDK：避免在游客 AppID 上做任何网络/云初始化
const cloud = demo ? require('./demo-cloud').createDemoCloud() : createRealCloud();

module.exports = { cloud, publicConfig, isDemoMode: demo };
