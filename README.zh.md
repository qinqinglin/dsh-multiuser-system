# DSH 多用户系统

**为 DeepSeek Harness 二次开发提供多用户支持，源自真实生产部署。**

[English](README.md) · **简体中文**

## 概要

为二次开发的 DeepSeek Harness 提供一个共享 Web 入口。成员可以使用已有账号登录，在开放自助注册时创建新账号，并在自己的 `workspace` 内工作。支持的 A2A 请求也可以通过同一入口路由到已有租户。

<a id="comparison"></a>
## 二次开发时，这个插件解决什么问题？

下表选取 GitHub 上三个有公开实现说明的样本，按功能逐项比较。每格列出公开资料能确认的能力，`—` 表示资料不足以判定。

| 功能 | 登录注册扩展样本 | 项目隔离样本 | 独立网关样本 | **本插件** |
| --- | --- | --- | --- | --- |
| 登录与注册 | 提供登录、注册表单，可用演示账号库或接外部认证接口 | 管理员按项目建号，成员用项目账号登录 | 提供登录门户，由管理员在服务器上建号 | 接入已有账号服务，可开放自助注册，注册成功自动开通工作区 |
| 工作区与文件 | — | 用户目录通过符号链接访问项目文件，管理员可同步链接 | 每用户独立 Home，浏览器文件抽屉支持上传和下载 | 每账号有私有默认 `workspace`，用户可在网页内新建并登记子工作区 |
| 会话与运行隔离 | 浏览器保存会话令牌，刷新后可以恢复登录 | 单实例按工作目录过滤会话，普通用户固定在工作区写入模式 | 各用户的 DSH 实例由不同 OS 账号运行 | 私有 IPC 将请求交给按需启动的租户进程，每个进程使用自己的 `DSH_HOME` 和工作区 |
| 账号与租户管理 | 演示模式支持列出和删除账号、控制注册开关 | 支持项目和用户管理、停用账号、绑定目录 | 命令行建号、改密和删号，可为每个用户配置 API Key | 管理接口支持开通、撤销会话、启用或停用账号，以及轮换 UUID |
| 部署与已有数据 | 作为 Web profile 插件安装 | 作为 Web profile 插件安装，可绑定已有项目目录 | 单独运行网关服务，可配置用户目录和实例端口 | 从 npm 安装到兼容 Web profile，迁移时沿用已有用户的工作区和 Home 路径 |
| A2A 路由到 Web 租户 | — | — | — | 授权的 `user_phone` 请求进入与 Web 界面相同的已开通租户进程 |

**对于已有生产环境的团队**，迁移后用户可以沿用原账号打开自己的原工作区，授权的业务后端也可通过 A2A 在同一个租户下执行任务。

生产部署需要现有账号服务、具备请求分派和私有 IPC 的兼容 Web 构建，以及能隔离进程和文件系统的启动器。 [部署条件](#deploy) · [迁移步骤](#migration)

![多用户登录页，包含账号和密码输入框](docs/images/sign-in.jpg)

## 目录

- [二次开发时，这个插件解决什么问题？](#comparison)
- [通过 npm 安装](#install)
- [登录与注册](#accounts)
- [私有工作区](#workspace)
- [请求如何进入租户](#architecture)
- [用外部用户 ID 接入 A2A](#a2a)
- [生产部署](#deploy)
- [迁移现有工作区](#migration)
- [在插件库中发现](#discover)
- [构建与验证](#verify)

<a id="install"></a>
## 通过 npm 安装

使用 Node.js 24 或更高版本，以及兼容 `0.2.1-rc.3`、提供 Web 请求分派、私有 IPC 和工作区根目录限制的 DSH Web 构建。npm 注册表已发布 `0.1.6`。 [npm 包页面](https://www.npmjs.com/package/dsh-multiuser-system)

```powershell
dsh plugin --profile web add dsh-multiuser-system
```

在兼容的源码项目目录可运行 `pnpm dsh plugin --profile web add dsh-multiuser-system`。安装前需已有对应的 profile。安装后配置账号服务和工作进程启动器，再启动或重启 Web profile。GitHub Release 也提供同一版本的归档。 [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

<a id="accounts"></a>
## 登录与注册

打开共享 Web 地址。已有账号选择「登录」。`registerEnabled` 允许自助注册时，可以选择「注册」。注册完毕后在同一次浏览器会话中直接进入新工作区。

| 步骤 | 实现 |
| --- | --- |
| 提交凭据 | 浏览器通过同源请求将账号和密码提交给插件的 `/__gw/login` 或 `/__gw/register`，并携带 CSRF 令牌。 |
| 验证或创建账号 | Web 进程使用 `{phone,password}` 调用 `POST /api/v1/internal/users/login` 或 `POST /api/v1/internal/users/register` 一次。`phone` 承载表单里输入的账号。账号服务负责校验输入、保证账号唯一并管理密码散列，成功响应包含服务端确认的账号和有效用户的 UUID。 |
| 开通租户 | 插件登记账号、账号服务 UUID 和内部租户 ID。注册或首次登录遇到缺少映射的账号时，会创建工作区和 Home。 |
| 签发浏览器会话 | Web 进程签发随机会话 Cookie，设置 HttpOnly 和 SameSite=Strict，并在 SQLite 里保存令牌的 SHA-256 摘要。HTTPS 部署同时设置 Secure。之后的请求通过会话找到租户，退出、到期或管理员撤销会结束会话。 |

如果账号已注册但工作区开通失败，页面会提示工作区尚未就绪。处理好部署环境的目录问题后，使用已创建的账号登录即可重试开通。登录页面和会话处理都由插件提供。 [账号请求处理](src/index.mjs) · [租户和会话存储](src/store.mjs)

<a id="workspace"></a>
## 私有工作区

每个新租户都能看到名为 `workspace` 的默认目录。对于 `alex_7` 这样的跨平台目录名，路径为 `<workspaceRoot>/alex_7/workspace`。账号无法直接用作跨平台目录名时，插件按原账号生成稳定的父目录名。SQLite 租户记录保存实际使用的工作区和 Home 绝对路径。已有映射继续打开原目录。

工作区用于存放文件和项目目录。新租户的 `DSH_HOME` 位于 `<stateRoot>/homes/<tenantId>`，用于保存 Harness 状态和会话历史。`tenantId` 由插件在本地生成，和账号服务的 UUID 一起记录。工作进程从租户工作区启动，文件夹选择器和工作区登记服务都以该工作区为根目录。

点击「添加工作区」选择已有子目录。需要新建项目目录时，选择「新建文件夹」，输入名称，选中后点击「打开」。宿主会把该目录登记为当前租户根目录内的工作区。 [租户工作进程配置](deploy/worker.patch.yml)

![目录选择器显示当前租户工作区内的项目文件夹](docs/images/workspace-picker.jpg)

登录页和目录选择器截图来自本地测试账号。

<a id="architecture"></a>
## 请求如何进入租户

```mermaid
flowchart LR
  B["浏览器"] -->|登录或注册| H["共享 DSH Web"]
  H -->|调用账号接口一次| A["账号服务"]
  H -->|按会话查找工作区| S["SQLite 租户与会话存储"]
  H -->|本机私有 IPC| W["按需启动的租户工作进程"]
  W --> F["私有工作区和 Harness Home"]
```

共享 Web 进程先向浏览器提供登录页，后续已认证的应用请求通过私有套接字分派到租户工作进程。生产环境由启动器提供进程与文件系统隔离。

<a id="a2a"></a>
## 用外部用户 ID 接入 A2A

| 使用场景 | 请求发往 | 用户字段 |
| --- | --- | --- |
| 在已有 Web 租户的私有工作区运行 | 安装本插件的共享 Web 地址 | `user_phone` |
| 为外部应用用户创建或访问会话 | 启用了外部身份的独立 A2A 服务 | `user_id` |

### 后端使用 `user_id` 接入

使用支持外部身份的独立 DSH A2A 服务的业务 HTTP 接口。通过该服务随附的配置，将 `A2A_CLIENT_KEYS` 设置为客户端 ID 到服务密钥的 JSON 映射，将 `A2A_EXTERNAL_IDENTITY_CLIENTS` 设置为客户端 ID 数组，例如 `["integration"]`。服务密钥至少 32 个字符，保存在调用方后端。

调用方后端先验证本系统用户，再发送稳定账号标识 `user_id`。A2A 服务验证客户端 ID 和 Bearer 密钥，按 `(客户端 ID, user_id)` 在本地确定会话归属。外部身份模式直接在 A2A 服务解析身份，无需调用账号服务做密码登录。ID 非空，最多 256 个字符，首尾无空白且不含控制字符。

请求发往已配置的 A2A 服务地址。聊天请求在 JSON 请求体里传 `user_id`，会话查询在 URL 查询参数里传。

```http
POST /a2a/chat/start
X-A2A-Client-Id: integration
Authorization: Bearer <service-key>
Content-Type: application/json

{"user_id":"account-7","content":"总结项目笔记。"}
```

```http
GET /a2a/conversations?user_id=account-7
X-A2A-Client-Id: integration
Authorization: Bearer <service-key>
```

创建聊天返回 `202 Accepted`，包含 `conversation_id` 和 `session_id`。后续查询保留原客户端 ID 和用户 ID，例如 `GET /a2a/conversations/<conversation_id>/messages?user_id=account-7`。

### 进入已有 Web 租户的工作区

在共享 Web 进程的 `a2aClients` 和工作进程的 A2A 服务配置里填入相同的业务客户端 ID 和密钥。先让租户登录一次，或通过账号管理接口、迁移完成开通。业务请求沿用相同的服务请求头，以 `user_phone` 传入该账号登记的大陆手机号。例如用 `GET /a2a/conversations?user_phone=13800138000` 查会话，或把 `{"user_phone":"13800138000","content":"总结项目笔记。"}` 发给 `POST /a2a/chat/start`。

浏览器拿到的 `userId` 是账号服务当前的 UUID。A2A 的 `user_id` 标识该业务调用方名下的外部会话归属。要将外部身份接到已有 Web 工作区，部署需要显式的身份映射和租户路由。插件 `0.1.6` 的共享 Web 入口接收到 `user_id` 会返回 `422 invalid_identity`。 [共享 Web 请求分派](src/index.mjs)

<a id="deploy"></a>
## 生产部署

给共享 Web 进程设置 `DSH_MULTIUSER_CONFIG`，值为 JSON 对象。可以从部署示例开始配置。 [配置示例](deploy/config.example.json)

| 配置项 | 用途 |
| --- | --- |
| `publicOrigin`、`authOrigin` | 浏览器访问的 Web 地址和账号服务地址。生产使用 HTTPS，Origin 由协议、主机和可选端口组成。 |
| `authClient`、`authSecret` | Web 进程请求账号接口所需的客户端 ID 和密钥。 |
| `stateRoot`、`workspaceRoot` | 租户状态、浏览器会话和新开通工作区所用的绝对路径。 |
| `worker.command`、`worker.args`、`worker.env` | 工作进程启动器、具名 profile 参数和工作进程环境，例如默认模型。 |
| `workerIsolation`、`registerEnabled` | 生产启动器类型和自助注册开关。 |
| `a2aClients` | 已授权业务客户端 ID 和密钥映射，用于将 A2A 请求路由到已开通的手机号租户。 |

给共享 Web profile 加载 `deploy/web-picker.patch.yml`，启用网页工作区选择器。租户工作进程使用单独的 Web profile，最后叠加 `worker.patch.yml`。共享进程会传入 `DSH_HOME`、`DSH_MULTIUSER_WORKSPACE`、`DSH_MULTIUSER_IPC` 和 `DSH_MULTIUSER_SOCKET`。 [共享 Web 配置](deploy/web-picker.patch.yml) · [租户配置](deploy/worker.patch.yml)

在 Linux 生产环境中，把 `workerIsolation` 设为 `external`，给 `worker.command` 填写启动器的绝对路径。为工作进程提供本租户目录、私有 IPC、运行依赖和所需的服务网络权限。`allowUnconfined` 用于本机回环开发。 [Podman 启动器](deploy/podman-worker.sh) · [systemd 服务单元](deploy/multi-user.service.example) · [Nginx 示例](deploy/nginx-location.conf.example)

默认模型由租户工作进程的 profile 或其环境配置。账号管理场景可先设置 `adminSecret`，再通过 `POST /__gw/internal/account` 执行开通、撤销、启用、停用或 UUID 轮换。改密在下次登录时生效。需要用户立即退出时，撤销已有会话。

<a id="migration"></a>
## 迁移现有工作区

将已核对的大陆手机号（`phone` 字段）和账号服务的 `userId` 整理为 JSON 数组。保留原 Home `<legacyRoot>/<phone>` 和原工作区 `<legacyRoot>/<phone>/workspace`。在 `DSH_MULTIUSER_MIGRATION` 中设置 `input`、`legacyRoot`、`stateRoot` 和 `workspaceRoot` 的绝对路径。状态和工作区根目录与共享 Web 服务保持一致。

先用 `commit: false` 加载迁移配置并检查清单。在副本中确认实际路径、权限和历史记录。停止旧服务写入后，再用 `commit: true` 写入映射。同一份映射可以重复导入。 [迁移配置](deploy/migration.patch.yml)

<a id="discover"></a>
## 在插件库中发现

在支持「自定义插件索引」的宿主里，打开「插件 → 发现 → 添加索引源」并粘贴项目索引的 Raw 地址。索引固定到公开 Git 提交。公开仓库使用 `dsh-plugin` Topic，供社区发现。 [项目索引](https://raw.githubusercontent.com/qinqinglin/dsh-multiuser-system/main/market/index.json) · [DSH 插件索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.zh.md) · [社区收录规则](https://plugin.dshdesk.com/policy)

<a id="verify"></a>
## 构建与验证

```sh
npm install
npm run build
npm test
npm pack
```

插件测试覆盖账号服务调用次数、租户映射、浏览器会话、请求分派和迁移。Harness 冒烟测试通过本地账号服务替身验证注册、登录和创建目录。浏览器代码有改动时，重新构建并提交 `src/browser/client.js`，让固定 Git 提交的安装能直接加载它。请在目标生产环境验证账号服务、模型访问和工作进程隔离。 [插件测试](tests/multiuser.test.mjs) · [Harness 冒烟测试](tests/harness-smoke.mjs)
