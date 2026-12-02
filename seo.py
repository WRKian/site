# -*- coding: utf-8 -*-
"""
建站工坊 · SEO 模块（自包含，五个平台版本共用同一份）

搜索引擎收录需要的三个"机器可读入口"，全部用 Flask 路由动态生成，
不依赖静态文件，所以 Vercel / Render / 服务器 / 本地 都能直接用：

    GET /robots.txt              爬虫规则 + Sitemap 指向
    GET /sitemap.xml             站点地图（提交给各站长平台的核心文件）
    GET /<INDEXNOW_KEY>.txt      IndexNow 密钥文件（Bing / Yandex / Naver 用）

用法（必须放在最后的静态兜底路由 @app.route("/<path:filename>") 之前）：

    import seo
    seo.init(app)

可选环境变量（Vercel / Render 后台 Environment Variables 里填）：

    SITE_BASE_URL          站点正式域名，默认见 DEFAULT_BASE
    SITE_LASTMOD           站点地图里的最后更新日期，YYYY-MM-DD
    SEO_VERIFY_GOOGLE      Google Search Console 的验证串
    SEO_VERIFY_BING        Bing Webmaster 的验证串（msvalidate.01）
    SEO_VERIFY_BAIDU       百度搜索资源平台的验证串
    SEO_VERIFY_360         360 站长平台的验证串
    SEO_VERIFY_SOGOU       搜狗站长平台的验证串
    SEO_VERIFY_SHENMA      神马搜索的验证串
    SEO_VERIFY_TOUTIAO     头条搜索的验证串
"""

import os
from xml.sax.saxutils import escape as _xml_escape

# 说明：flask 只在 init() 里才 import，这样 seo_submit.py 这类脚本
# 可以单独 import 本模块拿到 URL 列表，不需要装 Flask。

# ---------------------------------------------------------------- 可改配置

# 站点正式域名（带不带结尾斜杠都行）
DEFAULT_BASE = "https://studio.workrequirement.dpdns.org"

# IndexNow 密钥：32 位十六进制，同时也是密钥文件名 <key>.txt
# 换密钥时只改这一行，重启后 /<新key>.txt 立即生效
INDEXNOW_KEY = "378851bb3c34950430e2175af256719d"

# 站点地图里要收录的页面： (路径, 更新频率, 权重)
PAGES = [
    ("/",             "weekly",  "1.0"),
    ("/dbguide.html", "monthly", "0.8"),
    ("/editor",       "monthly", "0.6"),
    ("/board.html",   "daily",   "0.5"),
]

# 不希望被抓取的路径（接口、个人中心、数据库后台）
DISALLOW = [
    "/api/",
    "/profile",
    "/dbadmin.html",
]

DEFAULT_LASTMOD = "2026-12-01"

# 各站长平台的验证 meta 名（平台给的字符串通常贴在 content 里）
_VERIFY_MAP = [
    ("SEO_VERIFY_GOOGLE",  "google-site-verification"),
    ("SEO_VERIFY_BING",    "msvalidate.01"),
    ("SEO_VERIFY_BAIDU",   "baidu-site-verification"),
    ("SEO_VERIFY_360",     "360-site-verification"),
    ("SEO_VERIFY_SOGOU",   "sogou_site_verification"),
    ("SEO_VERIFY_SHENMA",  "shenma-site-verification"),
    ("SEO_VERIFY_TOUTIAO", "bytedance-verification-code"),
]


# ---------------------------------------------------------------- 工具函数

def site_base():
    """站点根地址，去掉结尾斜杠；没配环境变量就用 DEFAULT_BASE。"""
    base = (os.environ.get("SITE_BASE_URL") or DEFAULT_BASE).strip()
    if not base:
        base = DEFAULT_BASE
    if not base.lower().startswith(("http://", "https://")):
        base = "https://" + base
    return base.rstrip("/")


def site_urls():
    """所有要收录的绝对地址，seo_submit.py 也复用这个顺序。"""
    base = site_base()
    return [base + path for path, _freq, _pri in PAGES]


def lastmod():
    val = (os.environ.get("SITE_LASTMOD") or DEFAULT_LASTMOD).strip()
    # 只接受 YYYY-MM-DD，格式不对就退回默认值，免得生成非法 XML
    parts = val.split("-")
    if len(parts) == 3 and all(p.isdigit() for p in parts) and len(parts[0]) == 4:
        return val
    return DEFAULT_LASTMOD


def verify_tags():
    """把环境变量里的验证串拼成 <meta>，由 index.html 的 {{ seo_verify|safe }} 输出。"""
    out = []
    for env_name, meta_name in _VERIFY_MAP:
        val = (os.environ.get(env_name) or "").strip()
        if not val:
            continue
        val = val.replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")
        out.append('<meta name="%s" content="%s">' % (meta_name, val))
    return Markup("") if not out else Markup("\n  ".join(out))


try:  # markupsafe 跟 Flask 一起装，正常一定在；极端环境退回普通字符串
    from markupsafe import Markup
except Exception:  # pragma: no cover
    def Markup(s):
        return s


# ---------------------------------------------------------------- 文本生成

def robots_txt():
    lines = [
        "User-agent: *",
        "Allow: /",
    ]
    lines += ["Disallow: " + p for p in DISALLOW]
    lines += [
        "",
        "# 图片 / 样式 / 脚本不拦，方便抓取渲染",
        "",
        "Sitemap: %s/sitemap.xml" % site_base(),
        "",
    ]
    return "\n".join(lines)


def sitemap_xml():
    base = site_base()
    lm = lastmod()
    rows = []
    for path, freq, pri in PAGES:
        rows.append(
            "  <url>\n"
            "    <loc>%s</loc>\n"
            "    <lastmod>%s</lastmod>\n"
            "    <changefreq>%s</changefreq>\n"
            "    <priority>%s</priority>\n"
            "  </url>" % (_xml_escape(base + path), lm, freq, pri)
        )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(rows) + "\n"
        "</urlset>\n"
    )


# ---------------------------------------------------------------- 注册路由

def _install_verify_injection(app):
    """把站长平台的验证 meta 直接塞进每个 HTML 页面的 </head> 前。

    为什么不在 index.html 里写 Jinja 占位符？因为本项目支持"直接双击
    index.html（file://）"的降级模式，那种情况下占位符会原样显示在页面顶部。
    改成响应期注入，模板保持纯净，静态打开也不会露出代码。
    """
    tags = verify_tags()
    if not tags:
        return

    @app.after_request
    def _seo_add_verify(resp):
        try:
            if resp.mimetype != "text/html" or resp.direct_passthrough:
                return resp
            html = resp.get_data(as_text=True)
            if "</head>" not in html or "site-verification" in html or "msvalidate" in html:
                return resp
            resp.set_data(html.replace("</head>", "  %s\n</head>" % tags, 1))
        except Exception:
            pass
        return resp


def init(app):
    from flask import Response

    cache = {"Cache-Control": "public, max-age=1800"}

    @app.route("/robots.txt")
    def _seo_robots():
        return Response(robots_txt(), content_type="text/plain; charset=utf-8",
                        headers=cache)

    @app.route("/sitemap.xml")
    def _seo_sitemap():
        return Response(sitemap_xml(), content_type="application/xml; charset=utf-8",
                        headers=cache)

    # IndexNow 密钥文件：文件名必须等于密钥内容，必须在 HTTPS 根路径可访问
    @app.route("/%s.txt" % INDEXNOW_KEY)
    def _seo_indexnow_key():
        return Response(INDEXNOW_KEY, content_type="text/plain; charset=utf-8",
                        headers={"Cache-Control": "public, max-age=86400"})

    # 顺手暴露一个只读信息页，方便自查（不参与收录）
    @app.route("/seo/check")
    def _seo_check():
        import json
        info = {
            "base": site_base(),
            "urls": site_urls(),
            "lastmod": lastmod(),
            "indexnowKey": INDEXNOW_KEY,
            "indexnowKeyFile": "%s/%s.txt" % (site_base(), INDEXNOW_KEY),
            "sitemap": "%s/sitemap.xml" % site_base(),
            "robots": "%s/robots.txt" % site_base(),
            "verify": [n for e, n in _VERIFY_MAP if (os.environ.get(e) or "").strip()],
        }
        return Response(json.dumps(info, ensure_ascii=False, indent=2),
                        content_type="application/json; charset=utf-8",
                        headers={"Cache-Control": "no-store"})

    # 配了 SEO_VERIFY_* 就自动往页面 </head> 里加验证 meta
    _install_verify_injection(app)

    return app
