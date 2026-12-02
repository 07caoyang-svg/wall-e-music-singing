// 极简 XML 解析：虚拟支付推送是 XML，云函数不引第三方库
function decodeCdata(s) {
    return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function unescapeXml(s) {
    return s
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
}

function parseNode(str) {
    const obj = {};
    const re = /<([A-Za-z0-9_\-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g;
    let m;
    let matched = false;
    while ((m = re.exec(str)) !== null) {
        matched = true;
        const key = m[1];
        const inner = m[2];
        let value;
        if (/<[A-Za-z0-9_\-]+(?:\s[^>]*)?>/.test(inner)) {
            value = parseNode(inner);
        } else {
            value = unescapeXml(decodeCdata(inner)).trim();
        }
        if (obj[key] !== undefined) {
            if (!Array.isArray(obj[key])) obj[key] = [obj[key]];
            obj[key].push(value);
        } else {
            obj[key] = value;
        }
    }
    return matched ? obj : null;
}

/** 解析 XML 字符串，返回去掉根节点后的对象 */
function parseXml(xml) {
    if (!xml || typeof xml !== 'string') return null;
    const src = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    const root = parseNode(src);
    if (!root) return null;
    if (root.xml && typeof root.xml === 'object') return root.xml;
    return root;
}

const OK_XML = '<xml><ErrCode>0</ErrCode><ErrMsg><![CDATA[success]]></ErrMsg></xml>';
const failXml = (msg) =>
    '<xml><ErrCode>-1</ErrCode><ErrMsg><![CDATA[' + String(msg).slice(0, 100) + ']]></ErrMsg></xml>';

module.exports = { parseXml, OK_XML, failXml };
