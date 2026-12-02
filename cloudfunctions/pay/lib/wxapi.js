const https = require('https');
const { URL } = require('url');

function httpJson(url, { method = 'GET', body = null, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const req = https.request(
            {
                hostname: u.hostname,
                port: u.port || 443,
                path: u.pathname + u.search,
                method,
                headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
            },
            (res) => {
                let raw = '';
                res.on('data', (c) => { raw += c; });
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(raw));
                    } catch (e) {
                        reject(new Error('响应不是合法 JSON：' + raw.slice(0, 200)));
                    }
                });
            }
        );
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

// 换取 openid + session_key。session_key 用于「用户态签名」signature，必须每次下单重新拿 code。
async function code2Session(appId, appSecret, code) {
    const url =
        'https://api.weixin.qq.com/sns/jscode2session?grant_type=authorization_code' +
        '&appid=' + encodeURIComponent(appId) +
        '&secret=' + encodeURIComponent(appSecret) +
        '&js_code=' + encodeURIComponent(code);
    const res = await httpJson(url);
    if (res.errcode) {
        throw new Error('code2Session 失败 [' + res.errcode + '] ' + res.errmsg);
    }
    return { openid: res.openid, sessionKey: res.session_key };
}

// access_token 有效期 2 小时，存库缓存，避免高频刷新触发限流
async function getAccessToken(db, appId, appSecret) {
    const COL = 'wx_tokens';
    const now = Date.now();
    try {
        const doc = await db.collection(COL).doc(appId).get();
        if (doc.data && doc.data.expireAt > now + 60 * 1000) {
            return doc.data.accessToken;
        }
    } catch (e) {
        // 文档不存在，继续走刷新
    }
    const res = await httpJson(
        'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential' +
        '&appid=' + encodeURIComponent(appId) +
        '&secret=' + encodeURIComponent(appSecret)
    );
    if (!res.access_token) {
        throw new Error('获取 access_token 失败：' + JSON.stringify(res));
    }
    const record = {
        accessToken: res.access_token,
        expireAt: now + (res.expires_in || 7200) * 1000,
    };
    try {
        await db.collection(COL).doc(appId).set({ data: record });
    } catch (e) {
        // 缓存写失败不影响主流程
    }
    return res.access_token;
}

module.exports = { httpJson, code2Session, getAccessToken };
