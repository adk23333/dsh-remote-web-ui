# 代理行为、认证与会话

本文档承接 [`AGENTS.md`](../AGENTS.md) 拆出的外部域名接入原理、认证会话机制与反向代理规则。改 `src/host/server.ts`、`auth.ts`、`proxy.ts` 或 `login-page.ts` 前读本文。

## 为什么外部域名不需要 trustedHosts / 启动 token

DSH 的 `/api` 栅栏（`packages/client/connection/src/api-request-trust.ts`）只认回环、监听绑定 IP 或 `trustedHosts`；带 `Origin` 时要求它与 `Host` 同 authority。本插件在**代理这一跳把视角改回本机**：

1. `Host` 改写成 `127.0.0.1:<DSH 端口>`；
2. `Origin` 直接删掉（栅栏对「没有 Origin」放行；`sec-fetch-site` 也一并删）；
3. 启动时用 `ctx.connection.authenticatedUrl()` 换到 DSH 自己的浏览器 cookie，逐请求注入。

代价：**到达插件的请求被视为已由插件认证**——插件自己的登录就是唯一防线。

## 认证与会话

- 密码用 scrypt 派生 + 每密码独立 salt（参数归 `auth.ts` 常量）；改密码会换 `secret` 并把 `auth.version` +1，**所有已签发会话立即失效**。
- Cookie 是带版本前缀的 HMAC 签名串，载荷只含绝对过期时间与密码版本（`pv`）；`pv` 不等于当前版本即视为过期。
- Cookie 属性 `HttpOnly; SameSite=Lax; Path=/`，**刻意不加 `Secure`**：监听器是明文 HTTP，加了会让 HTTP 接入登录后掉线；TLS 由前置代理负责。
- 登录失败按 `socket.remoteAddress` 计数、超阈值冷却（内存态，重启清空，防止用失败填满磁盘）。经前置代理时所有外部客户端共享代理地址的额度。

## 代理行为

- **请求头**：删 `host/origin/cookie/referer/forwarded/x-forwarded-*/x-real-ip/sec-fetch-*`，设 `host=127.0.0.1:<port>`、`cookie=<内部 cookie>`。
- **响应头**：删 `set-cookie`（内部 cookie 不外泄）与 hop-by-hop 头；状态码、正文流式透传。
- **WebSocket**：`server.on('upgrade')` 独立认证，用 `http.request` 转发升级，101 握手按上游 `rawHeaders` 原样回写（`Sec-WebSocket-Accept` 必须是上游算的），双向 pipe。
- **内部 cookie 缓存**：有短暂缓存（时长归常量），DSH Host 重启端口变化即重取。
- **就地处理路径**：`/remote-web-ui/api*` 与 `/remote-web-ui/file*` 在公开监听器上就地处理（前者要求插件会话，后者未登录回 401 而非 302），**都不转发给上游 DSH**；其余路径正常代理。

## 坑库

> ⚠️ **`Origin` 必须删而不是改写**
> 症状：只改写 `Host` 时，页面能打开但所有 `/api` 返回 403。
> 根因：栅栏在 `Origin` 存在时要求它与 `Host` 同 authority，改 `Host` 反而制造了不一致。
> 正解：删掉 `Origin`（栅栏把「没有 Origin」视为非浏览器跨站请求）并同时删 `sec-fetch-*`。
