---
name: cnipa-evidence-archive
version: 1.0.0
author: 李成
display_name: 专利商标证据归档-李成律师版
display_name_en: CNIPA Evidence Archive (Li Cheng Edition)
description_zh: 从国家知识产权局两大官方系统（中国及多国专利审查信息查询、商标网上检索系统）批量导出并归档证据 PDF。当用户要求查专利、查商标、核查商标、保存专利/商标详情页为 PDF、制作知识产权尽调底稿证据、按公司名/申请人名批量打印官方页面、把专利审查信息或商标详情与流程页归档到以主体和号码命名的文件夹时使用。逐面板/逐页打印并保留浏览器页眉页脚（日期、标题、来源URL、页码），脚本自动化与手动打印双路径，附文本抽取验证清单。
description_en: Batch-export and archive evidence PDFs from CNIPA's two official systems (Chinese patent examination information query, trademark online search). Use when asked to check Chinese patents or trademarks, save CNIPA detail/process pages as PDFs, build IP due-diligence working-paper evidence, batch-print official panels by applicant name, or archive patent sections and trademark detail/process pages into folders named by company and registration number. Preserves Chrome print headers/footers (date, title, URL, page numbers); offers scripted automation and guided manual printing, with text-extraction validation checklists.
description: |
  从国家知识产权局两大官方系统（中国及多国专利审查信息查询、商标网上检索系统）
  批量导出并归档证据 PDF。当用户要求查专利、查商标、核查商标、保存专利/商标详情页为 PDF、
  制作知识产权尽调底稿证据、按公司名/申请人名批量打印官方页面、
  把专利审查信息或商标详情与流程页归档到以主体和号码命名的文件夹时使用。
  逐面板/逐页打印并保留浏览器页眉页脚（日期、标题、来源URL、页码），
  脚本自动化与手动打印双路径，附文本抽取验证清单。
---

# CNIPA 专利商标证据归档

从国家知识产权局两个官方系统导出、归档证据 PDF：**专利**（中国及多国专利审查信息查询，cpquery.cponline.cnipa.gov.cn）与**商标**（商标网上检索系统，wcjs.sbj.cnipa.gov.cn）。产出是尽调底稿证据，不是自制摘要——**保真优先**：每份 PDF 都是真实页面的浏览器打印件，页眉页脚含打印日期、页面标题、来源 URL 与页码。

## 一、证据红线（每次运行适用，不可删减）

- 证据 PDF 保留 Chrome 原生打印页眉页脚（`displayHeaderFooter` 或打印预览勾选"页眉和页脚"），禁止关闭、禁止自制摘要页冒充官方页面；
- 不编辑、不遮盖、不裁剪已导出的 PDF 内容；面板为空也照原样导出（负面证据：无质押/无许可记录本身就是证据），系统不显示的不得代笔；
- 不保存、不打印 ACCESS_TOKEN、Cookie、验证码、账号信息；登录/验证码出现时请用户在其浏览器中完成；
- 按主体与号码归档到本次任务目录，不得跨客户/跨事项复用；
- 官网数据标注"仅供参考、可能滞后"，引用时注明检索日期。

## 二、模式路由（先判定，再动手）

**确认输入**：主体名称（公司/申请人）、专利申请号或商标申请/注册号（已知时）、目标面板/页面（默认见各流程文件）、输出根目录（默认 `~/Downloads/<主体名>`）。

- **A 模式·脚本自动化**：本机有浏览器控制运行时（Chrome 插件/CDP）且用户已登录对应系统时使用。专利走 `references/patent-workflow.md`（模板脚本 `scripts/cnipa-evidence-pdf-automation.js`），商标走 `references/trademark-workflow.md`（入口脚本 `scripts/export-cnipa-trademark-pdfs.mjs`）。
- **A-Semi 半自动兜底（官网检索风控时启用）**：当自动化点击"查询"触发官网检索接口 HTTP 400 或滑块验证时，严禁绕过风控，请用户在主 Chrome 当前标签页**手动输入关键词并点击"查询"刷出列表**，随后脚本**跳过检索步骤**，直接从已加载列表页读取结果、捕获详情链接并逐面板打印导出。
- **B 模式·手动打印指导**：自动化不可用或详情页持续受限流/风控拦截时，按流程文件中的操作步骤逐步指导用户在其 Chrome 中检索、逐页打印（勾选页眉页脚、另存为 PDF、按命名约定保存），本 skill 负责重命名归档与事后验证。
- **验证（两模式共用，必做）**：见下节。

## 三、归档布局与命名（共用规范）

- 专利：`<输出根>/<公司名>-<申请号>/` 内，每面板一份 `中国及多国专利审查信息查询-<面板名>.pdf`；默认面板：申请信息、费用信息、发文信息、专利权质押、实施许可备案；
- 商标：`<输出根>/商标-<申请/注册号>/` 内，`商标详情.pdf` + `商标流程.pdf`；
- 批量任务在输出根写 `运行日志.json`：号码、详情页 URL、已导出面/页、文件字节数、不可用面板与原因。

## 四、验证清单（导出后逐份执行，不验证=未完成）

1. `pdfinfo` 确认可读、未加密，记录页数；
2. `pdftotext` 文本抽取断言——专利：`申请信息`面板须同时含主体名与申请号，其余子面板（费用/发文/质押/许可等）须含申请号（官网子面板页面不重复显示申请人全称）；商标详情页：含申请/注册号+国际分类+申请人名称；商标流程页：含"业务名称""环节名称"**且至少一条流程行**（只有表头=不完整，如实标注，不得报告为完整归档）；
3. 页眉页脚四要素齐全：日期、页面标题、来源 URL、页码（含总页数如 1/2、2/2）；
4. 版式存疑时 `pdftoppm` 渲染抽查：无乱码、无遮挡、表格未错位；
5. 汇报最终目录与文件清单；失败页/被风控拦截页如实注明，禁止编造结果。

## 五、批量纪律

- 先跑 **2 件试点**端到端（含验证），检查样本 PDF 后再放量；
- 官网检索对精确号码/全称不一致时**不要停**：专利按申请人关键词检索后按号码+主体文本筛选，商标按申请人名检索后从结果列表进详情；
- 每件一号一夹，重复流程直至全部完成；单件失败只重跑该件。

## 六、脚本用法（A 模式）

商标（独立入口，参数化调用）：

```js
const { exportCnipaTrademarkPdfs } = await import("<技能目录>/scripts/export-cnipa-trademark-pdfs.mjs");
const result = await exportCnipaTrademarkPdfs({
  applicantName: "【商标申请人全称】",
  trademarkNumbers: ["【申请/注册号】"],
  outputRoot: "【输出根目录】"     // 缺省为 ~/Downloads/<申请人名>
});
```

前置：Chrome 已打开目标申请人的"商标检索结果"页且登录态有效；浏览器控制插件未装时设环境变量 `CHROME_PLUGIN_ROOT` 指向其目录。

专利（REPL 模板：在已选中的已登录列表页 `tab` 上按 `references/patent-workflow.md` 调用其中的函数——检索申请人、经页面自身 `routerPush` 捕获详情 URL、逐面板 CDP 打印）。详情页链接是前端加密参数，**禁止手工拼接或猜测**，必须走页面自身路由逻辑。

两个系统共同的技术纪律与踩坑教训（滑块/风控、Vue 状态、tab 卡死等）分别在两个流程文件末节，执行前必读。
