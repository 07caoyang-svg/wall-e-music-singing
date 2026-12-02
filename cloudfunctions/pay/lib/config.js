// 虚拟支付配置
//
// 密钥一律从云函数环境变量读取，不要写进代码（代码会进 git / 被打包上传）。
// 配置位置：微信云开发控制台 → 云函数 → pay → 配置 → 环境变量
//
//   XPAY_OFFER_ID    虚拟支付 OfferID        （MP 后台 → 虚拟支付 → 基本配置）
//   XPAY_APP_KEY     现网 AppKey             （同上，注意不是沙箱 AppKey）
//   WX_APP_ID        小程序 AppID
//   WX_APP_SECRET    小程序 AppSecret        （MP 后台 → 开发管理 → 开发设置）
//
// 本地调试可在云函数目录放 .env，部署时不会上传（见 .gitignore）。

function required(name) {
    const v = process.env[name];
    if (!v) {
        throw new Error(
            '缺少云函数环境变量 ' + name + '，请在云开发控制台 → 云函数 → pay → 配置 → 环境变量 中设置'
        );
    }
    return v;
}

const isProd = () => process.env.XPAY_ENV !== 'sandbox';

// 道具表：价格必须由服务端持有，前端只读展示，避免用户改价
// productId 和 price 必须与 MP 后台「虚拟支付 → 道具管理」里的道具完全一致
const PRODUCTS = [
    {
        productId: 'REPLACE_WITH_YOUR_PRODUCT_ID',
        name: '21 天视唱训练营',
        desc: '完成 21 天打卡，获老师逐条点评反馈',
        price: 990, // 单位：分，必须与后台道具价格一致
        entitlement: 'training_pass',
        durationDays: 21,
    },
];

function findProduct(productId) {
    return PRODUCTS.find((p) => p.productId === productId) || null;
}

module.exports = {
    isProd,
    get offerId() { return required('XPAY_OFFER_ID'); },
    get appKey() { return required('XPAY_APP_KEY'); },
    get appId() { return required('WX_APP_ID'); },
    get appSecret() { return required('WX_APP_SECRET'); },
    PRODUCTS,
    findProduct,
};
