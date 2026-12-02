const { checkPayAvailable, callPay, login, requestPayment, pollOrder } = require('../../utils/pay');

Page({
    data: {
        products: [],
        entitlements: [],
        hasPass: false,
        loading: true,
        buying: false,
        payingProductId: '',
        payReady: true,
        payBlockMessage: '',
        error: '',
        tip: '',
    },

    onShow() {
        this.init();
    },

    async init() {
        const env = checkPayAvailable();
        if (!env.ok) {
            this.setData({ payReady: false, payBlockMessage: env.message });
        } else {
            this.setData({ payReady: true, payBlockMessage: '' });
        }

        const [prodRes, entRes] = await Promise.all([
            callPay('listProducts'),
            callPay('getEntitlement'),
        ]);

        const products = (prodRes.ok && prodRes.data) || [];
        const entitlements = (entRes.ok && entRes.data && entRes.data.entitlements) || [];
        this.setData({
            products,
            entitlements,
            hasPass: entitlements.some((e) => e.status === 'active'),
            loading: false,
            error: prodRes.ok ? '' : prodRes.message || '加载失败',
        });
    },

    async onBuy(e) {
        const productId = e.currentTarget.dataset.id;
        if (!this.data.payReady) {
            wx.showModal({ title: '暂不可支付', content: this.data.payBlockMessage, showCancel: false });
            return;
        }
        if (this.data.buying) return;

        this.setData({ buying: true, payingProductId: productId, error: '', tip: '' });
        try {
            // 每次下单都要新的 code：session_key 用一次即换，不能复用
            const code = await login();
            const orderRes = await callPay('createOrder', { code, productId, quantity: 1 });
            if (!orderRes.ok) {
                throw new Error(orderRes.message || '下单失败');
            }

            await requestPayment(orderRes.data);

            this.setData({ tip: '支付成功，正在确认发货…' });
            const result = await pollOrder(orderRes.data.outTradeNo);
            if (result.status === 'delivered') {
                this.setData({ tip: '开通成功，可以开始打卡了' });
                await this.init();
            } else {
                this.setData({ tip: '支付已完成，权益同步稍有延迟，请稍后重新进入本页查看' });
            }
        } catch (err) {
            this.setData({ error: (err && err.message) || '支付失败' });
        } finally {
            this.setData({ buying: false, payingProductId: '' });
        }
    },

    onBack() {
        wx.navigateBack({ delta: 1 });
    },
});
