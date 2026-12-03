# -*- coding: utf-8 -*-
"""项目级数据空间：每个建站项目自己的数据库 + 数据接口 + 可导出的独立后端。

和站长专用的 /admin/db（整站数据库管理）是两套东西：

- 这里的每一张表都归属于某个项目（Project），只有项目所有者能建、能改、能删；
- 物理表名带项目前缀（pd_<项目>_<表名>），不占用平台自己的表，也不会和别人的表撞名；
- 公开读写接口是 /p/<项目id>/api/data/<表名>?key=...，导出的页面直接 fetch 就能用；
- 打包导出时会生成一个能独立部署的 Flask + SQLite 后端，用户把网站放到自己服务器上，
  数据就完全在自己手里，不依赖建站平台。

注册方式（app.py 末尾）：
    import project_data
    project_data.init(app, db=db, Project=Project, ...)
"""
import hashlib
import io
import json
import os
import re
import secrets
import time
import zipfile

from flask import Response, request, send_file
from flask_login import current_user
from sqlalchemy import inspect as sa_inspect
from sqlalchemy import text as sa_text

# 元数据表：记录「哪个项目有哪些表、密钥是什么」。下划线前缀让站长后台的数据表列表忽略它。
META = "_wr_project_data"
TABLE_RE = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
COL_RE = re.compile(r"^[a-z][a-z0-9_]{0,40}$")
TYPES = {
    "integer": "INTEGER", "text": "TEXT", "real": "REAL", "numeric": "NUMERIC",
    "blob": "BLOB", "boolean": "BOOLEAN", "datetime": "DATETIME", "date": "DATE",
}

_db = None
_Project = None
_ok = None
_fail = None
_body = None
_now_ms = None
_q = None
_short_err = None
_rate_ok = None
_db_token = None
_READY = False

# ---------------------------------------------------------------- 项目会员
# 每个项目一套独立的会员体系：同一个邮箱在不同项目里是不同账号，互不影响。
AUTH_USERS = "_wr_pd_users"
AUTH_SESS = "_wr_pd_sessions"
PWD_ITER = 200000
ACCESS_OK = ("key", "public", "login", "owner")
EMAIL_RE = re.compile(r"^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,20}$")
_LOCK_MS = 10 * 60 * 1000


def _hash_pwd(pwd, salt=None):
    salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", pwd.encode("utf-8"), salt.encode("utf-8"), PWD_ITER)
    return "pbkdf2$%d$%s$%s" % (PWD_ITER, salt, dk.hex())


def _check_pwd(pwd, packed):
    try:
        algo, iters, salt, digest = str(packed or "").split("$")
        if algo != "pbkdf2":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", pwd.encode("utf-8"), salt.encode("utf-8"), int(iters))
        return secrets.compare_digest(dk.hex(), digest)
    except Exception:
        return False


def _ck(pid):
    """cookie 名带项目前缀，多个项目的登录态互不覆盖。"""
    return "wr_" + (re.sub(r"[^a-z0-9]", "", str(pid).lower())[:8] or "p") + "_s"


def _is_https():
    return bool(request.is_secure or
                (request.headers.get("X-Forwarded-Proto") or "").lower() == "https")


def _same_origin():
    """写操作校验来源：跨站表单拿不到 JSON，再叠一层 Origin 检查。"""
    org = request.headers.get("Origin") or ""
    if not org:
        return True
    try:
        host = org.split("://", 1)[1].split("/")[0]
    except Exception:
        return False
    return host == (request.host or "")


def _sess_kill(token):
    if not token:
        return
    try:
        with _db.engine.begin() as conn:
            conn.execute(sa_text("DELETE FROM " + _q(AUTH_SESS) + " WHERE token = :t"), {"t": token})
    except Exception:
        pass


def _sess_new(pid, uid, days=30):
    token = secrets.token_urlsafe(32)
    now = _now_ms()
    _ensure()
    with _db.engine.begin() as conn:
        conn.execute(sa_text("DELETE FROM " + _q(AUTH_SESS) + " WHERE expires_at < :n"), {"n": now})
        conn.execute(sa_text(
            "INSERT INTO " + _q(AUTH_SESS) +
            " (token, pid, uid, created_at, expires_at, ip, ua)"
            " VALUES (:t, :p, :u, :c, :e, :i, :a)"),
            {"t": token, "p": pid, "u": uid, "c": now, "e": now + int(days) * 86400000,
             "i": (request.headers.get("X-Forwarded-For") or request.remote_addr or "")[:60],
             "a": (request.headers.get("User-Agent") or "")[:110]})
    return token


def _uid_of(pid):
    # 跨域页面拿不到 cookie（SameSite），所以同时支持 Authorization 风格的请求头
    token = request.headers.get("X-Auth-Token") or request.cookies.get(_ck(pid)) or ""
    if len(token) < 20:
        return None
    _ensure()
    try:
        with _db.engine.connect() as conn:
            row = conn.execute(sa_text(
                "SELECT uid, expires_at FROM " + _q(AUTH_SESS) +
                " WHERE token = :t AND pid = :p"), {"t": token, "p": pid}).fetchone()
    except Exception:
        return None
    if not row:
        return None
    if int(row[1] or 0) < _now_ms():
        _sess_kill(token)
        return None
    return str(row[0])


def _member(pid, uid=None):
    uid = uid or _uid_of(pid)
    if not uid:
        return None
    _ensure()
    try:
        with _db.engine.connect() as conn:
            row = conn.execute(sa_text(
                "SELECT uid, email, name, role, created_at, last_login FROM " + _q(AUTH_USERS) +
                " WHERE pid = :p AND uid = :u AND status = 'active'"),
                {"p": pid, "u": uid}).fetchone()
    except Exception:
        return None
    if not row:
        return None
    return {"id": row[0], "email": row[1], "name": row[2], "role": row[3] or "user",
            "created_at": row[4], "last_login": row[5]}


def _cookie(resp, pid, token, days=30):
    resp.set_cookie(_ck(pid), token, max_age=int(days) * 86400, path="/p/" + str(pid),
                    httponly=True, samesite="Lax", secure=_is_https())
    return resp


def _find_user(pid, email):
    _ensure()
    try:
        with _db.engine.connect() as conn:
            return conn.execute(sa_text(
                "SELECT uid, email, name, pass_hash, status, tries, locked_until FROM " + _q(AUTH_USERS) +
                " WHERE pid = :p AND email = :e"), {"p": pid, "e": email}).fetchone()
    except Exception:
        return None


def _acc(m, key, default="key"):
    v = str(m.get(key) or default).strip().lower()
    return v if v in ACCESS_OK else default


def _owner_field(m, cols):
    f = str(m.get("owner_field") or "").strip().lower()
    if f and f in cols:
        return f
    return "user_id" if "user_id" in cols else ""


def _key_ok(m):
    token = str(m.get("token") or "")
    key = request.args.get("key") or request.headers.get("X-Api-Key") or ""
    return bool(token and key and secrets.compare_digest(token, str(key)))


def _perm(pid, m, write=False):
    """返回 (uid, 错误文案, HTTP 码)。uid 可能是 None（公开接口的匿名访问）。"""
    if _key_ok(m):
        return _uid_of(pid), "", 0
    acc = _acc(m, "waccess" if write else "access")
    if acc == "key":
        return None, ("这张表只接受带密钥的写入" if write else "这张表需要接口密钥"), 401
    uid = _uid_of(pid)
    if acc in ("login", "owner") and not uid:
        return None, "请先登录", 401
    return uid, "", 0


# ---------------------------------------------------------------- 基础设施
def _ensure():
    """元数据表按需建，兼容已有数据库，不需要迁移脚本。"""
    global _READY
    if _READY:
        return
    try:
        with _db.engine.begin() as conn:
            conn.execute(sa_text(
                "CREATE TABLE IF NOT EXISTS " + _q(META) + " ("
                "pid VARCHAR(64) NOT NULL, "
                "name VARCHAR(41) NOT NULL, "
                "tbl VARCHAR(64) NOT NULL, "
                "schema_json TEXT, "
                "token VARCHAR(64), "
                "methods VARCHAR(32) DEFAULT 'GET,POST', "
                "created_at BIGINT, "
                "hits INTEGER DEFAULT 0, "
                "last_at BIGINT, "
                "PRIMARY KEY (pid, name))"))
        # 老库升级：权限三列是按需加的，不用手工迁移
        for col, ddl in (("access", "VARCHAR(12) DEFAULT 'key'"),
                         ("waccess", "VARCHAR(12) DEFAULT 'key'"),
                         ("owner_field", "VARCHAR(41) DEFAULT ''")):
            try:
                with _db.engine.begin() as conn:
                    conn.execute(sa_text("ALTER TABLE " + _q(META) + " ADD COLUMN " + col + " " + ddl))
            except Exception:
                pass
        # 项目会员：账号与会话。两张表都用 pid 隔离，跨项目互不可见。
        with _db.engine.begin() as conn:
            conn.execute(sa_text(
                "CREATE TABLE IF NOT EXISTS " + _q(AUTH_USERS) + " ("
                "pid VARCHAR(64) NOT NULL, "
                "uid VARCHAR(32) NOT NULL, "
                "email VARCHAR(160) NOT NULL, "
                "name VARCHAR(40) NOT NULL, "
                "pass_hash VARCHAR(255) NOT NULL, "
                "role VARCHAR(16) DEFAULT 'user', "
                "status VARCHAR(16) DEFAULT 'active', "
                "created_at BIGINT, "
                "last_login BIGINT DEFAULT 0, "
                "tries INTEGER DEFAULT 0, "
                "locked_until BIGINT DEFAULT 0, "
                "PRIMARY KEY (pid, uid))"))
            conn.execute(sa_text(
                "CREATE TABLE IF NOT EXISTS " + _q(AUTH_SESS) + " ("
                "token VARCHAR(64) PRIMARY KEY, "
                "pid VARCHAR(64) NOT NULL, "
                "uid VARCHAR(32) NOT NULL, "
                "created_at BIGINT, "
                "expires_at BIGINT, "
                "ip VARCHAR(64), "
                "ua VARCHAR(120))"))
        _READY = True
    except Exception:
        # 并发首次创建时可能撞上「已存在」，下一轮自然会成功
        pass


def _tbl_name(pid, name):
    """项目 id + 逻辑表名 -> 物理表名。只保留安全字符，长度压在 60 以内。"""
    core = re.sub(r"[^a-z0-9]", "", str(pid).lower())[:14]
    return ("pd_%s_%s" % (core, name))[:60]


def _project(pid):
    try:
        return _db.session.get(_Project, pid)
    except Exception:
        return None


def _guard(pid):
    """管理类接口：必须登录，且必须是这个项目的所有者。"""
    if not getattr(current_user, "is_authenticated", False):
        return _fail("请先登录，再管理项目的数据", 401)
    p = _project(pid)
    if p is None:
        return _fail("项目不存在", 404)
    if str(p.owner_id) != str(getattr(current_user, "id", "")):
        return _fail("只能管理自己项目的数据", 403)
    return p


def _meta(pid, name=None):
    _ensure()
    sql = "SELECT * FROM " + _q(META) + " WHERE pid = :p"
    params = {"p": pid}
    if name is not None:
        sql += " AND name = :n"
        params["n"] = name
    try:
        with _db.engine.connect() as conn:
            rows = conn.execute(sa_text(sql + " ORDER BY created_at"), params).fetchall()
    except Exception:
        return []
    return [dict(r._mapping) for r in rows]


def _meta_one(pid, name):
    rows = _meta(pid, name)
    return rows[0] if rows else None


def _save_meta(pid, name, tbl, schema, token=None, methods="GET,POST",
               access=None, waccess=None, owner_field=None):
    _ensure()
    old = _meta_one(pid, name) or {}
    now = _now_ms()
    acc = access if access is not None else (old.get("access") or "key")
    wacc = waccess if waccess is not None else (old.get("waccess") or "key")
    own = owner_field if owner_field is not None else (old.get("owner_field") or "")
    with _db.engine.begin() as conn:
        if old:
            conn.execute(sa_text(
                "UPDATE " + _q(META) + " SET tbl = :t, schema_json = :s, token = :k, methods = :m,"
                " access = :a, waccess = :w, owner_field = :o"
                " WHERE pid = :p AND name = :n"),
                {"t": tbl, "s": json.dumps(schema, ensure_ascii=False),
                 "k": token if token is not None else old.get("token"),
                 "m": methods, "a": acc, "w": wacc, "o": own, "p": pid, "n": name})
        else:
            conn.execute(sa_text(
                "INSERT INTO " + _q(META) +
                " (pid, name, tbl, schema_json, token, methods, created_at, hits, access, waccess, owner_field)"
                " VALUES (:p, :n, :t, :s, :k, :m, :c, 0, :a, :w, :o)"),
                {"p": pid, "n": name, "t": tbl, "s": json.dumps(schema, ensure_ascii=False),
                 "k": token, "m": methods, "c": now, "a": acc, "w": wacc, "o": own})
    return _meta_one(pid, name)


def _drop_meta(pid, name):
    _ensure()
    with _db.engine.begin() as conn:
        conn.execute(sa_text("DELETE FROM " + _q(META) + " WHERE pid = :p AND name = :n"),
                     {"p": pid, "n": name})


def _columns(tbl):
    insp = sa_inspect(_db.engine)
    cols = []
    for c in insp.get_columns(tbl):
        cols.append({
            "name": c.get("name"),
            "type": str(c.get("type")),
            "nullable": bool(c.get("nullable", True)),
            "default": None if c.get("default") is None else str(c.get("default")),
            "pk": False,
        })
    try:
        pk = list(insp.get_pk_constraint(tbl).get("constrained_columns") or [])
    except Exception:
        pk = []
    for c in cols:
        c["pk"] = c["name"] in pk
    return cols, pk


def _count(tbl):
    try:
        with _db.engine.connect() as conn:
            return int(conn.execute(sa_text("SELECT COUNT(*) FROM " + _q(tbl))).scalar() or 0)
    except Exception:
        return -1


def _jsonable(v):
    """导出用：把时间 / 二进制 / Decimal 变成能塞进 JSON 的值。"""
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    if isinstance(v, (bytes, bytearray, memoryview)):
        try:
            return bytes(v).decode("utf-8")
        except Exception:
            return bytes(v).hex()
    try:
        return v.isoformat()
    except Exception:
        return str(v)


def _default_sql(raw):
    s = str(raw if raw is not None else "").strip()
    if not s:
        return ""
    if len(s) > 120 or re.search(r"[;\x00]|--|/\*", s):
        raise ValueError("默认值里有非法字符（分号 / 注释符）")
    up = s.upper()
    if up in ("NULL", "CURRENT_TIMESTAMP", "CURRENT_DATE", "CURRENT_TIME"):
        return " DEFAULT " + up
    if re.match(r"^-?\d+(\.\d+)?$", s):
        return " DEFAULT " + s
    core = s
    if len(core) >= 2 and core[0] == "'" and core[-1] == "'":
        core = core[1:-1]
    return " DEFAULT '" + core.replace("'", "''") + "'"


def _collect_schema(cols, dialect, auto_pk=True):
    """把前端传来的字段定义规范化，顺手校验。auto_pk=False 用于「给已有表加字段」。"""
    if not isinstance(cols, list) or not cols:
        raise ValueError("至少需要一个字段")
    if len(cols) > 40:
        raise ValueError("字段最多 40 个")
    out, seen, pk_count = [], set(), 0
    for spec in cols:
        if not isinstance(spec, dict):
            raise ValueError("字段定义格式不正确")
        name = str(spec.get("name") or "").strip().lower()
        if not COL_RE.match(name):
            raise ValueError("字段名「%s」不合法：小写字母开头，只能用字母、数字、下划线" % (name or "空"))
        if name in seen:
            raise ValueError("字段「%s」重复了" % name)
        seen.add(name)
        ctype = str(spec.get("type") or "text").strip().lower()
        if ctype not in TYPES:
            raise ValueError("字段「%s」的类型不支持" % name)
        is_pk = bool(spec.get("pk"))
        if is_pk:
            pk_count += 1
        out.append({
            "name": name, "type": ctype,
            "pk": is_pk,
            "auto": bool(spec.get("auto") or (is_pk and ctype == "integer")),
            "notnull": bool(spec.get("notnull")) and not is_pk,
            "default": str(spec.get("default") or "").strip(),
            "unique": bool(spec.get("unique")) and not is_pk,
        })
    if pk_count > 1:
        raise ValueError("只能有一个主键字段")
    if not pk_count and auto_pk:
        out.insert(0, {"name": "id", "type": "integer", "pk": True, "auto": True,
                       "notnull": False, "default": "", "unique": False})
    return out


def _col_sql(c, dialect):
    ctype = TYPES.get(c.get("type"), "TEXT")
    # PostgreSQL 没有 BLOB / DATETIME：二进制用 BYTEA，时间用 TIMESTAMP。
    # 模板里的 created_at 默认 CURRENT_TIMESTAMP，之前会把整张表的建表语句带崩。
    if dialect == "postgresql":
        if c.get("type") == "blob":
            ctype = "BYTEA"
        elif c.get("type") == "datetime":
            ctype = "TIMESTAMP"
    sql = _q(c["name"]) + " " + ctype
    if c.get("pk"):
        sql += " PRIMARY KEY"
        if c.get("auto") and TYPES.get(c.get("type")) == "INTEGER":
            # PostgreSQL 没有 AUTOINCREMENT，用 SERIAL 一样的自增序列
            if dialect == "sqlite":
                sql += " AUTOINCREMENT"
            elif dialect == "postgresql":
                sql = _q(c["name"]) + " SERIAL PRIMARY KEY"
        return sql
    if c.get("notnull"):
        sql += " NOT NULL"
    sql += _default_sql(c.get("default"))
    if c.get("unique"):
        sql += " UNIQUE"
    return sql


def _ddl_for(tbl, schema, dialect):
    parts = [_col_sql(c, dialect) for c in schema]
    return "CREATE TABLE " + _q(tbl) + " (\n  " + ",\n  ".join(parts) + "\n)"


def _payload_values(body, cols):
    vals = {}
    for k, v in body.items():
        if k not in cols:
            continue
        if isinstance(v, (dict, list)):
            vals[k] = json.dumps(v, ensure_ascii=False)
        elif isinstance(v, bool):
            vals[k] = 1 if v else 0
        elif v is None or isinstance(v, (int, float, str)):
            vals[k] = v
        else:
            vals[k] = str(v)
    return vals


def _row_key(raw):
    """前端传来的主键 JSON -> dict，只保留标量。"""
    if isinstance(raw, dict):
        return {str(k): v for k, v in raw.items() if isinstance(v, (str, int, float, bool))}
    return {}


# ---------------------------------------------------------------- 数据读写
def _rows_page(tbl, page, size):
    info_cols, pk = _columns(tbl)
    cols = [c["name"] for c in info_cols]
    order = pk[0] if pk else (cols[0] if cols else "")
    total = _count(tbl)
    rows = []
    if cols:
        sql = "SELECT * FROM " + _q(tbl)
        if order:
            sql += " ORDER BY " + _q(order) + " DESC"
        sql += " LIMIT :_l OFFSET :_o"
        try:
            with _db.engine.connect() as conn:
                res = conn.execute(sa_text(sql), {"_l": size, "_o": max(0, (page - 1) * size)})
                keys = list(res.keys())
                rows = [{k: _jsonable(v) for k, v in zip(keys, r)} for r in res.fetchall()]
        except Exception as err:
            return None, None, None, _short_err(err)
    return {"columns": info_cols, "pk": pk, "rows": rows, "total": total}, cols, pk, ""


def _insert_row(tbl, values):
    keys = list(values.keys())
    with _db.engine.begin() as conn:
        conn.execute(sa_text(
            "INSERT INTO " + _q(tbl) + " (" + ", ".join(_q(k) for k in keys) + ") VALUES (" +
            ", ".join(":" + k for k in keys) + ")"), values)


def _update_row(tbl, key, values):
    sets = ", ".join(_q(k) + " = :v_" + k for k in values)
    where = " AND ".join(_q(k) + " = :k_" + k for k in key)
    params = {"v_" + k: v for k, v in values.items()}
    params.update({"k_" + k: v for k, v in key.items()})
    with _db.engine.begin() as conn:
        res = conn.execute(sa_text("UPDATE " + _q(tbl) + " SET " + sets + " WHERE " + where), params)
        return int(res.rowcount or 0)


def _delete_row(tbl, key):
    where = " AND ".join(_q(k) + " = :k_" + k for k in key)
    with _db.engine.begin() as conn:
        res = conn.execute(sa_text("DELETE FROM " + _q(tbl) + " WHERE " + where),
                           {"k_" + k: v for k, v in key.items()})
        return int(res.rowcount or 0)


# ---------------------------------------------------------------- 路由
def init(app, db, Project, ok, fail, body, now_ms, q, short_err, rate_ok, db_token):
    global _db, _Project, _ok, _fail, _body, _now_ms, _q, _short_err, _rate_ok, _db_token
    _db, _Project, _ok, _fail, _body = db, Project, ok, fail, body
    _now_ms, _q, _short_err, _rate_ok, _db_token = now_ms, q, short_err, rate_ok, db_token

    # ---------------- 管理：概览 ----------------
    @app.route("/p/<pid>/api/db/overview")
    def pdb_overview(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        tables = []
        for m in _meta(pid):
            tables.append({
                "name": m["name"], "rows": _count(m["tbl"]),
                "columns": len(json.loads(m.get("schema_json") or "[]")),
                "api": bool(m.get("token")), "methods": m.get("methods") or "",
                "access": m.get("access") or "key", "waccess": m.get("waccess") or "key",
                "owner_field": m.get("owner_field") or "",
            })
        engine = _db.engine.dialect.name
        version = ""
        try:
            with _db.engine.connect() as conn:
                if engine == "sqlite":
                    version = "SQLite " + str(conn.execute(sa_text("select sqlite_version()")).scalar())
                else:
                    version = str(conn.execute(sa_text("select version()")).scalar() or "").split(",")[0]
        except Exception:
            version = engine
        return _ok(project={"id": proj.id, "name": proj.name},
                   tables=tables, engine=engine,
                   engineLabel="SQLite" if engine == "sqlite" else "PostgreSQL",
                   version=version, token=_db_token())

    # ---------------- 管理：建表 ----------------
    @app.route("/p/<pid>/api/db/create-table", methods=["POST"])
    def pdb_create(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        data = _body()
        name = str(data.get("table") or "").strip().lower()
        if not TABLE_RE.match(name):
            return _fail("表名要小写字母开头，2-41 位，只能用字母、数字、下划线", 400)
        if _meta_one(pid, name):
            return _fail("这个项目里已经有「%s」这张表了" % name, 409)
        try:
            schema = _collect_schema(data.get("columns"), _db.engine.dialect.name)
        except ValueError as err:
            return _fail(str(err), 400)
        tbl = _tbl_name(pid, name)
        sql = _ddl_for(tbl, schema, _db.engine.dialect.name)
        try:
            with _db.engine.begin() as conn:
                conn.execute(sa_text(sql))
        except Exception as err:
            return _fail("建表失败：" + _short_err(err), 500)
        _save_meta(pid, name, tbl, schema, token=None, methods="GET,POST")
        return _ok(table=name, sql=sql, columns=len(schema))

    # ---------------- 管理：加字段 ----------------
    @app.route("/p/<pid>/api/db/alter-table", methods=["POST"])
    def pdb_alter(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        data = _body()
        name = str(data.get("table") or "").strip().lower()
        m = _meta_one(pid, name)
        if not m:
            return _fail("这个项目里没有这张表", 404)
        specs = data.get("columns")
        if not isinstance(specs, list) or not specs:
            return _fail("没有要添加的字段", 400)
        schema = json.loads(m.get("schema_json") or "[]")
        existing = {c["name"] for c in schema}
        added = []
        for spec in specs:
            try:
                one = _collect_schema([dict(spec, pk=False)], _db.engine.dialect.name, auto_pk=False)[0]
            except ValueError as err:
                return _fail(str(err), 400)
            if one["name"] == "id" and "id" not in existing:
                return _fail("字段名「id」留给自增主键了，换一个", 400)
            if one["name"] in existing:
                return _fail("字段「%s」已经存在" % one["name"], 400)
            # SQLite 的 ADD COLUMN 要求 NOT NULL 必须带默认值
            col_sql = _col_sql(one, _db.engine.dialect.name)
            if one.get("notnull") and not one.get("default"):
                col_sql += " DEFAULT ''"
            try:
                with _db.engine.begin() as conn:
                    conn.execute(sa_text("ALTER TABLE " + _q(m["tbl"]) + " ADD COLUMN " + col_sql))
            except Exception as err:
                return _fail("添加字段「%s」失败：%s" % (one["name"], _short_err(err)), 500)
            schema.append(one)
            existing.add(one["name"])
            added.append(one["name"])
        _save_meta(pid, name, m["tbl"], schema, methods=m.get("methods") or "GET,POST")
        return _ok(table=name, added=added)

    # ---------------- 管理：删表 ----------------
    @app.route("/p/<pid>/api/db/drop-table", methods=["POST"])
    def pdb_drop(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        data = _body()
        name = str(data.get("table") or "").strip().lower()
        if str(data.get("confirm") or "") != name:
            return _fail("请输入完整表名确认删除", 400)
        m = _meta_one(pid, name)
        if not m:
            return _fail("这个项目里没有这张表", 404)
        try:
            with _db.engine.begin() as conn:
                conn.execute(sa_text("DROP TABLE " + _q(m["tbl"])))
        except Exception as err:
            return _fail("删除失败：" + _short_err(err), 500)
        _drop_meta(pid, name)
        return _ok(table=name, dropped=True)

    # ---------------- 管理：清空数据（保留表结构） ----------------
    @app.route("/p/<pid>/api/db/clear-data", methods=["POST"])
    def pdb_clear_data(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        data = _body()
        if str(data.get("phrase") or "").strip() != "清空":
            return _fail("请输入「清空」两个字确认", 400)
        cleared = []
        for m in _meta(pid):
            try:
                with _db.engine.begin() as conn:
                    conn.execute(sa_text("DELETE FROM " + _q(m["tbl"])))
            except Exception as err:
                return _fail("清空「%s」失败：%s" % (m["name"], _short_err(err)), 500)
            cleared.append(m["name"])
        return _ok(cleared=cleared, count=len(cleared))

    # ---------------- 管理：删库（本项目所有表一起删） ----------------
    @app.route("/p/<pid>/api/db/drop-database", methods=["POST"])
    def pdb_drop_db(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        data = _body()
        if str(data.get("phrase") or "").strip() != "删库":
            return _fail("请输入「删库」两个字确认", 400)
        if str(data.get("confirm") or "").strip() != str(proj.name or "").strip():
            return _fail("项目名不一致，已取消", 400)
        dropped, failed = [], []
        for m in _meta(pid):
            try:
                with _db.engine.begin() as conn:
                    conn.execute(sa_text("DROP TABLE IF EXISTS " + _q(m["tbl"])))
                _drop_meta(pid, m["name"])
                dropped.append(m["name"])
            except Exception as err:
                failed.append({"table": m["name"], "msg": _short_err(err)})
        return _ok(dropped=dropped, failed=failed, count=len(dropped),
                   project=proj.name, cleared=not failed)

    # ---------------- 管理：读表结构 ----------------
    @app.route("/p/<pid>/api/db/structure/<name>")
    def pdb_structure(pid, name):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        m = _meta_one(pid, str(name).strip().lower())
        if not m:
            return _fail("这个项目里没有这张表", 404)
        schema = json.loads(m.get("schema_json") or "[]")
        version = (request.args.get("v") or "")[:8]
        return _ok(table=m["name"], columns=schema, pk=[c["name"] for c in schema if c.get("pk")],
                   ddl=_ddl_for(m["name"], schema, "sqlite"), v=version)

    # ---------------- 管理：读数据 ----------------
    @app.route("/p/<pid>/api/db/table/<name>")
    def pdb_rows(pid, name):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        m = _meta_one(pid, str(name).strip().lower())
        if not m:
            return _fail("这个项目里没有这张表", 404)
        try:
            page = max(1, int(request.args.get("page", "1")))
            size = min(200, max(5, int(request.args.get("size", "20"))))
        except (TypeError, ValueError):
            page, size = 1, 20
        payload, cols, pk, err = _rows_page(m["tbl"], page, size)
        if err:
            return _fail("读取失败：" + err, 500)
        payload.update({"table": m["name"], "page": page, "size": size})
        return _ok(**payload)

    # ---------------- 管理：增 / 改 / 删 ----------------
    @app.route("/p/<pid>/api/db/row/<name>", methods=["POST"])
    def pdb_row(pid, name):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        m = _meta_one(pid, str(name).strip().lower())
        if not m:
            return _fail("这个项目里没有这张表", 404)
        data = _body()
        action = str(data.get("action") or "insert").lower()
        schema = json.loads(m.get("schema_json") or "[]")
        cols = [c["name"] for c in schema]
        values = _payload_values(data.get("values") or {}, cols)
        key = _row_key(data.get("key"))
        try:
            if action == "insert":
                if not values:
                    return _fail("至少填一个字段", 400)
                _insert_row(m["tbl"], values)
            elif action == "update":
                if not key:
                    return _fail("缺少主键，无法定位要改的行", 400)
                if not values:
                    return _fail("没有改动", 400)
                _update_row(m["tbl"], key, values)
            elif action == "delete":
                if not key:
                    return _fail("缺少主键，无法删除", 400)
                _delete_row(m["tbl"], key)
            else:
                return _fail("不支持的操作", 400)
        except Exception as err:
            return _fail("保存失败：" + _short_err(err), 500)
        return _ok(table=m["name"], action=action)

    # ---------------- 管理：接口配置 ----------------
    @app.route("/p/<pid>/api/db/api/<name>", methods=["GET", "POST"])
    def pdb_api(pid, name):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        m = _meta_one(pid, str(name).strip().lower())
        if not m:
            return _fail("这个项目里没有这张表", 404)
        if request.method == "POST":
            if request.headers.get("X-DB-Token") != _db_token():
                return _fail("页面已过期，请刷新后重试", 419)
            data = _body()
            picked = [x.strip().upper() for x in str(data.get("methods") or "").split(",")]
            methods = [x for x in picked if x in ("GET", "POST")]
            token = m.get("token") or ""
            if data.get("reset") or not token:
                token = secrets.token_urlsafe(24)
            schema = json.loads(m.get("schema_json") or "[]")
            access = str(data.get("access") or "").strip().lower()
            waccess = str(data.get("waccess") or "").strip().lower()
            owner_field = str(data.get("owner_field") or "").strip().lower()
            if access and access not in ACCESS_OK:
                return _fail("读取权限只能是 key / public / login / owner", 400)
            if waccess and waccess not in ACCESS_OK:
                return _fail("写入权限只能是 key / public / login / owner", 400)
            if owner_field and not COL_RE.match(owner_field):
                return _fail("归属字段名不合法", 400)
            _save_meta(pid, m["name"], m["tbl"], schema, token=token,
                       methods=",".join(methods) if methods else "",
                       access=access or None, waccess=waccess or None,
                       owner_field=owner_field if owner_field is not None else None)
            m = _meta_one(pid, m["name"])
        token = m.get("token") or ""
        base = request.host_url.rstrip("/")
        return _ok(table=m["name"], token=token,
                   methods=(m.get("methods") or "GET,POST") if token else "GET,POST",
                   created=m.get("created_at"), hits=m.get("hits") or 0,
                   access=m.get("access") or "key", waccess=m.get("waccess") or "key",
                   owner_field=m.get("owner_field") or "",
                   endpoint=base + "/p/" + pid + "/api/data/" + m["name"],
                   auth_endpoint=base + "/p/" + pid + "/api/auth",
                   open_=bool(token))

    # ---------------- 管理：一键模板 ----------------
    @app.route("/p/<pid>/api/db/import-template", methods=["POST"])
    def pdb_template(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        if request.headers.get("X-DB-Token") != _db_token():
            return _fail("页面已过期，请刷新后重试", 419)
        data = _body()
        tables = data.get("tables")
        if not isinstance(tables, list) or not tables:
            return _fail("模板内容为空", 400)
        made, skip, seeded = [], [], 0
        for t in tables[:6]:
            name = str(t.get("name") or "").strip().lower()
            if not TABLE_RE.match(name):
                continue
            if _meta_one(pid, name):
                skip.append(name)
                continue
            try:
                schema = _collect_schema(t.get("columns"), _db.engine.dialect.name)
            except ValueError as err:
                return _fail("%s：%s" % (name, err), 400)
            tbl = _tbl_name(pid, name)
            try:
                with _db.engine.begin() as conn:
                    conn.execute(sa_text(_ddl_for(tbl, schema, _db.engine.dialect.name)))
            except Exception as err:
                return _fail("建表「%s」失败：%s" % (name, _short_err(err)), 500)
            _save_meta(pid, name, tbl, schema, token=secrets.token_urlsafe(24), methods="GET,POST")
            made.append(name)
            cols = [c["name"] for c in schema]
            for row in (t.get("rows") or [])[:20]:
                if not isinstance(row, dict):
                    continue
                vals = _payload_values(row, cols)
                # 不要把手写的主键塞进去，交给数据库自增
                for c in schema:
                    if c.get("pk") and c.get("auto"):
                        vals.pop(c["name"], None)
                if not vals:
                    continue
                try:
                    _insert_row(tbl, vals)
                    seeded += 1
                except Exception:
                    pass
        return _ok(made=made, skipped=skip, seeded=seeded)

    # ---------------- 管理：导出独立后端 ----------------
    @app.route("/p/<pid>/api/db/export")
    def pdb_export(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        metas = _meta(pid)
        if not metas:
            return _fail("这个项目还没有数据表，先建一张再导出", 400)
        tables, seed = [], {}
        for m in metas:
            schema = json.loads(m.get("schema_json") or "[]")
            parts = []
            for c in schema:
                sql = '"' + c["name"] + '" ' + TYPES.get(c.get("type"), "TEXT")
                if c.get("pk"):
                    sql += " PRIMARY KEY"
                    if c.get("auto") and c.get("type") == "integer":
                        sql += " AUTOINCREMENT"
                else:
                    if c.get("notnull"):
                        sql += " NOT NULL"
                    sql += _default_sql(c.get("default"))
                    if c.get("unique"):
                        sql += " UNIQUE"
                parts.append(sql)
            ddl = 'CREATE TABLE IF NOT EXISTS "%s" (\n  %s\n)' % (m["name"], ",\n  ".join(parts))
            rows = []
            try:
                with _db.engine.connect() as conn:
                    res = conn.execute(sa_text("SELECT * FROM " + _q(m["tbl"]) + " LIMIT 5000"))
                    keys = list(res.keys())
                    rows = [{k: _jsonable(v) for k, v in zip(keys, r)} for r in res.fetchall()]
            except Exception:
                rows = []
            tables.append({
                "name": m["name"], "ddl": ddl,
                "columns": schema,
                "key": m.get("token") or "",
                "methods": m.get("methods") or "GET,POST",
                "access": m.get("access") or "key",
                "waccess": m.get("waccess") or "key",
                "owner_field": m.get("owner_field") or "",
            })
            seed[m["name"]] = rows

        schema_json = {"project": proj.name, "tables": tables}
        name_safe = re.sub(r"[\\/:*?\"<>|]", "_", proj.name or "project")[:40] or "project"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("app.py", _BACKEND_PY
                       .replace("__PROJECT__", proj.name.replace('"', "'"))
                       .replace("__COUNT__", str(len(tables))))
            z.writestr("schema.json", json.dumps(schema_json, ensure_ascii=False, indent=2))
            z.writestr("data.json", json.dumps(seed, ensure_ascii=False, indent=2))
            z.writestr("requirements.txt", "Flask>=3.0,<4.0\n")
            z.writestr("start.sh", "#!/usr/bin/env bash\ncd \"$(dirname \"$0\")\"\npython3 app.py\n")
            z.writestr("start.bat", "@echo off\r\ncd /d %~dp0\r\npython app.py\r\npause\r\n")
            z.writestr("fix_html.py", _FIX_HTML.replace("__PID__", pid))
            z.writestr("README.md", _readme(proj.name, tables, pid))
        buf.seek(0)
        return send_file(buf, mimetype="application/zip", as_attachment=True,
                         download_name=name_safe + "-backend.zip")

    # ---------------- 项目会员：注册 / 登录 / 退出 ----------------
    @app.route("/p/<pid>/api/auth/me")
    def pauth_me(pid):
        u = _member(pid)
        return _ok(user=u, logged=bool(u))

    @app.route("/p/<pid>/api/auth/register", methods=["POST", "OPTIONS"])
    def pauth_register(pid):
        if request.method == "OPTIONS":
            return ("", 204)
        data = _body()
        email = str(data.get("email") or "").strip().lower()[:160]
        name = str(data.get("name") or "").strip()[:40]
        pwd = str(data.get("password") or "")
        if not EMAIL_RE.match(email):
            return _fail("邮箱格式不对", 400)
        if len(pwd) < 8:
            return _fail("密码至少 8 位", 400)
        if len(pwd) > 128:
            return _fail("密码太长了（最多 128 位）", 400)
        if not name:
            name = email.split("@")[0][:20]
        ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip()
        if not _rate_ok(pid + "|reg|" + (ip or "?")):
            return _fail("请求太频繁，请稍后再试", 429)
        if _find_user(pid, email):
            return _fail("这个邮箱已经注册过了，直接登录", 409)
        uid = "u_" + secrets.token_hex(8)
        now = _now_ms()
        try:
            with _db.engine.begin() as conn:
                conn.execute(sa_text(
                    "INSERT INTO " + _q(AUTH_USERS) +
                    " (pid, uid, email, name, pass_hash, role, status, created_at, last_login, tries, locked_until)"
                    " VALUES (:p, :u, :e, :n, :h, 'user', 'active', :c, :c, 0, 0)"),
                    {"p": pid, "u": uid, "e": email, "n": name, "h": _hash_pwd(pwd), "c": now})
        except Exception as err:
            return _fail("注册失败：" + _short_err(err), 500)
        token = _sess_new(pid, uid)
        return _cookie(_ok(user=_member(pid, uid), logged=True, token=token), pid, token)

    @app.route("/p/<pid>/api/auth/login", methods=["POST", "OPTIONS"])
    def pauth_login(pid):
        if request.method == "OPTIONS":
            return ("", 204)
        data = _body()
        email = str(data.get("email") or "").strip().lower()[:160]
        pwd = str(data.get("password") or "")
        if not email or not pwd:
            return _fail("请填邮箱和密码", 400)
        ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip()
        if not _rate_ok(pid + "|login|" + (ip or "?")):
            return _fail("请求太频繁，请稍后再试", 429)
        row = _find_user(pid, email)
        if not row:
            return _fail("邮箱或密码不对", 401)
        uid, nm, ph, status = str(row[0]), row[2], row[3], str(row[4] or "active")
        tries, locked = int(row[5] or 0), int(row[6] or 0)
        now = _now_ms()
        if status != "active":
            return _fail("这个账号已被停用", 403)
        if locked > now:
            left = max(1, int((locked - now) / 60000) + 1)
            return _fail("试错太多次，请 %d 分钟后再试" % left, 429)
        if not _check_pwd(pwd, ph):
            tries += 1
            lock = now + _LOCK_MS if tries >= 5 else 0
            try:
                with _db.engine.begin() as conn:
                    conn.execute(sa_text(
                        "UPDATE " + _q(AUTH_USERS) + " SET tries = :t, locked_until = :l"
                        " WHERE pid = :p AND uid = :u"), {"t": tries, "l": lock, "p": pid, "u": uid})
            except Exception:
                pass
            left = 5 - tries
            return _fail("邮箱或密码不对" + ("，还可以试 %d 次" % left if left > 0 else "，账号已锁定 10 分钟"), 401)
        days = 30 if data.get("remember") else 1
        try:
            with _db.engine.begin() as conn:
                conn.execute(sa_text(
                    "UPDATE " + _q(AUTH_USERS) +
                    " SET tries = 0, locked_until = 0, last_login = :n WHERE pid = :p AND uid = :u"),
                    {"n": now, "p": pid, "u": uid})
        except Exception:
            pass
        token = _sess_new(pid, uid, days)
        return _cookie(_ok(user=_member(pid, uid), logged=True, days=days, token=token), pid, token, days)

    @app.route("/p/<pid>/api/auth/logout", methods=["POST", "OPTIONS"])
    def pauth_logout(pid):
        if request.method == "OPTIONS":
            return ("", 204)
        _sess_kill(request.headers.get("X-Auth-Token") or request.cookies.get(_ck(pid)) or "")
        resp = _ok(logged=False)
        resp.delete_cookie(_ck(pid), path="/p/" + str(pid))
        return resp

    @app.route("/p/<pid>/api/auth/update", methods=["POST", "OPTIONS"])
    def pauth_update(pid):
        if request.method == "OPTIONS":
            return ("", 204)
        u = _member(pid)
        if not u:
            return _fail("请先登录", 401)
        data = _body()
        sets, params = [], {"p": pid, "u": u["id"]}
        name = str(data.get("name") or "").strip()[:40]
        if name and name != u["name"]:
            sets.append("name = :n")
            params["n"] = name
        pwd = str(data.get("password") or "")
        if pwd:
            if len(pwd) < 8:
                return _fail("新密码至少 8 位", 400)
            row = _find_user(pid, u["email"])
            if not row or not _check_pwd(str(data.get("old_password") or ""), row[3]):
                return _fail("原密码不对", 401)
            sets.append("pass_hash = :h")
            params["h"] = _hash_pwd(pwd)
        if not sets:
            return _fail("没有要修改的内容", 400)
        try:
            with _db.engine.begin() as conn:
                conn.execute(sa_text("UPDATE " + _q(AUTH_USERS) + " SET " + ", ".join(sets) +
                                     " WHERE pid = :p AND uid = :u"), params)
        except Exception as err:
            return _fail("保存失败：" + _short_err(err), 500)
        return _ok(user=_member(pid, u["id"]))

    # 项目所有者看会员：只给数量与最近注册，不暴露密码
    @app.route("/p/<pid>/api/db/members")
    def pdb_members(pid):
        proj = _guard(pid)
        if not isinstance(proj, _Project):
            return proj
        _ensure()
        out = []
        try:
            with _db.engine.connect() as conn:
                total = int(conn.execute(sa_text(
                    "SELECT COUNT(*) FROM " + _q(AUTH_USERS) + " WHERE pid = :p"), {"p": pid}).scalar() or 0)
                rows = conn.execute(sa_text(
                    "SELECT uid, email, name, role, created_at, last_login FROM " + _q(AUTH_USERS) +
                    " WHERE pid = :p ORDER BY created_at DESC LIMIT 50"), {"p": pid}).fetchall()
            out = [{"id": r[0], "email": r[1], "name": r[2], "role": r[3],
                    "created_at": r[4], "last_login": r[5]} for r in rows]
        except Exception:
            total = 0
        return _ok(total=total, users=out)

    # ---------------- 公开接口：行级改 / 删 ----------------
    @app.route("/p/<pid>/api/data/<name>/row", methods=["POST", "OPTIONS"])
    def pdb_row_op(pid, name):
        if request.method == "OPTIONS":
            return ("", 204)
        m = _meta_one(pid, str(name or "").strip().lower())
        if not m:
            return _fail("接口不存在", 404)
        uid, perr, pcode = _perm(pid, m, write=True)
        if perr:
            return _fail(perr, pcode)
        data = _body()
        op = str(data.get("op") or "").strip().lower()
        if op not in ("update", "delete"):
            return _fail("op 只能是 update 或 delete", 400)
        schema = json.loads(m.get("schema_json") or "[]")
        cols = [c["name"] for c in schema]
        pk = [c["name"] for c in schema if c.get("pk")]
        key = _row_key(data.get("key"))
        if not key:
            return _fail("缺少主键", 400)
        for k in list(key.keys()):
            if k not in pk:
                return _fail("主键字段不正确", 400)
            v = key[k]
            if isinstance(v, str) and re.match(r"^-?\d+$", v):
                key[k] = int(v)
        if _acc(m, "waccess") == "owner" and not _key_ok(m):
            of = _owner_field(m, cols)
            if not of:
                return _fail("这张表还没设置归属字段（如 user_id）", 500)
            key[of] = uid
        try:
            if op == "delete":
                cnt = _delete_row(m["tbl"], key)
                if cnt <= 0:
                    return _fail("没有找到这条记录，或者它不是你的", 404)
                return _ok(deleted=cnt)
            vals = _payload_values(data.get("values") or {}, cols)
            for c in schema:
                if c.get("pk"):
                    vals.pop(c["name"], None)
            if not vals:
                return _fail("没有要修改的字段", 400)
            cnt = _update_row(m["tbl"], key, vals)
            if cnt <= 0:
                return _fail("没有找到这条记录，或者它不是你的", 404)
            return _ok(updated=cnt)
        except Exception as err:
            return _fail("操作失败：" + _short_err(err), 500)

    # ---------------- 公开接口：页面里的 fetch 打这里 ----------------
    @app.route("/p/<pid>/api/data/<name>", methods=["GET", "POST", "OPTIONS"])
    def pdb_public(pid, name):
        if request.method == "OPTIONS":
            return ("", 204)
        m = _meta_one(pid, str(name or "").strip().lower())
        if not m:
            return _fail("接口不存在", 404)
        if not str(m.get("token") or "") and _acc(m, "access") == "key" and _acc(m, "waccess") == "key":
            return _fail("这张表还没开通接口，请在编辑器里生成密钥", 403)
        uid, perr, pcode = _perm(pid, m, write=(request.method == "POST"))
        if perr:
            return _fail(perr, pcode)
        ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip()
        if not _rate_ok(pid + "|" + (ip or "?")):
            return _fail("请求太频繁，请稍后再试", 429)
        allowed = [x.strip().upper() for x in str(m.get("methods") or "").split(",") if x.strip()]
        if not allowed:
            return _fail("这张表的接口已暂停", 403)
        if request.method not in allowed:
            return _fail("这张表没有开放 %s" % request.method, 405)
        schema = json.loads(m.get("schema_json") or "[]")
        cols = [c["name"] for c in schema]
        pk = [c["name"] for c in schema if c.get("pk")]
        try:
            with _db.engine.begin() as conn:
                conn.execute(sa_text(
                    "UPDATE " + _q(META) + " SET hits = COALESCE(hits,0) + 1, last_at = :n"
                    " WHERE pid = :p AND name = :nm"), {"n": _now_ms(), "p": pid, "nm": m["name"]})
        except Exception:
            pass

        if request.method == "GET":
            try:
                limit = min(200, max(1, int(request.args.get("limit", "20"))))
                offset = max(0, int(request.args.get("offset", "0")))
            except (TypeError, ValueError):
                limit, offset = 20, 0
            order = request.args.get("order") or (pk[0] if pk else (cols[0] if cols else ""))
            if order not in cols:
                order = cols[0] if cols else ""
            direction = "DESC" if (request.args.get("dir") or "").lower() == "desc" else "ASC"
            where, params = [], {}
            if _acc(m, "access") == "owner" and not _key_ok(m):
                of = _owner_field(m, cols)
                if not of:
                    return _fail("这张表还没设置归属字段（如 user_id）", 500)
                where.append(_q(of) + " = :f_uid")
                params["f_uid"] = uid
            for k, v in request.args.items():
                if k in ("key", "limit", "offset", "order", "dir") or k not in cols:
                    continue
                where.append(_q(k) + " = :f_" + k)
                params["f_" + k] = v
            base = " FROM " + _q(m["tbl"]) + (" WHERE " + " AND ".join(where) if where else "")
            try:
                with _db.engine.connect() as conn:
                    total = int(conn.execute(sa_text("SELECT COUNT(*)" + base), params).scalar() or 0)
                    sql = "SELECT *" + base
                    if order:
                        sql += " ORDER BY " + _q(order) + " " + direction
                    sql += " LIMIT :_l OFFSET :_o"
                    res = conn.execute(sa_text(sql), dict(params, _l=limit, _o=offset))
                    keys = list(res.keys())
                    rows = [{k: _jsonable(v) for k, v in zip(keys, r)} for r in res.fetchall()]
            except Exception as err:
                return _fail("读取失败：" + _short_err(err), 500)
            return _ok(data=rows, total=total, limit=limit, offset=offset)

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return _fail("请提交 JSON 对象", 400)
        if len(payload) > 60:
            return _fail("字段过多", 400)
        if _acc(m, "waccess") == "owner" and not _key_ok(m):
            of = _owner_field(m, cols)
            if not of:
                return _fail("这张表还没设置归属字段（如 user_id）", 500)
            payload = dict(payload)
            payload[of] = uid
        values = _payload_values(payload, cols)
        for c in schema:
            if c.get("pk") and c.get("auto"):
                values.pop(c["name"], None)
        if not values:
            return _fail("没有可写入的字段（字段名要和表里的一致）", 400)
        try:
            _insert_row(m["tbl"], values)
        except Exception as err:
            return _fail("写入失败：" + _short_err(err), 500)
        return _ok(inserted=1)

    # 启动时就把记录表建好：init() 在模块导入时执行，这里要自己开 app context，
    # 否则 db.engine 会抛「Working outside of application context」，建表被静默跳过。
    try:
        with app.app_context():
            _ensure()
    except Exception:
        pass


# ---------------------------------------------------------------- 导出模板
_FIX_HTML = r'''# -*- coding: utf-8 -*-
"""把导出的 HTML 里的接口地址改成本机同源：/p/__PID__/api/data/xxx -> /api/data/xxx

用法：python fix_html.py index.html     （不写文件名就处理 index.html）
"""
import re
import sys

PID = "__PID__"
files = sys.argv[1:] or ["index.html"]
for path in files:
    try:
        with open(path, encoding="utf-8") as f:
            html = f.read()
    except OSError as err:
        print("跳过", path, "：", err)
        continue
    new = re.sub(r"https?://[^\"'\s>]+/p/" + re.escape(PID), "", html)
    if new == html:
        print("没有需要替换的地址：", path)
        continue
    with open(path, "w", encoding="utf-8") as f:
        f.write(new)
    print("已处理：", path)
'''


def _readme(project, tables, pid):
    names = "、".join(t["name"] for t in tables)
    rows = "\n".join(
        "| `%s` | %d | `%s` |" % (t["name"], len(t["columns"]), t["key"][:10] + "…" if t["key"] else "未开通")
        for t in tables)
    return """# %s · 数据后端

这是从建站编辑器里导出的项目数据后端，Flask + SQLite，不依赖任何云服务。

包含 %d 张表：%s

| 表 | 字段数 | 密钥 |
| --- | --- | --- |
%s

## 三步跑起来

1. 安装依赖（只装 Flask）：

   ```bash
   pip install -r requirements.txt
   ```

2. 把编辑器里导出的 HTML 改名为 `index.html`，和本文件放在同一个目录；
   然后修一下页面里的接口地址，让它走本机同源：

   ```bash
   python fix_html.py index.html
   ```

3. 启动：

   ```bash
   python app.py
   ```

   打开 http://127.0.0.1:8000 —— 页面和接口在同一个服务上，数据存在同目录的 `data.db`。

## 接口长什么样

```
GET  /api/data/<表名>?key=<密钥>&limit=10&order=id&dir=desc
POST /api/data/<表名>?key=<密钥>      body 是 JSON 对象
```

- 密钥在 `schema.json` 里，别把它提交到公开仓库；
- `data.json` 是导出时的数据快照，第一次启动、表为空时会自动导入；
- 想改表结构，直接改 `schema.json` 里的 `ddl` 再删掉 `data.db` 重启（会重建）；
- 部署到公网时建议用 gunicorn：`gunicorn -w 2 -b 0.0.0.0:8000 app:app`。

## 数据在哪

`data.db`（SQLite）。备份就是复制这个文件；要迁到 MySQL / PostgreSQL，
把 `app.py` 里的 `sqlite3` 换成对应驱动即可，表结构都在 `schema.json` 的 `ddl` 字段里。
""" % (project, len(tables), names, rows)


_BACKEND_PY = r'''# -*- coding: utf-8 -*-
"""__PROJECT__ · 数据后端

由 WR Studio 导出：__COUNT__ 张表，Flask + SQLite，零外部依赖（除 Flask）。
自带数据读写接口与项目会员体系（注册 / 登录 / 改密 / 行级权限）。
启动：python app.py  ->  http://127.0.0.1:8000
"""
import hashlib
import json
import os
import re
import secrets
import sqlite3
import time

from flask import Flask, jsonify, request, send_file

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "data.db")

with open(os.path.join(BASE, "schema.json"), encoding="utf-8") as f:
    SCHEMA = json.load(f)
with open(os.path.join(BASE, "data.json"), encoding="utf-8") as f:
    SEED = json.load(f)

app = Flask(__name__)
_RATE = {}
PWD_ITER = 200000
COOKIE = "wr_site_s"
LOCK_MS = 10 * 60 * 1000
ACCESS_OK = ("key", "public", "login", "owner")


def conn():
    c = sqlite3.connect(DB_PATH, timeout=30)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA busy_timeout=30000")
    return c


def bootstrap():
    """建表；表是空的就把导出时的数据灌进去。会员表按需创建。"""
    c = conn()
    try:
        for t in SCHEMA["tables"]:
            c.execute(t["ddl"])
        c.execute(
            'CREATE TABLE IF NOT EXISTS "_wr_users" ('
            "uid TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, "
            "pass_hash TEXT NOT NULL, role TEXT DEFAULT 'user', status TEXT DEFAULT 'active', "
            "created_at INTEGER, last_login INTEGER DEFAULT 0, tries INTEGER DEFAULT 0, "
            "locked_until INTEGER DEFAULT 0)")
        c.execute(
            'CREATE TABLE IF NOT EXISTS "_wr_sessions" ('
            "token TEXT PRIMARY KEY, uid TEXT NOT NULL, created_at INTEGER, expires_at INTEGER, "
            "ip TEXT, ua TEXT)")
        c.commit()
        for t in SCHEMA["tables"]:
            n = c.execute('SELECT COUNT(*) FROM "%s"' % t["name"]).fetchone()[0]
            if n:
                continue
            for row in (SEED.get(t["name"]) or []):
                keys = [k for k in row.keys()]
                if not keys:
                    continue
                c.execute(
                    'INSERT INTO "%s" (%s) VALUES (%s)' % (
                        t["name"],
                        ", ".join('"%s"' % k for k in keys),
                        ", ".join("?" for _ in keys)),
                    [row[k] for k in keys])
        c.commit()
    finally:
        c.close()


def ok(**kw):
    return jsonify(dict(ok=True, **kw))


def fail(msg, code=400):
    return jsonify(dict(ok=False, msg=msg)), code


def rate_ok(ip):
    now = time.time()
    bucket = _RATE.setdefault(ip, [])
    bucket[:] = [t for t in bucket if now - t < 60]
    if len(bucket) >= 90:
        return False
    bucket.append(now)
    return True


def table_of(name):
    for t in SCHEMA["tables"]:
        if t["name"] == name:
            return t
    return None


def now_ms():
    return int(time.time() * 1000)


def hash_pwd(pwd, salt=None):
    salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", pwd.encode("utf-8"), salt.encode("utf-8"), PWD_ITER)
    return "pbkdf2$%d$%s$%s" % (PWD_ITER, salt, dk.hex())


def check_pwd(pwd, packed):
    try:
        algo, iters, salt, digest = str(packed or "").split("$")
        if algo != "pbkdf2":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", pwd.encode("utf-8"), salt.encode("utf-8"), int(iters))
        return secrets.compare_digest(dk.hex(), digest)
    except Exception:
        return False


def token_of():
    return request.headers.get("X-Auth-Token") or request.cookies.get(COOKIE) or ""


def current_uid():
    tk = token_of()
    if len(tk) < 20:
        return None
    c = conn()
    try:
        row = c.execute('SELECT uid, expires_at FROM "_wr_sessions" WHERE token = ?', (tk,)).fetchone()
        if not row:
            return None
        if int(row["expires_at"] or 0) < now_ms():
            c.execute('DELETE FROM "_wr_sessions" WHERE token = ?', (tk,))
            c.commit()
            return None
        return row["uid"]
    finally:
        c.close()


def member(uid=None):
    uid = uid or current_uid()
    if not uid:
        return None
    c = conn()
    try:
        r = c.execute('SELECT uid, email, name, role, created_at, last_login FROM "_wr_users" '
                      "WHERE uid = ? AND status = 'active'", (uid,)).fetchone()
        if not r:
            return None
        return {"id": r["uid"], "email": r["email"], "name": r["name"], "role": r["role"],
                "created_at": r["created_at"], "last_login": r["last_login"]}
    finally:
        c.close()


def new_session(uid, days=30):
    tk = secrets.token_urlsafe(32)
    t = now_ms()
    c = conn()
    try:
        c.execute('DELETE FROM "_wr_sessions" WHERE expires_at < ?', (t,))
        c.execute('INSERT INTO "_wr_sessions" (token, uid, created_at, expires_at, ip, ua) '
                  'VALUES (?,?,?,?,?,?)',
                  (tk, uid, t, t + int(days) * 86400000,
                   (request.headers.get("X-Forwarded-For") or request.remote_addr or "")[:60],
                   (request.headers.get("User-Agent") or "")[:110]))
        c.commit()
    finally:
        c.close()
    return tk


def set_cookie(resp, tk, days=30):
    resp.set_cookie(COOKIE, tk, max_age=int(days) * 86400, path="/", httponly=True,
                    samesite="Lax", secure=bool(request.is_secure or
                                                (request.headers.get("X-Forwarded-Proto") or "").lower() == "https"))
    return resp


def acc(t, key, default="key"):
    v = str(t.get(key) or default).strip().lower()
    return v if v in ACCESS_OK else default


def owner_field(t, cols):
    f = str(t.get("owner_field") or "").strip().lower()
    if f and f in cols:
        return f
    return "user_id" if "user_id" in cols else ""


def key_ok(t):
    token = str(t.get("key") or "")
    key = request.args.get("key") or request.headers.get("X-Api-Key") or ""
    return bool(token and key and secrets.compare_digest(token, str(key)))


def perm(t, write=False):
    if key_ok(t):
        return current_uid(), "", 0
    a = acc(t, "waccess" if write else "access")
    if a == "key":
        return None, ("这张表只接受带密钥的写入" if write else "这张表需要接口密钥"), 401
    uid = current_uid()
    if a in ("login", "owner") and not uid:
        return None, "请先登录", 401
    return uid, "", 0


# ---------------------------------------------------------------- 会员接口
@app.get("/api/auth/me")
def a_me():
    u = member()
    return ok(user=u, logged=bool(u))


@app.post("/api/auth/register")
def a_register():
    d = request.get_json(silent=True) or {}
    email = str(d.get("email") or "").strip().lower()[:160]
    name = str(d.get("name") or "").strip()[:40] or email.split("@")[0][:20]
    pwd = str(d.get("password") or "")
    if not re.match(r"^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,20}$", email):
        return fail("邮箱格式不对", 400)
    if len(pwd) < 8:
        return fail("密码至少 8 位", 400)
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "?").split(",")[0].strip()
    if not rate_ok(ip):
        return fail("请求太频繁，请稍后再试", 429)
    c = conn()
    try:
        if c.execute('SELECT 1 FROM "_wr_users" WHERE email = ?', (email,)).fetchone():
            return fail("这个邮箱已经注册过了，直接登录", 409)
        uid = "u_" + secrets.token_hex(8)
        c.execute('INSERT INTO "_wr_users" (uid, email, name, pass_hash, role, status, created_at, last_login, tries, locked_until)'
                  " VALUES (?,?,?,?,'user','active',?,?,0,0)",
                  (uid, email, name, hash_pwd(pwd), now_ms(), now_ms()))
        c.commit()
    finally:
        c.close()
    tk = new_session(uid)
    return set_cookie(ok(user=member(uid), logged=True, token=tk), tk)


@app.post("/api/auth/login")
def a_login():
    d = request.get_json(silent=True) or {}
    email = str(d.get("email") or "").strip().lower()[:160]
    pwd = str(d.get("password") or "")
    if not email or not pwd:
        return fail("请填邮箱和密码", 400)
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "?").split(",")[0].strip()
    if not rate_ok(ip):
        return fail("请求太频繁，请稍后再试", 429)
    c = conn()
    try:
        r = c.execute('SELECT * FROM "_wr_users" WHERE email = ?', (email,)).fetchone()
        if not r:
            return fail("邮箱或密码不对", 401)
        if r["status"] != "active":
            return fail("这个账号已被停用", 403)
        if int(r["locked_until"] or 0) > now_ms():
            left = max(1, int((r["locked_until"] - now_ms()) / 60000) + 1)
            return fail("试错太多次，请 %d 分钟后再试" % left, 429)
        if not check_pwd(pwd, r["pass_hash"]):
            tries = int(r["tries"] or 0) + 1
            lock = now_ms() + LOCK_MS if tries >= 5 else 0
            c.execute('UPDATE "_wr_users" SET tries = ?, locked_until = ? WHERE uid = ?',
                      (tries, lock, r["uid"]))
            c.commit()
            left = 5 - tries
            return fail("邮箱或密码不对" + ("，还可以试 %d 次" % left if left > 0 else "，账号已锁定 10 分钟"), 401)
        c.execute('UPDATE "_wr_users" SET tries = 0, locked_until = 0, last_login = ? WHERE uid = ?',
                  (now_ms(), r["uid"]))
        c.commit()
        uid = r["uid"]
    finally:
        c.close()
    days = 30 if d.get("remember") else 1
    tk = new_session(uid, days)
    return set_cookie(ok(user=member(uid), logged=True, token=tk, days=days), tk, days)


@app.post("/api/auth/logout")
def a_logout():
    tk = token_of()
    if tk:
        c = conn()
        try:
            c.execute('DELETE FROM "_wr_sessions" WHERE token = ?', (tk,))
            c.commit()
        finally:
            c.close()
    resp = ok(logged=False)
    resp.delete_cookie(COOKIE, path="/")
    return resp


@app.post("/api/auth/update")
def a_update():
    u = member()
    if not u:
        return fail("请先登录", 401)
    d = request.get_json(silent=True) or {}
    sets, params = [], []
    name = str(d.get("name") or "").strip()[:40]
    if name and name != u["name"]:
        sets.append("name = ?")
        params.append(name)
    pwd = str(d.get("password") or "")
    if pwd:
        if len(pwd) < 8:
            return fail("新密码至少 8 位", 400)
        c = conn()
        try:
            r = c.execute('SELECT pass_hash FROM "_wr_users" WHERE uid = ?', (u["uid"],)).fetchone()
        finally:
            c.close()
        if not r or not check_pwd(str(d.get("old_password") or ""), r["pass_hash"]):
            return fail("原密码不对", 401)
        sets.append("pass_hash = ?")
        params.append(hash_pwd(pwd))
    if not sets:
        return fail("没有要修改的内容", 400)
    params.append(u["id"])
    c = conn()
    try:
        c.execute('UPDATE "_wr_users" SET %s WHERE uid = ?' % ", ".join(sets), params)
        c.commit()
    finally:
        c.close()
    return ok(user=member(u["id"]))


# ---------------------------------------------------------------- 数据接口
@app.route("/api/data/<name>", methods=["GET", "POST", "OPTIONS"])
def data_api(name):
    if request.method == "OPTIONS":
        return ("", 204)
    t = table_of(name)
    if not t:
        return fail("接口不存在", 404)
    uid, perr, pcode = perm(t, write=(request.method == "POST"))
    if perr:
        return fail(perr, pcode)
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "?").split(",")[0].strip()
    if not rate_ok(ip):
        return fail("请求太频繁，请稍后再试", 429)
    allowed = [m.strip().upper() for m in str(t.get("methods") or "").split(",") if m.strip()]
    if not allowed:
        return fail("这张表的接口已暂停", 403)
    if request.method not in allowed:
        return fail("这张表没有开放 %s" % request.method, 405)

    cols = [c["name"] for c in t["columns"]]
    pk = [c["name"] for c in t["columns"] if c.get("pk")]
    c = conn()
    try:
        if request.method == "GET":
            try:
                limit = min(200, max(1, int(request.args.get("limit", "20"))))
                offset = max(0, int(request.args.get("offset", "0")))
            except (TypeError, ValueError):
                limit, offset = 20, 0
            order = request.args.get("order") or (pk[0] if pk else (cols[0] if cols else ""))
            if order not in cols:
                order = cols[0] if cols else ""
            direction = "DESC" if (request.args.get("dir") or "").lower() == "desc" else "ASC"
            where, params = [], []
            if acc(t, "access") == "owner" and not key_ok(t):
                of = owner_field(t, cols)
                if not of:
                    return fail("这张表还没设置归属字段（如 user_id）", 500)
                where.append('"%s" = ?' % of)
                params.append(uid)
            for k, v in request.args.items():
                if k in ("key", "limit", "offset", "order", "dir") or k not in cols:
                    continue
                where.append('"%s" = ?' % k)
                params.append(v)
            base = ' FROM "%s"' % t["name"] + (" WHERE " + " AND ".join(where) if where else "")
            total = c.execute("SELECT COUNT(*)" + base, params).fetchone()[0]
            sql = "SELECT *" + base
            if order:
                sql += ' ORDER BY "%s" %s' % (order, direction)
            sql += " LIMIT ? OFFSET ?"
            rows = [dict(r) for r in c.execute(sql, params + [limit, offset]).fetchall()]
            return ok(data=rows, total=total, limit=limit, offset=offset)

        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return fail("请提交 JSON 对象", 400)
        if len(body) > 60:
            return fail("字段过多", 400)
        if acc(t, "waccess") == "owner" and not key_ok(t):
            of = owner_field(t, cols)
            if not of:
                return fail("这张表还没设置归属字段（如 user_id）", 500)
            body = dict(body)
            body[of] = uid
        vals = {}
        for k, v in body.items():
            if k not in cols:
                continue
            if isinstance(v, (dict, list)):
                vals[k] = json.dumps(v, ensure_ascii=False)
            elif isinstance(v, bool):
                vals[k] = 1 if v else 0
            elif v is None or isinstance(v, (int, float, str)):
                vals[k] = v
            else:
                vals[k] = str(v)
        for key_name in pk:
            vals.pop(key_name, None)
        if not vals:
            return fail("没有可写入的字段（字段名要和表里的一致）", 400)
        keys = list(vals.keys())
        cur = c.execute(
            'INSERT INTO "%s" (%s) VALUES (%s)' % (
                t["name"], ", ".join('"%s"' % k for k in keys), ", ".join("?" for _ in keys)),
            [vals[k] for k in keys])
        c.commit()
        return ok(data={"id": cur.lastrowid}, inserted=1)
    except Exception as err:
        return fail("操作失败：%s" % str(err)[:300], 500)
    finally:
        c.close()


@app.post("/api/data/<name>/row")
def row_op(name):
    t = table_of(name)
    if not t:
        return fail("接口不存在", 404)
    uid, perr, pcode = perm(t, write=True)
    if perr:
        return fail(perr, pcode)
    d = request.get_json(silent=True) or {}
    op = str(d.get("op") or "").lower()
    if op not in ("update", "delete"):
        return fail("op 只能是 update 或 delete", 400)
    cols = [c["name"] for c in t["columns"]]
    pk = [c["name"] for c in t["columns"] if c.get("pk")]
    key = d.get("key") if isinstance(d.get("key"), dict) else {}
    key = {k: v for k, v in key.items() if k in pk and isinstance(v, (str, int, float))}
    if not key:
        return fail("缺少主键", 400)
    if acc(t, "waccess") == "owner" and not key_ok(t):
        of = owner_field(t, cols)
        if not of:
            return fail("这张表还没设置归属字段（如 user_id）", 500)
        key[of] = uid
    sets, params = [], []
    if op == "update":
        vals = d.get("values") if isinstance(d.get("values"), dict) else {}
        for k, v in vals.items():
            if k in cols and k not in pk:
                sets.append('"%s" = ?' % k)
                params.append(v)
        if not sets:
            return fail("没有要修改的字段", 400)
        sql = 'UPDATE "%s" SET %s WHERE %s' % (
            t["name"], ", ".join(sets), " AND ".join('"%s" = ?' % k for k in key))
        params += list(key.values())
    else:
        sql = 'DELETE FROM "%s" WHERE %s' % (t["name"], " AND ".join('"%s" = ?' % k for k in key))
        params += list(key.values())
    c = conn()
    try:
        cur = c.execute(sql, params)
        c.commit()
        n = cur.rowcount
    finally:
        c.close()
    if n <= 0:
        return fail("没有找到这条记录，或者它不是你的", 404)
    return ok(**{("updated" if op == "update" else "deleted"): n})


@app.after_request
def cors(resp):
    if request.path.startswith("/api/"):
        resp.headers["Access-Control-Allow-Origin"] = "*"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Api-Key, X-Auth-Token"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        resp.headers["Access-Control-Max-Age"] = "600"
    return resp


@app.get("/")
def home():
    path = os.path.join(BASE, "index.html")
    if os.path.exists(path):
        return send_file(path)
    return ("数据后端已启动。把导出的 HTML 改名为 index.html 放到这个目录，就能一起访问。", 200,
            {"Content-Type": "text/plain; charset=utf-8"})


@app.get("/api/health")
def health():
    return ok(backend="flask+sqlite", project=SCHEMA.get("project", ""), tables=len(SCHEMA["tables"]))


bootstrap()

if __name__ == "__main__":
    # 本地双击运行时绑 127.0.0.1：部分 Windows 机器的主机名不是 UTF-8，
    # 绑 0.0.0.0 时 werkzeug 会去做 getfqdn 解析而报 UnicodeDecodeError。
    # 部署到云平台（设置了 PORT）时自动改成 0.0.0.0，供反向代理转发。
    _port = int(os.environ.get("PORT", "8000"))
    _host = os.environ.get("HOST") or ("0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
    print("数据后端已启动：http://%s:%d" % (_host if _host != "0.0.0.0" else "127.0.0.1", _port))
    app.run(host=_host, port=_port)
'''
