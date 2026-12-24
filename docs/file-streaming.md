# 远程文件流（视频预览、新窗口打开与下载）

本文档承接 [`AGENTS.md`](../AGENTS.md) 拆出的远程文件流机制、宿主契约依据与坑库。改 `src/host/file-route.ts`、`src/client/MediaPreview.tsx`、`DownloadAction.tsx`、`OpenInWindowAction.tsx` 或 `src/shared.ts` 前读本文。

## 设计背景与能力边界

桌面右侧预览对视频、音频、压缩包原本只给「用系统应用打开」（`ui-open-in-app` 注册在空状态槽 `sidebar.right.tab.document.unpreviewable` 与预览工具栏 `sidebar.right.tab.document.actions`），远端浏览器点它既看不到结果也拿不到文件。三个能力**分开放**：

- **视频/音频预览**：对所有页面开放（含桌面壳）。
- **新窗口打开**与**下载**两枚工具栏按钮：只在插件的公开入口出现（client 启动时 `GET /remote-web-ui/api/state` 读 `entry`，仅 `'remote'` 注册——不要用端口、协议或 origin 猜入口身份）。

## Host 流式通道（`src/host/file-route.ts`）

- 路由：`GET/HEAD {FILE_PREFIX}?session=<id>&path=<解码后路径>&download=1`。
- **作用域拼装**：宿主 `workspaceFiles` 在插件上下文里只暴露 `@Remote` 方法面（`scopeOf` 不在），故走 `sessions.get(sessionId)` + `sandboxPolicy.resolve({session}).workspaceRoot`（live 会话），拿不到 live 会话退到 `sandboxPolicy.workspaceRoot`；再 `workspaceFiles.stat({sessionId, workspaceRoot}, path)` 准入，随后用 `fs.resolve(absolutePath)` 拿句柄、`fs.readByteRange` 分窗口流式回写（窗口大小见 `file-route.ts` 常量）。
- **Range 与响应头**：只认单段 `Range`（206 + `content-range`，越界 416）；多段与非法 `Range` 忽略、按整文件 200 回；`download=1` 切 `attachment`（ASCII `filename` + RFC 5987 `filename*`）；不带 `download` 回 `inline` 与按后缀映射的 `Content-Type`（文本/源码 `text/plain; charset=utf-8`，未知/其它活动文档后缀 `application/octet-stream`）；**HTML/HTM/SVG 额外带 `Content-Security-Policy: sandbox; script-src 'none'; object-src 'none'`**（PDF 不沙箱）。
- **双挂载面共用实现**：插件监听器在插件会话校验后就地处理（未登录 401）；DSH `webServer` 的 `prefix` 路由先过 `admissionStatus`。client 一律用根相对 URL。
- **可读范围 = 宿主 fs 权限面**：`workspaceFiles.stat` 契约允许工作区外文件（`files outside it are allowed`），登录后的远程用户可读 Host 上 fs 后端可读的任意文件——有意保留，以便预览技能文件、全局 `AGENTS.md` 等路径。**否决过**「收窄到会话工作区」。
- **为什么不用宿主 `readBytes` 或调大 `maxFileBytes`**：二进制渲染契约只有「完整字节」一种形态，调大上限只是抬高内存与传输代价；流式通道不经过它。
- **依赖必须惰性获取**：`workspaceFiles` / `fs` **不写进** `ctx.inject(['webServer','connection'])`；取不到时文件路由 404（日志点名），不影响设置页与监听器。

## Client 预览与工具栏控件

- **`MediaPreview.tsx`**：向 `documentPreviews` 注册视频/音频（`priority: 'extension'`、`loading: 'renderer'`），桌面壳与浏览器都注册。`<video src={FILE_PREFIX?...}>` 不调 `loaded()`；失败时用同一 URL 再 `fetch` 一次 `Range: bytes=0-1` 把 HTTP 状态与 `content-type` 展示出来。
- **`DownloadAction.tsx`**：挂 `sidebar.right.tab.document.actions`，仅 `'remote'` 入口注册，对所有文件可用（含不可预览空状态的工具栏）。
- **`OpenInWindowAction.tsx`**：同槽同门禁，排在下载左侧，用 `<a target="_blank" rel="noopener noreferrer">` 指向不带 `download` 的流 URL（不用 `window.open`）；**仅对 `inlineViewableOf` 可内联显示的类型渲染**。限制：HTML/SVG 里的相对资源按 `/remote-web-ui/file` 解析，只适合单文件静态查看。
- **联动**：这些音视频后缀原本在宿主 `unviewable.ts` 清单里，`TextPreview` 只在 `selected === undefined && unviewable` 时渲染空状态——一旦注册预览体，空状态消失，因此下载与新窗口打开必须挂在**工具栏**（正常预览、失败态、不可预览空状态三处都渲染）。

## 契约依据（DSH 升级后按 checkout 复核）

- `DocumentBodyOwner` 的 `resourceAddress`：`packages/client/ui-sidebar-documentpreview/src/client/document/contract.ts`。
- `SessionStandardProps` 的 `sessionId`：`packages/client/ui-slots/src/index.ts`。
- `parseFileAddress`（`src/shared.ts` 本地复刻）：`packages/util/workspace-path/src/file-address.ts`。
- `FsInfo.type` 与 `readByteRange`：`packages/fs/fs/src`。

验证：`tests/file-route.test.mjs`、`tests/shared.test.mjs`、`tests/server.test.mjs`。

## 坑库

> ⚠️ **媒体元素不会跟随登录跳转：文件流未登录必须回 401**
> 症状：会话过期后视频/音频只剩空白或「无法播放」，网络面板是 302 到登录页。
> 根因：`<video>/<audio>` 跟随 302 只拿到 HTML 登录页，无法解码。
> 正解：`src/host/server.ts` 文件路由分支先 `authenticated()`，未通过直接 401（不要复用页面 302）。验证：`tests/server.test.mjs`。

> **注册视频渲染器会让宿主的「不可预览」空状态消失，下载入口跟着消失**
> 症状：视频/音频改为面板内播放后，原空状态里的下载按钮不见了。
> 根因：`TextPreview` 只在 `selected === undefined && unviewable` 时渲染空状态槽；有实现匹配后空状态不再渲染。
> 正解：下载与新窗口打开统一挂工具栏 `sidebar.right.tab.document.actions`。

> ⚠️ **新窗口打开不能把 HTML/SVG 当可执行文档直接发**
> 症状（去掉沙箱头时）：HTML/SVG 内联脚本在插件源执行，能带登录 cookie 调 `/api`。
> 根因：文件流与 DSH 页面同源；`Content-Disposition: inline` 不构成隔离。
> 正解：`file-route.ts` 对 `html/htm/svg` 加 `INLINE_SANDBOX_CSP`（`sandbox; script-src 'none'; object-src 'none'`），其余文本统一 `text/plain; charset=utf-8`，未知后缀 `application/octet-stream`。回归：`tests/file-route.test.mjs`。

> ⚠️ **client 已热更、Host 没重载：新窗口打开全变下载**
> 症状：build 后远程页面出现「新窗口打开」，但点图片/PDF/文本全变下载（日志有 `file stream:` 且非 401）。
> 根因：client HMR 自动重挂，Host `lib/index.js` 不热更；旧 `file-route.ts` 回 `application/octet-stream`。
> 正解：改 MIME/响应头后将 `include:remote-web-ui` 关→开（或重启桌面），核对日志 `apply entered` 与实际 `Content-Type`。

> **文件流在 read 途中遇到客户端断开，会在已关闭的响应上写：等背压的 Promise 永不结算**
> 症状：客户端在 `source.read` 进行中断开、read 又不响应 signal 时，处理函数永不返回。
> 根因：断开落在 read 途中错过循环顶部检查；真实 `ServerResponse` 关闭后 `write()` 返回 false 且 `drain`/`close` 都不再触发。
> 正解：read 之后、写之前再查一次 `signal.aborted`。回归：`tests/file-route.test.mjs`。
