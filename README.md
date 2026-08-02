# 手写投注单转录网页版

这是一个可直接用手机浏览器打开的网页版原型，支持 `A02`、`N90`、`H591`、`P141` 四种单式。选择照片或调用相机后，网页会把图片交给后端识别，并显示可编辑、可复制、可分享的纯文本结果。

> AI 可能看错数字、注额或分组。正式使用前必须逐项对照原图人工复核，尤其是 `0/6/8`、`1/4/7`、`3/5`、`X/0.5`、`r`、括号金额及分组边界。

## 先理解：网页与后端是两部分

```text
GitHub Pages：只存放并显示 web/ 里的网页文件
                         │
手机照片 ──网页直传──→ 独立 HTTPS 后端 ──→ OpenAI
                         │
手机显示结果 ←───────────┘
```

GitHub Pages 只能托管 HTML、CSS、JavaScript、图标等静态文件，不能运行 `server/` 中的 Node.js 后端，也不能安全保管 OpenAI API key。

因此：

- 网页可以免费发布到 GitHub Pages。
- 本地 Mock 测试只需在电脑启动项目自带的后端。
- GitHub Pages 上的网页要做真实识别，必须连接一个另外部署的 **HTTPS 后端**。
- `OPENAI_API_KEY` 永远只放后端的环境变量，绝不能写进 `web/`、GitHub 仓库或浏览器设置。

## 功能

- 支持 `A02`、`N90`、`H591`、`P141`
- 手机拍照或从相册选择图片
- 图片预览与处理状态
- 转录结果、校验状态和人工复核警告
- 结果可编辑、复制及系统分享
- 后端网址可在页面内设置并保存
- 可选共享访问令牌；只保留在当前浏览器会话
- 可添加到 Android／iPhone 主屏幕
- Mock 模式不调用 OpenAI，不产生模型费用

## 目录结构

```text
bet-slip-web/
├─ web/                        GitHub Pages 发布的纯静态网页
├─ server/                     本地测试与真实识别后端
├─ .github/workflows/pages.yml 自动发布 web/ 到 GitHub Pages
├─ DEPLOYMENT.md               HTTPS 后端部署原则
├─ README.md                   本说明
└─ .gitignore                  防止密钥和本机文件被上传
```

## 一、本地 Mock 测试（建议先完成）

Mock 模式可以确认网页、相机／相册、网络、编辑、复制和分享流程是否正常。它不会发送请求到 OpenAI，因此不需要 API key，也不会产生 OpenAI 费用。

### 准备

电脑需要安装：

- Node.js 20.11 或更新版本（建议当前 LTS）
- `pnpm`

打开 PowerShell 检查：

```powershell
node --version
npm --version
```

如果还没有 `pnpm`，只安装一次：

```powershell
npm install --global pnpm
pnpm --version
```

### 启动

打开 PowerShell：

```powershell
Set-Location "C:\Users\User\Documents\Codex\2026-08-02\a\outputs\bet-slip-web\server"
pnpm install
$env:MOCK_OPENAI = "true"
$env:PORT = "8787"
Remove-Item Env:APP_TOKEN -ErrorAction SilentlyContinue
pnpm start
```

保持窗口开启。Windows 防火墙第一次询问时，只允许“专用网络”。

电脑浏览器打开：

```text
http://localhost:8787
```

健康检查地址：

```text
http://localhost:8787/health
```

看到 `ok: true`、`ready: true`、`mock: true`，代表 Mock 后端已就绪。项目后端会同时提供 `web/` 网页，所以本地测试不需要再启动第二个网页服务。

### 用手机测试

1. 让手机和电脑连接同一个 Wi-Fi，避免使用隔离设备的访客网络。
2. 在电脑 PowerShell 运行 `ipconfig`。
3. 找到正在使用的 Wi-Fi 项目中的“IPv4 地址”，例如 `192.168.1.23`；不要使用“默认网关”。
4. 手机浏览器打开 `http://192.168.1.23:8787`，把示例 IP 换成自己的。
5. 如果页面要求连接地址，填写同一个地址：`http://192.168.1.23:8787`。
6. 选择单式、拍照或选图，再点转录。结果应标示为 Mock／演示结果。

手机打不开时，先在手机浏览器测试 `http://电脑IPv4:8787/health`。如果也打不开，通常是 IP、Wi-Fi、VPN 或 Windows 防火墙问题。

## 二、上传到新的 GitHub 仓库

下面步骤会把完整项目上传到 GitHub，但 Pages 工作流程只会公开发布 `web/`。

### 1. 上传前检查

- 确认项目里没有真实照片、OpenAI key、`.env` 或私人资料。
- 不要把任何 key 写入网页代码。
- 确认根目录存在 `.github/workflows/pages.yml` 和 `web/index.html`。

### 2. 在 GitHub 创建空仓库

1. 登录 GitHub。
2. 右上角点 `+`，选择 **New repository**。
3. 输入仓库名，例如 `bet-slip-web`。
4. 选择可见性。最简单的 Pages 用法是公开仓库；请记住发布后的网页可能被任何知道网址的人访问。
5. 不要勾选自动创建 README、`.gitignore` 或 License，避免与本地文件冲突。
6. 点 **Create repository**，复制仓库的 HTTPS 地址，例如：

```text
https://github.com/你的用户名/bet-slip-web.git
```

### 3. 从 Windows 上传

电脑需先安装 Git。打开 PowerShell，把远端地址换成自己的：

```powershell
Set-Location "C:\Users\User\Documents\Codex\2026-08-02\a\outputs\bet-slip-web"
git init
git add .
git commit -m "Initial web app"
git branch -M main
git remote add origin https://github.com/你的用户名/bet-slip-web.git
git push -u origin main
```

GitHub 可能会打开浏览器要求登录授权。上传后刷新仓库页面，确认能看到：

```text
.github/workflows/pages.yml
web/index.html
server/package.json
README.md
```

如果提示尚未设置 Git 姓名或邮箱，先执行：

```powershell
git config --global user.name "你的名字"
git config --global user.email "你的 GitHub 邮箱"
```

再重新执行 `git commit` 和后续命令。

如果提示 `remote origin already exists`，使用：

```powershell
git remote set-url origin https://github.com/你的用户名/bet-slip-web.git
git push -u origin main
```

## 三、启用 GitHub Actions Pages

1. 打开 GitHub 上的项目仓库。
2. 进入 **Settings**。
3. 左侧选择 **Pages**。
4. 在 **Build and deployment** 的 **Source** 选择 **GitHub Actions**。
5. 进入仓库顶部的 **Actions**，打开 **Deploy web app to GitHub Pages**。
6. 如果第一次推送的任务已经在运行，等待它完成；若之前失败，点 **Run workflow** 手动再运行一次。
7. 任务显示绿色成功后，回到 **Settings → Pages**，点击 **Visit site**。

项目站点网址通常是：

```text
https://你的用户名.github.io/仓库名/
```

首次发布或更新可能需要几分钟。以后只要把 `web/` 或 Pages 工作流程的更改推送到 `main`，网站就会自动重新发布。

本项目的工作流程直接上传 `web/`，没有编译步骤；`server/` 不会被当成网站运行。

## 四、在手机打开并连接后端

### 打开网页

在手机 Chrome 或 Safari 打开 GitHub Pages 的 HTTPS 地址。建议不要使用微信、社交软件等内置浏览器；如果已打开，选择“在浏览器中打开”。

### 设置真实后端

打开页面中的“连接设置”：

1. 后端地址填写独立部署的 HTTPS 根地址，例如 `https://api.example.com`。
2. 不要追加 `/api/transcribe`；网页会自动补上接口路径。
3. 如果后端启用了 `APP_TOKEN`，在“访问令牌”中填入相同值。
4. 保存后先执行页面提供的连接／健康检查，再提交图片。

后端网址保存在浏览器的 `localStorage`；可选访问令牌只放在 `sessionStorage`，通常在该浏览器会话结束后清除。访问令牌不是 OpenAI API key，也不能替代完整的多用户登录系统。

> GitHub Pages 是 HTTPS 页面。现代浏览器会阻止它调用 `http://` 后端，因此真实后端必须使用有效 HTTPS。`http://localhost` 和 `http://192.168...` 只适合直接打开本地网页时测试，不能作为 Pages 正式连接地址。

### 添加到 Android 主屏幕

1. 用 Chrome 打开网站。
2. 点右上角 `⋮`。
3. 选择 **安装应用** 或 **添加到主屏幕**；不同手机显示名称可能不同。
4. 确认添加。

### 添加到 iPhone 主屏幕

1. 用 Safari 打开网站。
2. 点底部的分享按钮（方框向上箭头）。
3. 向下找到 **添加到主屏幕**。
4. 确认名称，点 **添加**。

添加后可以像 App 一样从图标进入。网页界面可能被浏览器缓存，但识别仍需要网络、可用的 HTTPS 后端和 OpenAI 服务，不是完全离线应用。

## 五、真实 HTTPS 后端

GitHub Pages 不能承担真实识别。请把根目录中的 `server/` 连同它需要的 `web/` 和规则资源部署到能够运行 Node.js 20.11+ 的 HTTPS 服务，并把 `OPENAI_API_KEY` 设在该服务的私密环境变量中。

最低配置原则：

- 启动命令：在 `server/` 中运行 `pnpm start`，或从仓库根目录运行 `pnpm --dir server start`
- 默认端口：`8787`；多数托管环境会通过 `PORT` 自动指定
- 必填：`OPENAI_API_KEY`
- 推荐限制来源：`ALLOWED_ORIGIN=https://你的用户名.github.io`
- 可选共享令牌：`APP_TOKEN=一段足够长的随机值`
- 确保代理和平台允许约 20 MB 请求体及最长约 120 秒处理时间
- 对公网服务增加平台或反向代理层的限流、日志脱敏和用量告警

完整的中立部署清单见 [DEPLOYMENT.md](DEPLOYMENT.md)。它不绑定任何单一收费平台。

## 六、更新网站

修改完成后，在项目根目录运行：

```powershell
git add .
git commit -m "Update web app"
git push
```

如果这次包含 `web/` 的修改，请在 GitHub 的 **Actions** 页面等待新部署完成。只修改 `README.md`、`DEPLOYMENT.md` 或 `server/` 不会触发 Pages，这属于正常情况。若手机仍显示旧网页，可彻底关闭页面后重开，或清除该站点缓存。

## 隐私、安全与费用

- GitHub Pages 只提供网页文件。真实图片会从浏览器直接发送到你设置的后端，再由后端发送给 OpenAI；GitHub Pages 不负责处理转录请求。
- 不要上传没有授权的个人资料或含敏感信息的照片。
- 绝不能把 `OPENAI_API_KEY` 放在 HTML、JavaScript、浏览器设置、`APP_TOKEN` 输入框或 GitHub Actions 文件中。
- `APP_TOKEN` 只是可选的共享访问门槛。若把网站提供给多人或公众使用，应实施真实用户认证、配额和限流。
- GitHub Pages 站点可能公开可访问，即使源仓库本身不是公开仓库；不要把隐私资料放进 `web/`。
- Mock 模式不产生 OpenAI 用量；真实模式每次识别都会产生 API 用量，成本取决于图片、模型和输出长度。建议设置项目预算和用量告警。
- 网页、后端校验和 AI 都不能保证投注单绝对正确。提交或使用结果前必须人工复核原图。

## 建议测试清单

1. 本地 `/health` 显示 `ready: true`、`mock: true`。
2. 手机能从同一 Wi-Fi 打开本地网页。
3. 四种单式按钮都能选择。
4. 相机和相册各测试一次，图片预览方向正确。
5. Mock 转录能显示、编辑、复制和分享。
6. GitHub Actions 显示绿色成功，Pages 页面能打开。
7. Pages 页面设置 HTTPS 后端后，健康检查通过。
8. 启用 `APP_TOKEN` 时，正确令牌可转录，错误或空令牌会被拒绝。
9. 真实模式只先测试一张清楚图片，并逐字对照原图。
10. 暂停后端再提交，确认网页显示清楚的网络错误。

## 官方参考

- [GitHub：配置 Pages 发布来源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [GitHub：使用自定义 Actions 工作流程发布 Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [GitHub：创建并查看 Pages 站点](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)
- [GitHub：管理远端仓库](https://docs.github.com/en/get-started/git-basics/managing-remote-repositories?platform=windows)
