# DSH 多用户系统

**为 DeepSeek Harness 二次开发提供多用户支持，源自真实生产部署。**

[English](README.md) · **简体中文**

## 概要

DSH 多用户系统为兼容的 DeepSeek Harness Web 部署提供团队共用的入口。用户可以用已有 BellAI 账号登录，或在开放自助注册时创建账号。每个账号拥有独立的工作区、会话历史、设置和租户运行环境。

- **账号与访问**：接入已有账号服务，提供登录、注册、会话与账号管理，以及模块权限和在线状态。
- **工作区与执行**：按租户管理项目文件夹、上传、文件工具、默认模型、智能体预设和工作流。可选择共享进程或隔离工作进程。
- **业务集成**：按手机号或外部用户 ID 路由 A2A 会话，也可在获准的外部网站中嵌入租户工作区或智能体会话。
- **工程工具**：提供租户范围内的 CAD/CAE、工程图预览与下载、动力学仿真，以及部署方配置的扩展工具。

本文介绍 [v0.1.19](https://github.com/qinqinglin/dsh-multiuser-system/releases/tag/v0.1.19)。

<a id="comparison"></a>
## 二次开发时，这个插件解决什么问题？

下表选取 GitHub 上三个有公开实现说明的样本，按功能逐项比较。每格列出公开资料能确认的能力，`—` 表示资料不足以判定。

| 功能 | 登录注册扩展样本 | 项目隔离样本 | 独立网关样本 | **本插件** |
| --- | --- | --- | --- | --- |
| 登录与注册 | 提供登录、注册表单，可用演示账号库或接外部认证接口 | 管理员按项目建号，成员用项目账号登录 | 提供登录门户，由管理员在服务器上建号 | 接入已有账号服务，可开放自助注册，注册成功自动开通工作区 |
| 工作区与文件 | — | 用户目录通过符号链接访问项目文件，管理员可同步链接 | 每用户独立 Home，浏览器文件抽屉支持上传和下载 | 每账号有私有默认 `workspace`，用户可在网页内新建并登记子工作区 |
| 会话与运行隔离 | 浏览器保存会话令牌，刷新后可以恢复登录 | 单实例按工作目录过滤会话，普通用户固定在工作区写入模式 | 各用户的 DSH 实例由不同 OS 账号运行 | 可选共享进程内的租户上下文，或通过私有 IPC 连接按需启动的隔离工作进程。各租户拥有自己的 `DSH_HOME` 和工作区 |
| 账号与租户管理 | 演示模式支持列出和删除账号、控制注册开关 | 支持项目和用户管理、停用账号、绑定目录 | 命令行建号、改密和删号，可为每个用户配置 API Key | 管理接口支持开通、撤销会话、启用或停用账号，以及轮换 UUID |
| 部署与已有数据 | 作为 Web profile 插件安装 | 作为 Web profile 插件安装，可绑定已有项目目录 | 单独运行网关服务，可配置用户目录和实例端口 | 从 npm 安装到兼容 Web profile，迁移时沿用已有用户的工作区和 Home 路径 |
| A2A 路由到 Web 租户 | — | — | — | 授权的 `user_phone` 请求进入对应 Web 租户。单进程也支持按业务客户端分配 `user_id` 工作区 |

**对于已有生产环境的团队**，迁移后用户可以沿用原账号打开自己的原工作区，授权的业务后端也可通过 A2A 在同一个租户下执行任务。

生产部署使用现有账号服务和兼容的 Web 构建。可选择由本机 Nginx 提供 HTTPS 的共享进程，或使用隔离启动器为各租户运行独立进程。 [部署条件](#deploy) · [迁移步骤](#migration)

![多用户登录页，包含账号和密码输入框](docs/images/sign-in.jpg)

## 目录

- [二次开发时，这个插件解决什么问题？](#comparison)
- [通过 npm 安装](#install)
- [登录与注册](#accounts)
- [私有工作区](#workspace)
- [运行模式与请求路由](#architecture)
- [单进程工具与集成](#tenant-capabilities)
- [A2A 与外部业务系统](#a2a)
- [将 Web 会话嵌入外部网站](#embed)
- [生产部署](#deploy)
- [迁移现有工作区](#migration)
- [在插件库中发现](#discover)
- [构建与验证](#verify)

<a id="install"></a>
## 通过 npm 安装

使用 Node.js 24 或更高版本，以及支持 Web 请求分派和工作区根目录限制的 DSH Web 构建。插件声明的 `engines.dsh` 为 `0.2.1-rc.3`。单进程使用兼容的 Bell Harness 源码项目，工作进程需要私有 IPC。 [npm 包页面](https://www.npmjs.com/package/dsh-multiuser-system/v/0.1.19) · [包配置](package.json)

```powershell
dsh plugin --profile web add dsh-multiuser-system@0.1.19
```

安装前须已有 `web` profile。在兼容的源码项目中运行时，给上面的安装命令加上 `pnpm` 前缀。按 [所选运行模式](#deploy) 为 Web 进程设置 `DSH_MULTIUSER_CONFIG`，运行 `dsh web`（源码项目中用 `pnpm dsh web`），然后打开配置的公开地址并登录。 [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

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

打开「设置 → 常规」查看当前账号并退出。退出会撤销该账号的浏览器会话。会话默认有效 8 小时。浏览器重新获得焦点或尝试重连时会检查会话状态，过期后提示重新登录。

启用 BellAI 代理后，登录的浏览器会加载智能体广场、具身功能、知识库和工坊权限。智能体广场、知识库和工坊支持禁用、使用和管理三档权限，Web 插件可通过 `bellUserFeatures` 读取。登录页面打开期间，浏览器每 30 秒发送一次在线心跳，统计页面在线状态，与模型是否正在运行无关。 [账号权限](src/client/gatewayFeatures.ts) · [在线心跳](src/client/presence.ts)

### 账号管理

设置 `adminSecret` 后，可以使用 `POST /__gw/internal/account`。请求携带 `Authorization: Bearer <admin-secret>`，JSON 请求体包括 `action`、写入 `phone` 的服务端确认账号名，以及 `userId` 中的账号服务 UUID。用 `provision` 开通租户，用 `revoke` 撤销浏览器会话，用 `disable` 或 `enable` 停用或启用访问。用 `rotate` 轮换 UUID 时同时传入 `previousUserId`，继续使用原工作区和历史。改密在下次登录时生效，若还需让用户立即退出，可使用 `revoke`。 [账号管理接口](src/index.mjs)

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
## 运行模式与请求路由

```mermaid
flowchart LR
  B["浏览器"] --> H["共享 DSH Web"]
  C["A2A 客户端"] --> H
  H -->|验证账号| A["BellAI 账号服务"]
  H -->|解析租户| S["SQLite 租户与浏览器会话"]
  H -->|单进程| T["租户 Cordis 上下文"]
  H -->|工作进程| W["通过私有 IPC 连接租户工作进程"]
  T --> F["租户工作区和 Harness Home"]
  W --> F
```

| 模式 | 每个租户如何运行 | 部署要求 |
| --- | --- | --- |
| `single-process` | 首次访问时在共享 Web 进程内挂载独立的 Cordis 上下文，拥有自己的会话、设置、工具和路由 | 兼容的 Bell Harness 源码项目。所有租户共享 Web 服务的操作系统账号。需要进程级隔离时使用隔离工作进程。 |
| `worker`（默认） | 按需启动独立 Web 工作进程，拥有自己的 `DSH_HOME` 和 `workspace`，通过私有 IPC 转发 HTTP 和 WebSocket | 单独的租户 profile，生产环境需要外部隔离启动器。`maxWorkers` 控制容量，`workerIdleMs` 控制空闲关闭。 |

网关在登录前提供登录页和静态资源。登录后的 HTTP 调用和浏览器 WebSocket 进入当前认证租户。单进程模式允许租户插件注册 `/api/` 以外的路径。登录、共享静态资源、BellAI 代理和 A2A 由网关分别处理。工作进程模式转发 `/api/`、`/bell-client/`，以及运维人员在 `workerRoutes` 配置的前缀。

单进程模式下，`GET /api/session/list` 等允许只读访问的 RPC 可带一个 `args` 查询参数，值为 URL 编码的 JSON 对象。响应沿用普通 RPC 格式。会改变状态的调用使用 `POST`。租户动态 Cordis 接口支持读取插件清单（`inventory`）和同步检查清单（`syncInspectManifest`），其中 `inventory` 也支持 `GET`。从 Web 文件卡片打开文件时使用浏览器预览。 [租户 Web 分派](src/shared-tenant.mjs)

<a id="tenant-capabilities"></a>
## 单进程工具与集成

兼容的 Bell Harness 源码项目提供 Web 基础预设和平台预设配置。部署方决定启用哪些工具。配置 BellAI 宿主集成后，网关通过 `GET /api/platform/agent-catalog` 提供平台智能体目录，由宿主验证服务凭据。把业务插件加入 `deployments/bell/services.patch.yml` 的 `tenant-services` 组，重启 Web 后即可为各租户加载。Cordis 配置表达式可以用 `ctx.get('tenantDeployment')` 读取当前租户的服务配置。 [预设加载](src/shared-presets.mjs) · [业务服务加载](src/shared-tenant.mjs)

### 工作区工具与智能体执行

| 功能 | 使用方式 |
| --- | --- |
| 工作区文件与搜索 | 上传文件，按 glob 或正则表达式搜索，读取工作区内的指令与技能。工作区技能可以放在 `.dsh/skills` 或 `.agents/skills`。 |
| 会话与任务 | 在当前账号中搜索或跟踪会话、设定目标、响应审批，或查看定时与后台任务。界面展示的操作由部署方配置。 |
| 项目命令 | 通过浏览器终端或已启用的 `bash`、`pwsh` 操作工作区。工作区命令适配器支持目录导航、列表、读取和创建目录等限定操作。 |
| 代码与工作流 | 在 PTC 预设中通过 `run_code` 执行只使用可擦除类型语法的 TypeScript。每次调用启动独立的 QuickJS 环境，可调用当前会话的工具。工作流在受限环境中运行脚本，可调用租户内的进程内子智能体。任务工具可查看该租户已登记的任务。 |
| 部署方提供的能力 | 兼容的预设和服务可接入工业知识检索、轴承与材料分析、拓扑优化、虚拟实验室、设备和隔离 Python。各项集成需要相应的后端或服务配置，设备操作沿用部署方的审批和中继规则。 |

在 `account` 布局中，对话文件工具可以读取账号 Home，包括 `attachments/`，写入范围是工作区。符号链接解析后的路径须位于允许的根目录内。在 `split` 布局中，文件工具以工作区为根。 [文件系统适配器](src/shared-fs.mjs) · [工作区技能](src/tenant-skills.mjs)

Linux 上的原生 Bash 使用 `/usr/bin/bwrap` 提供隔离，支持管道和重定向。Bash 默认从会话工作区启动，在 `account` 布局中挂载账号 Home，在 `split` 布局中挂载工作区。它遵守只读和工作区写入权限，清理进程环境，在无网络的命名空间中运行。Bubblewrap 无法启动时调用会失败。`account` 布局的工作区写入模式下，Bash 能修改 Home 下的附件及会话日志等文件。服务凭据和主机套接字应放在挂载目录外。其他平台使用工作区命令适配器。无限制 Shell、主机插件安装和热重载由部署方管理。 [Bash 隔离](src/tenant-bash.mjs) · [工作区终端](src/shared-terminal.mjs)

### 模型、文档与语音

| 功能 | 配置与行为 |
| --- | --- |
| 共享模型 | 设置 `BELLAI_LOCAL_MODEL_API_KEY` 和 `BELLAI_LOCAL_MODEL_BASE_URL` 后，租户获得兼容 OpenAI Chat Completions 的 `bellai` 提供商。`BELLAI_LOCAL_MODEL_ID` 默认是 `deepseek-v4-flash`。用 `BELLAI_LOCAL_VISION_MODEL_ID` 配置 ModLens 读图模型，或用 `BELLAI_LOCAL_MODEL_PROVIDER` 选择默认路由。 |
| 账号级默认模型 | 对话中选用的模型和推理强度会成为该账号新对话的默认值，已有对话保留原选择。HTTPS 部署由服务端统一管理模型端点。如果之前选中的个人提供商在此模式下不可用，则沿用部署默认值，直到账号选中可用模型。 |
| 文档识别 | 配置共享模型端点和密钥，再设 `BELLAI_LOCAL_VISION_MODEL_ID=qwen3.6`，即可启用单进程文档预设。预设通过固定的 `document-fixed` 路由处理文本和图片。缺少配置时，预设会显示启用条件。 |
| 托管语音识别 | 同时设置 `BELLAI_VOICE_TRANSCRIPTION_URL`、`BELLAI_VOICE_TRANSCRIPTION_MODEL`、`BELLAI_VOICE_TRANSCRIPTION_API_KEY`。地址须为完整的 HTTPS `/audio/transcriptions` 端点。语音设置只读展示地址和模型，宿主负责上传录音，密钥保留在服务端。 |

[模型设置](src/shared-settings.mjs) · [租户模型与文档配置](src/shared-tenant.mjs) · [语音配置](src/config.mjs)

### 工程工具与租户产物

| 功能 | 使用方式 |
| --- | --- |
| CAD 与 CAE | 创建参数化长方体和直齿轮，检查已有模型，生成网格并执行静力分析。调用 CAE 工具时传入 CAD 工具返回的项目 ID。当前租户可预览和下载自己的项目文件。 |
| 工程图工匠 | 通过配置好的绘图服务生成和修订工程图，打开已授权的预览和当前 CAD 视图，获取可用的 PNG、SVG、DXF 或 PDF。预设读取选定的 BellAI 服务凭据，或兼容 `ENGINEERING_DRAWING_API_KEY` / `DSH_ENGINEERING_DRAWING_API_KEY`。 |
| 应力仿真 | 将三个力分量（N）和三个力矩分量（N·mm）发送给部署方的应力预测服务。用 `DSH_MULTIUSER_SIMULATION_URL` 覆盖服务地址。 |
| 机器人动力学与运动学 | 加载内联 URDF 或工作区内的 `.urdf` 文件，检查机器人结构，执行动力学或运动学求解。用 `DYNAMICS_SERVICE_URL` 指定 `/dynamics` 前的服务根地址，缺省时使用 BellAI 应用服务地址。模型 ID 仅在当前租户运行环境有效，重启或淘汰后要重新加载。 |
| 其他工程产物 | 部署启用材料分析或拓扑优化后，产物保存在租户 Home 下，对应 Web 路由要求登录。 |

插件记录的 CAD 和工程图项目 ID 会持久化。预览和下载校验项目归属。在插件之外创建的已有项目，依照来源服务的授权访问。 [CAD/CAE 适配器](src/tenant-cad.mjs) · [工程图适配器](src/tenant-drawing.mjs) · [动力学适配器](src/tenant-dynamics.mjs)

### 按账号分配独立 CAD/CAE 后端

单进程部署可通过 `DSH_CAE_ENDPOINT` 和 `DSH_CAE_API_KEY` 使用共享 CAD/CAE 服务，也可为账号分配独立后端。在 `DSH_MULTIUSER_CONFIG` 中配置 `caeBackends`，以 BellAI 返回的准确账号名为键，每项填写 `endpoint` 和 `apiKey`。每个账号须使用不同端点，支持 HTTPS 或回环 HTTP。工具、预览和下载使用同一个账号后端。启用映射后，账号须有对应条目才能使用 CAD/CAE。

如需在 Web 运行期间更新映射，将 `DSH_CAE_BACKENDS_FILE` 设为受保护 JSON 文件的绝对路径，文件格式与内联映射一致。文件优先于内联配置。使用原子替换发布文件。映射有变化的账号会在下一次请求时重建租户运行环境，可能中断该账号正在执行的请求。初始文件无效时启动失败，后续读取失败时沿用上一次有效映射。 [映射校验](src/config.mjs) · [映射重新加载](src/cae-backends.mjs)

<a id="a2a"></a>
## A2A 与外部业务系统

共享 Web 网关使用 `X-A2A-Client-Id` 和 `Authorization: Bearer <service-key>` 验证业务请求。通过 `a2aClients` 或环境变量 `A2A_CLIENT_KEYS` 配置业务密钥。密钥至少 32 字节，保留在调用方后端。A2A 租户对话和历史接口每次请求使用一种身份字段。

| 场景 | 共享网关模式 | 身份字段 |
| --- | --- | --- |
| 在 Web 用户的工作区执行任务 | 单进程或工作进程 | `user_phone`，即 BellAI 账号对应的中国大陆手机号。手机号未绑定租户时，可通过 BellAI 手机号登录接口解析身份并开通租户。 |
| 为外部应用的用户分配独立会话和工作区 | 单进程，调用方列于 `a2aExternalIdentityClients` 或 `A2A_EXTERNAL_IDENTITY_CLIENTS` | `user_id`，由调用方分配的稳定字符串。网关按客户端 ID 和用户 ID 的组合区分租户。与已有手机号或 Web UUID 相同的值也按外部身份处理。 |
| 接入单独部署的 A2A | 开启外部身份的独立 A2A 服务 | `user_id`，遵循该 A2A 服务的外部身份配置。 |

业务应用先在自己的后端验证终端用户，再转发 A2A 请求。`user_id` 长度上限为 256 个字符，须非空且无首尾空白或控制字符。工作进程模式还须在租户 Web profile 配置匹配的 A2A 客户端。单进程租户对话使用部署方的 `A2A_AGENT_PRESETS` 预设映射。

| 操作 | 路径 |
| --- | --- |
| 发现智能体 | `GET /a2a/.well-known/agent-card.json`，由宿主公开提供，无需租户身份 |
| 发起、流式执行或回复租户对话 | `POST /a2a/chat/start`、`/a2a/chat/stream`、`/a2a/chat/respond` |
| 查询会话列表、事件或消息 | `GET /a2a/conversations`、`GET /a2a/conversations/<conversation_id>/events` 或 `GET /a2a/conversations/<conversation_id>/messages` |
| 创建技能会话 | `POST /a2a/skills/create` |
| 调用宿主配置的服务 | `POST /a2a` 用于 JSON-RPC，`POST /a2a/documents/extract` 和 `/a2a/documents/text` 用于文档提取。这些路由使用业务服务凭据。 |

写请求在 JSON 请求体中传身份字段，读会话时在查询参数中传身份字段。例如外部身份客户端可这样发起对话。

```http
POST /a2a/chat/start
X-A2A-Client-Id: integration
Authorization: Bearer <service-key>
Content-Type: application/json

{"user_id":"account-7","content":"总结项目笔记。"}
```

创建成功后返回 `202 Accepted`，包含 `conversation_id` 和 `session_id`。带相同客户端凭据请求 `GET /a2a/conversations?user_id=account-7` 或 `GET /a2a/conversations/<conversation_id>/messages?user_id=account-7`。手机号客户端改传 `user_phone`，例如 `GET /a2a/conversations?user_phone=13800138000`。 [A2A 请求分派](src/index.mjs) · [外部身份解析](src/account.mjs)

<a id="embed"></a>
## 将 Web 会话嵌入外部网站

在 `embedAllowedOrigins` 填写允许承载 iframe 的父页面 Origin，非默认端口也要写入。生产环境使用 HTTPS，本地测试可用回环 HTTP。列表为空时，嵌入关闭。

1. 由父页面后端向 `POST /__gw/internal/embed-ticket` 发请求，在 `phone` 填写已验证的大陆手机号，在 `parentOrigin` 填写父页面 Origin。`X-Bell-Client-Id` 和 `X-Bell-Service-Key` 使用已配置的账号服务凭据。
2. 在 60 秒内使用返回的 `embedUrl`。先为 iframe 设置 `credentialless`，再赋值 `src`。此流程需要新版 Chrome、Edge 等支持该属性的浏览器。
3. iframe 将一次性票据兑换为独立的浏览器会话，然后打开租户工作区。为技能会话签发的票据会直接打开该会话。

如需打开技能会话，向 `POST /a2a/skills/create` 发送 `user_phone`、非空 `content` 和 `parentOrigin`，并同时携带 A2A 和账号服务两组凭据。响应在会话 ID 之外还包含 `embedUrl` 和 `expiresIn`。省略 `parentOrigin` 时返回普通 A2A 响应。`user_id` 客户端可通过 A2A 创建技能会话，嵌入能力用于手机号账号。 [嵌入票据](src/embed.mjs) · [嵌入会话路由](src/index.mjs)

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
| `runtimeMode`、`workerIsolation` | 选择 `single-process` 或 `worker`。生产工作进程使用 `external` 隔离。 |
| `workerStartupMs`、`workerIdleMs`、`maxWorkers`、`workerRoutes` | 工作进程启动超时、空闲关闭、容量和附加请求路径前缀。默认容量为 16，空闲关闭默认禁用（`0`）。 |
| `registerEnabled`、`sessionSeconds`、`timeoutMs`、`adminSecret` | 自助注册开关、浏览器会话有效期、账号服务超时及可选的账号管理密钥。 |
| `a2aClients`、`a2aExternalIdentityClients` | 业务客户端密钥和单进程中允许使用 `user_id` 的客户端。见 [A2A 集成](#a2a)。 |
| `embedAllowedOrigins` | 允许启动 iframe 会话的父页面 Origin。见 [嵌入说明](#embed)。 |
| `caeBackends` | 可选的独立 CAD/CAE 后端映射，以准确账号名为键。见 [单进程工具与集成](#tenant-capabilities)。 |

### 通过 Nginx 运行单进程

将 `runtimeMode` 设为 `single-process`，将 `publicOrigin` 设为外部访问的 HTTPS 地址，使用非默认端口时带上端口。填写现有账号服务凭据，省略 worker 和 `legacyUnixUserPrefix` 配置。 [单进程配置示例](deploy/single-process.config.example.json)

使用 `--host 127.0.0.1 --port 33080` 启动 Web profile。用包内示例在本机 Nginx 处理 TLS。在 Nginx 的 `http` 块中将 `$http_upgrade` 映射为 `$connection_upgrade`，配置 `default upgrade;` 和 `'' close;`。Nginx 须保留公开地址的 Host 并覆盖 `X-Forwarded-Proto` 和 `X-Real-IP`。插件校验 HTTP 和 WebSocket 请求来自本机回环且由 HTTPS 转发。 [Nginx 示例](deploy/nginx-location.conf.example) · [Nginx WebSocket 指南](https://nginx.org/en/docs/http/websocket.html)

设置 `workspaceLayout: "account"` 后，新用户的工作区位于 `<workspaceRoot>/<账号>/workspace`。沿用已有租户状态，指向整理后的账号主目录，并给服务账号授予私有读写权限。如果更换根目录，在切流量前迁移已有映射、工作区记录和会话数据里的绝对路径。

部署后用两个账号分别登录并打开一个项目，核对各自的工作区、会话和设置。用真实的租户请求验证已启用的集成。

### 隔离工作进程

给共享 Web profile 加载 `deploy/web-picker.patch.yml`，启用网页工作区选择器。租户工作进程使用单独的 Web profile，最后叠加 `worker.patch.yml`。共享进程会传入 `DSH_HOME`、`DSH_MULTIUSER_WORKSPACE`、`DSH_MULTIUSER_IPC` 和 `DSH_MULTIUSER_SOCKET`。 [共享 Web 配置](deploy/web-picker.patch.yml) · [租户配置](deploy/worker.patch.yml)

在 Linux 生产环境中，把 `workerIsolation` 设为 `external`，给 `worker.command` 填写启动器的绝对路径。为工作进程提供本租户目录、私有 IPC、运行依赖和所需的服务网络权限。`allowUnconfined` 用于本机回环开发。 [Podman 启动器](deploy/podman-worker.sh) · [systemd 服务单元](deploy/multi-user.service.example) · [Nginx 示例](deploy/nginx-location.conf.example)

默认模型由租户工作进程的 profile 或其环境配置。两种运行模式都可以通过共享网关进行 [账号管理](#accounts)。

<a id="migration"></a>
## 迁移现有工作区

将已核对的大陆手机号（`phone` 字段）和账号服务的 `userId` 整理为 JSON 数组。保留原 Home `<legacyRoot>/<phone>` 和原工作区 `<legacyRoot>/<phone>/workspace`。在 `DSH_MULTIUSER_MIGRATION` 中设置 `input`、`legacyRoot`、`stateRoot` 和 `workspaceRoot` 的绝对路径。状态和工作区根目录与共享 Web 服务保持一致。

先用 `commit: false` 加载迁移配置并检查清单。在副本中确认实际路径、权限和历史记录。停止旧服务写入后，再用 `commit: true` 写入映射。同一份映射可以重复导入。 [迁移配置](deploy/migration.patch.yml)

<a id="discover"></a>
## 在插件库中发现

在兼容的 Web profile 中打开「插件 → 实验性插件 → 更多」，启用「自定义插件市场」。进入「发现 → 添加索引源」，粘贴项目索引的 Raw 地址，然后搜索「DSH 多用户系统」。选择「安装」并确认 v0.1.19 的 Git 来源。索引固定到发布提交，声明兼容 DSH 0.2.1-rc.3。公开仓库使用 `dsh-plugin` Topic，供社区发现。 [项目索引](https://raw.githubusercontent.com/qinqinglin/dsh-multiuser-system/main/market/index.json) · [DSH 插件索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.zh.md) · [社区收录规则](https://plugin.dshdesk.com/policy)

<a id="verify"></a>
## 构建与验证

```sh
npm install
npm run build
npm test
npm pack
```

插件测试覆盖委托登录和注册、租户映射、浏览器会话、迁移、托管模型设置、URDF 解析和 QuickJS 执行。Harness 冒烟测试通过本地账号服务替身验证注册、登录和创建目录。浏览器代码有改动时，重新构建并提交 `src/browser/client.js`，让固定 Git 提交的安装能直接加载它。请在目标生产环境验证账号服务、模型访问和工作进程隔离。 [插件测试](tests/multiuser.test.mjs) · [工程与执行测试](tests/shared-engineering.test.mjs) · [Harness 冒烟测试](tests/harness-smoke.mjs)
