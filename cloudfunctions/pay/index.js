const cloud = require('wx-server-sdk');
const config = require('./lib/config');
const { buildSignData, calcPaySig, calcSignature, genOutTradeNo } = require('./lib/sign');
const { code2Session, getAccessToken, httpJson } = require('./lib/wxapi');
const { deliverByOrder } = require('./lib/deliver');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const COLL_ORDERS = 'orders';
const COLL_ENTITLEMENTS = 'entitlements';

exports.main = async (event) => {
    const action = event && event.action;
    try {
        switch (action) {
            case 'listProducts': return listProducts();
            case 'createOrder': return await createOrder(event);
            case 'queryOrder': return await queryOrder(event);
            case 'getEntitlement': return await getEntitlement();
            default:
                return { ok: false, code: 'UNKNOWN_ACTION', message: '未知 action：' + action };
        }
    } catch (err) {
        console.error('[pay] 执行失败', action, err && err.message);
        return { ok: false, code: 'INTERNAL_ERROR', message: (err && err.message) || '服务端异常' };
    }
};

// 道具列表：价格来自服务端配置，前端只负责展示
function listProducts() {
    return {
        ok: true,
        data: config.PRODUCTS.map((p) => ({
            productId: p.productId,
            name: p.name,
            desc: p.desc,
            price: p.price,
        })),
    };
}

// 下单：换 openid + session_key → 生成单号与双签名 → 落库 → 返回前端拉起支付
async function createOrder(event) {
    const { code, productId } = event;
    const quantity = Math.max(1, Math.min(10, parseInt(event.quantity, 10) || 1));

    if (!code) {
        return { ok: false, code: 'MISSING_CODE', message: '缺少 wx.login 返回的 code' };
    }
    const product = config.findProduct(productId);
    if (!product) {
        return { ok: false, code: 'UNKNOWN_PRODUCT', message: '道具不存在：' + productId };
    }

    const { openid, sessionKey } = await code2Session(config.appId, config.appSecret, code);
    const outTradeNo = genOutTradeNo();
    const goodsPrice = product.price;

    const signData = buildSignData({
        offerId: config.offerId,
        buyQuantity: quantity,
        productId: product.productId,
        goodsPrice,
        outTradeNo,
        attach: product.productId,
        env: config.isProd() ? 0 : 1,
    });

    const paySig = calcPaySig('requestVirtualPayment', signData, config.appKey);
    const signature = calcSignature(signData, sessionKey);

    const now = new Date();
    await db.collection(COLL_ORDERS).add({
        data: {
            openid,
            outTradeNo,
            productId: product.productId,
            productName: product.name,
            durationDays: product.durationDays || 21,
            quantity,
            goodsPrice,
            amount: goodsPrice * quantity,
            status: 'pending',
            wxOrderId: '',
            createdAt: now,
            updatedAt: now,
        },
    });

    return {
        ok: true,
        data: {
            signData,
            paySig,
            signature,
            mode: 'short_series_goods',
            outTradeNo,
        },
    };
}

// 查单：先看本地订单，未发货则调官方 query_order 兜底补发
async function queryOrder(event) {
    const { outTradeNo } = event;
    if (!outTradeNo) {
        return { ok: false, code: 'MISSING_ORDER_NO', message: '缺少 outTradeNo' };
    }

    const snap = await db.collection(COLL_ORDERS).where({ outTradeNo }).limit(1).get();
    const order = snap.data && snap.data[0];
    if (!order) {
        return { ok: false, code: 'ORDER_NOT_FOUND', message: '订单不存在' };
    }
    if (order.status === 'delivered') {
        return { ok: true, data: { status: 'delivered', outTradeNo } };
    }

    const accessToken = await getAccessToken(db, config.appId, config.appSecret);
    const body = JSON.stringify({ openid: order.openid, env: config.isProd() ? 0 : 1, order_id: outTradeNo });
    const paySig = calcPaySig('/xpay/query_order', body, config.appKey);
    const url =
        'https://api.weixin.qq.com/xpay/query_order?access_token=' + encodeURIComponent(accessToken) +
        '&pay_sig=' + paySig;

    const res = await httpJson(url, { method: 'POST', body });
    console.log('[pay] query_order 返回', JSON.stringify(res));

    if (res.errcode && res.errcode !== 0) {
        return { ok: false, code: 'QUERY_FAILED', message: res.errmsg || '查单失败', raw: res };
    }

    const wxOrder = res.order || {};
    // order.status 是数字：2=已支付待发货 4=已发货 5=已退款 7=退款失败 8=退款完成
    const st = Number(wxOrder.status);
    const paid = st === 2 || st === 4;
    if (!paid) {
        return { ok: true, data: { status: order.status, outTradeNo } };
    }

    await deliverByOrder(db, {
        outTradeNo,
        wxOrderId: wxOrder.wx_order_id || '',
        openid: order.openid,
        productId: order.productId,
        quantity: order.quantity,
        source: 'query_order',
    });
    return { ok: true, data: { status: 'delivered', outTradeNo } };
}

// 查询当前用户持有的权益
async function getEntitlement() {
    const { OPENID } = cloud.getWXContext();
    if (!OPENID) {
        return { ok: false, code: 'NO_OPENID', message: '未获取到 openid' };
    }
    const snap = await db.collection(COLL_ENTITLEMENTS).where({ openid: OPENID }).limit(20).get();
    const now = Date.now();
    const active = (snap.data || []).filter(
        (e) => !e.expireAt || new Date(e.expireAt).getTime() > now
    );
    return { ok: true, data: { entitlements: active } };
}
