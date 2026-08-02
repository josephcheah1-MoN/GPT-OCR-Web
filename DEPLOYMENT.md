# HTTPS 后端部署清单

这份清单适用于任何能够长期运行 Node.js 服务并提供 HTTPS 的平台、虚拟主机或自有服务器，不绑定特定供应商。

## 1. 平台最低能力

后端需要：

- Node.js 20.11 或更新版本
- 可运行长驻 HTTP 进程
- 可注入私密环境变量
- 一个稳定的公网 HTTPS 地址
- 支持约 20 MB 的请求体
- 支持最长约 120 秒的请求处理时间
- 可以从后端访问 OpenAI API

某些无服务器平台对请求体和执行时间限制较低。部署前先核对限制，否则较大的手机照片或较慢的识别可能失败。

## 2. 部署内容与启动

保留项目结构中的：

```text
web/
server/
```

后端会从相邻的 `web/` 读取静态文件；规则文件位于 `server/resources/`。

在 `server/` 中：

```powershell
pnpm install --frozen-lockfile
pnpm start
```

也可以从仓库根目录启动：

```powershell
pnpm --dir server install --frozen-lockfile
pnpm --dir server start
```

服务默认监听 `0.0.0.0:8787`。托管环境若提供自己的 `PORT`，应让该变量覆盖默认端口。

## 3. 环境变量

后端不会自动读取 `.env`；请在托管平台的加密／私密环境变量界面中设置。

| 变量 | 必需 | 说明 |
|---|---:|---|
| `OPENAI_API_KEY` | 是 | OpenAI key，只放后端 |
| `PORT` | 通常自动 | 默认 `8787` |
| `HOST` | 否 | 默认 `0.0.0.0` |
| `OPENAI_MODEL` | 否 | 默认 `gpt-5.6-terra` |
| `APP_TOKEN` | 否 | 共享访问令牌；启用后网页必须填写同一值 |
| `ALLOWED_ORIGIN` | 强烈建议 | Pages 来源，例如 `https://OWNER.github.io`，不含仓库路径 |
| `MAX_BODY_BYTES` | 否 | JSON 请求体上限，默认 20 MiB |
| `MAX_IMAGE_BYTES` | 否 | 解码图片上限，默认 14 MiB |
| `OPENAI_TIMEOUT_MS` | 否 | OpenAI 请求超时，默认 120000 ms |
| `OPENAI_BASE_URL` | 否 | 高级兼容设置；通常保持默认 |
| `BET_SLIP_SKILL_PATH` | 否 | 覆盖内置规则文件路径 |
| `MOCK_OPENAI` | 否 | 仅演示／测试时设为 `true`，生产环境应为 `false` 或不设置 |

`ALLOWED_ORIGIN` 需要填写浏览器地址的“来源”，只包含协议、域名和可选端口。例如项目页是 `https://alice.github.io/bet-slip-web/`，来源应填 `https://alice.github.io`。

当前实现的 `ALLOWED_ORIGIN` 是单一值，不要用逗号拼接多个来源。若需要同时允许 Pages 域名和自定义域名，应在反向代理层正确处理，或先扩展后端的来源白名单实现。

## 4. APP_TOKEN 的定位

`APP_TOKEN` 是可选的共享令牌：

- 后端未设置时，网页无需填写。
- 后端设置后，网页会通过 `x-app-token` 请求头发送页面中填写的值。
- 网页只把它放在 `sessionStorage`，但它仍会存在于用户浏览器中。
- 它适合个人或小范围受控使用，不是完整的多用户认证。
- 不要把它写进 `web/` 或 GitHub 仓库，也不要把 OpenAI key 当作 APP_TOKEN。

面向公众时，应在后端或网关增加真实登录、逐用户授权、撤销机制、配额与限流。

## 5. HTTPS 与跨域

GitHub Pages 使用 HTTPS，浏览器会阻止 HTTPS 网页请求普通 HTTP API。后端必须通过平台或反向代理提供有效 HTTPS 证书。

建议：

1. 将 `ALLOWED_ORIGIN` 限制为实际 Pages 来源。
2. 允许 `POST /api/transcribe` 的 `Content-Type` 和 `x-app-token` 请求头。
3. 不要开放目录浏览。
4. 不要在错误响应或日志中打印 key、令牌、完整图片 Base64 或完整敏感结果。
5. 在提供商、负载均衡器或反向代理层增加请求速率和并发限制。

## 6. 发布后验证

先打开：

```text
https://你的后端域名/health
```

真实模式应重点确认：

```text
ok: true
ready: true
mock: false
```

若设置了 `APP_TOKEN`，`authenticationRequired` 应为 `true`。健康检查不会验证 OpenAI key 是否真的有余额或权限，因此还要用一张无敏感信息的清楚测试图完成一次真实转录。

然后在 GitHub Pages 网页的“连接设置”中填写：

- 后端 URL：`https://你的后端域名`
- 访问令牌：仅在启用了 `APP_TOKEN` 时填写

依次验证 `A02`、`N90`、`H591`、`P141`、错误令牌、超大图片、网络中断及 OpenAI 超时情形。

## 7. 上线前安全检查

- OpenAI key 和 APP_TOKEN 均未出现在 Git 历史、网页源码或截图中
- HTTPS 证书有效且会自动续期
- CORS 只允许实际网页来源
- 已设置费用预算、用量告警、速率限制和并发限制
- 已决定日志保留期限，并避免记录图片和完整转录文本
- 已测试 key 轮换和 APP_TOKEN 轮换
- 已准备用户可见的隐私说明与人工复核警告
- 已确认平台的请求体、内存、处理时间和月度费用限制

