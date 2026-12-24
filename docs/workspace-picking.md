# 远端创建工作区与本机系统目录框

本文档承接 [`AGENTS.md`](../AGENTS.md) 拆出的 `directory-picker` 配置策略、hero 行 order 契约（本包为摊平 owner）与 Windows 原生目录框实现。改 `cordis.patch.yml`、`src/client/CreateWorkspace.tsx`、`CreateWorkspace.module.css` 或 `src/host/native-pick.ts` 前读本文。

## 远端创建工作区（让官方选择器解析成 browse）

宿主把「选择工作区目录」固定成 boot 期二选一：`directory-picker` 行（`@deepseek-ai/dsh-host-directory-picker-auto`）按 `webServer.host`、`connection.allowsRemoteAuthorities`（由 `trustedHosts` 算出）、SSH 与显示会话解析 `native | browse`（`packages/host/directory-picker-auto/src/resolve.ts`）。桌面部署默认解析成 native，远端浏览器没有 Electron bridge，对话框会开在 Host 屏幕上。

本插件通过**在自己的 bundle patch 层如实声明一个 remote-authority 条目**，让官方判定成 browse：

```yaml
- id: connection
  config:
    # 表达式必须以标量字符串给出：裸写会以 `[` 开头，被 YAML 当成 flow sequence。
    trustedHosts: !!js "[...(ctx.get('webStartup')?.trustedHosts ?? []), 'remote-web-ui.invalid']"
```

- 只加 RFC 2606 `.invalid` 裸 host（满足 `assertTrustedAuthority` 且避免内网 DNS / LLMNR 解析）；保留命令行 `--trusted-host` 值；卸载插件即撤销。
- **版本兼容**：`allowsRemoteAuthorities` 自 0.2.0 起就有，覆盖两代目录流布局（0.2.2 与 0.2.3+）；各版本 web-app 只给 `connection` 设 `trustedHosts`，其余键走 schema 默认值，整值替换不会丢键。
- **不禁用官方 `directory-picker` 行**：0.2.3 起由 auto 的浏览器半边按启动广告占住 ui-workspace 的三个 `directoryFlow` 洞；禁掉它等于三个洞无人占。
- **不自己装载 browse 后端/表面**：由 auto 与 web-app 静态装载，再 `loader.create` 一份是重复行。
- **被否决的方案**：① 自己占三个洞渲染 `directory.browser` 工厂；② 复刻 0.2.2 时代「browse 包自己占洞」。用官方判定输入是唯一不用跟官方布局赛跑的写法。
- 取舍：远端可用优先，本机桌面窗口点「添加工作区」也用 browse；本机需要系统原生框时走下面的「选择文件夹…」入口。

验证：`tests/patch.test.mjs` 守 `connection.trustedHosts` 的 `!!js` 求值与行 id 不冲突；真机核对 `POST /api/directoryPicker/list` 能列出 Host 目录。

## 本机专用入口（Windows 系统目录框）

- 挂载：`conversation.hero.options`（session 作用域，紧贴工作区 chip），点击弹 Windows 系统目录框 → `workspaces.create({ path })` → `uiWorkspace.startSession(workspaceId, { clearPreviousDraft: false })`。
- **侧栏不放这个入口**：工作区标题行右侧是宿主 `WorkspaceBrowser` 内部按钮组，没有 header action 槽，替换整个组件会与 `dsh-workspace-mods` 冲突。
- **只在 DSH 桌面客户端注册**：浏览器（含远程入口）不出现该入口。
- **Host `src/host/native-pick.ts`**：`powershell.exe -NoProfile -NonInteractive -STA -EncodedCommand <UTF-16LE base64>` 跑 `System.Windows.Forms.FolderBrowserDialog`（支持超时与 AbortSignal kill，空输出=取消）。不复用宿主 `@deepseek-ai/dsh-host-directory-picker-native`：它在 asar 依赖树内裸 import 不到，经 `ctx.loader` 加载会注册 `ctx.directoryPicker` 与 browse 重名。
- **API**：`POST /remote-web-ui/api/pick-directory`；`mount.nativePick` 仅本机 DSH webServer 面为 `true`，公开监听器固定 `false` → 404。失败回 501 + 错误原文。
- 客户端用 `ctx.inject(['workspaces','uiWorkspace'], …)` 等待服务就绪。

验证：`pnpm run test:pick`（`tests/native-pick.test.mjs`、`tests/pick-api.test.mjs`）。

## hero 行 order 契约（本包为摊平 owner）

宿主把插件选项包进 `.heroOptions`（`margin-left: auto` 推到行尾），盒内 `order` 出不了盒：

- **摊平归本包独占**：`CreateWorkspace.module.css` 把 `.heroOptions` 摊成 `display: contents`（gap 2px），只定模式选择器区号 `20`（行内唯一能动的宿主件）；本入口前区区号 `10` 写在自己根元素 `.wrap` 上。
- **跨界区号各条目自声明**：负区 `−10`（工作区 chip 左侧，工作组标签）、前区 `10`（chip 右侧、模式左侧，本入口）、模式 `20`、默认区 `30`（模式右侧，其余条目）；槽位 `order` 只定同区内先后。区号写在条目自己的根元素上：双类名（`.myChip.myChip { order: 10 }`），或根类跨槽共用时写「槽位 + 自有类」（同步自根 `_docs/slot-mount-points.md`）。
- **owner 不替别人发默认区号**：渲染器每条目套的 `[data-slot-item]` contents Anchor 会把 `[data-slot] > *` 拦在根元素之外（实测失效过）。
- owner 不在时没有摊平，选项回到 `.heroOptions` 盒内（模式右侧），各条目区号在盒内仍生效。

## 坑库

> ⚠️ **远端「添加工作区」点了没反应：宿主目录选择器解析成了 native**
> 症状：本机正常，远端浏览器点「添加工作区」无可用界面（Host 桌面弹出系统原生框）。
> 根因：`directory-picker-auto` 在回环 + 无 `trustedHosts` 下 boot 期固定选 native。
> 正解：bundle patch 给 `connection` 行追加 remote-authority 条目（见上）。宿主升级后复核 `packages/host/directory-picker-auto/src/resolve.ts` 与 `packages/client/connection/src/rpc-host.ts`。

> ⚠️ **不要禁用官方 `directory-picker` 行：三个 directoryFlow 洞会没人占**
> 症状：远端与本机的「添加工作区」都没有选择界面（浏览按钮禁用、快捷键报洞为空）。
> 根因：0.2.3 起由 auto 的浏览器半边占洞，禁用即停掉占洞者。
> 正解：改用 `connection.trustedHosts` 让官方判定成 browse。

> ⚠️ **挪动 hero 行的位置会把同槽其它插件的条目一起带走**
> 症状：调整本入口位置时，同槽其它插件条目跟着前移/后移。
> 根因：盒内 `order` 出不了 `.heroOptions`，改父层会影响整个盒子。
> 正解：`display: contents` 摊平 + 各条目根元素自声明区号（见上）。
