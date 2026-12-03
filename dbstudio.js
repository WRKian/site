/* ============================================================
   项目数据后台（编辑器内建表 + 数据接口）
   ------------------------------------------------------------
   入口：编辑器顶栏「⚙ 数据」
   作用域：当前这一个项目（Project），不是整站数据库。
     - 只有项目所有者能进；表挂在 /p/<项目id>/api/db/*
     - 物理表互相隔离，页面通过 /p/<项目id>/api/data/<表名> 读写
     - 可以把整套表结构 + 数据 + 密钥导出成独立后端（Flask + SQLite）
   ============================================================ */
(function () {
  if (window.WRDB) return;

  var API = '';
  var TYPES = [
    ['text', '文本'], ['integer', '整数'], ['real', '小数'], ['boolean', '布尔'],
    ['datetime', '日期时间'], ['date', '日期'], ['blob', '二进制'], ['numeric', '精确小数']
  ];
  var SQL_TYPE = {
    text: 'TEXT', integer: 'INTEGER', real: 'REAL', boolean: 'BOOLEAN',
    datetime: 'DATETIME', date: 'DATE', blob: 'BLOB', numeric: 'NUMERIC'
  };
  var RESERVED = ['user', 'project', 'template', 'module', 'sqlite_sequence', 'sqlite_master'];

  /* 字段名 -> 中文标签，生成数据表单时用得上 */
  var LABELS = {
    title: '标题', summary: '摘要', body: '正文', content: '内容', name: '姓名', phone: '手机号',
    email: '邮箱', tags: '标签', cover: '封面图', category: '分类', desc: '简介', link: '链接',
    price: '价格', unit: '单位', stock: '库存', on_sale: '上架', people: '人数', note: '备注',
    created_at: '时间', year: '年份', status: '状态', avatar: '头像', contact: '联系方式'
  };

  /* 建站模板：一个模板 = 一组表 + 几条样例数据，一键把整站的数据骨架建好 */
  var TEMPLATES = [
    { key: 'blog', name: '博客 / 笔记', ico: '✎', desc: '文章、摘要、标签，适合写长文',
      tables: [{
        name: 'article', cols: [
          { n: 'title', t: 'text', nn: 1 }, { n: 'summary', t: 'text' }, { n: 'body', t: 'text' },
          { n: 'tags', t: 'text' }, { n: 'cover', t: 'text' },
          { n: 'created_at', t: 'datetime', d: 'CURRENT_TIMESTAMP' }
        ],
        rows: [
          { title: '为什么我要自己搭一个博客', summary: '把写作的地方握在自己手里', body: '正文写在这里……', tags: '随笔' },
          { title: '从零做一套页面组件库', summary: '拆开看，组件其实就是几行 CSS', body: '正文写在这里……', tags: '前端' },
          { title: '这一年读过的书', summary: '十二本，挑三本说说', body: '正文写在这里……', tags: '读书' }
        ]
      }] },

    { key: 'portfolio', name: '作品集', ico: '◈', desc: '项目名、分类、封面和链接',
      tables: [{
        name: 'work', cols: [
          { n: 'title', t: 'text', nn: 1 }, { n: 'category', t: 'text' }, { n: 'desc', t: 'text' },
          { n: 'cover', t: 'text' }, { n: 'link', t: 'text' }, { n: 'year', t: 'integer' },
          { n: 'created_at', t: 'datetime', d: 'CURRENT_TIMESTAMP' }
        ],
        rows: [
          { title: '品牌官网改版', category: '网站', desc: '从信息架构重做，转化率提升 22%', year: 2026 },
          { title: '数据看板', category: '产品', desc: '把三张报表合成一块看板', year: 2025 },
          { title: '插画集', category: '视觉', desc: '一年里画的 40 张', year: 2025 }
        ]
      }] },

    { key: 'guestbook', name: '留言板', ico: '✉', desc: '姓名、联系方式、留言内容',
      tables: [{
        name: 'guestbook', cols: [
          { n: 'name', t: 'text', nn: 1 }, { n: 'contact', t: 'text' },
          { n: 'content', t: 'text', nn: 1 },
          { n: 'created_at', t: 'datetime', d: 'CURRENT_TIMESTAMP' }
        ],
        rows: [
          { name: '小林', contact: 'lin@example.com', content: '页面挺快的，手机上也好读。' },
          { name: '阿凯', contact: '', content: '想要一个深色模式的开关。' },
          { name: 'Nina', contact: 'nina@example.com', content: '第三篇的排版我很喜欢。' }
        ]
      }] },

    { key: 'shop', name: '商品橱窗', ico: '▦', desc: '名称、价格、库存、上下架',
      tables: [{
        name: 'product', cols: [
          { n: 'name', t: 'text', nn: 1 }, { n: 'price', t: 'real' },
          { n: 'unit', t: 'text', d: '件' }, { n: 'desc', t: 'text' }, { n: 'cover', t: 'text' },
          { n: 'stock', t: 'integer', d: '0' }, { n: 'on_sale', t: 'boolean', d: '1' },
          { n: 'created_at', t: 'datetime', d: 'CURRENT_TIMESTAMP' }
        ],
        rows: [
          { name: '手冲咖啡豆', price: 78, unit: '袋', desc: '中度烘焙，柑橘尾韵', stock: 32 },
          { name: '陶瓷马克杯', price: 59, unit: '只', desc: '手工拉坯，容量 320ml', stock: 18 },
          { name: '帆布托特包', price: 128, unit: '个', desc: '加厚帆布，可放 14 寸电脑', stock: 9 }
        ]
      }] },

    { key: 'signup', name: '活动报名', ico: '✓', desc: '姓名、手机号、人数、备注',
      tables: [{
        name: 'signup', cols: [
          { n: 'name', t: 'text', nn: 1 }, { n: 'phone', t: 'text', nn: 1 },
          { n: 'people', t: 'integer', d: '1' }, { n: 'note', t: 'text' },
          { n: 'created_at', t: 'datetime', d: 'CURRENT_TIMESTAMP' }
        ],
        rows: [
          { name: '小林', phone: '13800000001', people: 2, note: '素食' },
          { name: '阿凯', phone: '13800000002', people: 1, note: '' },
          { name: 'Nina', phone: '13800000003', people: 1, note: '需要停车位' }
        ]
      }] }
  ];

  var S = {
    pid: '', pname: '',
    token: '',        /* 会话里的 CSRF token，管理类 POST 要带 */
    tables: [],       /* [{name,rows,columns,api,methods}] */
    table: '',
    view: 'home',     /* home / new / table / noproj / login */
    tab: 'data',      /* data / struct / api */
    info: null,
    cfg: null,
    draft: null,
    addOpen: false,
    err: '',
    busy: false,
    meta: null,
    health: '',
    rows: null,
    rpage: 1, rsize: 20,
    editKey: null,
    newRow: false,
    tplBusy: ''
  };

  /* ---------------- 小工具 ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function nfmt(n) {
    if (n == null || n < 0) return '—';
    if (n < 10000) return String(n);
    return (n / 1000).toFixed(n < 100000 ? 1 : 0) + 'k';
  }
  var tTimer = null;
  function toast(msg, err) {
    if (window.WRPortal && window.WRPortal.toast) { window.WRPortal.toast(msg, err); return; }
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('error', !!err);
    el.classList.add('show');
    clearTimeout(tTimer);
    tTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function copyText(text, okMsg) {
    var done = function () { toast(okMsg || '已复制'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
      return;
    }
    fallback();
    function fallback() {
      var t = document.createElement('textarea');
      t.value = text;
      t.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动选中', true); }
      document.body.removeChild(t);
    }
  }
  function baseUrl() { return location.origin + '/p/' + S.pid; }
  function endpointOf(name) { return baseUrl() + '/api/data/' + encodeURIComponent(name); }

  /* ---------------- 当前项目 ---------------- */
  function rememberProject(id, name) {
    try { localStorage.setItem('wr-active-project', JSON.stringify({ id: id, name: name || '' })); } catch (e) { }
  }
  function projectId() {
    if (S.pid) return S.pid;
    try {
      var q = new URLSearchParams(location.search);
      var from = q.get('from') || '';
      var m = /^proj:([A-Za-z0-9_\-]+)/.exec(from);
      if (m) {
        S.pid = m[1];
        var u = window.WRPortal && window.WRPortal.currentUser && window.WRPortal.currentUser();
        var list = (u && window.WRPortal.myProjects) ? window.WRPortal.myProjects(u.id) : [];
        list.forEach(function (p) { if (p.id === S.pid) S.pname = p.name; });
        rememberProject(S.pid, S.pname);
        return S.pid;
      }
      var saved = JSON.parse(localStorage.getItem('wr-active-project') || 'null');
      if (saved && saved.id) { S.pid = saved.id; S.pname = saved.name || ''; }
    } catch (e) { }
    return S.pid;
  }

  /* ---------------- 接口 ---------------- */
  function api(path, opt) {
    opt = opt || {};
    var init = {
      method: opt.method || 'GET',
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' },
      cache: 'no-store'
    };
    if (init.method !== 'GET') init.headers['X-DB-Token'] = S.token;
    if (opt.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opt.body);
    }
    return fetch(API + path, init).then(function (r) {
      return r.json().catch(function () {
        return { ok: false, msg: '服务器返回异常（HTTP ' + r.status + '）', status: r.status };
      });
    }, function () {
      return { ok: false, code: 'offline', msg: '没连上后端，请确认服务已经启动' };
    });
  }

  /* ---------------- DDL 预览（和服务端同一套规则） ---------------- */
  function defSql(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (/^(CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|NULL)$/i.test(s)) return ' DEFAULT ' + s.toUpperCase();
    if (/^-?\d+(\.\d+)?$/.test(s)) return ' DEFAULT ' + s;
    return " DEFAULT '" + s.replace(/'/g, "''") + "'";
  }
  function ddlOf(draft) {
    var named = draft.cols.filter(function (c) { return String(c.name || '').trim(); });
    var pkCount = 0;
    var parts = [];
    if (!named.some(function (c) { return c.pk; })) {
      parts.push('"id" INTEGER PRIMARY KEY AUTOINCREMENT');
    }
    named.forEach(function (c) {
      var name = String(c.name).trim().toLowerCase();
      var sql = '"' + name + '" ' + (SQL_TYPE[c.type] || 'TEXT');
      if (c.pk) {
        pkCount++;
        sql += ' PRIMARY KEY';
        if (c.type === 'integer') sql += ' AUTOINCREMENT';
      } else {
        if (c.notnull) sql += ' NOT NULL';
        sql += defSql(c.def);
        if (c.unique) sql += ' UNIQUE';
      }
      parts.push(sql);
    });
    var tname = String(draft.name || '').trim().toLowerCase() || 'your_table';
    return 'CREATE TABLE "' + tname + '" (\n  ' + parts.join(',\n  ') + '\n)';
  }

  /* ---------------- 弹层骨架 ---------------- */
  var CSS = [
    '.wrdb-mask{position:fixed;inset:0;z-index:120;background:rgba(3,7,14,.84);backdrop-filter:blur(8px);',
    'display:flex;align-items:center;justify-content:center;padding:22px}',
    '.wrdb-mask[hidden]{display:none}',
    '.wrdb-shell{width:min(1100px,100%);height:min(760px,100%);display:flex;flex-direction:column;',
    'background:var(--ui-panel);border:1px solid var(--ui-line);border-radius:14px;overflow:hidden;',
    'box-shadow:0 30px 90px rgba(0,0,0,.6)}',
    '.wrdb-head{flex:0 0 56px;display:flex;align-items:center;gap:12px;padding:0 18px;',
    'border-bottom:1px solid var(--ui-line);background:linear-gradient(90deg,rgba(58,210,245,.07),transparent 60%)}',
    '.wrdb-head h2{margin:0;font-size:14px;font-weight:700}',
    '.wrdb-head .sub{font-size:11px;color:var(--ui-faint);max-width:44vw;overflow:hidden;',
    'text-overflow:ellipsis;white-space:nowrap}',
    '.wrdb-head .sp{flex:1}',
    '.wrdb-x{width:32px;height:32px;border:1px solid var(--ui-line);border-radius:8px;',
    'background:rgba(255,255,255,.03);color:var(--ui-muted);font-size:13px;cursor:pointer}',
    '.wrdb-x:hover{color:var(--ui-text);border-color:rgba(58,210,245,.4)}',
    '.wrdb-body{flex:1;display:flex;min-height:0}',

    /* 左栏 */
    '.wrdb-side{flex:0 0 232px;border-right:1px solid var(--ui-line);display:flex;flex-direction:column;min-height:0;',
    'background:rgba(255,255,255,.012)}',
    '.wrdb-side-h{display:flex;align-items:center;justify-content:space-between;padding:13px 14px 9px;',
    'font-size:11px;letter-spacing:.06em;color:var(--ui-faint)}',
    '.wrdb-list{flex:1;overflow:auto;padding:0 8px 8px}',
    '.wrdb-tb{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;margin-bottom:2px;',
    'border:1px solid transparent;border-radius:8px;background:transparent;color:var(--ui-muted);',
    'font-size:12.5px;text-align:left;cursor:pointer}',
    '.wrdb-tb:hover{background:rgba(255,255,255,.04);color:var(--ui-text)}',
    '.wrdb-tb.on{background:rgba(58,210,245,.13);border-color:rgba(58,210,245,.34);color:var(--accent)}',
    '.wrdb-tb b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}',
    '.wrdb-tb i{font:10px/1 var(--mono);font-style:normal;color:var(--ui-faint)}',
    '.wrdb-side-f{padding:10px;border-top:1px solid var(--ui-line);display:flex;flex-direction:column;gap:7px}',
    '.wrdb-mini{font-size:10.5px;color:var(--ui-faint);line-height:1.6}',
    '.wrdb-mini a{color:var(--accent);text-decoration:none}',

    /* 项目卡 */
    '.wrdb-hero{display:flex;align-items:center;gap:12px;padding:13px 14px;border:1px solid var(--ui-line);',
    'border-radius:11px;background:linear-gradient(120deg,rgba(58,210,245,.09),rgba(255,255,255,.015))}',
    '.wrdb-hero-i{width:36px;height:36px;flex:0 0 36px;border-radius:10px;display:flex;align-items:center;',
    'justify-content:center;background:rgba(58,210,245,.14);color:var(--accent);font-size:16px}',
    '.wrdb-hero-b{min-width:0;flex:1}',
    '.wrdb-hero-b b{display:block;font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.wrdb-hero-b span{display:block;margin-top:3px;font-size:10.5px;color:var(--ui-faint)}',
    '.wrdb-hero-r{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}',

    /* 右栏 */
    '.wrdb-main{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}',
    '.wrdb-bar{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid var(--ui-line)}',
    '.wrdb-bar h3{margin:0;font-size:13px;font-weight:700}',
    '.wrdb-bar .sp{flex:1}',
    '.wrdb-pane{flex:1;overflow:auto;padding:18px}',
    '.wrdb-tabs{display:flex;gap:3px;padding:3px;border:1px solid var(--ui-line);border-radius:9px;background:rgba(255,255,255,.03)}',
    '.wrdb-tab{height:26px;padding:0 11px;border:0;border-radius:6px;background:transparent;color:var(--ui-muted);',
    'font-size:12px;cursor:pointer}',
    '.wrdb-tab:hover{color:var(--ui-text)}',
    '.wrdb-tab.on{background:rgba(58,210,245,.15);color:var(--accent)}',

    /* 按钮 */
    '.wrdb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;',
    'border:1px solid var(--ui-line);border-radius:8px;background:rgba(255,255,255,.035);color:var(--ui-muted);',
    'font-size:12px;cursor:pointer;transition:all .16s}',
    '.wrdb-btn:hover{color:var(--ui-text);border-color:rgba(58,210,245,.4)}',
    '.wrdb-btn.primary{background:linear-gradient(120deg,var(--accent),var(--accent2));border-color:transparent;',
    'color:#04121d;font-weight:700}',
    '.wrdb-btn.primary:hover{filter:brightness(1.08);color:#04121d}',
    '.wrdb-btn.ghost{background:transparent}',
    '.wrdb-btn.danger{color:var(--danger);border-color:rgba(255,138,117,.34);background:rgba(255,138,117,.07)}',
    '.wrdb-btn.sm{height:25px;padding:0 9px;font-size:11.5px}',
    '.wrdb-btn[disabled]{opacity:.5;cursor:not-allowed}',
    '.wrdb-btn.wide{width:100%}',

    /* 表单 */
    '.wrdb-field{margin-bottom:14px}',
    '.wrdb-label{display:block;font-size:11.5px;color:var(--ui-muted);margin-bottom:6px}',
    '.wrdb-label i{font-style:normal;color:var(--ui-faint)}',
    '.wrdb-input,.wrdb-select{width:100%;height:32px;padding:0 10px;border:1px solid var(--ui-line);border-radius:8px;',
    'background:rgba(255,255,255,.035);color:var(--ui-text);font-size:12.5px;outline:none;box-sizing:border-box}',
    '.wrdb-input:focus,.wrdb-select:focus{border-color:rgba(58,210,245,.55);background:rgba(58,210,245,.06)}',
    '.wrdb-input::placeholder{color:var(--ui-faint)}',
    '.wrdb-select{appearance:none;background-image:none;cursor:pointer}',
    '.wrdb-select option{background:#0d1524;color:var(--ui-text)}',
    '.wrdb-hint{font-size:10.5px;color:var(--ui-faint);margin-top:5px;line-height:1.6}',

    /* 字段编辑表格 */
    '.wrdb-cols{border:1px solid var(--ui-line);border-radius:10px;overflow:hidden}',
    '.wrdb-col-h,.wrdb-col{display:grid;grid-template-columns:1.25fr 108px 46px 46px 1fr 28px;gap:7px;align-items:center}',
    '.wrdb-col-h{padding:7px 10px;background:rgba(255,255,255,.03);font-size:10.5px;color:var(--ui-faint);',
    'border-bottom:1px solid var(--ui-line)}',
    '.wrdb-col{padding:7px 10px;border-bottom:1px solid rgba(140,180,230,.07)}',
    '.wrdb-col:last-child{border-bottom:0}',
    '.wrdb-col .wrdb-input,.wrdb-col .wrdb-select{height:28px;font-size:12px}',
    '.wrdb-ck{display:flex;align-items:center;justify-content:center}',
    '.wrdb-ck input{width:14px;height:14px;accent-color:var(--accent);cursor:pointer}',
    '.wrdb-ck i{display:none;font-style:normal;font-size:11px;color:var(--ui-faint)}',
    '.wrdb-del{width:24px;height:24px;border:1px solid transparent;border-radius:6px;background:transparent;',
    'color:var(--ui-faint);font-size:13px;cursor:pointer}',
    '.wrdb-del:hover{color:var(--danger);border-color:rgba(255,138,117,.34);background:rgba(255,138,117,.08)}',

    /* 代码块 */
    '.wrdb-code{margin:0;padding:12px 14px;border:1px solid var(--ui-line);border-radius:10px;',
    'background:#060c16;color:#a8d8ff;font:11.5px/1.75 var(--mono);white-space:pre;overflow:auto;max-height:230px}',
    '.wrdb-code.sm{max-height:150px}',
    '.wrdb-code b{color:var(--accent);font-weight:400}',

    /* 信息块 */
    '.wrdb-box{border:1px solid var(--ui-line);border-radius:10px;padding:12px 14px;margin-bottom:12px;',
    'background:rgba(255,255,255,.02)}',
    '.wrdb-kv{display:flex;align-items:center;gap:9px;font:11.5px var(--mono);color:var(--ui-text);word-break:break-all}',
    '.wrdb-kv b{color:var(--accent);font-weight:700;font-family:var(--font);font-size:11.5px;flex:0 0 auto}',
    '.wrdb-kv .sp{flex:1}',
    '.wrdb-tip{font-size:11px;color:var(--ui-faint);line-height:1.7;margin-top:6px}',
    '.wrdb-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;',
    'font-size:10.5px;border:1px solid var(--ui-line);color:var(--ui-muted)}',
    '.wrdb-chip.on{color:#7fe3b0;border-color:rgba(127,227,176,.4);background:rgba(127,227,176,.1)}',
    '.wrdb-chip.pause{color:var(--gold);border-color:rgba(255,182,72,.4);background:rgba(255,182,72,.09)}',
    '.wrdb-seg{display:flex;gap:3px;padding:3px;border:1px solid var(--ui-line);border-radius:9px;',
    'background:rgba(255,255,255,.03);width:max-content}',
    '.wrdb-seg button{height:26px;padding:0 12px;border:0;border-radius:6px;background:transparent;',
    'color:var(--ui-muted);font-size:12px;cursor:pointer}',
    '.wrdb-seg button.on{background:rgba(58,210,245,.16);color:var(--accent)}',

    /* 通知 / 空态 */
    '.wrdb-note{display:flex;gap:10px;padding:12px 14px;border-radius:10px;font-size:12px;line-height:1.7;',
    'border:1px solid rgba(255,182,72,.3);background:rgba(255,182,72,.08);color:#ffd79a;margin-bottom:14px}',
    '.wrdb-note.err{border-color:rgba(255,138,117,.34);background:rgba(255,138,117,.08);color:#ffb3a5}',
    '.wrdb-empty{padding:50px 20px;text-align:center;color:var(--ui-faint);font-size:12.5px;line-height:2}',
    '.wrdb-empty b{display:block;font-size:14px;color:var(--ui-muted);margin-bottom:6px}',
    '.wrdb-grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}',

    /* 总览：模板 / 模型卡 */
    '.wrdb-nav{padding:10px 8px 0}',
    '.wrdb-nav button{width:100%;justify-content:flex-start;gap:6px}',
    '.wrdb-nav button.on{background:rgba(58,210,245,.13);border-color:rgba(58,210,245,.34);color:var(--accent)}',
    '.wrdb-sec{display:flex;align-items:baseline;gap:10px;margin:22px 0 10px;font-size:12.5px;font-weight:700}',
    '.wrdb-sec span{font-size:10.5px;font-weight:400;color:var(--ui-faint)}',
    '.wrdb-cardgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(238px,1fr));gap:10px}',
    '.wrdb-tpl{display:grid;grid-template-columns:34px 1fr;gap:2px 10px;text-align:left;padding:13px 14px;',
    'border:1px solid var(--ui-line);border-radius:11px;background:rgba(255,255,255,.022);color:var(--ui-text);cursor:pointer}',
    '.wrdb-tpl:hover{border-color:rgba(58,210,245,.4);background:rgba(58,210,245,.05)}',
    '.wrdb-tpl-i{grid-row:1/4;width:34px;height:34px;border-radius:9px;display:flex;align-items:center;',
    'justify-content:center;background:rgba(58,210,245,.12);color:var(--accent);font-size:15px}',
    '.wrdb-tpl b{font-size:12.5px;font-weight:700}',
    '.wrdb-tpl-d{grid-column:2;font-size:11px;color:var(--ui-muted);line-height:1.6}',
    '.wrdb-tpl-m{grid-column:2;font:10px var(--mono);color:var(--ui-faint);margin-top:3px;',
    'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.wrdb-tpl-b{grid-column:1/3;margin-top:8px;font-size:11px;color:var(--accent)}',
    '.wrdb-model{text-align:left;padding:12px 13px;border:1px solid var(--ui-line);border-radius:11px;',
    'background:rgba(255,255,255,.022);color:var(--ui-text);cursor:pointer}',
    '.wrdb-model:hover{border-color:rgba(58,210,245,.4)}',
    '.wrdb-model-h{display:flex;align-items:center;gap:8px}',
    '.wrdb-model-h b{flex:1;min-width:0;font-size:12.5px;font-weight:700;overflow:hidden;',
    'text-overflow:ellipsis;white-space:nowrap}',
    '.wrdb-model-m{margin-top:5px;font-size:10.5px;color:var(--ui-faint)}',
    '.wrdb-model-bar{height:3px;margin-top:9px;border-radius:999px;background:rgba(255,255,255,.06);overflow:hidden}',
    '.wrdb-model-bar i{display:block;height:100%;border-radius:999px;',
    'background:linear-gradient(90deg,var(--accent),var(--accent2))}',
    '.wrdb-be{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--ui-line);',
    'border-radius:11px;background:rgba(127,227,176,.045)}',
    '.wrdb-be-l{display:flex;align-items:center;gap:10px;min-width:0}',
    '.wrdb-be-l b{display:block;font-size:12px}',
    '.wrdb-be-l span{display:block;font-size:10.5px;color:var(--ui-faint);margin-top:2px}',
    '.wrdb-be-r{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.wrdb-dot{width:8px;height:8px;border-radius:50%;background:#7fe3b0;box-shadow:0 0 0 4px rgba(127,227,176,.16);flex:0 0 auto}',
    '.wrdb-export{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:13px 14px;border:1px dashed rgba(58,210,245,.34);',
    'border-radius:11px;background:rgba(58,210,245,.05);margin-top:12px}',
    '.wrdb-export-b{flex:1;min-width:220px}',
    '.wrdb-export-b b{display:block;font-size:12.5px}',
    '.wrdb-export-b span{display:block;margin-top:3px;font-size:10.5px;color:var(--ui-faint);line-height:1.6}',
    '.wrdb-danger{padding:13px 15px;border:1px dashed rgba(255,138,117,.34);',
    'border-radius:11px;background:rgba(255,138,117,.055);margin-top:12px}',
    '.wrdb-danger-h{font-size:12.5px;font-weight:600;color:#ffb3a5}',
    '.wrdb-danger-b{margin-top:5px;font-size:11px;color:var(--ui-faint);line-height:1.75}',
    '.wrdb-danger-b b{color:#ffb3a5;font-weight:600}',
    '.wrdb-danger-a{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}',

    /* 数据表 */
    '.wrdb-rowbar{display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap}',
    '.wrdb-tablewrap{overflow:auto;border:1px solid var(--ui-line);border-radius:10px}',
    '.wrdb-tb2{width:100%;border-collapse:collapse;font-size:11.5px;min-width:560px}',
    '.wrdb-tb2 th{position:sticky;top:0;background:#0d1524;text-align:left;padding:8px 10px;font-size:11px;',
    'font-weight:600;color:var(--ui-muted);border-bottom:1px solid var(--ui-line);white-space:nowrap}',
    '.wrdb-tb2 th i{display:block;font:9.5px var(--mono);font-style:normal;color:var(--ui-faint);font-weight:400;margin-top:2px}',
    '.wrdb-tb2 td{padding:7px 10px;border-bottom:1px solid rgba(140,180,230,.07);color:var(--ui-text);max-width:260px;overflow:hidden}',
    '.wrdb-tb2 tr:hover td{background:rgba(255,255,255,.02)}',
    '.wrdb-tb2 tr.is-edit td,.wrdb-tb2 tr.is-new td{background:rgba(58,210,245,.06)}',
    '.wrdb-tdno{width:40px;color:var(--ui-faint);font:10.5px var(--mono);text-align:center}',
    '.wrdb-tdact{width:118px;white-space:nowrap;text-align:right}',
    '.wrdb-tdact .wrdb-btn{height:22px;padding:0 7px;font-size:11px}',
    '.wrdb-cin{width:100%;min-width:80px;height:26px;padding:0 7px;border:1px solid rgba(58,210,245,.4);border-radius:6px;',
    'background:rgba(3,10,20,.5);color:var(--ui-text);font-size:11.5px;box-sizing:border-box}',
    '.wrdb-pk{font:9px var(--mono);padding:0 4px;border-radius:3px;background:rgba(58,210,245,.16);color:var(--accent)}',
    '.wrdb-pager{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:12px}',

    /* 手机 / 窄窗口 */
    '@media(max-width:760px){',
    '.wrdb-mask{padding:8px}',
    '.wrdb-shell{height:100%;border-radius:12px}',
    '.wrdb-body{flex-direction:column}',
    '.wrdb-side{flex:0 0 auto;border-right:0;border-bottom:1px solid var(--ui-line)}',
    '.wrdb-list{display:flex;flex-wrap:wrap;gap:5px;padding:0 8px 8px;max-height:120px;overflow-y:auto}',
    '.wrdb-tb{width:auto;max-width:47%;margin:0;flex:0 0 auto}',
    '.wrdb-side-f{flex-direction:row;align-items:center;gap:8px;padding:8px 10px;flex-wrap:wrap}',
    '.wrdb-side-f .wrdb-btn{width:auto;flex:0 0 auto;height:28px}',
    '.wrdb-mini{display:none}',
    '.wrdb-bar{flex-wrap:wrap;padding:10px 14px}',
    '.wrdb-col-h{display:none}',
    '.wrdb-col{grid-template-columns:1fr 1fr;gap:5px;padding:9px 10px}',
    '.wrdb-col .wrdb-ck{justify-content:flex-start;gap:5px}',
    '.wrdb-ck i{display:inline}',
    '.wrdb-pane{padding:12px}',
    '.wrdb-grid2{grid-template-columns:1fr}',
    '.wrdb-cardgrid{grid-template-columns:1fr}',
    '.wrdb-be-r{margin-left:0}',
    '.wrdb-tdact{width:96px}',
    '.wrdb-head .sub{display:none}',
    '}'
  ].join('\n');

  function injectCSS() {
    if ($('#wrdbStyle')) return;
    var st = document.createElement('style');
    st.id = 'wrdbStyle';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* 弹层只在第一次打开时建，之后复用 */
  function shell() {
    var mask = $('#wrdbMask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.className = 'wrdb-mask';
    mask.id = 'wrdbMask';
    mask.hidden = true;
    mask.innerHTML =
      '<div class="wrdb-shell" role="dialog" aria-modal="true" aria-label="项目数据后台">' +
        '<div class="wrdb-head">' +
          '<h2>⚙ 数据后台</h2>' +
          '<span class="sub" id="wrdbSub">当前项目的数据 · 建表 · 接口</span>' +
          '<span class="sp"></span>' +
          '<button class="wrdb-btn sm ghost" data-act="reload" title="重新读取本项目的表和接口">↻ 刷新</button>' +
          '<button class="wrdb-btn sm ghost" data-act="guide" title="数据库使用教程：建表、接口参数、导出后端">? 教程</button>' +
          '<button class="wrdb-x" data-act="close" aria-label="关闭">✕</button>' +
        '</div>' +
        '<div class="wrdb-body">' +
          '<div class="wrdb-side">' +
            '<div class="wrdb-nav"><button class="wrdb-btn sm" id="wrdbHome" data-act="home">▦ 项目总览</button></div>' +
            '<div class="wrdb-side-h"><span>这个项目的数据表</span><span id="wrdbCount"></span></div>' +
            '<div class="wrdb-list" id="wrdbList"></div>' +
            '<div class="wrdb-side-f">' +
              '<button class="wrdb-btn primary wide" id="wrdbNewBtn" data-act="new">＋ 新建数据表</button>' +
              '<div class="wrdb-mini" id="wrdbSideNote"></div>' +
            '</div>' +
          '</div>' +
          '<div class="wrdb-main" id="wrdbMain"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', onMaskClick);
    return mask;
  }

  /* ---------------- 数据加载 ---------------- */
  function loadOverview() {
    S.err = '';
    return api('/overview').then(function (d) {
      if (!d.ok) {
        S.tables = [];
        if (d.status === 401) { S.view = 'login'; S.err = d.msg || '请先登录'; }
        else if (d.status === 403) { S.view = 'noproj'; S.err = d.msg || '这个项目不属于当前账号'; }
        else S.err = d.msg || '读取失败';
        return d;
      }
      S.token = d.token || S.token;
      S.meta = d;
      if (d.project) { S.pname = d.project.name || S.pname; rememberProject(S.pid, S.pname); }
      S.tables = d.tables || [];
      if (S.view === 'table' && S.table && !S.tables.some(function (t) { return t.name === S.table; })) {
        S.view = 'home'; S.table = '';
      }
      return d;
    });
  }
  function loadStructure(name) {
    S.info = null;
    return api('/structure/' + encodeURIComponent(name) + '?v=' + Date.now()).then(function (d) {
      if (d.ok) S.info = d;
      else S.err = d.msg || '读取表结构失败';
    });
  }
  function loadCfg(name) {
    return api('/api/' + encodeURIComponent(name)).then(function (d) {
      if (d.ok) { S.cfg = d; } else {
        S.cfg = { table: name, token: '', methods: 'GET,POST', hits: 0, endpoint: endpointOf(name) };
      }
      return api('/members').then(function (m) {
        if (m && m.ok) S.members = m;
      }, function () { });
    });
  }
  function loadRows(page) {
    if (page) S.rpage = page;
    S.editKey = null;
    S.newRow = false;
    return api('/table/' + encodeURIComponent(S.table) + '?page=' + S.rpage + '&size=' + S.rsize)
      .then(function (d) {
        if (d.ok) S.rows = d;
        else S.rows = { table: S.table, columns: [], rows: [], pk: [], total: 0, page: 1, size: S.rsize, err: d.msg || '读取失败' };
      });
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    var sub = $('#wrdbSub');
    if (sub) sub.textContent = S.pid
      ? ('当前项目：' + (S.pname || S.pid) + ' · 表和数据只属于这个项目')
      : '每个项目有自己的数据库，先存到项目再建表';
    $('#wrdbCount').textContent = S.tables.length ? S.tables.length + ' 张' : '';
    $('#wrdbList').innerHTML = S.tables.length
      ? S.tables.map(function (t) {
        return '<button class="wrdb-tb' + (S.view === 'table' && t.name === S.table ? ' on' : '') +
          '" data-act="pick" data-table="' + esc(t.name) + '" title="' + esc(t.name) + '">' +
          '<b>' + esc(t.name) + '</b>' +
          '<i>' + nfmt(t.columns) + '列/' + nfmt(t.rows) + '行</i></button>';
      }).join('')
      : '<div class="wrdb-mini" style="padding:10px">' +
        (S.pid ? '这个项目还没有数据表' : '保存到项目后才能建表') + '</div>';
    var homeBtn = $('#wrdbHome');
    if (homeBtn) homeBtn.classList.toggle('on', S.view === 'home');
    /* 还没挂到项目上时，底部按钮改成「先存成项目」，别让人点了没反应 */
    var newBtn = $('#wrdbNewBtn');
    if (newBtn) {
      newBtn.textContent = S.pid ? '＋ 新建数据表' : '💾 先存成项目';
      newBtn.setAttribute('data-act', S.pid ? 'new' : 'saveproj');
    }
    var note = $('#wrdbSideNote');
    if (note) {
      note.innerHTML = S.pid
        ? '数据只属于「' + esc(S.pname || '当前项目') + '」，别的项目看不到。'
        : '数据跟着项目走，先把页面存到项目。';
    }
    $('#wrdbMain').innerHTML =
      S.view === 'noproj' ? noProjectHTML()
        : S.view === 'login' ? loginHTML()
          : S.view === 'new' ? newTableHTML()
            : S.view === 'home' ? homeHTML()
              : (S.view === 'table' && S.table) ? tableHTML() : emptyHTML();
    bindForm();
  }

  function emptyHTML() {
    return '<div class="wrdb-pane"><div class="wrdb-empty" style="text-align:left;max-width:540px;margin:0 auto">' +
      '<b>给这个项目建一张表</b>' +
      '这些表只属于「' + esc(S.pname || '当前项目') + '」，不会出现在别的项目里，也不是整站数据库。<br>' +
      '点左下角「＋ 新建数据表」，建完马上能开数据接口；把「数据列表 / 数据表单」插到页面里，' +
      '访问者提交的内容就存进这张表。' +
      '</div></div>';
  }

  function noProjectHTML() {
    return '<div class="wrdb-pane"><div class="wrdb-empty" style="text-align:left;max-width:560px;margin:0 auto">' +
      '<b>先把这个页面存成项目</b>' +
      '数据是跟着「项目」走的：一个项目一套表、一套接口密钥，互不干扰。' +
      '当前编辑器里还没有项目，所以没有可以挂数据库的地方。<br><br>' +
      '点下面的按钮，给这个页面起个名字存到「我的项目」，然后就能建表了。' +
      (S.err ? '<br><br><span style="color:var(--danger)">' + esc(S.err) + '</span>' : '') +
      '<br><br><button class="wrdb-btn primary" data-act="saveproj">💾 存成项目并继续</button>' +
      '</div></div>';
  }

  function loginHTML() {
    return '<div class="wrdb-pane"><div class="wrdb-empty" style="text-align:left;max-width:520px;margin:0 auto">' +
      '<b>登录后管理项目数据</b>' +
      '数据表归属于你的项目，需要登录确认身份。' +
      (S.err ? '<br><br><span style="color:var(--danger)">' + esc(S.err) + '</span>' : '') +
      '<br><br><button class="wrdb-btn primary" data-act="login">去登录</button>' +
      '</div></div>';
  }

  /* --- 建表 --- */
  function newTableHTML() {
    var d = S.draft;
    var rows = d.cols.map(function (c, i) { return colRowHTML(c, i); }).join('');
    return '<div class="wrdb-bar"><h3>新建数据表</h3>' +
      '<span class="wrdb-chip">只建在「' + esc(S.pname || '当前项目') + '」里</span>' +
      '<span class="sp"></span>' +
      '<button class="wrdb-btn sm ghost" data-act="cancelnew">取消</button></div>' +
      '<div class="wrdb-pane">' +
      (S.err ? '<div class="wrdb-note err">' + esc(S.err) + '</div>' : '') +
      '<div class="wrdb-field"><label class="wrdb-label" for="wrdbName">表名</label>' +
      '<input class="wrdb-input" id="wrdbName" placeholder="例如 article" value="' + esc(d.name) + '" spellcheck="false" maxlength="41">' +
      '<div class="wrdb-hint">小写字母开头，2–41 位，只能用字母、数字、下划线。建表时会自动补一个自增主键 <code>id</code>（除非你自己指定了主键）。</div></div>' +
      '<div class="wrdb-label">字段</div>' +
      '<div class="wrdb-cols"><div class="wrdb-col-h"><span>字段名</span><span>类型</span><span>主键</span><span>非空</span><span>默认值</span><span></span></div>' +
      rows + '</div>' +
      '<div style="margin-top:10px"><button class="wrdb-btn sm" data-act="addcol">＋ 添加字段</button></div>' +
      '<div class="wrdb-label" style="margin-top:18px">建表语句（实时预览）</div>' +
      '<pre class="wrdb-code" id="wrdbDdl">' + esc(ddlOf(d)) + '</pre>' +
      '<div style="display:flex;gap:10px;align-items:center;margin-top:16px">' +
      '<button class="wrdb-btn primary" data-act="create">创建数据表</button>' +
      '<button class="wrdb-btn ghost" data-act="cancelnew">取消</button>' +
      '<span class="wrdb-hint" style="margin:0">创建后可以直接在「数据接口」里生成密钥，页面就能读写这张表。</span>' +
      '</div></div>';
  }

  function colRowHTML(c, i) {
    var opts = TYPES.map(function (t) {
      return '<option value="' + t[0] + '"' + (c.type === t[0] ? ' selected' : '') + '>' + t[1] + '</option>';
    }).join('');
    return '<div class="wrdb-col" data-i="' + i + '">' +
      '<input class="wrdb-input" data-f="name" placeholder="字段名" value="' + esc(c.name) + '" spellcheck="false" maxlength="41">' +
      '<select class="wrdb-select" data-f="type">' + opts + '</select>' +
      '<label class="wrdb-ck"><input type="checkbox" data-f="pk"' + (c.pk ? ' checked' : '') + '><i>主键</i></label>' +
      '<label class="wrdb-ck"><input type="checkbox" data-f="notnull"' + (c.notnull ? ' checked' : '') + '><i>非空</i></label>' +
      '<input class="wrdb-input" data-f="def" placeholder="留空" value="' + esc(c.def || '') + '" spellcheck="false">' +
      '<button class="wrdb-del" data-act="delcol" data-i="' + i + '" title="删除这一行">✕</button>' +
      '</div>';
  }

  /* --- 单表 --- */
  function tableHTML() {
    var t = S.tables.filter(function (x) { return x.name === S.table; })[0] || { name: S.table, columns: 0, rows: 0 };
    return '<div class="wrdb-bar"><h3>' + esc(t.name) + '</h3>' +
      '<span class="wrdb-chip">' + nfmt(t.columns) + ' 个字段 · ' + nfmt(t.rows) + ' 行</span>' +
      '<span class="sp"></span>' +
      '<div class="wrdb-tabs">' +
        '<button class="wrdb-tab' + (S.tab === 'data' ? ' on' : '') + '" data-act="tab" data-tab="data">数据</button>' +
        '<button class="wrdb-tab' + (S.tab === 'struct' ? ' on' : '') + '" data-act="tab" data-tab="struct">结构</button>' +
        '<button class="wrdb-tab' + (S.tab === 'api' ? ' on' : '') + '" data-act="tab" data-tab="api">数据接口</button>' +
      '</div></div>' +
      '<div class="wrdb-pane">' +
      (S.err ? '<div class="wrdb-note err">' + esc(S.err) + '</div>' : '') +
      (S.tab === 'struct' ? structHTML() : S.tab === 'api' ? apiHTML() : dataHTML()) +
      '</div>';
  }

  function structHTML() {
    var info = S.info && S.info.name === S.table ? S.info : null;
    if (!info) return '<div class="wrdb-empty">正在读取表结构…</div>';
    var rows = info.columns.map(function (c) {
      return '<div class="wrdb-col" style="grid-template-columns:1.4fr 1fr 60px 60px 1fr;cursor:default">' +
        '<b style="font-size:12px;font-weight:600">' + esc(c.name) +
        (c.pk ? ' <span class="wrdb-chip on" style="padding:0 6px">PK</span>' : '') + '</b>' +
        '<span style="font:11px var(--mono);color:var(--ui-muted)">' + esc(SQL_TYPE[c.type] || c.type) + '</span>' +
        '<span class="wrdb-hint" style="margin:0">' + (c.pk ? '主键' : (c.notnull ? '非空' : '可空')) + '</span>' +
        '<span class="wrdb-hint" style="margin:0">' + (c.pk ? '—' : esc(String(c.default || '—')).slice(0, 18)) + '</span>' +
        '<span></span></div>';
    }).join('');
    return '<div class="wrdb-cols"><div class="wrdb-col-h" style="grid-template-columns:1.4fr 1fr 60px 60px 1fr">' +
      '<span>字段</span><span>类型</span><span>约束</span><span>默认值</span><span></span></div>' + rows + '</div>' +
      (S.addOpen ? addFieldHTML() : '') +
      '<div style="display:flex;gap:10px;align-items:center;margin-top:14px">' +
      '<button class="wrdb-btn sm" data-act="addfield">' + (S.addOpen ? '收起' : '＋ 添加字段') + '</button>' +
      '<span class="sp" style="flex:1"></span>' +
      '<button class="wrdb-btn sm danger" data-act="drop">删除这张表</button>' +
      '</div>' +
      (info.ddl ? '<div class="wrdb-label" style="margin-top:16px">建表语句</div>' +
        '<pre class="wrdb-code sm">' + esc(info.ddl) + '</pre>' : '');
  }

  function addFieldHTML() {
    var opts = TYPES.map(function (t) {
      return '<option value="' + t[0] + '">' + t[1] + '</option>';
    }).join('');
    return '<div class="wrdb-box" style="margin-top:14px">' +
      '<div class="wrdb-label">给这张表加一个字段</div>' +
      '<div style="display:grid;grid-template-columns:1.3fr 110px 1fr 78px;gap:8px;align-items:center">' +
      '<input class="wrdb-input" id="wrdbFn" placeholder="字段名" spellcheck="false" maxlength="41">' +
      '<select class="wrdb-select" id="wrdbFt">' + opts + '</select>' +
      '<input class="wrdb-input" id="wrdbFd" placeholder="默认值（可留空）" spellcheck="false">' +
      '<label class="wrdb-ck" style="gap:6px;font-size:11.5px;color:var(--ui-muted)">' +
      '<input type="checkbox" id="wrdbFnn">非空</label>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '<button class="wrdb-btn primary sm" data-act="commitfield">确认添加</button>' +
      '<span class="wrdb-hint" style="margin:0">已有数据不会受影响；非空字段没填默认值时会自动补空字符串。</span>' +
      '</div></div>';
  }

  var PERM_LABEL = { key: '只认密钥', public: '所有人', login: '需登录', owner: '仅本人' };
  function selHTML(k, v) {
    var cur = v || 'key';
    return '<select class="wrdb-input" data-k="' + k + '" style="width:auto;display:inline-block;padding:4px 8px">' +
      Object.keys(PERM_LABEL).map(function (x) {
        return '<option value="' + x + '"' + (x === cur ? ' selected' : '') + '>' + PERM_LABEL[x] + '</option>';
      }).join('') + '</select>';
  }
  function ownerHTML(v) {
    var cols = ((S.info && S.info.name === S.table ? S.info.columns : null) ||
      (S.rows && S.rows.table === S.table ? S.rows.columns : []) || [])
      .filter(function (c) { return c && !c.pk; });
    var opts = ['<option value="">不设置</option>'];
    cols.forEach(function (c) {
      opts.push('<option value="' + esc(c.name) + '"' + (c.name === v ? ' selected' : '') + '>' +
        esc(c.name) + '</option>');
    });
    return '<select class="wrdb-input" data-k="owner_field" style="width:auto;display:inline-block;padding:4px 8px">' +
      opts.join('') + '</select>';
  }

  function apiHTML() {
    var cfg = S.cfg && S.cfg.table === S.table ? S.cfg : null;
    if (!cfg) return '<div class="wrdb-empty">正在读取接口配置…</div>';
    var has = !!cfg.token;
    var methods = String(cfg.methods || '').split(',');
    var paused = has && !methods.filter(function (m) { return m; }).length;
    var ep = cfg.endpoint || endpointOf(S.table);
    var state = !has ? '<span class="wrdb-chip">未开通</span>'
      : paused ? '<span class="wrdb-chip pause">已暂停</span>'
        : '<span class="wrdb-chip on">● 已开通</span>';
    var snippet = snippetOf(cfg, ep);

    return '<div class="wrdb-box">' +
      '<div class="wrdb-kv">状态 ' + state + '<span class="sp"></span>' +
      '<span class="wrdb-hint" style="margin:0">已调用 ' + nfmt(cfg.hits || 0) + ' 次</span></div>' +
      (S.members ? '<div class="wrdb-kv" style="margin-top:8px">会员 <b>' + nfmt(S.members.total || 0) +
        '</b> 人<span class="sp"></span><span class="wrdb-hint" style="margin:0">注册在「' +
        esc(S.pname || '这个项目') + '」下，只属于这个站</span></div>' : '') +
      '</div>' +

      '<div class="wrdb-box"><div class="wrdb-kv">接口地址 <b>' + esc(ep) + '</b>' +
      '<button class="wrdb-btn sm ghost" data-act="copyep" style="margin-left:auto">⧉ 复制</button></div>' +
      '<div class="wrdb-tip">这是本项目专属的地址，别的项目访问不到；访问者不需要登录，密钥相当于这张表的密码。</div></div>' +

      '<div class="wrdb-box"><div class="wrdb-kv">密钥 ' +
      (has ? '<code style="font-family:var(--mono);font-size:11.5px;color:var(--accent)">' +
        esc(cfg.token) + '</code>' +
        '<button class="wrdb-btn sm ghost" data-act="copykey">⧉ 复制</button>' +
        '<button class="wrdb-btn sm danger" data-act="resetkey">重置</button>'
        : '<span style="color:var(--ui-faint);font-family:var(--font)">还没生成</span>' +
        '<button class="wrdb-btn sm primary" data-act="genkey" style="margin-left:auto">生成密钥</button>') +
      '</div>' +
      '<div class="wrdb-tip">重置后旧密钥立刻失效，已经发布的页面要跟着换；只改下面的开关不会换密钥。</div></div>' +

      '<div class="wrdb-box"><div class="wrdb-label" style="margin-bottom:8px">开放的操作</div>' +
      '<div class="wrdb-seg">' +
      '<button data-act="method" data-m="GET" class="' + (methods.indexOf('GET') >= 0 ? 'on' : '') + '">读取 GET</button>' +
      '<button data-act="method" data-m="POST" class="' + (methods.indexOf('POST') >= 0 ? 'on' : '') + '">写入 POST</button>' +
      '</div>' +
      '<div class="wrdb-tip">关掉写入就只能读；两个都关掉等于暂停接口，密钥仍然保留，改回来页面不用换密钥。</div></div>' +

      '<div class="wrdb-box" id="wrdbPerm"><div class="wrdb-label" style="margin-bottom:8px">访问权限</div>' +
      '<div class="wrdb-kv" style="gap:14px;flex-wrap:wrap">' +
      '<label style="font-size:12px;color:var(--ui-muted)">读取 ' + selHTML('access', cfg.access) + '</label>' +
      '<label style="font-size:12px;color:var(--ui-muted)">写入 ' + selHTML('waccess', cfg.waccess) + '</label>' +
      '</div>' +
      '<div class="wrdb-kv" style="margin-top:10px">' +
      '<label style="font-size:12px;color:var(--ui-muted)">归属字段 ' + ownerHTML(cfg.owner_field) + '</label>' +
      '</div>' +
      '<div class="wrdb-tip">只认密钥＝必须带 key，最安全；所有人＝不登录也能读写；需登录＝必须有项目会员账号；' +
      '仅本人＝只能看到、修改自己的行（靠归属字段自动填当前用户 id）。填了密钥的调用一律放行，方便你在后台维护。</div></div>' +

      '<div class="wrdb-box"><div class="wrdb-label" style="margin-bottom:8px">直接放进页面</div>' +
      (has
        ? '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
          '<button class="wrdb-btn sm primary" data-act="addlist">＋ 数据列表</button>' +
          '<button class="wrdb-btn sm" data-act="addform">＋ 数据表单</button>' +
          '<button class="wrdb-btn sm" data-act="addlogin">＋ 登录注册</button>' +
          '<span class="wrdb-hint" style="margin:0">插到页面末尾，接口地址和密钥自动填好</span></div>'
        : '<div class="wrdb-hint" style="margin:0">先生成密钥，才能把这张表接到页面。</div>') +
      '</div>' +
      '<div class="wrdb-label" style="margin:16px 0 8px">页面里怎么用</div>' +
      '<pre class="wrdb-code" id="wrdbSnippet">' + esc(snippet) + '</pre>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '<button class="wrdb-btn sm primary" data-act="copysnippet">⧉ 复制这段代码</button>' +
      '<span class="wrdb-hint" style="margin:0">把「你的密钥」换成上面那串，字段按表的实际列名改。</span>' +
      '</div>' +
      '<div class="wrdb-export">' +
      '<div class="wrdb-export-b"><b>把这个项目的后端带走</b>' +
      '<span>导出 Flask + SQLite 后端包：表结构、现有数据、接口密钥都在里面，' +
      '放到自己的服务器上就能独立运行，不再依赖本站。</span></div>' +
      '<button class="wrdb-btn" data-act="exportdb">⤓ 导出后端包</button>' +
      '</div></div>';
  }

  /* 按表的真实字段生成提交 / 读取两段代码，用户不用自己拼 */
  function sampleOf(c) {
    if (c.type === 'integer' || c.type === 'real' || c.type === 'numeric') return '0';
    if (c.type === 'boolean') return 'true';
    if (c.type === 'date') return "'2026-01-01'";
    if (c.type === 'datetime') return "'2026-01-01 00:00:00'";
    return c.name === 'title' ? "'标题'" : "'示例文字'";
  }
  function snippetOf(cfg, ep) {
    var cols = (S.info && S.info.columns || []).filter(function (c) {
      return !c.pk && !c.default;
    });
    var sample = cols.slice(0, 6).map(function (c) {
      return '  ' + c.name + ': ' + sampleOf(c);
    });
    var key = cfg.token ? cfg.token : '你的密钥';
    return "// 提交一条数据\nfetch('" + ep + "?key=" + key + "', {\n" +
      "  method: 'POST',\n" +
      "  headers: { 'Content-Type': 'application/json' },\n" +
      "  body: JSON.stringify({\n" + (sample.join(',\n') || "  // 这张表没有可写字段") + "\n  })\n" +
      "}).then(function (r) { return r.json(); }).then(console.log);\n\n" +
      "// 读最新 10 条\nfetch('" + ep + "?key=" + key + "&limit=10&dir=desc')\n" +
      "  .then(function (r) { return r.json(); })\n" +
      "  .then(function (res) { console.log(res.data); });";
  }

  /* ---------------- 项目总览 ---------------- */
  function homeHTML() {
    var rows = 0, onN = 0;
    S.tables.forEach(function (t) {
      if (t.rows > 0) rows += t.rows;
      if (t.api) onN++;
    });

    var tpls = TEMPLATES.map(function (t) {
      var fc = 0, names = [];
      t.tables.forEach(function (x) { fc += x.cols.length; names.push(x.name); });
      return '<button class="wrdb-tpl" data-act="tpl" data-key="' + t.key + '">' +
        '<span class="wrdb-tpl-i">' + t.ico + '</span>' +
        '<b>' + t.name + '</b>' +
        '<span class="wrdb-tpl-d">' + t.desc + '</span>' +
        '<span class="wrdb-tpl-m">' + esc(names.join(' · ')) + ' · ' + fc + ' 个字段</span>' +
        '<span class="wrdb-tpl-b">' + (S.tplBusy === t.key ? '正在创建…' : '一键创建 →') + '</span>' +
        '</button>';
    }).join('');

    var models = S.tables.length ? S.tables.map(function (t) {
      var chip = t.api ? '<span class="wrdb-chip on">接口已开</span>' : '<span class="wrdb-chip">未开接口</span>';
      var pct = rows ? Math.min(100, Math.max(4, (Math.max(0, t.rows) / rows) * 100)) : 4;
      return '<button class="wrdb-model" data-act="pick" data-table="' + esc(t.name) + '">' +
        '<div class="wrdb-model-h"><b>' + esc(t.name) + '</b>' + chip + '</div>' +
        '<div class="wrdb-model-m">' + nfmt(t.columns) + ' 个字段 · ' + nfmt(t.rows) + ' 行</div>' +
        '<div class="wrdb-model-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
        '</button>';
    }).join('') : '<div class="wrdb-hint">还没有自己的表。上面挑个模板，或者点左下角「＋ 新建数据表」。</div>';

    return '<div class="wrdb-bar"><h3>项目总览</h3><span class="sp"></span>' +
      '<button class="wrdb-btn sm ghost" data-act="health">检查连接</button>' +
      '<button class="wrdb-btn sm" data-act="enableall">⚡ 全部开通接口</button>' +
      '<button class="wrdb-btn sm" data-act="exportdb">⤓ 导出后端</button></div>' +
      '<div class="wrdb-pane">' +
      (S.err ? '<div class="wrdb-note err">' + esc(S.err) + '</div>' : '') +
      '<div class="wrdb-hero">' +
        '<div class="wrdb-hero-i">▤</div>' +
        '<div class="wrdb-hero-b"><b>' + esc(S.pname || '当前项目') + '</b>' +
        '<span>' + S.tables.length + ' 张表 · ' + nfmt(rows) + ' 行数据 · ' + onN + ' 张表已开接口' +
        (S.meta ? ' · ' + esc(S.meta.engineLabel || '') : '') + '</span></div>' +
        '<div class="wrdb-hero-r">' +
        (S.health ? '<span class="wrdb-chip on">' + esc(S.health) + '</span>' : '') +
        '<span class="wrdb-chip">只属于这个项目</span>' +
        '</div>' +
      '</div>' +
      '<div class="wrdb-sec">一键建站数据<span>选一个模板：表、字段、样例数据和接口一次建好</span></div>' +
      '<div class="wrdb-cardgrid">' + tpls + '</div>' +
      '<div class="wrdb-sec">数据模型<span>点卡片录数据、改字段、开接口</span></div>' +
      '<div class="wrdb-cardgrid">' + models + '</div>' +
      '<div class="wrdb-export">' +
      '<div class="wrdb-export-b"><b>导出这个项目的后端</b>' +
      '<span>一套 Flask + SQLite 服务，含建表语句、现有数据和接口密钥。' +
      '和导出的网页放在一台服务器上，数据就完全归你自己。</span></div>' +
      '<button class="wrdb-btn" data-act="exportdb">⤓ 下载 .zip</button>' +
      '</div>' +
      (S.tables.length ?
        '<div class="wrdb-danger">' +
        '<div class="wrdb-danger-h">⚠ 删库</div>' +
        '<div class="wrdb-danger-b">会删掉「<b>' + esc(S.pname || '当前项目') + '</b>」的全部 <b>' +
        S.tables.length + ' 张表</b>和 <b>' + nfmt(rows) + ' 行数据</b>，接口密钥一起作废，不能撤销。' +
        '已经插进页面的数据组件不会消失，只是读不到数据了。' +
        '只想清内容、留住表结构，用「清空数据」。</div>' +
        '<div class="wrdb-danger-a">' +
        '<button class="wrdb-btn sm" data-act="cleardata">清空数据（保留表）</button>' +
        '<button class="wrdb-btn sm danger" data-act="dropdb">删除整个数据库</button>' +
        '</div></div>' : '') +
      '</div>';
  }

  /* ---------------- 数据行 ---------------- */
  function dataHTML() {
    var d = S.rows && S.rows.table === S.table ? S.rows : null;
    var head = '<div class="wrdb-rowbar">' +
      '<span class="wrdb-hint" style="margin:0">' +
      (d ? (d.err ? '读取失败' : '共 ' + nfmt(d.total) + ' 行') : '读取中…') + '</span>' +
      '<span style="flex:1"></span>' +
      '<button class="wrdb-btn sm" data-act="newrow">＋ 新增一行</button>' +
      '<button class="wrdb-btn sm ghost" data-act="reloadrows">↻ 刷新</button></div>';

    if (d && d.err) return head + '<div class="wrdb-note err">' + esc(d.err) + '</div>';
    if (!d) return head + '<div class="wrdb-empty">正在读取数据…</div>';

    var cols = d.columns || [];
    var pk = d.pk || [];
    if (!cols.length) return head + '<div class="wrdb-empty">这张表还没有字段。</div>';

    var keyOf = function (r) {
      var o = {};
      pk.forEach(function (c) { o[c] = r[c]; });
      return JSON.stringify(o);
    };
    var raw = function (v) {
      if (v && typeof v === 'object') return String(v.text == null ? '' : v.text);
      return v == null ? '' : String(v);
    };
    var cell = function (v) {
      var t = raw(v);
      return '<span title="' + esc(t.slice(0, 200)) + '">' + esc(t.length > 70 ? t.slice(0, 70) + '…' : t) + '</span>';
    };
    var editRow = function (r, isNew) {
      return '<tr class="' + (isNew ? 'is-new' : 'is-edit') + '">' +
        '<td class="wrdb-tdno">' + (isNew ? '新' : '✎') + '</td>' +
        cols.map(function (c) {
          if (c.pk) return '<td>' + (isNew ? '<span class="wrdb-hint" style="margin:0">自动</span>' : cell(r[c.name])) + '</td>';
          var ov = isNew ? '' : raw(r[c.name]);
          return '<td><input class="wrdb-cin" data-k="' + esc(c.name) + '" data-o="' + esc(ov) +
            '" value="' + esc(ov) + '"></td>';
        }).join('') +
        '<td class="wrdb-tdact">' +
        '<button class="wrdb-btn sm primary" data-act="' + (isNew ? 'savenew' : 'saverow') + '"' +
        (isNew ? '' : ' data-key="' + esc(keyOf(r)) + '"') + '>保存</button>' +
        '<button class="wrdb-btn sm ghost" data-act="cancelrow">取消</button></td></tr>';
    };

    var body = '';
    if (S.newRow) body += editRow({}, true);
    (d.rows || []).forEach(function (r, i) {
      var no = (Math.max(1, d.page || 1) - 1) * (d.size || 20) + i + 1;
      if (S.editKey && pk.length && keyOf(r) === S.editKey) { body += editRow(r, false); return; }
      body += '<tr><td class="wrdb-tdno">' + no + '</td>' + cols.map(function (c) {
        return '<td>' + cell(r[c.name]) + '</td>';
      }).join('') + '<td class="wrdb-tdact">' +
        (!pk.length ? '<span class="wrdb-hint" style="margin:0">—</span>' :
          '<button class="wrdb-btn sm ghost" data-act="editrow" data-key="' + esc(keyOf(r)) + '">编辑</button>' +
          '<button class="wrdb-btn sm danger" data-act="delrow" data-key="' + esc(keyOf(r)) + '">删除</button>') +
        '</td></tr>';
    });

    var pages = Math.max(1, Math.ceil((d.total || 0) / (d.size || 20)));
    var pager = pages > 1 ? '<div class="wrdb-pager">' +
      '<button class="wrdb-btn sm" data-act="page" data-p="' + ((d.page || 1) - 1) + '"' +
      ((d.page || 1) <= 1 ? ' disabled' : '') + '>← 上一页</button>' +
      '<span class="wrdb-hint" style="margin:0">第 ' + (d.page || 1) + ' / ' + pages + ' 页</span>' +
      '<button class="wrdb-btn sm" data-act="page" data-p="' + ((d.page || 1) + 1) + '"' +
      ((d.page || 1) >= pages ? ' disabled' : '') + '>下一页 →</button></div>' : '';

    return head +
      '<div class="wrdb-tablewrap"><table class="wrdb-tb2"><thead><tr><th class="wrdb-tdno">#</th>' +
      cols.map(function (c) {
        return '<th>' + esc(c.name) + (c.pk ? ' <span class="wrdb-pk">PK</span>' : '') +
          '<i>' + esc(String(c.type || '').slice(0, 14)) + '</i></th>';
      }).join('') + '<th class="wrdb-tdact">操作</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="' + (cols.length + 2) + '"><div class="wrdb-empty" style="padding:26px">还没有数据，点「＋ 新增一行」开始</div></td></tr>') +
      '</tbody></table></div>' + pager;
  }

  function saveRow(mode, key) {
    var d = S.rows;
    if (!d) return;
    var tr = $('#wrdbMain tr.is-edit') || $('#wrdbMain tr.is-new');
    if (!tr) return;
    var values = {};
    $$('[data-k]', tr).forEach(function (inp) {
      var k = inp.getAttribute('data-k');
      var v = inp.value;
      if (mode === 'new') {
        if (v === '') return;                   /* 新增时空值不写，交给默认值 */
      } else if (v === inp.getAttribute('data-o')) {
        return;                                  /* 只提交改动过的字段 */
      }
      values[k] = v;
    });
    if (!Object.keys(values).length) { toast('至少填一个字段', true); return; }
    var payload = { action: mode === 'new' ? 'insert' : 'update', values: values };
    if (mode !== 'new') {
      try { payload.key = JSON.parse(key || '{}'); } catch (e) { return; }
    }
    api('/row/' + encodeURIComponent(S.table), { method: 'POST', body: payload })
      .then(function (r) {
        if (!r.ok) { toast(r.msg || '保存失败', true); return; }
        toast(mode === 'new' ? '✓ 已新增一行' : '✓ 已保存');
        S.editKey = null; S.newRow = false;
        return loadRows().then(function () { return loadOverview(); }).then(function () { render(); });
      });
  }

  function removeRow(key) {
    var o;
    try { o = JSON.parse(key || '{}'); } catch (e) { return; }
    if (!window.confirm('删除这条记录？删掉不能恢复。')) return;
    api('/row/' + encodeURIComponent(S.table), { method: 'POST', body: { action: 'delete', key: o } })
      .then(function (r) {
        if (!r.ok) { toast(r.msg || '删除失败', true); return; }
        toast('✓ 已删除');
        return loadRows().then(function () { return loadOverview(); }).then(function () { render(); });
      });
  }

  /* ---------------- 建站模板 ---------------- */
  function tplPayload(tpl) {
    return tpl.tables.map(function (t) {
      return {
        name: t.name,
        columns: t.cols.map(function (c) {
          return { name: c.n, type: c.t, notnull: !!c.nn, pk: false,
                   default: c.d == null ? '' : String(c.d), unique: false };
        }),
        rows: t.rows || []
      };
    });
  }
  function runTemplate(key) {
    if (S.busy) return;
    var tpl = TEMPLATES.filter(function (t) { return t.key === key; })[0];
    if (!tpl) return;
    var names = tpl.tables.map(function (t) { return t.name; }).join('、');
    if (!window.confirm('「' + tpl.name + '」会在这个项目里建：' + names + '，并写入几条样例数据。\n' +
      '同名表会跳过，不会覆盖已有数据。要继续吗？')) return;
    S.busy = true; S.tplBusy = key; S.err = ''; render();
    api('/import-template', { method: 'POST', body: { tables: tplPayload(tpl) } }).then(function (d) {
      S.busy = false; S.tplBusy = '';
      if (!d.ok) { S.err = d.msg || '创建失败'; return loadOverview().then(function () { render(); }); }
      toast('✓ 建了 ' + (d.made || []).length + ' 张表、' + (d.seeded || 0) + ' 条样例' +
        ((d.skipped || []).length ? '，跳过 ' + d.skipped.length + ' 张已有表' : ''));
      return loadOverview().then(function () {
        S.view = 'home'; S.editKey = null; render();
      });
    }, function () {
      S.busy = false; S.tplBusy = '';
      S.err = '网络中断，建表没有完成';
      render();
    });
  }

  function enableAll() {
    var off = S.tables.filter(function (t) { return !t.api; });
    if (!off.length) { toast(S.tables.length ? '所有表都已经开好接口了' : '还没有自己的表', !S.tables.length); return; }
    if (!window.confirm('给这 ' + off.length + ' 张表开通数据接口（读写）？已经开过的会保留原密钥。')) return;
    var okN = 0;
    var seq = Promise.resolve();
    off.forEach(function (t) {
      seq = seq.then(function () {
        return api('/api/' + encodeURIComponent(t.name), { method: 'POST', body: { methods: 'GET,POST' } })
          .then(function (d) { if (d.ok) okN++; });
      });
    });
    seq.then(function () {
      toast('✓ 已开通 ' + okN + ' / ' + off.length + ' 张表的接口');
      return loadOverview().then(function () { render(); });
    });
  }

  function checkHealth() {
    var t0 = Date.now();
    fetch('/api/health', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function () {
      var ms = Date.now() - t0;
      S.health = '响应 ' + ms + ' ms';
      toast('✓ 后端正常，响应 ' + ms + ' ms');
      render();
    }, function () {
      S.health = '';
      toast('连不上后端，确认服务还在跑', true);
    });
  }

  /* ---------------- 把表接到页面 ---------------- */
  function labelOf(name) {
    return ({ article: '最新文章', work: '作品', product: '商品', guestbook: '留言',
      signup: '报名', note_book: '最新笔记' })[name] || name;
  }
  function sampleFromRows(cols) {
    var d = S.rows && S.rows.table === S.table ? S.rows : null;
    if (!d || !d.rows || !d.rows.length) {
      return '第一行 | 这是示例摘要，导出后会换成数据库里的真实内容 | 2026-03-18\n' +
        '第二行 | 版式可以切卡片 / 列表 / 表格 | 2026-03-11';
    }
    var use = cols.slice(0, 3);
    return d.rows.slice(0, 3).map(function (r) {
      return use.map(function (c) {
        var v = r[c.name] == null ? '' : String(r[c.name]);
        return v.replace(/\s+/g, ' ').replace(/\|/g, '/').slice(0, 40);
      }).join(' | ');
    }).join('\n');
  }
  function insertBlock(kind) {
    var site = window.__wrSite;
    if (!site || !site.getProject || !site.loadProject) { toast('编辑器还在加载，稍等一秒再点', true); return; }
    var cfg = S.cfg && S.cfg.table === S.table ? S.cfg : null;
    var key = cfg && cfg.token ? cfg.token : '';
    var cols = ((S.rows && S.rows.table === S.table ? S.rows.columns : null) ||
      (S.info && S.info.name === S.table ? S.info.columns : []) || [])
      .filter(function (c) { return !c.pk; });
    var proj = site.getProject();
    if (!proj || !Array.isArray(proj.blocks)) { toast('读不到当前项目，请刷新编辑器', true); return; }
    var p, type;
    if (kind === 'authbox') {
      type = 'authbox';
      p = {
        auTitle: '登录你的账户',
        auSub: '登录后可以发布内容、查看自己的记录。',
        auBase: baseUrl() + '/api/auth',
        auShowReg: '1'
      };
    } else if (kind === 'datalist') {
      type = 'datalist';
      p = {
        dlTitle: labelOf(S.table), dlTable: S.table, dlKey: key,
        dlBase: baseUrl(),
        dlLayout: 'card', dlLimit: '6', dlDir: 'desc',
        dlShow: cols.slice(0, 3).map(function (c) { return c.name; }).join(', '),
        dlEmpty: '还没有数据，去「⚙ 数据」里录几条试试。',
        dlSample: sampleFromRows(cols)
      };
    } else {
      type = 'dataform';
      var fields = cols.filter(function (c) { return !c.default; }).slice(0, 6);
      var longNames = /^(body|content|desc|summary|note|intro|detail)$/;
      p = {
        dfTitle: '写一条' + labelOf(S.table), dfTable: S.table, dfKey: key,
        dfBase: baseUrl(),
        dfFields: (fields.length ? fields : [{ name: 'title', type: 'text' }]).map(function (c) {
          var ty = String(c.type || '').toLowerCase();
          var field = longNames.test(c.name) ? 'textarea'
            : (ty.indexOf('int') === 0 || ty.indexOf('real') === 0 || ty.indexOf('numeric') === 0 ||
               ty.indexOf('float') === 0 || ty.indexOf('decimal') === 0) ? 'number'
              : (ty.indexOf('date') === 0) ? 'date' : 'text';
          return [c.name, LABELS[c.name] || c.name, field, c.notnull ? '1' : '0'].join(' | ');
        }).join('\n'),
        dfBtn: '提交', dfOk: '✓ 已提交，谢谢！',
        dfNote: '提交后可以在数据列表里看到。'
      };
    }
    proj.blocks.push({ type: type, p: p });
    if (!site.loadProject(proj)) { toast('插入失败，请从素材库手动添加', true); return; }
    close();
    toast('✓ 已插到页面末尾：' + (kind === 'datalist' ? '数据列表' : kind === 'authbox' ? '登录注册' : '数据表单'));
  }

  /* ---------------- 交互 ---------------- */
  function onMaskClick(e) {
    var act = e.target.closest('[data-act]');
    if (!act) {
      if (e.target === $('#wrdbMask')) close();
      return;
    }
    var a = act.getAttribute('data-act');
    if (a === 'close') return close();
    if (a === 'guide') { window.open('dbguide.html', '_blank', 'noopener'); return; }
    if (a === 'reload') return refresh();
    if (a === 'new') {
      if (!S.pid) { S.view = 'noproj'; return render(); }
      return startNew();
    }
    if (a === 'cancelnew') { S.view = S.table ? 'table' : 'home'; S.err = ''; return render(); }
    if (a === 'pick') {
      S.table = act.getAttribute('data-table');
      S.view = 'table'; S.tab = 'data'; S.addOpen = false; S.err = '';
      S.rows = null; S.editKey = null; S.newRow = false; S.rpage = 1;
      render();
      return Promise.all([loadRows(), loadStructure(S.table)]).then(function () {
        if (S.view === 'table' && S.table === act.getAttribute('data-table')) render();
      });
    }
    if (a === 'tab') {
      S.tab = act.getAttribute('data-tab');
      S.err = '';
      render();
      if (S.tab === 'api' && (!S.cfg || S.cfg.table !== S.table)) loadCfg(S.table).then(function () { render(); });
      if (S.tab === 'struct' && (!S.info || S.info.name !== S.table)) loadStructure(S.table).then(function () { render(); });
      if (S.tab === 'data' && (!S.rows || S.rows.table !== S.table)) loadRows().then(function () { render(); });
      return;
    }
    if (a === 'addcol') {
      S.draft.cols.push({ name: '', type: 'text', pk: false, notnull: false, def: '' });
      return render();
    }
    if (a === 'delcol') {
      var i = Number(act.getAttribute('data-i'));
      S.draft.cols.splice(i, 1);
      if (!S.draft.cols.length) S.draft.cols.push({ name: '', type: 'text' });
      return render();
    }
    if (a === 'create') return createTable();
    if (a === 'addfield') { S.addOpen = !S.addOpen; return render(); }
    if (a === 'commitfield') return addField();
    if (a === 'drop') return dropTable();
    if (a === 'cleardata') return clearData();
    if (a === 'dropdb') return dropDatabase();
    if (a === 'genkey') return saveApi(true);
    if (a === 'resetkey') {
      if (window.confirm('重置密钥？旧密钥会立刻失效，已经用它的页面要改成新密钥。')) saveApi(true);
      return;
    }
    if (a === 'copykey') return copyText(S.cfg.token, '✓ 密钥已复制');
    if (a === 'copyep') return copyText(S.cfg.endpoint || endpointOf(S.table), '✓ 接口地址已复制');
    if (a === 'copysnippet') return copyText(snippetOf(S.cfg, S.cfg.endpoint || endpointOf(S.table)), '✓ 代码已复制');
    if (a === 'home') {
      S.view = 'home'; S.err = ''; render();
      return loadOverview().then(function () { render(); });
    }
    if (a === 'tpl') return runTemplate(act.getAttribute('data-key'));
    if (a === 'enableall') return enableAll();
    if (a === 'health') return checkHealth();
    if (a === 'newrow') { S.newRow = true; S.editKey = null; return render(); }
    if (a === 'cancelrow') { S.newRow = false; S.editKey = null; return render(); }
    if (a === 'editrow') { S.editKey = act.getAttribute('data-key'); S.newRow = false; return render(); }
    if (a === 'saverow') return saveRow('edit', act.getAttribute('data-key'));
    if (a === 'savenew') return saveRow('new');
    if (a === 'delrow') return removeRow(act.getAttribute('data-key'));
    if (a === 'reloadrows') return loadRows().then(function () { render(); });
    if (a === 'page') return loadRows(Number(act.getAttribute('data-p'))).then(function () { render(); });
    if (a === 'addlist') return insertBlock('datalist');
    if (a === 'addform') return insertBlock('dataform');
    if (a === 'addlogin') return insertBlock('authbox');
    if (a === 'exportdb') {
      if (!S.tables.length) { toast('先建一张表，再导出后端', true); return; }
      toast('正在打包…');
      location.href = API + '/export';
      return;
    }
    if (a === 'saveproj') return saveAsProject();
    if (a === 'login') {
      if (window.WRPortal && window.WRPortal.openAuth) window.WRPortal.openAuth('login');
      else location.href = 'index.html';
      return;
    }
    if (a === 'method') {
      act.classList.toggle('on');
      return saveApi(false);
    }
  }

  /* 输入类控件单独绑，避免整块重绘打断输入 */
  function bindForm() {
    $$('#wrdbPerm select').forEach(function (sel) {
      sel.addEventListener('change', function () {
        if (!S.cfg) return;
        S.cfg[sel.getAttribute('data-k')] = sel.value;
        saveApi(false);
      });
    });
    var name = $('#wrdbName');
    if (name) {
      name.addEventListener('input', function () {
        S.draft.name = name.value;
        var ddl = $('#wrdbDdl');
        if (ddl) ddl.textContent = ddlOf(S.draft);
      });
    }
    $$('#wrdbMain .wrdb-col[data-i]').forEach(function (row) {
      var i = Number(row.getAttribute('data-i'));
      $$('[data-f]', row).forEach(function (inp) {
        inp.addEventListener('input', function () {
          var f = inp.getAttribute('data-f');
          if (f === 'pk' || f === 'notnull') S.draft.cols[i][f] = inp.checked;
          else S.draft.cols[i][f] = inp.value;
          var ddl = $('#wrdbDdl');
          if (ddl) ddl.textContent = ddlOf(S.draft);
        });
        if (inp.type === 'checkbox') {
          inp.addEventListener('change', function () {
            S.draft.cols[i][inp.getAttribute('data-f')] = inp.checked;
            var ddl = $('#wrdbDdl');
            if (ddl) ddl.textContent = ddlOf(S.draft);
          });
        }
      });
    });
  }

  function startNew() {
    S.view = 'new';
    S.err = '';
    S.draft = {
      name: '',
      cols: [
        { name: 'title', type: 'text', notnull: true, def: '' },
        { name: 'body', type: 'text', notnull: false, def: '' },
        { name: 'created_at', type: 'datetime', notnull: false, def: 'CURRENT_TIMESTAMP' }
      ]
    };
    render();
    var n = $('#wrdbName');
    if (n) n.focus();
  }

  function saveAsProject() {
    if (!window.WRPortal || !window.WRPortal.saveProject) { toast('账号组件还没加载，请刷新页面', true); return; }
    var u = window.WRPortal.currentUser && window.WRPortal.currentUser();
    if (!u) {
      if (window.WRPortal.openAuth) window.WRPortal.openAuth('login');
      return;
    }
    var data = window.__wrSite && window.__wrSite.getProject ? window.__wrSite.getProject() : null;
    if (!data) { toast('读不到当前页面内容，请刷新编辑器', true); return; }
    var name = window.prompt('保存为项目名称：', data.name || '未命名页面');
    if (name == null) return;
    var nm = name.trim() || data.name || '未命名页面';
    window.WRPortal.saveProject(data, nm).then(function (r) {
      if (!r || !r.ok) { toast((r && r.msg) || '保存失败', true); return; }
      S.pid = r.id; S.pname = nm;
      rememberProject(r.id, nm);
      toast('✓ 已保存为项目「' + nm + '」，可以建表了');
      S.view = 'home';
      boot();
    });
  }

  function createTable() {
    if (S.busy) return;
    var name = String(S.draft.name || '').trim().toLowerCase();
    if (!name) { S.err = '先给表起个名字'; return render(); }
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(name)) {
      S.err = '表名要小写字母开头，2–41 位，只能用字母、数字、下划线';
      return render();
    }
    if (RESERVED.indexOf(name) >= 0) { S.err = '「' + name + '」是系统保留名，换一个'; return render(); }
    var cols = S.draft.cols.filter(function (c) { return String(c.name || '').trim(); });
    if (!cols.length) { S.err = '至少填一个字段'; return render(); }
    var payload = cols.map(function (c) {
      return {
        name: String(c.name).trim().toLowerCase(), type: c.type,
        notnull: !!c.notnull, pk: !!c.pk, default: String(c.def || '').trim(), unique: false
      };
    });
    S.busy = true;
    api('/create-table', { method: 'POST', body: { table: name, columns: payload } }).then(function (d) {
      S.busy = false;
      if (!d.ok) { S.err = d.msg || '创建失败'; return render(); }
      toast('✓ 数据表 ' + name + ' 已创建');
      S.table = name; S.view = 'table'; S.tab = 'api'; S.err = '';
      S.cfg = null; S.rows = null; S.info = null;
      return loadOverview().then(function () {
        render();
        return loadStructure(name).then(function () { return loadCfg(name).then(function () { render(); }); });
      });
    });
  }

  function addField() {
    if (S.busy) return;
    var n = $('#wrdbFn'), t = $('#wrdbFt'), d = $('#wrdbFd'), nn = $('#wrdbFnn');
    var col = String(n && n.value || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(col)) { S.err = '字段名不合法：小写字母开头，只能用字母、数字、下划线'; return render(); }
    S.busy = true;
    api('/alter-table', {
      method: 'POST',
      body: { table: S.table, columns: [{ name: col, type: t.value, notnull: !!(nn && nn.checked), default: String(d.value || '').trim() }] }
    }).then(function (r) {
      S.busy = false;
      if (!r.ok) { S.err = r.msg || '添加失败'; return render(); }
      toast('✓ 已添加字段 ' + col);
      S.err = ''; S.addOpen = false;
      return loadOverview().then(function () { return loadStructure(S.table).then(function () { render(); }); });
    });
  }

  function dropTable() {
    var name = S.table;
    var typed = window.prompt('删除「' + name + '」会把这张表和里面的数据一起删掉，不能撤销。\n请输入表名确认：', '');
    if (typed == null) return;
    if (typed.trim() !== name) { toast('表名不一致，已取消', true); return; }
    api('/drop-table', { method: 'POST', body: { table: name, confirm: name } }).then(function (d) {
      if (!d.ok) { S.err = d.msg || '删除失败'; return render(); }
      toast('✓ 已删除 ' + name);
      S.table = ''; S.view = 'home'; S.info = null; S.cfg = null; S.rows = null;
      return loadOverview().then(function () { render(); });
    });
  }

  /* 清空数据：表结构和密钥都留着，只把行删掉 */
  function clearData() {
    var rows = 0;
    S.tables.forEach(function (t) { rows += Math.max(0, t.rows || 0); });
    var typed = window.prompt('清空「' + (S.pname || '当前项目') + '」全部 ' + S.tables.length +
      ' 张表里的数据（共 ' + rows + ' 行）。\n表结构和接口密钥都会保留，但数据删掉不能撤销。\n\n请输入「清空」确认：', '');
    if (typed == null) return;
    if (typed.trim() !== '清空') { toast('没输入「清空」，已取消', true); return; }
    api('/clear-data', { method: 'POST', body: { phrase: '清空' } }).then(function (d) {
      if (!d.ok) { toast(d.msg || '清空失败', true); return; }
      toast('✓ 已清空 ' + (d.count || 0) + ' 张表的数据');
      S.rows = null; S.newRow = false; S.editKey = null;
      return loadOverview().then(function () { render(); });
    });
  }

  /* 删库：本项目所有表连结构一起删，页面里的组件保留但读不到数据 */
  function dropDatabase() {
    var name = String(S.pname || '').trim();
    if (!name) { toast('项目信息还没读到，稍后再试', true); return; }
    var rows = 0;
    S.tables.forEach(function (t) { rows += Math.max(0, t.rows || 0); });
    var typed = window.prompt('删库：删除「' + name + '」的全部 ' + S.tables.length + ' 张表、' +
      rows + ' 行数据，接口密钥全部作废，不能撤销。\n\n请输入项目名确认：', '');
    if (typed == null) return;
    if (typed.trim() !== name) { toast('项目名不一致，已取消', true); return; }
    if (!window.confirm('最后确认：立刻删掉「' + name + '」的整个数据库？\n删完只能重新建表，或者用之前导出的后端包恢复。')) return;
    api('/drop-database', { method: 'POST', body: { confirm: name, phrase: '删库' } }).then(function (d) {
      if (!d.ok) { S.err = d.msg || '删库失败'; return render(); }
      var bad = (d.failed || []).length;
      toast(bad ? '⚠ 删掉 ' + (d.count || 0) + ' 张，' + bad + ' 张没删掉' : '✓ 已删库，' + (d.count || 0) + ' 张表没了',
        !!bad);
      S.table = ''; S.view = 'home'; S.info = null; S.cfg = null; S.rows = null;
      S.err = ''; S.newRow = false; S.editKey = null;
      return loadOverview().then(function () { render(); });
    });
  }

  function saveApi(reset) {
    if (!S.cfg || S.cfg.table !== S.table) return;
    var picked = $$('#wrdbMain .wrdb-seg button.on').map(function (b) { return b.getAttribute('data-m'); });
    api('/api/' + encodeURIComponent(S.table), {
      method: 'POST',
      body: {
        methods: picked.join(','), reset: !!reset,
        access: S.cfg.access || 'key', waccess: S.cfg.waccess || 'key',
        owner_field: S.cfg.owner_field || ''
      }
    }).then(function (d) {
      if (!d.ok) { toast(d.msg || '保存失败', true); return; }
      S.cfg = d;
      toast(reset ? '✓ 已生成新密钥' : (picked.length ? '✓ 接口设置已保存' : '✓ 接口已暂停'));
      return loadOverview().then(function () { render(); });
    });
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  function boot() {
    API = '/p/' + S.pid + '/api/db';
    return loadOverview().then(function () {
      render();
      if (S.view === 'home') return;
      if (S.view === 'table' && S.table) {
        return loadStructure(S.table).then(function () {
          if (S.tab === 'api') return loadCfg(S.table).then(function () { render(); });
          if (S.tab === 'data') return loadRows().then(function () { render(); });
          render();
        });
      }
    });
  }

  function refresh() {
    S.err = '';
    if (!projectId()) { S.view = 'noproj'; return render(); }
    API = '/p/' + S.pid + '/api/db';
    return boot();
  }

  function open() {
    injectCSS();
    var mask = shell();
    mask.hidden = false;
    S.err = '';
    if (location.protocol === 'file:') {
      S.view = 'login';
      S.err = '编辑器是通过 file:// 打开的，读不到后端。请在项目目录运行 python app.py，再打开 http://127.0.0.1:5000/editor.html';
      return render();
    }
    if (!projectId()) { S.view = 'noproj'; return render(); }
    var u = window.WRPortal && window.WRPortal.currentUser && window.WRPortal.currentUser();
    if (!u) { S.view = 'login'; return render(); }
    $('#wrdbMain').innerHTML = '<div class="wrdb-pane"><div class="wrdb-empty">正在读取这个项目的数据…</div></div>';
    refresh();
  }
  function close() {
    var mask = $('#wrdbMask');
    if (mask) mask.hidden = true;
  }

  /* ---------------- 挂载 ---------------- */
  /* 从「我的项目」点「⚙ 数据」进来时带 open=data，等编辑器就绪后自动把面板打开 */
  var autoTries = 0;
  var autoDone = false;
  var autoTimer = null;
  function maybeAutoOpen() {
    if (autoDone || autoTimer) return;
    var want = false;
    try { want = new URLSearchParams(location.search).get('open') === 'data'; } catch (e) { }
    if (!want) return;
    /* 顶栏按钮挂上后 mount 的轮询就停了，所以这里自己起一个计时器，
       一直等到编辑器初始化完、登录态也刷出来（最多约 10 秒）再打开 */
    autoTimer = setInterval(function () {
      if (autoDone) { clearInterval(autoTimer); return; }
      if (!window.__wrSite || !document.getElementById('wrdbOpen')) return;
      var u = window.WRPortal && window.WRPortal.currentUser && window.WRPortal.currentUser();
      if (!u && autoTries < 20) { autoTries++; return; }
      autoDone = true;
      clearInterval(autoTimer);
      setTimeout(open, 350);
    }, 500);
  }

  function mount() {
    if ($('#wrdbOpen')) { maybeAutoOpen(); return; }
    var anchor = $('#motionBtn');
    if (!anchor || !anchor.parentNode) return;
    var b = document.createElement('button');
    b.className = 'tb-btn';
    b.id = 'wrdbOpen';
    b.type = 'button';
    b.title = '项目数据：给当前项目建表、开数据接口、导出后端（数据跟着项目走）';
    b.textContent = '⚙ 数据';
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
    b.addEventListener('click', open);
    maybeAutoOpen();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  /* app.js 有 800KB+，慢机器上顶栏可能十几秒后才出来：轮询补挂，挂上就停 */
  var mountTries = 0;
  var mountTimer = setInterval(function () {
    mountTries++;
    mount();
    if ($('#wrdbOpen') || mountTries > 60) clearInterval(mountTimer);
  }, 500);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var mask = $('#wrdbMask');
    if (mask && !mask.hidden) { close(); e.stopPropagation(); }
  }, true);

  window.WRDB = { open: open, close: close, state: S, refresh: refresh };
})();
