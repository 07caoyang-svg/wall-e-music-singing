// 发货逻辑：pay 与 payNotify 两个云函数共用（云函数之间不能跨目录 require，各自留一份副本）
const COLL_ORDERS = 'orders';
const COLL_ENTITLEMENTS = 'entitlements';

/**
 * 幂等发货。
 * 幂等键是平台单号 wx_order_id —— 平台最多重试 15 次推送，同一笔单只能发一次货。
 */
async function deliverByOrder(db, { outTradeNo, wxOrderId, openid, productId, quantity, source }) {
    const snap = await db.collection(COLL_ORDERS).where({ outTradeNo }).limit(1).get();
    const order = snap.data && snap.data[0];
    if (!order) {
        throw new Error('订单不存在：' + outTradeNo);
    }
    if (order.status === 'delivered') {
        return { delivered: false, reason: 'ALREADY_DELIVERED' };
    }
    if (wxOrderId) {
        const dup = await db
            .collection(COLL_ORDERS)
            .where({ wxOrderId, status: 'delivered' })
            .limit(1)
            .get();
        if (dup.data && dup.data.length) {
            return { delivered: false, reason: 'DUPLICATE_WX_ORDER' };
        }
    }

    const now = new Date();
    await db.collection(COLL_ORDERS).doc(order._id).update({
        data: {
            status: 'delivered',
            wxOrderId: wxOrderId || order.wxOrderId || '',
            deliveredAt: now,
            updatedAt: now,
            deliverSource: source || 'notify',
        },
    });

    const days = order.durationDays || 21;
    const expireAt = new Date(Date.now() + days * 24 * 3600 * 1000);
    const exist = await db
        .collection(COLL_ENTITLEMENTS)
        .where({ openid: openid || order.openid, productId: productId || order.productId })
        .limit(1)
        .get();

    if (exist.data && exist.data.length) {
        await db.collection(COLL_ENTITLEMENTS).doc(exist.data[0]._id).update({
            data: { status: 'active', grantedAt: now, expireAt, orderId: order._id },
        });
    } else {
        await db.collection(COLL_ENTITLEMENTS).add({
            data: {
                openid: openid || order.openid,
                productId: productId || order.productId,
                type: 'training_pass',
                status: 'active',
                quantity: quantity || order.quantity || 1,
                grantedAt: now,
                expireAt,
                orderId: order._id,
            },
        });
    }

    return { delivered: true };
}

/** 退款：更新订单状态并回收权益 */
async function revokeByOrder(db, { outTradeNo }) {
    const snap = await db.collection(COLL_ORDERS).where({ outTradeNo }).limit(1).get();
    const order = snap.data && snap.data[0];
    if (!order) return { revoked: false, reason: 'ORDER_NOT_FOUND' };

    const now = new Date();
    await db.collection(COLL_ORDERS).doc(order._id).update({
        data: { status: 'refunded', refundedAt: now, updatedAt: now },
    });

    const exist = await db
        .collection(COLL_ENTITLEMENTS)
        .where({ orderId: order._id })
        .limit(1)
        .get();
    if (exist.data && exist.data.length) {
        await db.collection(COLL_ENTITLEMENTS).doc(exist.data[0]._id).update({
            data: { status: 'revoked', revokedAt: now },
        });
    }
    return { revoked: true };
}

module.exports = { deliverByOrder, revokeByOrder };
