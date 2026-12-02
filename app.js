const { cloud, isDemoMode } = require('./utils/cloud');

App({
    globalData: {
        appName: '瓦力宇宙 · 视唱',
        user: null,
        isTeacher: false,
        demoMode: isDemoMode,
    },

    onLaunch() {
        this.sessionPromise = null;
        // 支付域独立走微信云开发（下单签名 / 发货回调 / 查单兜底在云函数里），
        // 与打卡业务用的 WorkBuddy 云服务互不影响。
        // env 不传 = 使用小程序默认云环境；若你有多个环境，改成具体 EnvId，如 'shichang-1a2b3c'
        // 演示模式下没有真实 AppID，云开发未经开通，直接初始化会报错，所以跳过。
        if (!isDemoMode && wx.cloud) {
            wx.cloud.init({ traceUser: true });
        }
    },

    // 确保已建立会话（懒加载，缓存 promise）
    ensureSession() {
        if (!this.sessionPromise) {
            this.sessionPromise = cloud.auth.getSession();
        }
        return this.sessionPromise;
    },

    resetSession() {
        this.sessionPromise = null;
        this.globalData.user = null;
        this.globalData.isTeacher = false;
    },

    // 判断当前用户是否为老师（查 teachers 白名单）
    async checkIsTeacher() {
        const { data: session } = await this.ensureSession();
        if (!session || !session.user) {
            return false;
        }
        try {
            const { data } = await cloud.database
                .from('teachers')
                .select('id')
                .eq('owner_id', session.user.id)
                .maybeSingle();
            const isTeacher = !!data;
            this.globalData.isTeacher = isTeacher;
            this.globalData.user = session.user;
            return isTeacher;
        } catch (error) {
            return false;
        }
    },

    // 微信登录
    wechatLogin() {
        return new Promise((resolve, reject) => {
            wx.login({
                success: async ({ code }) => {
                    try {
                        const appid = wx.getAccountInfoSync().miniProgram.appId;
                        const { data: session, error } = await cloud.auth.signInWithWechat(code, appid);
                        if (error) {
                            reject(error);
                            return;
                        }
                        this.resetSession();
                        this.sessionPromise = Promise.resolve({ data: session, error: null });
                        this.globalData.user = session.user;
                        await this.checkIsTeacher();
                        resolve(session);
                    } catch (error) {
                        reject(error);
                    }
                },
                fail: reject,
            });
        });
    },
});
