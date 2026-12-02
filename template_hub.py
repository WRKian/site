# -*- coding: utf-8 -*-
"""模板广场：把用户存下来的页面公开出来，让所有人都能看到、直接套用。

和 app.py 里的 Template（私有模板，只有作者自己看得见）是两套东西：

- 这里存的是**公开模板**，不需要登录就能浏览，点一下就能载入编辑器；
- 单独一张表 _wr_tpl_hub（下划线前缀，站长后台的数据表列表会忽略它），不改动原有 Template 模型，老库不用迁移；
- 列表接口不返回模板正文（data），只有点「使用」时才拉详情，列表很轻；
- 五个部署平台（local / vercel / server / render / platform / koyeb）共用同一份文件。

注册方式（app.py 里，放在静态兜底路由之前）：
    import template_hub as _tpl_hub
    _tpl_hub.init(app, db)
"""
import json
import secrets
import time

from flask import jsonify, request
from flask_login import current_user
from sqlalchemy import text as sa_text

TABLE = "_wr_tpl_hub"
MAX_DATA = 1200000          # 单个模板正文上限（字节）：约 1.2MB，够放 3~6 张压缩过的图
MAX_PER_USER = 30           # 每人最多发布多少个，防止刷屏
MAX_NAME = 60
MAX_DESC = 240
MAX_TAGS = 60

_db = None
_ready = False
_hits = {}


# ---------------------------------------------------------------- 基础
def _ensure():
    """表按需创建，老库不需要迁移脚本；并发首次创建撞车时下次再试。"""
    global _ready
    if _ready:
        return
    try:
        with _db.engine.begin() as conn:
            conn.execute(sa_text(
                "CREATE TABLE IF NOT EXISTS " + TABLE + " ("
                "id VARCHAR(40) PRIMARY KEY,"
                "owner_id VARCHAR(64),"
                "author VARCHAR(60),"
                "name VARCHAR(60) NOT NULL,"
                "descr VARCHAR(240),"
                "category VARCHAR(30),"
                "emoji VARCHAR(8),"
                "color VARCHAR(16),"
                "tags VARCHAR(160),"
                "data TEXT,"
                "uses INTEGER DEFAULT 0,"
                "status VARCHAR(12) DEFAULT 'public',"
                "created_at BIGINT,"
                "updated_at BIGINT)"))
            conn.execute(sa_text(
                "CREATE INDEX IF NOT EXISTS _wr_tpl_hub_idx ON " + TABLE + " (status, created_at)"))
        _ready = True
    except Exception:
        pass


def _ok(**kw):
    return jsonify(dict(ok=True, **kw))


def _fail(msg, code=400):
    return jsonify(ok=False, msg=msg), code


def _body():
    d = request.get_json(silent=True)
    return d if isinstance(d, dict) else {}


def _clip(v, n):
    return str(v or "").strip()[:n]


def _ip():
    fwd = request.headers.get("X-Forwarded-For", "")
    return (fwd.split(",")[0].strip() if fwd else "") or request.remote_addr or "?"


def _rate(tag, limit=60, win=60):
    """公开接口的简易限流：单机内存计数，超了就让对方慢一点。"""
    key = tag + ":" + _ip()
    now = time.time()
    if len(_hits) > 4000:
        _hits.clear()
    b = _hits.get(key)
    if not b or now - b[0] > win:
        _hits[key] = [now, 1]
        return True
    if b[1] >= limit:
        return False
    b[1] += 1
    return True


def _user():
    u = current_user
    if not getattr(u, "is_authenticated", False):
        return None
    return u


def _meta(row):
    """列表里的一行：不带 data。"""
    tags = [t for t in str(row[7] or "").split(",") if t]
    return {
        "id": row[0], "author": row[1] or "", "name": row[2] or "",
        "desc": row[3] or "", "category": row[4] or "其他",
        "emoji": row[5] or "✦", "color": row[6] or "#2563eb",
        "tags": tags, "uses": int(row[8] or 0), "createdAt": int(row[9] or 0),
    }


# ---------------------------------------------------------------- 路由
def init(app, db):
    global _db
    _db = db

    @app.route("/api/tpl-hub")
    def _hub_list():
        if not _rate("hub-list", 90):
            return _fail("请求太频繁，稍后再试", 429)
        _ensure()
        q = _clip(request.args.get("q"), 40)
        cat = _clip(request.args.get("cat"), 20)
        sort = request.args.get("sort") or "new"
        try:
            limit = max(1, min(60, int(request.args.get("limit") or 24)))
        except Exception:
            limit = 24
        try:
            offset = max(0, min(5000, int(request.args.get("offset") or 0)))
        except Exception:
            offset = 0

        sql = ("SELECT id, author, name, descr, category, emoji, color, tags, uses, created_at "
               "FROM " + TABLE + " WHERE status = :st")
        args = {"st": "public", "lim": limit, "off": offset}
        if cat:
            sql += " AND category = :cat"
            args["cat"] = cat
        if q:
            sql += " AND (name LIKE :q OR descr LIKE :q OR tags LIKE :q)"
            args["q"] = "%" + q.replace("%", "").replace("_", "") + "%"
        sql += " ORDER BY uses DESC, created_at DESC" if sort == "hot" else " ORDER BY created_at DESC"
        sql += " LIMIT :lim OFFSET :off"

        try:
            with _db.engine.connect() as conn:
                rows = conn.execute(sa_text(sql), args).fetchall()
                total = conn.execute(
                    sa_text("SELECT COUNT(*) FROM " + TABLE + " WHERE status = 'public'"),
                ).scalar()
        except Exception:
            return _fail("模板广场暂时不可用", 503)

        resp = _ok(items=[_meta(r) for r in rows], total=int(total or 0))
        resp.headers["Cache-Control"] = "public, max-age=30"
        return resp

    @app.route("/api/tpl-hub/mine")
    def _hub_mine():
        u = _user()
        if not u:
            return _fail("请先登录", 401)
        _ensure()
        try:
            with _db.engine.connect() as conn:
                rows = conn.execute(
                    sa_text("SELECT id, author, name, descr, category, emoji, color, tags, uses, created_at "
                            "FROM " + TABLE + " WHERE owner_id = :o ORDER BY created_at DESC LIMIT 60"),
                    {"o": str(u.id)}).fetchall()
        except Exception:
            return _fail("读取失败", 503)
        return _ok(items=[_meta(r) for r in rows])

    @app.route("/api/tpl-hub/<tid>")
    def _hub_one(tid):
        if not _rate("hub-one", 60):
            return _fail("请求太频繁，稍后再试", 429)
        _ensure()
        try:
            with _db.engine.begin() as conn:
                row = conn.execute(
                    sa_text("SELECT id, owner_id, author, name, descr, category, emoji, color, tags, uses, "
                            "data, status, created_at FROM " + TABLE + " WHERE id = :id"),
                    {"id": str(tid)[:40]}).fetchone()
                if not row:
                    return _fail("模板不存在或已下架", 404)
                if (row[11] or "public") != "public":
                    u = _user()
                    if not u or str(u.id) != str(row[1]):
                        return _fail("模板已下架", 404)
                conn.execute(sa_text("UPDATE " + TABLE + " SET uses = uses + 1 WHERE id = :id"),
                             {"id": row[0]})
        except Exception:
            return _fail("读取失败", 503)
        try:
            data = json.loads(row[10] or "{}")
        except Exception:
            data = {}
        item = _meta((row[0], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[12]))
        item["data"] = data
        item["uses"] = int(row[9] or 0) + 1
        return _ok(item=item)

    @app.route("/api/tpl-hub", methods=["POST"])
    def _hub_publish():
        u = _user()
        if not u:
            return _fail("请先登录再发布模板", 401)
        _ensure()
        d = _body()
        data = d.get("data")
        if not isinstance(data, dict) or not isinstance(data.get("blocks"), list) or not data.get("blocks"):
            return _fail("模板内容为空，先搭好页面再发布")
        try:
            raw = json.dumps(data, ensure_ascii=False)
        except Exception:
            return _fail("模板数据无法序列化")
        size = len(raw.encode("utf-8"))
        if size > MAX_DATA:
            return _fail("模板有 %.1fMB，超过 1.2MB 上限；先删掉几张图片再发布" % (size / 1048576.0), 413)

        name = _clip(d.get("name"), MAX_NAME) or "未命名模板"
        desc = _clip(d.get("desc"), MAX_DESC)
        cat = _clip(d.get("category"), 20) or "其他"
        emoji = _clip(d.get("emoji"), 8) or "✦"
        color = _clip(d.get("color"), 16) or "#2563eb"
        tags = ",".join([t.strip() for t in str(d.get("tags") or "").split(",") if t.strip()][:6])[:160]
        author = _clip(getattr(u, "name", "") or getattr(u, "email", ""), 40) or "匿名"

        now = int(time.time() * 1000)
        tid = "h" + secrets.token_hex(9)
        try:
            with _db.engine.begin() as conn:
                n = conn.execute(sa_text("SELECT COUNT(*) FROM " + TABLE + " WHERE owner_id = :o"),
                                 {"o": str(u.id)}).scalar()
                if int(n or 0) >= MAX_PER_USER:
                    return _fail("你已发布 %d 个模板，先删掉一些再发" % MAX_PER_USER)
                conn.execute(sa_text(
                    "INSERT INTO " + TABLE + " (id, owner_id, author, name, descr, category, emoji, color, "
                    "tags, data, uses, status, created_at, updated_at) "
                    "VALUES (:id, :o, :au, :n, :d, :c, :e, :co, :tg, :da, 0, 'public', :t, :t)"),
                    {"id": tid, "o": str(u.id), "au": author, "n": name, "d": desc, "c": cat,
                     "e": emoji, "co": color, "tg": tags, "da": raw, "t": now})
        except Exception:
            return _fail("发布失败，稍后再试", 503)
        return _ok(id=tid)

    @app.route("/api/tpl-hub/<tid>/status", methods=["POST"])
    def _hub_status(tid):
        u = _user()
        if not u:
            return _fail("请先登录", 401)
        _ensure()
        st = "public" if (_body().get("status") or "") == "public" else "private"
        try:
            with _db.engine.begin() as conn:
                row = conn.execute(sa_text("SELECT owner_id FROM " + TABLE + " WHERE id = :id"),
                                   {"id": str(tid)[:40]}).fetchone()
                if not row:
                    return _fail("模板不存在", 404)
                if str(row[0]) != str(u.id) and not getattr(u, "is_admin", False):
                    return _fail("只能改自己的模板", 403)
                conn.execute(sa_text("UPDATE " + TABLE + " SET status = :s, updated_at = :t WHERE id = :id"),
                             {"s": st, "t": int(time.time() * 1000), "id": str(tid)[:40]})
        except Exception:
            return _fail("操作失败", 503)
        return _ok(status=st)

    @app.route("/api/tpl-hub/<tid>", methods=["DELETE"])
    def _hub_del(tid):
        u = _user()
        if not u:
            return _fail("请先登录", 401)
        _ensure()
        try:
            with _db.engine.begin() as conn:
                row = conn.execute(sa_text("SELECT owner_id FROM " + TABLE + " WHERE id = :id"),
                                   {"id": str(tid)[:40]}).fetchone()
                if not row:
                    return _fail("模板不存在", 404)
                if str(row[0]) != str(u.id) and not getattr(u, "is_admin", False):
                    return _fail("只能删自己的模板", 403)
                conn.execute(sa_text("DELETE FROM " + TABLE + " WHERE id = :id"), {"id": str(tid)[:40]})
        except Exception:
            return _fail("删除失败", 503)
        return _ok()

    return app
