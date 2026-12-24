# 样式、字号变量与 Client bundle 模块表

本文档承接 [`AGENTS.md`](../AGENTS.md) 拆出的样式规范完整副本（含 `dsrw-` 字号变量块）与 client bundle 三层模块表。改 `src/client/*.module.css`、externals 或排查 `missed the module table` 前读本文。

## 样式与字号（本地副本）

三个 CSS Modules：`src/client/SettingsTab.module.css`、`src/client/CreateWorkspace.module.css`、`src/client/FileTransfer.module.css`，类名前缀 `dsrw-`。

- 视觉按名引用宿主 `--dsw-*` token；兜底用 CSS 系统色，**禁止抄宿主 hex**；实心状态色块前景用 `--dsw-alias-bg-layer-3` 或 `--dsw-alias-label-primary-foreground`。
- `border-radius: 50%` / `999px` 等不封顶圆角同规则配 `corner-shape: round`（宿主给 `*` 套了 `superellipse(1.5)`）。
- 禁止 inline style 对象；样式写 `*.module.css`，构建期 lightningcss 编译、factory 求值期注入带 `data-plugin-css` 的 `<style>`。
- `[data-slot]` 是唯一稳定锚点，CSS Module 类名带哈希不可当契约。
- **字号响应**：变量块是**生成文件** `src/client/tokens.module.css`（`CSS_SHEET_ORDER` 排首位，三张表都引用它）：

  ```css
  body {
    --dsrw-font-boost: max(0px, calc(var(--dsh-content-font-size, 14px) - 15px));
    --dsrw-fs-11: min(var(--dsh-content-font-size, 14px), calc(11px + var(--dsrw-font-boost)));
    --dsrw-fs-12: min(var(--dsh-content-font-size, 14px), calc(12px + var(--dsrw-font-boost)));
    --dsrw-fs-13: min(var(--dsh-content-font-size, 14px), calc(13px + var(--dsrw-font-boost)));
    --dsrw-fs-14: min(var(--dsh-content-font-size, 14px), calc(14px + var(--dsrw-font-boost)));
  }
  ```

  - 四档：11 = 角标/计数/代码/胶囊；12 = 辅助说明与元信息；13 = 正文与行标题；14 = 输入框/按钮文字（无 10px 档）。
  - 11–14px 写 `var(--dsrw-fs-N, Npx)`；16px+ 结构字号写 `calc(16px + var(--dsrw-font-boost, 0px))`；固定行高同步加 boost。
  - `happy-dom` 不解析 `min()`：结构断言测试需把 `--dsrw-fs-*` 覆盖成设计值。

## client bundle 与模块表（本地副本）

- **`require` 三层**：① 平台种子表 `PLATFORM_MODULES`（所有 bundle 共享，`require` 第一跳命中）→ ② graph 行（声明 `dsh.client` + `exports["./client"]`，跨包须列 `dsh.client.external`，未到达抛 `missed the module table`）→ ③ 包内 `require.async` 局部 chunk。
- **`dsh.client` 四字段**：`platform: 'web'`；`inject` 为包名预取边（不做 cordis 组合，服务注入仍看入口导出 `inject`）；`external` 仅管模块表请求；`immediately` 启动期预取。
- 表外依赖（`clsx` 等）require 不到；宿主包 face 全 type 绑定写 `import type`。产物检查保持 `lib/client.js` 里无 `require("@deepseek-ai/...")`、`__ModuleLoader__.load` 的 id 是包名。
