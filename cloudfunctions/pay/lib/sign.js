const crypto = require('crypto');

// signData 的字段顺序必须固定 —— paySig 与 signature 都是对这个字符串做 HMAC，
// 服务端算完之后前端必须原样透传，任何重新序列化都会导致 -15006 / -15005。
function buildSignData({ offerId, buyQuantity, productId, goodsPrice, outTradeNo, attach, env = 0 }) {
    return JSON.stringify({
        offerId,
        buyQuantity,
        env,
        currencyType: 'CNY',
        productId,
        goodsPrice,
        outTradeNo,
        attach,
    });
}

// 支付签名：HMAC-SHA256(AppKey, uri + '&' + postBody)
// C 端下单 uri 固定为 requestVirtualPayment；B 端接口用实际路径如 /xpay/query_order
function calcPaySig(uri, postBody, appKey) {
    return crypto.createHmac('sha256', appKey).update(uri + '&' + postBody, 'utf8').digest('hex');
}

// 用户态签名：HMAC-SHA256(sessionKey, signData)
function calcSignature(postBody, sessionKey) {
    return crypto.createHmac('sha256', sessionKey).update(postBody, 'utf8').digest('hex');
}

// 业务单号：8-32 位，只能数字/大小写字母/_-|*@，不能以下划线开头
function genOutTradeNo() {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    return ('T' + ts + rand).slice(0, 30);
}

module.exports = { buildSignData, calcPaySig, calcSignature, genOutTradeNo };
