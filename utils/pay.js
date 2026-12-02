// 虚拟支付前端封装
// 说明：支付渠道走微信云开发云函数（与打卡业务用的 WorkBuddy 云服务是两套独立后端，
// 支付域只认 openid，不掺业务账号体系）。

const PAY_FN = 'pay';

// iOS 走 Apple IAP，需先在 MP 后台配置小程序简称并开通苹果 IAP。
// 后台还没开通时置 false —— iOS 端隐藏支付入口，避免报「当前商户尚未开启 iOS 支付」。
const IOS_IAP_ENABLED = false;

// iOS 支付要求微信客户端 >= 8.0.68
const IOS_WX_MIN_VERSION = '8.0.68';
// wx.requestVirtualPayment 要求基础库 >= 2.19.2
const MIN_SDK_VERSION = '2.19.2';

function compareVersion(v1, v2) {
    const a = String(v1).split('.').map((n) => parseInt(n, 10) || 0);
    const b = String(v2).split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i += 1) {
        const x = a[i] || 0;
        const y = b[i] || 0;
        if (x > y) return 1;
        if (x < y) return -1;
    }
    return 0;
}

function getPlatform() {
    try {
        const sys = wx.getSystemInfoSync();
        return { platform: sys.platform || 'unknown', version: sys.version || '0', sdkVersion: sys.SDKVersion || '0' };
    } catch (e) {
        return { platform: 'unknown', version: '0', sdkVersion: '0' };
    }
}

/** 支付入口是否可用（平台 + 版本 + IAP 开关） */
function checkPayAvailable() {
    const sys = getPlatform();
    if (compareVersion(sys.sdkVersion, MIN_SDK_VERSION) < 0 && !wx.canIUse('requestVirtualPayment')) {
        return { ok: false, reason: 'SDK_TOO_LOW', message: '当前微信版本过低，请升级微信后再试' };
    }
    if (sys.platform === 'ios') {
        if (!IOS_IAP_ENABLED) {
            return { ok: false, reason: 'IOS_IAP_DISABLED', message: 'iOS 端支付即将开放，请稍后再试' };
        }
        if (compareVersion(sys.version, IOS_WX_MIN_VERSION) < 0) {
            return { ok: false, reason: 'IOS_WX_TOO_LOW', message: '请将微信更新至最新版后再进行支付' };
        }
    }
    return { ok: true, platform: sys.platform };
}

/** 调用云函数 pay */
function callPay(action, data) {
    return new Promise((resolve) => {
        wx.cloud.callFunction({
            name: PAY_FN,
            data: Object.assign({ action }, data || {}),
            success: (res) => resolve(res.result || { ok: false, code: 'EMPTY_RESULT' }),
            fail: (err) => resolve({ ok: false, code: 'CALL_FAILED', message: (err && err.errMsg) || '云函数调用失败' }),
        });
    });
}

/** wx.login 拿一次性 code（用于 code2Session 换 session_key 做用户态签名） */
function login() {
    return new Promise((resolve, reject) => {
        wx.login({
            success: (res) => (res.code ? resolve(res.code) : reject(new Error('wx.login 未返回 code'))),
            fail: reject,
        });
    });
}

const ERR_MESSAGE = {
    '-1': '支付失败，请重试',
    '-2': '已取消支付',
    '-4': '支付被风控拦截',
    '-15002': '订单号重复，请重新下单',
    '-15005': '用户态签名错误，请检查 session_key',
    '-15006': '支付签名错误，请检查 AppKey',
    '-15007': 'session_key 过期，请重试',
    '-15010': '道具未发布，请先在后台发布道具',
    '-15011': '现网版本 env 只能填 0',
    '-15013': '道具价格与后台不一致',
    '-15014': '道具发布未生效，约 10 分钟后重试',
};

/** 拉起虚拟支付 */
function requestPayment(payData) {
    return new Promise((resolve, reject) => {
        wx.requestVirtualPayment({
            signData: payData.signData,
            paySig: payData.paySig,
            signature: payData.signature,
            mode: payData.mode || 'short_series_goods',
            success: () => resolve({ ok: true }),
            fail: (err) => {
                const code = err && err.errCode;
                reject(new Error(ERR_MESSAGE[String(code)] || (err && err.errMsg) || '支付失败'));
            },
        });
    });
}

/** 支付完成后轮询订单状态（前端回调不作为发货依据，只用来刷新界面） */
async function pollOrder(outTradeNo, { times = 6, interval = 1500 } = {}) {
    for (let i = 0; i < times; i += 1) {
        const res = await callPay('queryOrder', { outTradeNo });
        if (res.ok && res.data && res.data.status === 'delivered') {
            return res.data;
        }
        await new Promise((r) => setTimeout(r, interval));
    }
    return { status: 'pending', outTradeNo };
}

module.exports = {
    IOS_IAP_ENABLED,
    checkPayAvailable,
    callPay,
    login,
    requestPayment,
    pollOrder,
    compareVersion,
};
