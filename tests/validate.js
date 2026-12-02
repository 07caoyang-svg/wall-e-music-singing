// 工程静态校验：node tests/validate.js
// 检查项：JS 语法 / JSON 结构 / app.json 页面四件套 / usingComponents 路径 /
//         全部 require() 可解析 / tabBar 与 app.json 一致 / 自定义 tabBar 与 app.json 一致 /
//         WXML 中引用的事件处理函数在 Page/Component 中存在
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'references', 'miniprogram_npm', '.git', '.workbuddy', 'tests']);
let errors = [];
let checked = { js: 0, json: 0, wxml: 0, requires: 0, handlers: 0 };

function walk(dir, out) {
    for (const name of fs.readdirSync(dir)) {
        if (name.startsWith('.') || SKIP_DIRS.has(name)) continue;
        const p = path.join(dir, name);
        const st = fs.statSync(p);
        if (st.isDirectory()) walk(p, out);
        else out.push(p);
    }
    return out;
}
const files = walk(root, []);
const rel = (p) => path.relative(root, p);

// 1. JSON
for (const f of files.filter((f) => f.endsWith('.json'))) {
    try { JSON.parse(fs.readFileSync(f, 'utf8')); checked.json++; } catch (e) { errors.push(`JSON 解析失败: ${rel(f)} ${e.message}`); }
}

// 2. JS 语法 + require 路径
for (const f of files.filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(f, 'utf8');
    try { new Function('require', 'getApp', 'Page', 'Component', 'App', 'wx', 'getCurrentPages', src); checked.js++; } catch (e) { errors.push(`JS 语法错误: ${rel(f)} ${e.message}`); }
    const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    while ((m = re.exec(src))) {
        const spec = m[1];
        if (!spec.startsWith('.') && !spec.startsWith('/')) continue; // npm 包（miniprogram_npm 由工具构建）
        const base = spec.startsWith('/') ? path.join(root, spec) : path.resolve(path.dirname(f), spec);
        const candidates = [base, base + '.js', path.join(base, 'index.js')];
        if (!candidates.some((c) => fs.existsSync(c) && fs.statSync(c).isFile())) {
            errors.push(`require 路径不存在: ${rel(f)} → ${spec}`);
        }
        checked.requires++;
    }
}

// 3. app.json 页面四件套 + tabBar 一致
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
for (const page of app.pages) {
    for (const ext of ['js', 'wxml', 'json', 'wxss']) {
        const p = path.join(root, `${page}.${ext}`);
        if (!fs.existsSync(p)) errors.push(`页面缺文件: ${page}.${ext}`);
    }
}
for (const item of (app.tabBar && app.tabBar.list) || []) {
    if (!app.pages.includes(item.pagePath)) errors.push(`tabBar 页面不在 pages 中: ${item.pagePath}`);
}
const ctb = fs.readFileSync(path.join(root, 'custom-tab-bar/index.js'), 'utf8');
const ctbPaths = Array.from(ctb.matchAll(/pagePath:\s*'\/([^']+)'/g)).map((m) => m[1]);
const appTabPaths = ((app.tabBar && app.tabBar.list) || []).map((i) => i.pagePath);
if (JSON.stringify(ctbPaths) !== JSON.stringify(appTabPaths)) errors.push(`自定义 tabBar 与 app.json 不一致: ${JSON.stringify(ctbPaths)} vs ${JSON.stringify(appTabPaths)}`);
// 各 tab 页 selected 索引与位置一致
appTabPaths.forEach((p, idx) => {
    const src = fs.readFileSync(path.join(root, p + '.js'), 'utf8');
    const m = /setData\(\{\s*selected:\s*(\d)\s*\}\)/.exec(src);
    if (!m) errors.push(`tab 页未同步 selected: ${p}`);
    else if (Number(m[1]) !== idx) errors.push(`tab 页 selected 索引错误: ${p} 期望 ${idx} 实际 ${m[1]}`);
});

// 4. usingComponents 路径 + WXML 事件处理函数存在
for (const f of files.filter((f) => f.endsWith('.json') && (f.includes('/pages/') || f.includes('/components/')))) {
    const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const [tag, comp] of Object.entries(cfg.usingComponents || {})) {
        const base = comp.startsWith('/') ? path.join(root, comp) : path.resolve(path.dirname(f), comp);
        if (!fs.existsSync(base + '.js') || !fs.existsSync(base + '.wxml')) errors.push(`组件路径不存在: ${rel(f)} → ${tag}: ${comp}`);
    }
    const wxml = f.replace(/\.json$/, '.wxml');
    const js = f.replace(/\.json$/, '.js');
    if (fs.existsSync(wxml) && fs.existsSync(js)) {
        checked.wxml++;
        const w = fs.readFileSync(wxml, 'utf8');
        const j = fs.readFileSync(js, 'utf8');
        const handlers = new Set(Array.from(w.matchAll(/\b(?:bind|catch)(?::)?[a-z]+="([A-Za-z_$][\w$]*)"/g)).map((m) => m[1]));
        const ignore = new Set(['true', 'false']);
        for (const h of handlers) {
            if (ignore.has(h)) continue;
            checked.handlers++;
            const defined = new RegExp(`(^|[\\s,{])${h}\\s*\\(`, 'm').test(j) || new RegExp(`^\\s*${h}\\s*:`, 'm').test(j);
            if (!defined) errors.push(`WXML 事件无处理函数: ${rel(wxml)} → ${h}`);
        }
    }
}

// 5. packOptions 忽略目录存在性（避免误把 references 打进包）
const pc = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json'), 'utf8'));
const ignored = (pc.packOptions && pc.packOptions.ignore || []).map((i) => i.value);
for (const must of ['references', 'tests', 'node_modules']) {
    if (!ignored.includes(must)) errors.push(`packOptions 未忽略: ${must}`);
}

console.log(`检查: JS ${checked.js} · JSON ${checked.json} · WXML ${checked.wxml} · require ${checked.requires} · 事件处理 ${checked.handlers}`);
if (errors.length) {
    console.log(`FAIL  ${errors.length} 个问题`);
    errors.forEach((e) => console.log('  ✗ ' + e));
    process.exit(1);
}
console.log('PASS  静态校验全部通过');
