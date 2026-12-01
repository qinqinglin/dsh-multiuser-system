# DSH Multi-User System

**Built from a real production deployment for day-to-day use of shared DSH Web.**

**English** · [简体中文](README.zh.md)

## Summary

Teams can share one Web address while each user signs in with their existing account and works in a private `workspace`. The bundle provisions a default workspace for new accounts and starts each tenant worker on demand. It preserves existing workspace mappings and supports phone-based A2A routing for provisioned users.

![Multi-user sign-in form with account and password fields](docs/images/sign-in.jpg)

## Contents

- [Install](#install)
- [Sign in and use a workspace](#workspace)
- [How it works](#architecture)
- [Configure for production](#deploy)
- [Migrate existing workspaces](#migration)
- [Find it in plugin indexes](#discover)
- [Build and verify](#verify)

<a id="install"></a>
## Install

Use Node.js 24 or later and a DSH Web build compatible with `0.2.1-rc.3` that provides Web request dispatch, private IPC, and workspace root enforcement. Connect an account service that provides the login and registration API described below. Both the host extensions and the account service are runtime requirements.

Copy the download link for `dsh-multiuser-system-0.1.6.tgz` from **Assets** on the release page. In the compatible DSH checkout, pass that link as the last argument. [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

```powershell
pnpm dsh plugin --profile web add "https://github.com/qinqinglin/dsh-multiuser-system/releases/download/v0.1.6/dsh-multiuser-system-0.1.6.tgz"
```

You can also pass the archive's absolute path or paste its URL into the profile's **Add plugin** dialog. The Web profile starts the bundle after the profile is configured. Restart a running Web profile after changing its installed bundle.

<a id="workspace"></a>
## Sign in and use a workspace

1. Open the shared Web address. Use **Log in** for an existing account or **Register** when registration is enabled.
2. After the account service accepts the credentials, the Web profile opens the account's default `workspace`. Existing accounts with a saved directory mapping open that directory and retain access to their existing Home.
3. Choose **Add workspace** to select a subdirectory or create one with **New folder**. The picker and workspace registration use the tenant's workspace as their root.

![Browser directory picker showing a tenant workspace and a newly created project folder](docs/images/workspace-picker.jpg)

The sign-in form and workspace picker show the workflow using local test accounts.

<a id="architecture"></a>
## How it works

```mermaid
flowchart LR
  B["Browser"] --> H["Shared DSH Web"]
  H -->|Register or verify once| A["Account service"]
  H -->|Resolve browser session| S["Tenant mapping and sessions"]
  H -->|Private IPC| W["Tenant Web worker"]
  W --> F["Private workspace and Harness Home"]
  C["Configured A2A client"] -->|Select existing phone account| H
```

| Concern | Component |
| --- | --- |
| Account and password rules | The account service validates the credentials unchanged and determines username and password rules. Each browser login makes one verification request. |
| Browser sessions | The shared Web process issues and checks a local session cookie. Logout, expiry, and account revocation end the session. |
| Workspace and history | Each tenant has a default `workspace` and a separate `DSH_HOME`. Portable account names use the account as the parent directory. Other names use a stable derived directory. |
| Tenant execution | The shared Web process starts a Web worker on demand and connects through private local IPC. The deployment's launcher supplies OS-level isolation. |
| A2A | The shared Web process checks the business credential and routes supported endpoints by `user_phone` to a provisioned tenant. |

<a id="deploy"></a>
## Configure for production

Set `DSH_MULTIUSER_CONFIG` to the JSON object for the shared Web process. Start from the deployment example and set the following fields. [Configuration example](deploy/config.example.json)

| Setting | Purpose |
| --- | --- |
| `publicOrigin`, `authOrigin` | Browser-facing Web origin and the account-service origin. Use HTTPS for production. Origins contain scheme, host, and optional port. |
| `authClient`, `authSecret` | Service client ID and key for requests to the account API. |
| `stateRoot`, `workspaceRoot` | Absolute paths for local session and tenant state, and newly provisioned workspaces. |
| `worker.command`, `worker.args`, `worker.env` | Worker launcher, named profile arguments, and worker environment such as model defaults. |
| `workerIsolation`, `registerEnabled`, `a2aClients` | The production launcher type, self-service registration, and the optional A2A client credential map. |

Apply `web-picker.patch.yml` to the shared Web profile to enable the browser workspace picker. Start each tenant worker from a separate Web profile with `worker.patch.yml` as the last overlay. The shared process supplies `DSH_HOME`, `DSH_MULTIUSER_WORKSPACE`, `DSH_MULTIUSER_IPC`, and `DSH_MULTIUSER_SOCKET`. [Shared Web overlay](deploy/web-picker.patch.yml) · [Tenant overlay](deploy/worker.patch.yml)

If your launch command explicitly names the shared picker overlay, update that argument to `deploy/web-picker.patch.yml` before starting this release.

The account service accepts `POST /api/v1/internal/users/register` and `POST /api/v1/internal/users/login` with account and password in `{phone,password}`. The Web process provisions the tenant from the returned account and user ID, then issues a local browser session.

On Linux, set `workerIsolation` to `external` and point `worker.command` at an absolute launcher path. Restrict the worker to its tenant directories, private IPC, required runtime files, and required service network. The examples include a rootless Podman launcher, a service unit, and an Nginx location. `allowUnconfined` is intended for loopback development. [Podman launcher](deploy/podman-worker.sh) · [systemd unit](deploy/multi-user.service.example) · [Nginx example](deploy/nginx-location.conf.example)

Model defaults come from the worker profile or its environment. The tenant worker serves both Web and A2A, so those requests use the same configured model and tenant data. Application-specific routes use the service overlays configured for the worker.

If you use the account administration endpoint, configure `adminSecret`. Authorized automation can POST `{action,phone,userId}` to `/__gw/internal/account`. The actions are `provision`, `revoke`, `enable`, `disable`, and `rotate`. Rotation also takes `previousUserId`. Changing a password in the account service takes effect on the next login. To end existing browser sessions immediately, use revocation.

<a id="migration"></a>
## Migrate existing workspaces

Create a JSON array of verified `phone` and account-service `userId` pairs and preserve the original Home and workspace directories. The migration profile reads `DSH_MULTIUSER_MIGRATION` with absolute `input`, `legacyRoot`, `stateRoot`, and `workspaceRoot` paths. Use the shared Web service's state and workspace roots. The migration maps `<legacyRoot>/<phone>/workspace` and its original Home.

Run the migration overlay with `commit: false` to check the list. Confirm the physical paths, permissions, and history on a copy. Run with `commit: true` after stopping the old writer. Re-run of the same mapping is safe. [Migration overlay](deploy/migration.patch.yml)

<a id="discover"></a>
## Find it in plugin indexes

The root package declares a DSH bundle, and the repository carries its browser entry. On a host with **Custom plugin indexes**, open **Plugins → Discover → Add index source** and use the repository's published raw index URL. Its entries pin a specific Git commit. [Project index](https://raw.githubusercontent.com/qinqinglin/dsh-multiuser-system/main/market/index.json) · [DSH plugin index guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

The public repository uses the `dsh-plugin` topic for community discovery. A catalog listing follows the catalog's own discovery and review rules. The bundle requires the host capabilities listed above. [Community Registry inclusion rules](https://plugin.dshdesk.com/policy)

<a id="verify"></a>
## Build and verify

```sh
npm install
npm run build
npm test
npm pack
```

The focused tests cover authentication call counts, account mapping, browser sessions, A2A routing, and migration. The Harness smoke test starts an actual Web profile with an account service fixture and can exercise sign-in, registration, and directory creation in a headless browser. Rebuild and commit `src/browser/client.js` whenever the browser code changes so installs pinned to Git commits can load it. [Unit and integration tests](tests/multiuser.test.mjs) · [Browser smoke test](tests/harness-smoke.mjs)

The bundle routes a subset of the existing A2A HTTP APIs by `user_phone`. Standard A2A JSON-RPC, legacy embed tickets, and external `user_id` selection need a separate integration. Validate authentication, model access, and OS-level worker isolation in the target production environment.
