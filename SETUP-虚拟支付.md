# 虚拟支付接入说明（视唱打卡小程序）

本工程已接入微信小程序**虚拟支付 · 道具直购**全链路。支付域独立走微信云开发，
原有的打卡 / 曲库 / 点评数据仍留在 WorkBuddy 云服务，两者互不影响。

---

## 一、已完成的代码

| 文件 | 作用 |
|---|---|
| `cloudfunctions/pay/` | 下单签名（`createOrder`）、查单兜底（`queryOrder`）、权益查询（`getEntitlement`）、道具列表（`listProducts`） |
| `cloudfunctions/payNotify/` | 接收 `xpay_goods_deliver_notify` / `xpay_refund_notify` 推送，按 `wx_order_id` 幂等发货 |
| `utils/pay.js` | 前端封装：平台/版本校验、拉起支付、轮询订单、错误码中文映射 |
| `pages/purchase/` | 开通页：道具列表、购买、权益状态展示 |
| `pages/index/index.wxml` | 首页新增「开通 21 天训练营」入口 |

**签名实现**已按官方规范对齐，字段顺序固定为
`offerId → buyQuantity → env → currencyType → productId → goodsPrice → outTradeNo → attach`，
任何重新序列化都会导致 `-15006`（支付签名错误）。

---

## 二、你需要先做的 4 步（都在微信开发者工具里）

1. **扫码登录** —— 用这个小程序的**管理员微信**扫码
2. **换成真实 AppID** —— 工程里现在还是占位的 `touristappid`，虚拟支付和 `code2Session` 都跑不了。
   在工具「详情 → 基本信息」里改，或直接改 `project.config.json` 的 `appid`
3. **开启服务端口** —— `设置 → 安全设置 → 服务端口：开启`。
   不开这个，命令行无法部署云函数（会报 `IDE service port disabled`）
4. **开通云开发** —— 点工具栏「云开发」→ 开通 → **登录页务必选「微信公众平台登录」**，
   别选腾讯云账号登录。开通后记下 **EnvId**（形如 `shichang-1a2b3c4d`）

> 开通前提：腾讯云账号需已完成实名认证，否则创建会失败且报错不明显。
> 另外测试号不支持云开发，必须是正式注册的小程序。

---

## 三、MP 后台要拿的 4 个参数

打开 mp.weixin.qq.com：

| 参数 | 位置 |
|---|---|
| **OfferID** | 虚拟支付 → 基本配置 |
| **现网 AppKey** | 虚拟支付 → 基本配置（**不是沙箱 AppKey**） |
| **道具 ID + 价格** | 虚拟支付 → 道具管理（价格单位是分） |
| **AppSecret** | 开发管理 → 开发设置 → 小程序密钥 |

> 道具发布后需等 10 分钟到半小时全平台同步，期间下单会报
> `COIN_OR_PRODUCT_ID_CREATED_IN_RECENTLY` / `-15014`，属正常现象。

---

## 四、代码里必须改的 2 处

1. `cloudfunctions/pay/lib/config.js` → `PRODUCTS` 数组
   把 `productId` 和 `price` 换成后台真实道具的值，`price` 单位是分。
   **价格只认服务端这份配置**，前端拿到的只是展示值，防止用户改价。

2. `utils/pay.js` → `IOS_IAP_ENABLED`
   后台还没开通苹果 IAP，所以现在是 `false`，iOS 端会隐藏支付入口并提示「即将开放」。
   等你在 MP 后台配好小程序简称并开通 IAP，把它改成 `true` 即可。

---

## 五、云函数环境变量（必配）

云开发控制台 → 云函数 → `pay` → 配置 → 环境变量：

| 变量名 | 值 |
|---|---|
| `XPAY_OFFER_ID` | 上一步的 OfferID |
| `XPAY_APP_KEY` | 现网 AppKey |
| `WX_APP_ID` | 小程序 AppID |
| `WX_APP_SECRET` | 小程序 AppSecret |

**密钥不要写进代码**，代码会被打包上传、也会进 git。
`payNotify` 不需要这些变量（推送由平台验签，业务侧不再自己算 pay_sig）。

---

## 六、数据库集合

云开发 → 数据库，新建 3 个集合，权限都选**「仅创建者可读写」以外的最严**——
本项目前端不直连数据库，全部经云函数访问，所以集合权限设成「所有用户不可读写」最安全。

| 集合 | 用途 |
|---|---|
| `orders` | 订单：`outTradeNo`、`wxOrderId`、`status`、金额、openid |
| `entitlements` | 权益：openid + productId + 有效期 |
| `wx_tokens` | access_token 缓存（查单兜底要用） |

---

## 七、部署与回调订阅顺序

1. 部署 `pay` 和 `payNotify` 两个云函数
2. 把虚拟支付推送事件订阅到 `payNotify`
3. MP 后台 → 开发管理 → 消息推送 → 填发货推送 URL（云开发会给出）
4. 编译预览，用小额真单验证

---

## 八、验证清单

- [ ] 点「立即开通」能正常拉起支付界面（说明双签名正确）
- [ ] 支付完成后云函数日志出现 `[payNotify] 收到事件 xpay_goods_deliver_notify`
- [ ] 日志里 `发货结果` 为 `{"delivered":true}`
- [ ] 返回 `<xml><ErrCode>0</ErrCode>...`，平台不再重试
- [ ] 重新进入开通页，显示「训练营已开通」
- [ ] MP 后台虚拟支付 → 交易订单，能看到这笔单且金额一致
- [ ] 手工重放一次推送，`发货结果` 应为 `ALREADY_DELIVERED`（幂等生效）

### 真机联调注意

- 必须用**现网**模式（代码里 `env` 已固定为 0）——
  沙箱在真机预览会被 `PAYMENT_ILLEGAL_IN_SANDBOX` 拦截
- 小程序后台的 **IP 白名单必须留空**。云函数出口 IP 不固定，设了白名单
  `code2Session` 和 `query_order` 都会失败

---

## 九、退款与费率（个人主体）

| 终端 | 结算 | 费率 | 谁能退款 |
|---|---|---|---|
| Android 等 | T+3 | 1%（腾讯技术服务费） | 开发者主动退 |
| iOS | 约 45–60 天 | 12%（Apple 佣金） | 只能用户去 App Store 申请 |

- 个人主体**月支付限额 10 万元**
- 支付 180 天内的退款，平台退还手续费；超过 180 天不退
- iOS 订单开发者无法主动退款，前端已按此隐藏退款入口
- 发票可在次月 5 号后申请开上月的技术服务费发票
