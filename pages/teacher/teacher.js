const { cloud } = require('../../utils/cloud');

Page({
    data: {
        authState: 'checking',
        isTeacher: false,
        activeTab: 'dashboard', // dashboard / scores / students
        // 看板
        dashboard: {
            totalStudents: 0,
            todayCheckins: 0,
            totalCheckins: 0,
            done21Students: 0,
            loading: false,
        },
        // 曲库管理
        scores: [],
        scoresLoading: false,
        // 学生明细
        students: [],
        studentsLoading: false,
        // 点评
        commenting: null,
        commentText: '',
        commentRating: 0, // 老师评分 1-5 星
        // 上传曲目弹层
        showUpload: false,
        uploadTitle: '',
        uploadDesc: '',
        uploadFileType: 'image',
        uploadTempPath: '',
        uploadName: '',
        uploading: false,
    },

    onShow() {
        this.restore();
    },

    async restore() {
        this.setData({ authState: 'checking' });
        const { data: session, error } = await getApp().ensureSession();
        if (error || !session || !session.user) {
            getApp().resetSession();
            this.setData({ authState: 'signed-out', isTeacher: false });
            return;
        }
        const isTeacher = await getApp().checkIsTeacher();
        this.setData({ authState: 'signed-in', isTeacher });
        if (isTeacher) {
            this.loadActiveTab();
        }
    },

    switchTab(e) {
        const tab = e.currentTarget.dataset.tab;
        this.setData({ activeTab: tab });
        this.loadActiveTab();
    },

    noop() {},

    loadActiveTab() {
        if (this.data.activeTab === 'dashboard') {
            this.loadDashboard();
        } else if (this.data.activeTab === 'scores') {
            this.loadScores();
        } else if (this.data.activeTab === 'students') {
            this.loadStudents();
        }
    },

    // 看板
    async loadDashboard() {
        this.setData({ 'dashboard.loading': true });
        try {
            const { data: checkins } = await cloud.database
                .from('checkins')
                .select('owner_id, checkin_date');
            const rows = Array.isArray(checkins) ? checkins : [];
            const studentSet = {};
            const dateSet = {};
            const today = this.todayStr();
            rows.forEach((r) => {
                if (r.owner_id) studentSet[r.owner_id] = true;
                const d = r.checkin_date ? String(r.checkin_date).slice(0, 10) : '';
                if (d) {
                    dateSet[d] = (dateSet[d] || 0) + 1;
                    if (d === today) {
                        // today count
                    }
                }
            });
            // 每个学生的打卡天数
            const perStudent = {};
            rows.forEach((r) => {
                if (r.owner_id) {
                    if (!perStudent[r.owner_id]) perStudent[r.owner_id] = new Set();
                    const d = r.checkin_date ? String(r.checkin_date).slice(0, 10) : '';
                    if (d) perStudent[r.owner_id].add(d);
                }
            });
            let done21 = 0;
            Object.keys(perStudent).forEach((uid) => {
                if (perStudent[uid].size >= 21) done21++;
            });
            this.setData({
                'dashboard.totalStudents': Object.keys(studentSet).length,
                'dashboard.totalCheckins': rows.length,
                'dashboard.todayCheckins': dateSet[today] || 0,
                'dashboard.done21Students': done21,
                'dashboard.loading': false,
            });
        } catch (err) {
            this.setData({ 'dashboard.loading': false });
        }
    },

    todayStr() {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    },

    // 曲库管理
    async loadScores() {
        this.setData({ scoresLoading: true });
        try {
            const { data, error } = await cloud.database
                .from('scores')
                .select('*')
                .order('sort_order', { ascending: true })
                .order('id', { ascending: false });
            if (error) {
                this.setData({ scores: [], scoresLoading: false });
                return;
            }
            const rows = (Array.isArray(data) ? data : []).map((row) => ({
                ...row,
                fileTypeText: row.file_type === 'video' ? '视频' : '乐谱',
            }));
            this.setData({ scores: rows, scoresLoading: false });
        } catch (err) {
            this.setData({ scores: [], scoresLoading: false });
        }
    },

    // 学生明细
    async loadStudents() {
        this.setData({ studentsLoading: true });
        try {
            const { data: checkins } = await cloud.database
                .from('checkins')
                .select('*')
                .order('created_at', { ascending: false });
            const rows = Array.isArray(checkins) ? checkins : [];
            // 按学生分组
            const studentMap = {};
            rows.forEach((r) => {
                if (!studentMap[r.owner_id]) {
                    studentMap[r.owner_id] = {
                        owner_id: r.owner_id,
                        name: r.owner_name || '同学',
                        checkins: [],
                        dateSet: new Set(),
                    };
                }
                studentMap[r.owner_id].checkins.push(r);
                const d = r.checkin_date ? String(r.checkin_date).slice(0, 10) : '';
                if (d) studentMap[r.owner_id].dateSet.add(d);
            });
            const students = Object.values(studentMap).map((s) => ({
                owner_id: s.owner_id,
                name: s.name,
                totalDays: s.dateSet.size,
                checkins: s.checkins,
                done: s.dateSet.size >= 21,
            }));
            // 按打卡天数排序
            students.sort((a, b) => b.totalDays - a.totalDays);
            // 为每条打卡加载点评
            for (const student of students) {
                for (const checkin of student.checkins) {
                    let comments = [];
                    try {
                        const { data, error } = await cloud.database
                            .from('comments')
                            .select('content, created_at')
                            .eq('checkin_id', checkin.id)
                            .order('created_at', { ascending: true });
                        if (!error) comments = Array.isArray(data) ? data : [];
                    } catch (err) {
                        comments = [];
                    }
                    checkin.comments = comments;
                    checkin.dateText = this.formatDate(checkin.checkin_date || checkin.created_at);
                    checkin.fileTypeText = checkin.file_type === 'video' ? '视频' : '录音';
                    checkin.ratingStars = this.buildStars(checkin.rating);
                    checkin.aiScoreText = checkin.ai_score != null ? `${checkin.ai_score} 分` : '';
                }
            }
            this.setData({ students, studentsLoading: false });
        } catch (err) {
            this.setData({ students: [], studentsLoading: false });
        }
    },

    formatDate(dateStr) {
        if (!dateStr) return '';
        const s = String(dateStr).slice(0, 10);
        const parts = s.split('-');
        if (parts.length === 3) {
            return `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日`;
        }
        return s;
    },

    // 生成星级显示数组 [1,1,1,0,0]
    buildStars(rating) {
        const stars = [];
        const r = Number(rating) || 0;
        for (let i = 1; i <= 5; i++) {
            stars.push(i <= r ? 1 : 0);
        }
        return stars;
    },

    // 查看学生打卡媒体
    async viewMedia(e) {
        const filePath = e.currentTarget.dataset.path;
        const type = e.currentTarget.dataset.type;
        if (!filePath) return;
        try {
            const { data, error } = await cloud.storage.createSignedUrl(filePath, 3600);
            if (error || !data) {
                wx.showToast({ title: '文件暂不可用', icon: 'none' });
                return;
            }
            if (type === 'video') {
                this.setData({ previewUrl: data, showPreview: true });
            } else {
                const audio = wx.createInnerAudioContext();
                audio.src = data;
                audio.play();
                audio.onError(() => {
                    wx.showToast({ title: '音频播放失败', icon: 'none' });
                });
            }
        } catch (err) {
            wx.showToast({ title: '文件暂不可用', icon: 'none' });
        }
    },

    closePreview() {
        this.setData({ showPreview: false, previewUrl: '' });
    },

    // 点评
    openComment(e) {
        const checkinId = e.currentTarget.dataset.id;
        const currentRating = Number(e.currentTarget.dataset.rating) || 0;
        this.setData({ commenting: checkinId, commentText: '', commentRating: currentRating });
    },

    onCommentInput(e) {
        this.setData({ commentText: e.detail.value });
    },

    // 设置星级评分
    setRating(e) {
        const rating = Number(e.currentTarget.dataset.star);
        this.setData({ commentRating: rating });
    },

    cancelComment() {
        this.setData({ commenting: null, commentText: '', commentRating: 0 });
    },

    async submitComment() {
        const { commenting, commentText, commentRating } = this.data;
        if (!commenting) {
            wx.showToast({ title: '请选择要点评的打卡', icon: 'none' });
            return;
        }
        if (!commentText.trim() && commentRating === 0) {
            wx.showToast({ title: '请输入点评或打分', icon: 'none' });
            return;
        }
        wx.showLoading({ title: '提交中...', mask: true });
        try {
            // 1. 保存点评
            if (commentText.trim()) {
                const { error: commentError } = await cloud.database
                    .from('comments')
                    .insert({ checkin_id: commenting, content: commentText.trim() });
                if (commentError) {
                    wx.hideLoading();
                    wx.showToast({ title: commentError.message || '点评失败', icon: 'none' });
                    return;
                }
            }
            // 2. 保存老师评分
            if (commentRating > 0) {
                const { error: ratingError } = await cloud.database
                    .from('checkins')
                    .update({ rating: commentRating })
                    .eq('id', commenting);
                if (ratingError) {
                    wx.hideLoading();
                    wx.showToast({ title: ratingError.message || '评分失败', icon: 'none' });
                    return;
                }
            }
            // 3. AI 辅助分析评语，给出参考分
            if (commentText.trim()) {
                await this.aiAnalyzeComment(commenting, commentText.trim());
            }
            wx.hideLoading();
            this.setData({ commenting: null, commentText: '', commentRating: 0 });
            wx.showToast({ title: '点评已提交', icon: 'success' });
            this.loadStudents();
        } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: '点评失败，请重试', icon: 'none' });
        }
    },

    // AI 分析评语，生成参考分（0-100），写入 checkins.ai_score
    async aiAnalyzeComment(checkinId, commentText) {
        try {
            const models = await cloud.llm.models.list();
            const model = Array.isArray(models) ? models.find((m) => m.disabled !== true) : null;
            if (!model) return;
            let answer = '';
            const chunks = cloud.llm.chat.completions.create({
                model: model.id,
                messages: [
                    {
                        role: 'system',
                        content: '你是一位专业的音乐视唱教学评估助手。根据老师对学生的点评，客观地给出一个 0-100 的参考分（0 很差，100 优秀）。只输出一个整数，不要输出其他任何文字。',
                    },
                    {
                        role: 'user',
                        content: `老师的点评内容如下，请据此给学生的视唱表现打分（0-100 整数）：\n${commentText}`,
                    },
                ],
                stream: true,
            });
            for await (const chunk of chunks) {
                const delta = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
                if (delta && delta.content) answer += delta.content;
            }
            const match = answer.match(/\d+/);
            if (match) {
                let score = parseInt(match[0], 10);
                if (score < 0) score = 0;
                if (score > 100) score = 100;
                await cloud.database
                    .from('checkins')
                    .update({ ai_score: score })
                    .eq('id', checkinId);
            }
        } catch (err) {
            // AI 分析失败不影响点评提交
        }
    },

    // 上传曲目
    openUpload() {
        this.setData({
            showUpload: true,
            uploadTitle: '',
            uploadDesc: '',
            uploadFileType: 'image',
            uploadTempPath: '',
            uploadName: '',
        });
    },

    closeUpload() {
        if (this.data.uploading) return;
        this.setData({ showUpload: false });
    },

    onUploadTitle(e) {
        this.setData({ uploadTitle: e.detail.value });
    },

    onUploadDesc(e) {
        this.setData({ uploadDesc: e.detail.value });
    },

    onUploadFileType(e) {
        this.setData({ uploadFileType: e.currentTarget.dataset.type });
    },

    chooseScoreFile() {
        const type = this.data.uploadFileType;
        if (type === 'image') {
            wx.chooseMedia({
                count: 1,
                mediaType: ['image'],
                sourceType: ['album', 'camera'],
                success: (res) => {
                    const file = res.tempFiles && res.tempFiles[0];
                    if (file) {
                        this.setData({
                            uploadTempPath: file.tempFilePath,
                            uploadName: `乐谱 ${Date.now()}.jpg`,
                        });
                    }
                },
            });
        } else {
            wx.chooseMedia({
                count: 1,
                mediaType: ['video'],
                sourceType: ['album', 'camera'],
                maxDuration: 300,
                success: (res) => {
                    const file = res.tempFiles && res.tempFiles[0];
                    if (file) {
                        this.setData({
                            uploadTempPath: file.tempFilePath,
                            uploadName: `视频 ${Date.now()}.mp4`,
                        });
                    }
                },
            });
        }
    },

    async submitUpload() {
        const { uploadTitle, uploadDesc, uploadFileType, uploadTempPath, uploadName } = this.data;
        if (!uploadTitle.trim()) {
            wx.showToast({ title: '请输入曲目名称', icon: 'none' });
            return;
        }
        if (!uploadTempPath) {
            wx.showToast({ title: '请选择乐谱图片或视频', icon: 'none' });
            return;
        }
        this.setData({ uploading: true });
        try {
            const { data: session } = await getApp().ensureSession();
            if (!session || !session.user) {
                this.setData({ uploading: false });
                wx.showToast({ title: '登录失效', icon: 'none' });
                return;
            }
            const userId = session.user.id;
            const buffer = await this.readFile(uploadTempPath);
            const ext = uploadFileType === 'video' ? '.mp4' : '.jpg';
            const contentType = uploadFileType === 'video' ? 'video/mp4' : 'image/jpeg';
            const fileKey = `scores/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
            const storagePath = cloud.storage.sharedPath(userId, fileKey);
            const uploaded = await cloud.storage.upload(storagePath, buffer, {
                contentType,
                cacheControl: '3600',
            });
            if (uploaded.error) {
                this.setData({ uploading: false });
                wx.showToast({ title: uploaded.error.message || '上传失败', icon: 'none' });
                return;
            }
            const { error: dbError } = await cloud.database
                .from('scores')
                .insert({
                    title: uploadTitle.trim(),
                    description: uploadDesc.trim(),
                    file_type: uploadFileType,
                    file_path: storagePath,
                    sort_order: 0,
                });
            if (dbError) {
                this.setData({ uploading: false });
                wx.showToast({ title: dbError.message || '保存失败', icon: 'none' });
                return;
            }
            this.setData({ uploading: false, showUpload: false });
            wx.showToast({ title: '曲目已上传', icon: 'success' });
            this.loadScores();
        } catch (err) {
            this.setData({ uploading: false });
            wx.showToast({ title: '上传失败', icon: 'none' });
        }
    },

    readFile(filePath) {
        return new Promise((resolve, reject) => {
            const fs = wx.getFileSystemManager();
            fs.readFile({
                filePath,
                success: (res) => resolve(res.data),
                fail: reject,
            });
        });
    },

    // 删除曲目
    deleteScore(e) {
        const id = e.currentTarget.dataset.id;
        wx.showModal({
            title: '删除曲目',
            content: '确定删除这首曲目吗？删除后学生将无法查看。',
            success: async (res) => {
                if (!res.confirm) return;
                try {
                    const { error } = await cloud.database
                        .from('scores')
                        .delete()
                        .eq('id', id);
                    if (error) {
                        wx.showToast({ title: error.message || '删除失败', icon: 'none' });
                        return;
                    }
                    wx.showToast({ title: '已删除', icon: 'success' });
                    this.loadScores();
                } catch (err) {
                    wx.showToast({ title: '删除失败', icon: 'none' });
                }
            },
        });
    },
});
