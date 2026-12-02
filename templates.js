/* ============================================================
   建站工坊 · 内置模板库
   每个模板是一份「项目数据」：name / page / blocks / assets / components。
   blocks 里只写关键字段，其余由编辑器的 normalizeBlocks 自动补全默认值，
   和编辑器自带的示例页面用的是同一套组件系统，套用后即可自由编辑。
   仅在本站脚本作用域内暴露 window.WR_TEMPLATES（只读数据）。
   ============================================================ */
(function () {
  function block(type, p) {
    return { id: '', type: type, p: p || {} };   // id 留空，编辑器载入时生成
  }
  function page(o) {
    var base = {
      bg: '#ffffff', text: '#16233a', accent: '#3b82f6', maxWidth: 960, font: 'system', description: '',
      fxLevel: '2', cursorGlow: '0', cursorStyle: 'none', magnet: '1',
      scrollBar: '1', backTop: '1', reduceMotion: '1',
      spotlight: '0', parallax: '0', ripple: '0', scrollShadow: '0', countUp: '0', trail: '0', pageVeil: '0',
      introStyle: 'none', introFilm: '', introPoster: '', introDrive: 'scroll', introTitle: '', introSub: '', introBg: '', introDur: 2000, introFreq: 'once',
      hintStyle: 'none', hintText: '滑动鼠标', hintColor: ''
    };
    return Object.assign(base, o || {});
  }
  function proj(name, pageObj, blocks) {
    return { name: name, page: pageObj, blocks: blocks, assets: [], components: [] };
  }

  var T = [
    {
      id: 'corporate',
      name: '企业官网',
      category: '企业商务',
      desc: '适合公司、工作室展示形象与服务，含导航、主视觉、服务、数据、团队、问答与页脚。',
      tags: ['导航', '主视觉', '服务', '团队'],
      color: '#2563eb',
      emoji: '🏢',
      data: proj('企业官网', page({ accent: '#2563eb', bg: '#ffffff' }), [
        block('navbar', { title: '云岚科技', emoji: '◆', navItems: '首页 | #top\n服务 | #service\n关于 | #about\n联系 | #contact', btnText: '联系我们', navCtaHref: '#contact', bg: '#ffffff', color: '#16233a' }),
        block('hero', { kicker: 'YUNLAN TECH', title: '让技术，成为你增长的底气', desc: '我们为成长型企业提供稳定、可扩展的数字化解决方案，从想法到落地，一路同行。', btnText: '了解我们的服务', href: '#service', color: '#ffffff', bg: '#12233f', align: 'center', padY: 88 }),
        block('stats', { title: '', items: '12 | 年行业经验\n300+ | 服务客户\n98% | 客户好评', bg: '#f5f8ff', padY: 44 }),
        block('heading', { text: '我们的服务', fontSize: 32, padY: 44, color: '#16233a', align: 'center' }),
        block('grid', { items: '🏗️ | 定制开发 | 从需求到上线，打造真正契合业务的 products\n📊 | 数据洞察 | 让每一个决策都有数据支撑\n🛡️ | 稳定运维 | 7×24 保障，让你专注业务本身', cols: 3, cardBg: '#f5f8ff', padY: 40 }),
        block('team', { title: '核心团队', cardBg: '#f5f8ff', padY: 44 }),
        block('testimonial', { text: '合作三年，交付一直很稳。技术扎实，沟通也顺畅，是难得的长期伙伴。', author: '张先生', role: '某制造集团 · 数字化负责人', cardBg: '#f5f8ff', padY: 44 }),
        block('faq', { title: '常见问题', cardBg: '#f5f8ff', padY: 44 }),
        block('cta', { title: '准备好开启合作了吗？', desc: '告诉我们你的想法，一起把它变成现实。', btnText: '立即联系', href: '#contact', bg: '#2563eb', padY: 56 }),
        block('footer', { title: '云岚科技', desc: '专注成长型企业的数字化伙伴。', phone: '400-000-0000', email: 'hello@yunlan.example', copyright: '© 2026 云岚科技 · 保留所有权利', bg: '#12233f' })
      ])
    },
    {
      id: 'portfolio',
      name: '个人作品集',
      category: '个人展示',
      desc: '设计师、开发者、自由职业者展示作品与个人简介，简洁有格调。',
      tags: ['主视觉', '画廊', '关于', '联系'],
      color: '#7c3aed',
      emoji: '🎨',
      data: proj('个人作品集', page({ accent: '#7c3aed', bg: '#faf9ff', font: 'system' }), [
        block('navbar', { title: 'LIN STUDIO', emoji: '✦', navItems: '首页 | #top\n作品 | #works\n关于 | #about\n联系 | #contact', btnText: '聊聊合作', navCtaHref: '#contact', bg: '#ffffff' }),
        block('hero', { kicker: 'CREATIVE DESIGNER', title: '你好，我是林一', desc: '独立设计师 & 前端开发者。用设计与代码，做有温度的数字作品。', btnText: '看看作品', href: '#works', color: '#ffffff', bg: '#1a1033', align: 'left', padY: 92 }),
        block('heading', { text: '精选作品', fontSize: 32, padY: 44, align: 'center' }),
        block('gallery', { title: '', cols: 3, gap: 14, padY: 32 }),
        block('twocol', { leftTitle: '关于我', leftText: '六年设计与开发经验，服务过品牌、互联网与文创客户。相信好的作品，来自对细节的较真。', rightTitle: '我能做什么', rightText: '品牌视觉、网页设计、前端开发、交互原型。从一张草图到可上线的完整页面。', cardBg: '#ffffff', padY: 44 }),
        block('quote', { text: '保持好奇，保持动手。', author: '— 我的信条', bg: '#f0ebff', padY: 40 }),
        block('contact', { title: '一起做点有趣的东西', phone: '', email: 'hello@linstudio.example', address: '远程协作 · 全球', cardBg: '#ffffff', padY: 44 }),
        block('footer', { title: 'LIN STUDIO', desc: '设计与代码，皆源于热爱。', phone: '', email: 'hello@linstudio.example', bg: '#1a1033' })
      ])
    },
    {
      id: 'saas',
      name: 'SaaS 产品页',
      category: '产品推广',
      desc: '软件、App、工具产品的落地页，突出卖点、价格方案与行动号召。',
      tags: ['主视觉', '特性', '价格', '问答'],
      color: '#0ea5e9',
      emoji: '🚀',
      data: proj('SaaS 产品页', page({ accent: '#0ea5e9', bg: '#ffffff' }), [
        block('announce', { text: '全新 2.0 版本发布，限时免费试用', emoji: '🎉', btnText: '立即体验', href: '#cta', bg: '#0369a1' }),
        block('navbar', { title: 'Flowly', emoji: '⚡', navItems: '功能 | #features\n价格 | #pricing\nFAQ | #faq', btnText: '免费试用', navCtaHref: '#cta', bg: '#ffffff' }),
        block('hero', { kicker: 'WORK SMARTER', title: '把团队协作，变得前所未有的简单', desc: '任务、文档、沟通一站式完成。少一点切换，多一点专注，让好想法更快落地。', btnText: '免费开始使用', href: '#cta', color: '#ffffff', bg: 'linear-gradient(135deg,#0c4a6e,#0284c7)', align: 'center', padY: 92 }),
        block('logos', { title: '已有 2000+ 团队在用', padY: 36 }),
        block('features', { title: '为什么选择 Flowly', cardBg: '#f0f9ff', padY: 44 }),
        block('pricing', { title: '简单透明的价格', cardBg: '#ffffff', bg: '#f0f9ff', padY: 44 }),
        block('testimonial', { text: '上线两周，团队效率肉眼可见地提升了，界面也很好上手。', author: '李女士', role: '创业团队 · COO', cardBg: '#f0f9ff', padY: 44 }),
        block('faq', { title: '常见问题', cardBg: '#f0f9ff', padY: 44 }),
        block('cta', { title: '今天就用起来', desc: '免费试用 14 天，无需信用卡。', btnText: '免费开始', href: '#top', bg: '#0284c7', padY: 56 }),
        block('footer', { title: 'Flowly', desc: '让协作更简单。', email: 'hi@flowly.example', bg: '#0c4a6e' })
      ])
    },
    {
      id: 'shop',
      name: '电商落地页',
      category: '电商零售',
      desc: '商品推广与活动页，突出产品卖点、用户评价与购买引导。',
      tags: ['主视觉', '商品', '评价', '购买'],
      color: '#e11d48',
      emoji: '🛍️',
      data: proj('电商落地页', page({ accent: '#e11d48', bg: '#fffafb' }), [
        block('navbar', { title: '好物研究所', emoji: '🛍️', navItems: '首页 | #top\n精选 | #features\n评价 | #reviews', btnText: '立即选购', navCtaHref: '#cta', bg: '#ffffff' }),
        block('hero', { kicker: 'NEW ARRIVAL', title: '把日常，过成喜欢的样子', desc: '精选生活好物，用心挑选每一件。为平凡的日子，添一点恰到好处的美好。', btnText: '查看精选', href: '#features', color: '#ffffff', bg: 'linear-gradient(135deg,#9f1239,#e11d48)', align: 'center', padY: 88 }),
        block('heading', { text: '本周精选', fontSize: 32, padY: 40, align: 'center' }),
        block('grid', { items: '🕯️ | 香氛蜡烛 | 温柔香气，治愈一整天的疲惫\n☕ | 手冲咖啡套装 | 从研磨到冲泡，享受仪式感\n📔 | 质感手账 | 记录生活里值得记住的小事', cols: 3, cardBg: '#ffffff', padY: 36 }),
        block('testimonial', { text: '包装很用心，实物比图片还好看，已经推荐给朋友了！', author: '小雨', role: '真实买家', stars: 5, cardBg: '#ffffff', padY: 44 }),
        block('stats', { title: '', items: '10万+ | 满意顾客\n4.9 | 平均评分\n30天 | 无忧退换', bg: '#fff1f2', padY: 40 }),
        block('cta', { title: '喜欢就带回家', desc: '现在下单，享受限时优惠。', btnText: '立即选购', href: '#top', bg: '#e11d48', padY: 52 }),
        block('footer', { title: '好物研究所', desc: '认真挑选每一件生活好物。', email: 'hi@haowu.example', bg: '#4c0519' })
      ])
    },
    {
      id: 'event',
      name: '活动会议页',
      category: '活动推广',
      desc: '峰会、沙龙、发布会页面，含日程安排、演讲嘉宾与报名引导。',
      tags: ['主视觉', '日程', '嘉宾', '报名'],
      color: '#ea580c',
      emoji: '🎤',
      data: proj('活动会议页', page({ accent: '#ea580c', bg: '#fffbf7' }), [
        block('announce', { text: '早鸟票开售中，限时 7 折', emoji: '🎫', btnText: '立即报名', href: '#cta', bg: '#9a3412' }),
        block('navbar', { title: '2026 创作者大会', emoji: '🎤', navItems: '大会介绍 | #top\n日程 | #agenda\n嘉宾 | #speakers', btnText: '报名参会', navCtaHref: '#cta', bg: '#ffffff' }),
        block('hero', { kicker: 'CREATOR SUMMIT 2026', title: '2026 创作者大会', desc: '两天，三十场分享，和一千位同行者一起，聊聊内容、创作与未来。', btnText: '立即报名', href: '#cta', color: '#ffffff', bg: 'linear-gradient(135deg,#7c2d12,#ea580c)', align: 'center', padY: 92 }),
        block('stats', { title: '', items: '2 | 天精彩内容\n30+ | 场主题分享\n1000+ | 位创作者', bg: '#fff7ed', padY: 40 }),
        block('heading', { text: '大会议程', fontSize: 32, padY: 40, align: 'center' }),
        block('timeline', { title: '', timelineItems: '09:00 | 签到入场 | 领取物料，自由交流\n10:00 | 开场 keynote | 主题：创作的下一种可能\n14:00 | 圆桌论坛 | 内容创作者的变现之路\n16:30 | 工作坊 | 从 0 到 1 打造个人品牌', bg: '#fff7ed', padY: 40 }),
        block('team', { title: '演讲嘉宾', cardBg: '#ffffff', padY: 44 }),
        block('cta', { title: '席位有限，先到先得', desc: '和一千位创作者一起，遇见新的可能。', btnText: '立即报名', href: '#top', bg: '#ea580c', padY: 52 }),
        block('footer', { title: '创作者大会', desc: '每年一创作者的聚会。', email: 'hi@creatorconf.example', bg: '#7c2d12' })
      ])
    },
    {
      id: 'blog',
      name: '博客 / 文章页',
      category: '内容资讯',
      desc: '个人博客或内容站，含文章列表、作者卡片与订阅引导。',
      tags: ['导航', '文章', '作者', '订阅'],
      color: '#059669',
      emoji: '📝',
      data: proj('博客 / 文章页', page({ accent: '#059669', bg: '#fafdfb', font: 'system' }), [
        block('navbar', { title: '慢读', emoji: '📖', navItems: '首页 | #top\n文章 | #posts\n关于 | #about', btnText: '订阅', navCtaHref: '#cta', bg: '#ffffff' }),
        block('hero', { kicker: 'SLOW READING', title: '慢下来，读点有意思的', desc: '关于设计、技术与生活的独立思考。不求快，只求每次阅读都有一点收获。', btnText: '开始阅读', href: '#posts', color: '#16233a', bg: '#ecfdf5', align: 'left', padY: 80 }),
        block('heading', { text: '最近文章', fontSize: 30, padY: 40, align: 'left' }),
        block('posts', { title: '', postCols: 2, padY: 32 }),
        block('quote', { text: '写作，是把思考整理清楚的过程。', author: '— 站长手记', bg: '#d1fae5', padY: 36 }),
        block('newsletter', { subTitle: '订阅更新', subDesc: '有新文章时，第一时间通知你。', bg: '#ecfdf5', padY: 44 }),
        block('footer', { title: '慢读', desc: '一份认真写字的小站。', email: 'hi@slowread.example', bg: '#064e3b' })
      ])
    },
    {
      id: 'restaurant',
      name: '餐厅 / 咖啡店',
      category: '餐饮门店',
      desc: '适合餐厅、咖啡馆、烘焙店。招牌菜单、门店环境、地址与营业时间一页放齐。',
      tags: ['主视觉', '菜单', '环境', '到店'],
      color: '#b45309',
      emoji: '☕',
      data: proj('山野咖啡', page({ accent: '#b45309', bg: '#fffdf8' }), [
        block('navbar', { title: '山野咖啡', emoji: '☕', navItems: '首页 | #top\n菜单 | #menu\n空间 | #space\n到店 | #visit', btnText: '在线点单', navCtaHref: '#visit', bg: '#ffffff' }),
        block('hero', { kicker: 'MOUNTAIN COFFEE', title: '一杯咖啡，一段慢时光', desc: '自家烘焙豆子，手冲与意式都有。窗边有位置，适合发呆。', btnText: '看看菜单', href: '#menu', color: '#fff7ed', bg: 'linear-gradient(135deg,#431407,#b45309)', align: 'center', padY: 90 }),
        block('heading', { text: '招牌推荐', fontSize: 32, padY: 40, align: 'center' }),
        block('grid', { items: '☕ | 手冲耶加雪菲 | 花香与柑橘，回甘干净\n🥛 | 焦糖拿铁 | 自家熬的焦糖，甜而不腻\n🥐 | 黄油可颂 | 每天现烤，十点出炉', cols: 3, cardBg: '#ffffff', padY: 36 }),
        block('gallery', { title: '店里的样子', galleryItems: ' | 靠窗的长桌\n | 吧台与手冲\n | 下午三点的光', padY: 44 }),
        block('quote', { text: '咖啡不必复杂，好喝就够了。', author: '— 店主', bg: '#ffedd5', padY: 36 }),
        block('contact', { title: '到店坐坐', phone: '021-0000-0000', email: 'hi@mountaincoffee.example', address: '上海市静安区某路 88 号 1 层', padY: 52 }),
        block('footer', { title: '山野咖啡', desc: '每天 8:00 - 20:00，节假日不休。', email: 'hi@mountaincoffee.example', bg: '#431407' })
      ])
    },
    {
      id: 'course',
      name: '课程招生页',
      category: '教育培训',
      desc: '线上或线下课程招生：课程亮点、学习路径、三档价格与常见问题。',
      tags: ['亮点', '路径', '价格', '问答'],
      color: '#7c3aed',
      emoji: '🎓',
      data: proj('课程招生页', page({ accent: '#7c3aed', bg: '#fbfaff' }), [
        block('navbar', { title: '设计训练营', emoji: '🎓', navItems: '课程 | #top\n亮点 | #why\n价格 | #price\n问答 | #faq', btnText: '立即报名', navCtaHref: '#price', bg: '#ffffff' }),
        block('hero', { kicker: '6 周 · 从零到作品集', title: '把想法，做成能拿出手的作品', desc: '每周一个真实项目，从需求拆解到最终交付。学完你会有一套自己的方法，而不只是几个技巧。', btnText: '查看课程方案', href: '#price', color: '#ffffff', bg: 'linear-gradient(135deg,#4c1d95,#7c3aed)', align: 'center', padY: 88 }),
        block('stats', { title: '', items: '6 | 周系统课程\n12 | 个实战项目\n800+ | 位结业学员', bg: '#f5f3ff', padY: 40 }),
        block('features', { title: '课程亮点', featureItems: '🎯 | 项目驱动 | 每节课都从一个真实需求出发\n🧩 | 拆解方法 | 教你判断，而不是记住\n👥 | 小组互评 | 每周一次作品点评\n🛠 | 工具清单 | 附赠常用模板与素材库', padY: 44 }),
        block('heading', { text: '六周怎么走', fontSize: 30, padY: 40, align: 'center' }),
        block('steps', { stepsItems: '第 1-2 周 | 基础与临摹：把基本功打牢\n第 3-4 周 | 独立项目：从需求到初稿\n第 5 周 | 打磨与反馈：改到能交付\n第 6 周 | 作品集整理与展示', padY: 40 }),
        block('pricing', { title: '选择你的方案', priceItems: '自学版 | ¥199 | 全部录播课\n社群版 | ¥899 | 录播课 + 每周直播答疑\n私教版 | ¥2999 | 全部内容 + 6 次一对一', padY: 48 }),
        block('faq', { title: '常见问题', faqItems: '零基础能学吗？ | 可以，前两周就是从零开始。\n需要每天投入多久？ | 建议每天 1 小时，周末多留一点。\n可以退款吗？ | 开课后 7 天内，不满意全额退。', padY: 44 }),
        block('cta', { title: '这一期只剩 12 个名额', desc: '下一期要等到三个月后。', btnText: '立即占位', href: '#top', bg: '#7c3aed', padY: 52 }),
        block('footer', { title: '设计训练营', desc: '认真教，也认真陪跑。', email: 'hi@designcamp.example', bg: '#2e1065' })
      ])
    },
    {
      id: 'booking',
      name: '预约服务页',
      category: '本地服务',
      desc: '美容、维修、咨询等上门或到店服务，含服务项、预约流程与联系方式。',
      tags: ['服务项', '流程', '预约', '联系'],
      color: '#0d9488',
      emoji: '📅',
      data: proj('预约服务页', page({ accent: '#0d9488', bg: '#f7fdfc' }), [
        block('navbar', { title: '轻养工作室', emoji: '📅', navItems: '服务 | #top\n流程 | #flow\n价格 | #price\n联系 | #contact', btnText: '立即预约', navCtaHref: '#contact', bg: '#ffffff' }),
        block('hero', { kicker: 'APPOINTMENT ONLY', title: '提前约个时间，不用排队', desc: '一人一预约，到店即做。全程 60 分钟，不推销、不加项。', btnText: '看看服务', href: '#price', color: '#ffffff', bg: 'linear-gradient(135deg,#134e4a,#0d9488)', align: 'center', padY: 86 }),
        block('grid', { title: '服务项目', items: '💆 | 肩颈放松 | 60 分钟，久坐人群首选\n🌿 | 全身舒缓 | 90 分钟，含热敷\n🧖 | 深层清洁 | 75 分钟，适合油性肌肤', cols: 3, cardBg: '#ffffff', padY: 44 }),
        block('steps', { title: '预约流程', stepsItems: '选项目 | 先看看哪个适合你\n约时间 | 微信或电话告诉我们时段\n到店 | 提前 5 分钟到，先做简单沟通\n服务 | 全程不推销，做完即走', padY: 40 }),
        block('pricing', { title: '价目表', priceItems: '单次体验 | ¥198 | 任选一个项目\n五次卡 | ¥880 | 平均每次 176\n十次卡 | ¥1600 | 平均每次 160', padY: 44 }),
        block('notice', { noticeType: 'info', title: '预约提醒', text: '周末时段紧张，建议提前 2 天预约；如需改期请提前 4 小时告知。', padY: 28 }),
        block('contact', { title: '这样找到我们', phone: '138-0000-0000', email: 'hi@qingyang.example', address: '杭州市西湖区某路 12 号 3 层', padY: 52 }),
        block('footer', { title: '轻养工作室', desc: '周一至周日 10:00 - 21:00，需提前预约。', email: 'hi@qingyang.example', bg: '#134e4a' })
      ])
    },
    {
      id: 'launch',
      name: '产品发布页',
      category: '产品推广',
      desc: '新产品或新版本发布：卖点、截图、价格、常见问题与行动引导。',
      tags: ['卖点', '截图', '价格', '问答'],
      color: '#2563eb',
      emoji: '🚀',
      data: proj('产品发布页', page({ accent: '#2563eb', bg: '#ffffff' }), [
        block('announce', { text: '新版已上线，老用户免费升级', emoji: '🎉', btnText: '看看有什么新的', href: '#why', bg: '#1e3a8a' }),
        block('navbar', { title: 'FlowNote', emoji: '🚀', navItems: '功能 | #why\n截图 | #shots\n价格 | #price\n问答 | #faq', btnText: '免费开始', navCtaHref: '#price', bg: '#ffffff' }),
        block('hero', { kicker: 'VERSION 3.0', title: '把笔记、任务和资料，放在一个地方', desc: '不用在五个应用之间来回切换。写下来、拆成任务、随手关联，剩下的交给它。', btnText: '免费试用', href: '#price', color: '#ffffff', bg: 'linear-gradient(135deg,#0f172a,#2563eb)', align: 'center', padY: 92 }),
        block('features', { title: '这次更新了什么', featureItems: '🔍 | 全局搜索 | 输入一个词，笔记、任务、附件一起找\n🧠 | 智能归类 | 自动把相关内容放到一起\n⚡ | 快了三倍 | 万条笔记也能秒开\n🔗 | 双向链接 | 任何两条内容都能互相关联', padY: 48 }),
        block('gallery', { title: '界面预览', galleryItems: ' | 主界面\n | 搜索与筛选\n | 移动端', padY: 44 }),
        block('pricing', { title: '价格', priceItems: '免费版 | ¥0 | 200 条笔记\n专业版 | ¥29/月 | 无限笔记 + 全文搜索\n团队版 | ¥99/人/月 | 协作空间 + 权限管理', padY: 48 }),
        block('faq', { title: '你可能想问', faqItems: '数据存在哪里？ | 默认加密存放在云端，也可导出到本地。\n支持哪些平台？ | 网页、macOS、Windows、iOS、Android。\n可以从别的工具迁移吗？ | 支持 Notion、Evernote 一键导入。', padY: 44 }),
        block('cta', { title: '现在开始，三分钟上手', desc: '不用信用卡，免费版一直可用。', btnText: '创建账号', href: '#top', bg: '#2563eb', padY: 52 }),
        block('footer', { title: 'FlowNote', desc: '一个安静工作的工具。', email: 'hi@flownote.example', bg: '#0f172a' })
      ])
    },
    {
      id: 'jobs',
      name: '招聘页',
      category: '企业商务',
      desc: '团队招聘：公司介绍、福利、在招职位与投递方式。',
      tags: ['福利', '职位', '团队', '投递'],
      color: '#0891b2',
      emoji: '💼',
      data: proj('招聘页', page({ accent: '#0891b2', bg: '#f8fdfe' }), [
        block('navbar', { title: '云岚科技', emoji: '💼', navItems: '关于 | #top\n福利 | #why\n职位 | #jobs\n联系 | #contact', btnText: '投递简历', navCtaHref: '#contact', bg: '#ffffff' }),
        block('hero', { kicker: 'WE ARE HIRING', title: '和一群认真的人，做点长期的事', desc: '我们做企业数字化工具，不追风口，只把产品做扎实。现在开放 5 个岗位。', btnText: '查看在招职位', href: '#jobs', color: '#ffffff', bg: 'linear-gradient(135deg,#164e63,#0891b2)', align: 'left', padY: 88 }),
        block('stats', { title: '', items: '38 | 位同事\n5 | 个在招岗位\n4.8 | 员工评分', bg: '#ecfeff', padY: 40 }),
        block('features', { title: '在这里工作是什么样', featureItems: '🏠 | 远程友好 | 每周可远程 2 天\n🕘 | 弹性工时 | 早 9 晚 6，不打卡\n📚 | 学习预算 | 每人每年 5000 元\n🏥 | 补充医疗 | 覆盖本人与配偶子女', padY: 44 }),
        block('jobs', { title: '在招职位', jobItems: '前端工程师 | 上海 / 远程 | 20-35K | #contact\n产品经理 | 上海 | 25-40K | #contact\n视觉设计师 | 上海 | 15-25K | #contact\n客户成功 | 上海 | 12-20K | #contact\n实习生（设计） | 上海 | 200/天 | #contact', padY: 40 }),
        block('quote', { text: '这里没有「老板说了算」，只有「哪个方案更好」。', author: '— 一位工作了三年的同事', bg: '#cffafe', padY: 36 }),
        block('contact', { title: '投递方式', phone: '021-0000-0000', email: 'jobs@yunlan.example', address: '上海市徐汇区某路 66 号 8 层', padY: 52 }),
        block('footer', { title: '云岚科技', desc: '把复杂的事，做得简单一点。', email: 'jobs@yunlan.example', bg: '#164e63' })
      ])
    },
    {
      id: 'photo',
      name: '摄影作品集',
      category: '个人主页',
      desc: '摄影师、插画师的作品展示，大图为主，文字克制。',
      tags: ['作品', '大图', '极简', '联系'],
      color: '#1f2937',
      emoji: '📷',
      data: proj('摄影作品集', page({ accent: '#1f2937', bg: '#ffffff' }), [
        block('navbar', { title: 'LIN STUDIO', emoji: '📷', navItems: '作品 | #works\n关于 | #about\n联系 | #contact', btnText: '约拍', navCtaHref: '#contact', bg: '#ffffff' }),
        block('hero', { kicker: 'PHOTOGRAPHY', title: '光落在对的地方', desc: '人像 · 空间 · 品牌。接上海及周边约拍。', btnText: '看作品', href: '#works', color: '#111827', bg: '#f3f4f6', align: 'left', padY: 96 }),
        block('gallery', { title: '精选', galleryItems: ' | 午后 · 人像\n | 老洋房 · 空间\n | 咖啡品牌 · 产品\n | 街角 · 纪实', padY: 48 }),
        block('marquee', { marqueeText: '人像 · 空间 · 品牌 · 纪实 · 商业', padY: 24 }),
        block('quote', { text: '不摆拍，只等那个刚好发生的瞬间。', author: '— LIN', bg: '#f3f4f6', padY: 36 }),
        block('contact', { title: '约拍', phone: '139-0000-0000', email: 'hi@linstudio.example', address: '上海市 · 可上门', padY: 52 }),
        block('footer', { title: 'LIN STUDIO', desc: '人像 / 空间 / 品牌摄影。', email: 'hi@linstudio.example', bg: '#111827' })
      ])
    },
    {
      id: 'fitness',
      name: '健身 / 瑜伽馆',
      category: '本地服务',
      desc: '健身房、瑜伽馆、舞蹈室：课程介绍、课表、会员价格与体验引导。',
      tags: ['课程', '课表', '会员', '体验'],
      color: '#16a34a',
      emoji: '🧘',
      data: proj('健身 / 瑜伽馆', page({ accent: '#16a34a', bg: '#f8fdf9' }), [
        block('navbar', { title: '拾光瑜伽', emoji: '🧘', navItems: '课程 | #class\n课表 | #time\n价格 | #price\n联系 | #contact', btnText: '预约体验', navCtaHref: '#contact', bg: '#ffffff' }),
        block('hero', { kicker: 'SMALL CLASS', title: '八人小班，每个人都被看见', desc: '不喊口号，不拼强度。跟着呼吸，把身体一点点打开。', btnText: '预约体验课', href: '#price', color: '#ffffff', bg: 'linear-gradient(135deg,#14532d,#16a34a)', align: 'center', padY: 88 }),
        block('grid', { title: '课程', items: '🧘 | 基础哈他 | 适合零基础，建立身体觉知\n🌊 | 流瑜伽 | 有基础后进阶，节奏更连贯\n🌙 | 阴瑜伽 | 深度放松，缓解久坐僵硬', cols: 3, cardBg: '#ffffff', padY: 44 }),
        block('table', { title: '本周课表', tableData: '时间 | 周一 | 周三 | 周五\n10:00 | 基础哈他 | 流瑜伽 | 阴瑜伽\n19:00 | 流瑜伽 | 阴瑜伽 | 基础哈他', padY: 40 }),
        block('pricing', { title: '会员价格', priceItems: '单次 | ¥128 | 任选一节课\n月卡 | ¥880 | 当月不限次\n季卡 | ¥2280 | 送 2 次私教', padY: 44 }),
        block('testimonial', { text: '练了三个月，腰不疼了，睡觉也踏实了。老师会盯着每个人的动作改。', author: '小林', role: '会员 · 三个月', stars: 5, cardBg: '#ffffff', padY: 44 }),
        block('cta', { title: '第一次来，先免费体验一节', desc: '带上宽松的衣服就行，垫子我们提供。', btnText: '预约体验', href: '#contact', bg: '#16a34a', padY: 52 }),
        block('contact', { title: '找到我们', phone: '137-0000-0000', email: 'hi@shiguangyoga.example', address: '南京市鼓楼区某路 9 号 2 层', padY: 48 }),
        block('footer', { title: '拾光瑜伽', desc: '八人小班，安静练习。', email: 'hi@shiguangyoga.example', bg: '#14532d' })
      ])
    },
    {
      id: 'nonprofit',
      name: '公益 / 社团',
      category: '机构组织',
      desc: '公益项目、社团、读书会：项目介绍、成果数据、时间线与加入方式。',
      tags: ['项目', '数据', '时间线', '加入'],
      color: '#dc2626',
      emoji: '🤝',
      data: proj('公益 / 社团', page({ accent: '#dc2626', bg: '#fffbfb' }), [
        block('navbar', { title: '同行计划', emoji: '🤝', navItems: '关于 | #top\n项目 | #projects\n进展 | #line\n加入 | #join', btnText: '我要加入', navCtaHref: '#join', bg: '#ffffff' }),
        block('hero', { kicker: 'SINCE 2019', title: '让每个孩子，都有一本自己的书', desc: '我们给乡村小学建图书角，也陪老师一起把阅读课上起来。六年，142 所学校。', btnText: '了解项目', href: '#projects', color: '#ffffff', bg: 'linear-gradient(135deg,#7f1d1d,#dc2626)', align: 'center', padY: 92 }),
        block('stats', { title: '这些年做成的事', items: '142 | 所乡村学校\n86,000 | 册图书\n310 | 位受训教师', bg: '#fef2f2', padY: 44 }),
        block('grid', { title: '我们在做什么', items: '📚 | 图书角 | 每校 500 册，按年级配比\n👩‍🏫 | 教师培训 | 每学期两次，线上加线下\n📖 | 阅读课 | 提供教案与共读书单', cols: 3, cardBg: '#ffffff', padY: 44 }),
        block('timeline', { title: '项目进展', timelineItems: '2019 | 从一所小学开始 | 第一批 300 册图书到位\n2021 | 覆盖 40 所学校 | 第一次教师集训\n2023 | 开出第一门阅读课 | 12 所学校试点\n2026 | 142 所学校 | 正在建设线上共读平台', padY: 44 }),
        block('quote', { text: '孩子们不是不爱读书，是之前没有书可读。', author: '— 一位乡村教师', bg: '#fee2e2', padY: 36 }),
        block('newsletter', { subTitle: '每月一封进展信', subDesc: '告诉你在哪里、做了什么、还差什么。不催捐。', bg: '#fef2f2', padY: 44 }),
        block('contact', { title: '联系我们', phone: '010-0000-0000', email: 'hi@tongxing.example', address: '北京市朝阳区某路 3 号', padY: 48 }),
        block('footer', { title: '同行计划', desc: '让阅读，成为一件平常的事。', email: 'hi@tongxing.example', bg: '#7f1d1d' })
      ])
    }
  ];

  try { window.WR_TEMPLATES = T; } catch (e) { }
})();
