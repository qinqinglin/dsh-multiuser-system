# DSH 多用户系统

**基于真实生产环境开发，面向共享 DSH Web 的日常使用。**

[English](README.md) · **简体中文**

## 概要

团队可以共用一个 Web 入口，用户用已有账号登录，在自己的私有 `workspace` 内工作。新账号自动获得默认工作区，租户进程按需启动。旧用户映射到原有工作区，已开通的手机号用户也能通过 A2A 调用自己的租户环境。

![多用户登录页，包含账号和密码输入框](docs/images/sign-in.jpg)

## 目录

- [安装](#install)
- [登录并使用工作区](#workspace)
- [运行方式](#architecture)
- [生产部署](#deploy)
- [迁移现有工作区](#migration)
- [在插件库中发现](#discover)
- [构建与验证](#verify)

<a id="install"></a>
## 安装

使用 Node.js 24 或更高版本，以及兼容 `0.2.1-rc.3`、提供 Web 请求分派、私有 IPC 和工作区根目录限制的 DSH Web 构建。部署时还需接入提供下文所述登录和注册接口的账号服务。

从 Release 的 **Assets** 复制 `dsh-multiuser-system-0.1.6.tgz` 的下载链接。在兼容的 DSH 项目目录里，把该链接填入命令最后一个参数。 [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

```powershell
pnpm dsh plugin --profile web add "https://github.com/qinqinglin/dsh-multiuser-system/releases/download/v0.1.6/dsh-multiuser-system-0.1.6.tgz"
```

也可以传入安装包的绝对路径，或在该 profile 的「添加插件」对话框中粘贴链接。Web profile 在配置齐全后启动组合包。已运行的 Web profile 更换组合包后需要重启。

<a id="workspace"></a>
## 登录并使用工作区

1. 打开共享的 Web 地址。已有账号请选择「登录」。开放自助注册时可以选择「注册」。
2. 账号服务验证通过后，进入当前账号的默认 `workspace`。已有目录映射的账号继续打开原目录，并沿用原来的 Home。
3. 点击「添加工作区」选择子目录，或用「新建文件夹」创建目录。目录选择和工作区登记都以该租户的工作区为根。

![网页目录选择器，显示当前租户的工作区和新建的项目文件夹](docs/images/workspace-picker.jpg)

登录页和工作区选择器均使用本地测试账号拍摄。

<a id="architecture"></a>
## 运行方式

```mermaid
flowchart LR
  B["浏览器"] --> H["共享 DSH Web"]
  H -->|注册或验证一次| A["账号服务"]
  H -->|查询浏览器会话| S["租户映射与会话"]
  H -->|私有 IPC| W["租户 Web 工作进程"]
  W --> F["私有工作区和 Harness Home"]
  C["已配置的 A2A 客户端"] -->|选择已有手机号账号| H
```

| 功能 | 负责组件 |
| --- | --- |
| 账号和密码规则 | 插件原样提交凭据，由账号服务决定账号和密码规则。每次浏览器登录只发送一次验证请求。 |
| 浏览器会话 | 共享 Web 进程签发并验证本地会话 Cookie。退出、到期或撤销后会话结束。 |
| 工作区和历史 | 租户分别拥有默认 `workspace` 和独立的 `DSH_HOME`。可直接作为跨平台目录名的账号使用原名作为父目录，其他账号使用稳定派生目录名。 |
| 租户运行 | 共享 Web 进程按需启动租户 Web 工作进程，并通过本机私有 IPC 连接。操作系统级隔离由部署使用的启动器提供。 |
| A2A | 共享 Web 进程校验业务凭据，并按 `user_phone` 将支持的接口转发给已开通的租户。 |

<a id="deploy"></a>
## 生产部署

给共享 Web 进程设置 `DSH_MULTIUSER_CONFIG`，值为 JSON 对象。使用部署示例填写这些字段。 [配置示例](deploy/config.example.json)

| 配置项 | 用途 |
| --- | --- |
| `publicOrigin`、`authOrigin` | 浏览器访问的 Web 地址和账号服务地址。生产使用 HTTPS，Origin 由协议、主机和可选端口组成。 |
| `authClient`、`authSecret` | 共享 Web 进程请求账号接口所需的客户端 ID 和密钥。 |
| `stateRoot`、`workspaceRoot` | 本地会话和租户状态、新开通工作区各自使用的绝对路径。 |
| `worker.command`、`worker.args`、`worker.env` | 工作进程启动器、具名 profile 参数和工作进程环境，例如默认模型配置。 |
| `workerIsolation`、`registerEnabled`、`a2aClients` | 生产启动器类型、自助注册开关和可选的 A2A 客户端凭据映射。 |

给共享 Web profile 加载 `web-picker.patch.yml`，启用网页工作区选择器。租户工作进程使用独立 Web profile，最后叠加 `worker.patch.yml`。共享进程传入 `DSH_HOME`、`DSH_MULTIUSER_WORKSPACE`、`DSH_MULTIUSER_IPC` 和 `DSH_MULTIUSER_SOCKET`。 [共享 Web 配置](deploy/web-picker.patch.yml) · [租户配置](deploy/worker.patch.yml)

如果启动命令显式加载共享工作区选择器配置，启动本版本前把该参数更新为 `deploy/web-picker.patch.yml`。

账号服务接收 `POST /api/v1/internal/users/register` 和 `POST /api/v1/internal/users/login`。请求体 `{phone,password}` 携带账号和密码，Web 进程使用返回的账号和用户 ID 分配租户，然后签发本地浏览器会话。

在 Linux 生产环境中，把 `workerIsolation` 设为 `external`，并给 `worker.command` 填写启动器的绝对路径。工作进程只应访问自己的租户目录、私有 IPC、运行依赖和所需的服务网络。示例包含 rootless Podman 启动器、服务单元与 Nginx 路由。`allowUnconfined` 用于本机回环开发。 [Podman 启动器](deploy/podman-worker.sh) · [systemd 服务单元](deploy/multi-user.service.example) · [Nginx 示例](deploy/nginx-location.conf.example)

默认模型由租户 profile 或其环境配置。Web 和 A2A 使用同一租户工作进程，因此共用配置的模型和租户数据。其他业务接口由工作进程配置对应的服务。

启用账号管理接口时配置 `adminSecret`。获授权的自动化可以向 `/__gw/internal/account` 发送 `{action,phone,userId}`。支持 `provision`、`revoke`、`enable`、`disable` 和 `rotate`，轮换还需 `previousUserId`。在账号服务修改密码后，新密码在下次登录生效。需立即结束已有浏览器会话时使用撤销操作。

<a id="migration"></a>
## 迁移现有工作区

将已核对的 `phone` 和账号服务 `userId` 对整理成 JSON 数组，保留原来的 Home 和工作区。迁移 profile 读取 `DSH_MULTIUSER_MIGRATION`，其中 `input`、`legacyRoot`、`stateRoot` 和 `workspaceRoot` 都是绝对路径。状态目录和工作区根目录要与共享 Web 服务一致。迁移会登记 `<legacyRoot>/<phone>/workspace` 和对应的原 Home。

先用 `commit: false` 加载迁移配置并检查清单。在副本中确认实际路径、权限和历史记录。停止旧服务写入后，再用 `commit: true` 写入映射。同一份映射可以重复导入。 [迁移配置](deploy/migration.patch.yml)

<a id="discover"></a>
## 在插件库中发现

仓库根包声明了 DSH 组合包，仓库内包含浏览器入口。在支持「自定义插件索引」的宿主里，打开「插件 → 发现 → 添加索引源」，填写仓库公开索引的 Raw 地址。索引中的版本固定到具体 Git 提交。 [项目索引](https://raw.githubusercontent.com/qinqinglin/dsh-multiuser-system/main/market/index.json) · [DSH 插件索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.zh.md)

公开仓库使用 `dsh-plugin` Topic，供社区发现。实际收录由各目录的扫描和审核规则决定。运行插件需要上文列出的宿主能力。 [社区插件库收录规则](https://plugin.dshdesk.com/policy)

<a id="verify"></a>
## 构建与验证

```sh
npm install
npm run build
npm test
npm pack
```

插件测试覆盖账号验证调用次数、账号映射、浏览器会话、A2A 路由和迁移。Harness 冒烟测试启动实际 Web profile 和账号服务替身，可以在无头浏览器中验证登录、注册和创建目录。浏览器代码有改动时，重新构建并提交 `src/browser/client.js`，让固定 Git 提交的安装能直接加载它。 [单元和集成测试](tests/multiuser.test.mjs) · [浏览器冒烟测试](tests/harness-smoke.mjs)

插件按 `user_phone` 路由部分现有 A2A HTTP 接口。标准 A2A JSON-RPC、旧嵌入票据和外部 `user_id` 选择需要另行集成。请在目标生产环境验证账号服务、模型访问和操作系统级工作进程隔离。
