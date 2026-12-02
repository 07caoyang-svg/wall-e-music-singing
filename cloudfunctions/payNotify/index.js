const cloud = require('wx-server-sdk');
const { parseXml, OK_XML, failXml } = require('./lib/xml');
const { deliverByOrder, revokeByOrder } = require('./lib/deliver');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 把各种入参形态统一成对象：
//  1) 云开发消息推送直接给对象
//  2) HTTP 触发给 { httpMethod, body }，body 是 XML 字符串
//  3) 极端情况下 event 本身就是 XML 字符串
function normalize(event) {
    if (!event) return {};
    if (typeof event === 'string') return parseXml(event) || {};
    if (typeof event.body === 'string' && event.body.trim().startsWith('<')) {
        const raw = event.isBase64Encoded
            ? Buffer.from(event.body, 'base64').toString('utf8')
            : event.body;
        return parseXml(raw) || {};
    }
    return event;
}

exports.main = async (event) => {
    const isHttp = !!(event && (event.httpMethod || event.headers));
    const wrap = (xml) =>
        isHttp ? { statusCode: 200, headers: { 'Content-Type': 'application/xml' }, body: xml } : xml;

    try {
        const p = normalize(event);
        const evt = p.Event || p.event || '';
        const outTradeNo = p.OutTradeNo || p.out_trade_no || p.outTradeNo || '';
        const wxOrderId =
            (p.WeChatPayInfo && (p.WeChatPayInfo.MchOrderNo || p.WeChatPayInfo.mch_order_no)) ||
            p.wx_order_id ||
            '';
        const openid = p.OpenId || p.openid || p.FromUserName || '';
        const goods = p.GoodsInfo || p.goods_info || {};
        const productId = goods.ProductId || goods.product_id || p.product_id || '';
        const quantity = parseInt(goods.Quantity || goods.quantity || p.quantity || 1, 10) || 1;

        console.log(
            '[payNotify] 收到事件',
            JSON.stringify({ evt, outTradeNo, wxOrderId, openid, productId, quantity })
        );

        switch (evt) {
            case 'xpay_goods_deliver_notify': {
                if (!outTradeNo) {
                    console.error('[payNotify] 发货推送缺少 OutTradeNo');
                    return wrap(failXml('missing outTradeNo'));
                }
                const r = await deliverByOrder(db, {
                    outTradeNo,
                    wxOrderId,
                    openid,
                    productId,
                    quantity,
                    source: 'notify',
                });
                console.log('[payNotify] 发货结果', JSON.stringify(r));
                return wrap(OK_XML);
            }

            case 'xpay_refund_notify': {
                const r = await revokeByOrder(db, { outTradeNo });
                console.log('[payNotify] 退款处理', JSON.stringify(r));
                return wrap(OK_XML);
            }

            case 'xpay_complaint_notify': {
                // 投诉建议人工跟进，这里只落日志避免平台重试
                console.warn('[payNotify] 用户投诉', JSON.stringify(p));
                return wrap(OK_XML);
            }

            case 'xpay_subscribe_ios_refund_query_notify': {
                // iOS 退款问询必须 3 秒内响应：0=建议退款 1=拒绝退款
                // 未开通 IAP 时不会触发；开通后如需拒绝退款，把 result_code 改成 1
                const xml =
                    '<xml><ErrCode>0</ErrCode><ErrMsg><![CDATA[success]]></ErrMsg>' +
                    '<IosRefundQueryResponse><result_code>0</result_code></IosRefundQueryResponse></xml>';
                console.warn('[payNotify] iOS 退款问询', JSON.stringify(p));
                return wrap(xml);
            }

            default:
                // 代币/订阅类事件本项目未使用，返回成功让平台停止重试
                console.log('[payNotify] 未处理事件，直接确认', evt);
                return wrap(OK_XML);
        }
    } catch (err) {
        console.error('[payNotify] 处理异常', err && err.message);
        return wrap(failXml((err && err.message) || 'internal error'));
    }
};
