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

生产部署使用现有账号服务和兼容的 Web 构建。可选择由本机 Nginx 提供 HTTPS 的共享进程，或使用隔离启动器为各租户运行独立进程。 [部署条件](#deploy) · [迁移步骤](#migration)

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

使用 Node.js 24 或更高版本，以及支持 Web 请求分派和工作区根目录限制的 DSH Web 构建。工作进程模式另需私有 IPC。 [npm 包页面](https://www.npmjs.com/package/dsh-multiuser-system)

```powershell
dsh plugin --profile web add dsh-multiuser-system
```

在兼容的源码项目目录可运行 `pnpm dsh plugin --profile web add dsh-multiuser-system`。安装前需已有对应的 profile。安装后填写账号服务凭据及所选运行模式的配置，再启动 Web profile。 [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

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

工作区用于存放文件和项目目录。在默认的 `split` 布局下，新租户的 `DSH_HOME` 位于 `<stateRoot>/homes/<tenantId>`，用于保存 Harness 状态和会话历史。`tenantId` 由插件在本地生成，和账号服务的 UUID 一起记录。工作进程从租户工作区启动，文件夹选择器和工作区登记服务都以该工作区为根目录。

将 `workspaceLayout` 设为 `account` 后，所有租户都按 `<workspaceRoot>/<账号目录名>` 定位 `DSH_HOME`，其 `workspace` 子目录是默认工作区。老手机号账号经账号服务验证后，自动绑定完整的原 Home。新账号在同一根目录下创建 Home 和工作区。请选择可信的工作区根目录，并在启用自动绑定前核对曾被重新分配的手机号的数据归属。

旧 Linux 用户名为 `dsh-<手机号>` 时，把 `legacyUnixUserPrefix` 设为 `dsh-`。自动绑定会检查 `/etc/passwd` 中的 Home 是否匹配，并核对两个目录的所有者。已识别的旧账号遇到目录不可用时会收到错误提示。共享 Web 服务需要能创建新目录并穿越原路径，租户启动器需要能以原 Linux 身份访问旧目录。已有租户绑定沿用原记录中的路径。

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

### 在兼容的源码项目中运行单进程 Web

Bell Harness 为每个单进程租户加载 `deployments/bell/services.patch.yml` 中的 `tenant-services` 组。把共用的业务插件加入该组，重启 Web 后即可为所有租户生效。Cordis 配置表达式可以用 `ctx.get('tenantDeployment')` 读取租户专用服务配置。

在服务环境或 Harness 主目录的 `.env` 中设置 `BELLAI_VOICE_TRANSCRIPTION_URL`、`BELLAI_VOICE_TRANSCRIPTION_MODEL` 和 `BELLAI_VOICE_TRANSCRIPTION_API_KEY`，启用共享语音识别。填写完整的 HTTPS `/audio/transcriptions` 接口地址。新旧账号自动使用自定义 OpenAI 兼容接口。语音设置页以只读方式显示接口地址和模型。宿主进程将录音发往指定接口，API 密钥保留在服务端。

在启动配置中将 `runtimeMode` 设为 `"single-process"`。Web 在租户首次使用时挂载独立的 Cordis 上下文。插件提供登录、路由、默认工作区登记和预设选择，并沿用现有账号映射和会话数据。

登录后，应用 HTTP 请求可以访问当前租户运行时已注册的路径，包括 `/api/` 以外的路径。登录、共享静态资源、BellAI 代理和 A2A 沿用各自的处理程序。租户请求继续校验工作区和部署凭据。文件卡片会提示主机桌面不可用，仍可在浏览器中预览文件。

已启用的只读 RPC 也支持 `GET`，例如登录后可打开 `/api/session/list`。需要参数时，将 RPC 的命名参数对象编码为 JSON，通过单个 `args` 查询参数传入。响应沿用普通 RPC 格式。修改状态的 RPC 使用 `POST`。

单进程租户可调用的动态 Cordis RPC 为 `inventory` 和 `syncInspectManifest`。每个租户读取自己的清单，并更新自己的检查清单。`inventory` 也支持 `GET`。

使用 `workspaceLayout: "account"` 时，对话文件工具可以读取当前账号整个 Home，包括 `attachments/` 中上传的文件。请求路径及软链接解析后的目标都必须位于该 Home 内。文件写入和默认工作目录使用 `workspace/`。请把共享服务凭据保存在账号 Home 之外。

源码项目提供独占 Web 分派、限定工作区范围的目录选择和 A2A 路由挂载接口。A2A 对话和历史接口可通过已登记的 `user_phone` 选租户，列在 `a2aExternalIdentityClients` 的客户端可使用 `user_id`。

算法模式和 PTC 提供原生 `run_code` 工具。每次调用在独立的 QuickJS 运行环境中执行带可擦除类型语法的 TypeScript，并可调用当前会话的工具。工作流脚本也在受限运行环境中执行，可调用当前租户的进程内子智能体。工作区文件搜索、正则内容搜索、项目指令、Skills 和后台任务登记都使用当前租户的服务。后台任务工具可查看这些服务登记的任务。

仿真预设将六个载荷分量发送给部署的应力预测服务。用 `DSH_MULTIUSER_SIMULATION_URL` 可覆盖现有仿真预设的服务地址。动力学支持从当前工作区的 `.urdf` 文件或内联 URDF 加载模型，再执行模型检查、动力学与运动学求解。`DYNAMICS_SERVICE_URL` 填写 `/dynamics` 之前的服务基础地址，省略时使用应用服务地址。模型 ID 属于当前租户运行时，重启或旧 ID 被淘汰后需重新加载模型。

共享 Web 对所有账号使用源码项目的平台预设配置。工具是否启用由部署配置决定。共享 Web 为工作区访问、命令和租户专用后端提供适配器。为所用功能配置服务端点和凭据。材料和拓扑产物保存在账号目录中，访问时需通过该账号登录。设备工具按设备配置使用审批和浏览器中继。

在 Linux 上，共享 Web 的 `bash` 工具运行原生 Bash，支持管道和重定向。在 `/usr/bin/bwrap` 安装 Bubblewrap，并启用它所需的命名空间。每条命令使用独立的网络命名空间、重新设置的环境变量和只读的运行时程序及库。账号布局下，Bash 可在当前租户的整个 Home 内运行，工作区写入模式会将 Home 挂载为可读写，只读模式则挂载为只读。分离布局下，Bash 挂载当前工作区作为租户目录。两种布局都默认从会话的工作区目录启动 Bash。账号布局下的写操作可修改附件和会话日志等应用管理的文件。请将服务凭据和宿主套接字放在 Bash 挂载范围之外。工具拒绝无限制访问，Bubblewrap 无法启动时会报错。其他平台使用工作区命令适配器。

CAD 参数化长方体、CAE 网格和静力分析，以及工程图和 CAD 产物下载都会核对当前租户的项目 ID。插件登记的项目在 Web 重启后仍可访问。插件上线前创建的远程项目沿用原服务的授权。将宿主运行时管理和无约束的进程执行留在共享租户配置之外。

工作区工具、指令、文件上传和已启用的预设插件运行在租户上下文中。依赖其他执行环境或业务服务的预设会显示不可用的原因。宿主的无限制 Shell、插件安装和热重载由部署管理。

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
| `stateRoot`、`workspaceRoot` | 租户状态目录和工作区根目录的绝对路径。 |
| `workspaceLayout`、`legacyUnixUserPrefix` | 将 `workspaceLayout` 设为 `account`，统一 Home 和工作区的根目录。在 Linux 上可用 `legacyUnixUserPrefix` 校验旧目录归属。 |
| `worker.command`、`worker.args`、`worker.env` | 工作进程启动器、具名 profile 参数和工作进程环境，例如默认模型。 |
| `workerIsolation`、`registerEnabled` | 生产启动器类型和自助注册开关。 |
| `a2aClients` | 已授权业务客户端 ID 和密钥映射，用于将 A2A 请求路由到已开通的手机号租户。 |

### 通过 Nginx 运行单进程

使用插件 `0.1.9` 或更高版本。将 `runtimeMode` 设为 `single-process`，将 `publicOrigin` 设为外部访问的 HTTPS 地址，使用非默认端口时带上端口。填写现有账号服务凭据，省略 worker 和 `legacyUnixUserPrefix` 配置。 [单进程配置示例](deploy/single-process.config.example.json)

使用 `--host 127.0.0.1 --port 33080` 启动 Web profile。用包内示例在本机 Nginx 处理 TLS。在 Nginx 的 `http` 块中将 `$http_upgrade` 映射为 `$connection_upgrade`，配置 `default upgrade;` 和 `'' close;`。Nginx 须保留公开地址的 Host 并覆盖 `X-Forwarded-Proto` 和 `X-Real-IP`。插件校验 HTTP 和 WebSocket 请求来自本机回环且由 HTTPS 转发。 [Nginx 示例](deploy/nginx-location.conf.example) · [Nginx WebSocket 指南](https://nginx.org/en/docs/http/websocket.html)

设置 `workspaceLayout: "account"` 后，新用户的工作区位于 `<workspaceRoot>/<账号>/workspace`。沿用已有租户状态，指向整理后的账号主目录，并给服务账号授予私有读写权限。如果更换根目录，在切流量前迁移已有映射、工作区记录和会话数据里的绝对路径。

所有租户共享服务进程的操作系统账号。HTTPS 模式由部署管理模型端点。在对话中选择可用模型后，所选路由和推理强度保存为当前账号新对话的默认值。已有对话保留各自的选择。如果此前选择的个人提供商在 HTTPS 模式下停用，该设置仍存于磁盘，账号选择可用模型前使用部署默认值。

### 隔离工作进程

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
