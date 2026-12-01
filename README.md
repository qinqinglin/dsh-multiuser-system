# DSH Multi-User System

**Multi-user support for teams extending DeepSeek Harness Web, built from a real production deployment.**

**English** · [简体中文](README.zh.md)

## Summary

Add one shared Web entry point to a custom DeepSeek Harness build. Users can sign in with existing accounts, register when enabled, and work in their own `workspace`. The same entry point can route supported A2A requests to an existing tenant.

<a id="comparison"></a>
## Why use it for a custom build?

The comparison uses three public GitHub implementations as anonymous samples. Each cell describes a documented feature. An em dash indicates that the sample’s public documentation does not establish coverage.

| Capability | Sign-in extension sample | Project-based sample | Standalone gateway sample | **This bundle** |
| --- | --- | --- | --- | --- |
| Sign-in and registration | Sign-in and registration forms, with a demo account store or an external authentication API | Administrators create accounts per project. Users sign in with a project account. | Web sign-in portal with operator-provisioned accounts | The existing account service handles sign-in and optional self-service registration. Successful registration provisions a workspace. |
| Workspaces and files | — | Per-user folders link to project files. Administrators can refresh those links. | A private Home per user, with a browser drawer for uploads and downloads | A private default `workspace` per account. Users can create and register project folders inside it from the browser. |
| Sessions and worker isolation | The browser retains a session token across reloads. | One instance filters visible sessions by working directory and pins normal users to workspace-write mode. | Separate DSH instances run under separate OS accounts. | Requests reach on-demand tenant workers through private IPC. Each worker has its own `DSH_HOME` and workspace. |
| Account and tenant administration | Lists or removes accounts and toggles registration in demo mode. | Project and user management, account disabling, and directory binding | Command-line account creation, password changes, and removal. Per-user API keys. | Administrative API for provisioning, session revocation, account enablement and disablement, and UUID rotation |
| Deployment and existing data | Installs as a Web profile bundle. | Installs as a Web profile bundle and can bind existing project directories. | Runs a separate gateway service with configurable user directories and instance ports. | Installs into a compatible Web profile from npm. The migration overlay keeps existing users’ workspace and Home paths. |
| A2A routing to Web tenants | — | — | — | Authorized `user_phone` requests reach the same provisioned tenant worker as the Web UI. |

**For a production cutover**, existing users keep their accounts and return to their previous workspaces. Authorized backend requests can reach the same tenants through A2A after the switch.

The production setup uses the existing account service, a compatible Web build with request dispatch and private IPC, and a launcher that enforces process and filesystem isolation. [Deployment requirements](#deploy) · [Migration steps](#migration)

![Multi-user sign-in form with account and password fields](docs/images/sign-in.jpg)

## Contents

- [Why use it for a custom build?](#comparison)
- [Install from npm](#install)
- [Sign-in and registration](#accounts)
- [Private workspaces](#workspace)
- [How a request reaches a tenant](#architecture)
- [A2A with an external user ID](#a2a)
- [Configure for production](#deploy)
- [Migrate existing workspaces](#migration)
- [Find it in plugin indexes](#discover)
- [Build and verify](#verify)

<a id="install"></a>
## Install from npm

Use Node.js 24 or later and a DSH Web build compatible with `0.2.1-rc.3` that provides Web request dispatch, private IPC, and workspace root enforcement. Published version `0.1.6` is available through the npm registry. [npm package](https://www.npmjs.com/package/dsh-multiuser-system)

```powershell
dsh plugin --profile web add dsh-multiuser-system
```

From a compatible source checkout, run `pnpm dsh plugin --profile web add dsh-multiuser-system`. The profile must already exist. After installation, configure the account service and the worker launcher, then start or restart the Web profile. The same version is also available as a release archive. [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

<a id="accounts"></a>
## Sign-in and registration

Open the shared Web address. Choose **Log in** for an existing account or **Register** when `registerEnabled` allows self-service registration. Successful registration opens the new workspace in the same browser session.

| Step | What happens |
| --- | --- |
| Submit credentials | The browser sends the account and password to the plugin's `/__gw/login` or `/__gw/register` route with a same-origin request and a CSRF token. |
| Verify or create the account | The Web process calls `POST /api/v1/internal/users/login` or `POST /api/v1/internal/users/register` once with `{phone,password}`. `phone` carries the account name entered in the form. The account service validates the input, enforces uniqueness, and owns the password hash. Its successful response supplies the canonical account and the active user's UUID. |
| Provision the tenant | The plugin records the account, the account-service UUID, and the internal tenant ID. Registration and first sign-in create the workspace and Home when a mapping is missing. |
| Start a browser session | The Web process issues a random HttpOnly, SameSite=Strict session cookie and stores its SHA-256 digest in SQLite. It sets the Secure flag on HTTPS deployments. Subsequent requests resolve the tenant from that session. Logout, expiry, or an administrative revocation ends the session. |

If registration creates the account and workspace provisioning fails, the page reports that the workspace is pending. After the deployment's directory problem is resolved, sign in with the account already created to retry provisioning. The single sign-in form and session handlers are part of the bundle. [Account request handlers](src/index.mjs) · [Tenant and session storage](src/store.mjs)

<a id="workspace"></a>
## Private workspaces

Every new tenant sees a default directory named `workspace`. For a portable account name such as `alex_7`, its path is `<workspaceRoot>/alex_7/workspace`. If the account cannot be used as a portable directory name, the plugin derives a stable parent directory from the exact account. The SQLite tenant record stores the chosen absolute workspace and Home paths. An existing mapping continues to open those paths.

The workspace contains files and project folders. New tenants receive `<stateRoot>/homes/<tenantId>` as their `DSH_HOME` for Harness state and session history. The plugin generates `tenantId` locally and stores it alongside the account service UUID. The worker starts in the tenant's workspace. Both the folder picker and workspace registration service use that workspace as their root.

Open **Add workspace** to select an existing subdirectory. To add a project from scratch, choose **New folder**, enter its name, select it, and choose **Open**. The host registers the resulting folder as a workspace within the current tenant's root. [Tenant worker configuration](deploy/worker.patch.yml)

![Directory picker showing a project folder inside a tenant workspace](docs/images/workspace-picker.jpg)

The screenshots show the login form and folder picker with local test accounts.

<a id="architecture"></a>
## How a request reaches a tenant

```mermaid
flowchart LR
  B["Browser"] -->|Sign in or register| H["Shared DSH Web"]
  H -->|One account request| A["Account service"]
  H -->|Resolve cookie and workspace| S["SQLite tenant and session store"]
  H -->|Private local IPC| W["On-demand tenant worker"]
  W --> F["Private workspace and Harness Home"]
```

The shared Web process serves the sign-in page before authentication. It dispatches authenticated application requests to the tenant worker through a private socket. The launcher provides process and filesystem isolation in production.

<a id="a2a"></a>
## A2A with an external user ID

| Use case | Endpoint to call | User field |
| --- | --- | --- |
| Run in an existing Web tenant's private workspace | Shared Web origin with this bundle | `user_phone` |
| Create or access an external application user's conversations | Separate A2A service with external identities enabled | `user_id` |

### Connect a backend using `user_id`

Use the business HTTP API of a separately configured DSH A2A service that supports external identities. With that service's overlay, set `A2A_CLIENT_KEYS` to a JSON map from client IDs to service keys and set `A2A_EXTERNAL_IDENTITY_CLIENTS` to a JSON array such as `["integration"]`. Use a key of at least 32 characters and keep it on the calling backend.

The caller's backend authenticates its user and sends a stable account identifier as `user_id`. The A2A service verifies the client ID and bearer key and resolves the conversation owner locally from `(client ID, user_id)`. External mode resolves this identity without an account-service password login. Use a nonblank ID of up to 256 characters with no leading or trailing whitespace or control characters.

Send requests to the configured A2A service origin. Put `user_id` in the JSON body for chat requests and in the query string for conversation requests.

```http
POST /a2a/chat/start
X-A2A-Client-Id: integration
Authorization: Bearer <service-key>
Content-Type: application/json

{"user_id":"account-7","content":"Summarize the project notes."}
```

```http
GET /a2a/conversations?user_id=account-7
X-A2A-Client-Id: integration
Authorization: Bearer <service-key>
```

Chat start returns `202 Accepted` with `conversation_id` and `session_id`. Use the same client ID and user ID for later calls, including `GET /a2a/conversations/<conversation_id>/messages?user_id=account-7`.

### Run in an existing Web tenant

Configure `a2aClients` on the shared Web process and the matching business client ID and key on the worker A2A service. Sign in as the tenant once or provision it through account administration or migration. Use the same service headers and pass its registered mainland China mobile number as `user_phone`. For example, query `GET /a2a/conversations?user_phone=13800138000` or send `{"user_phone":"13800138000","content":"Summarize the project notes."}` to `POST /a2a/chat/start`.

The browser's `userId` is the account service's current UUID. A2A's `user_id` identifies an external conversation owner scoped to its authenticated client. Connecting that external identity to an existing Web workspace requires an explicit identity mapping and tenant routing. The shared Web entry in bundle `0.1.6` returns `422 invalid_identity` when given `user_id`. [Shared Web request dispatcher](src/index.mjs)

<a id="deploy"></a>
## Configure for production

Set `DSH_MULTIUSER_CONFIG` to a JSON object in the shared Web process environment. Start with the deployment example. [Configuration example](deploy/config.example.json)

| Setting | Purpose |
| --- | --- |
| `publicOrigin`, `authOrigin` | Browser-facing Web origin and the account-service origin. Use HTTPS for production. Origins contain scheme, host, and optional port. |
| `authClient`, `authSecret` | Service client ID and key for requests to the account API. |
| `stateRoot`, `workspaceRoot` | Absolute paths for tenant state, browser sessions, and newly provisioned workspaces. |
| `worker.command`, `worker.args`, `worker.env` | Worker launcher, named profile arguments, and worker environment such as model defaults. |
| `workerIsolation`, `registerEnabled` | Production launcher type and self-service registration switch. |
| `a2aClients` | Map of authorized business client IDs and keys for routing A2A requests to provisioned phone tenants. |

Apply `deploy/web-picker.patch.yml` to the shared Web profile to enable the browser workspace picker. Use a separate Web profile for the worker with `worker.patch.yml` as the last overlay. The shared process supplies `DSH_HOME`, `DSH_MULTIUSER_WORKSPACE`, `DSH_MULTIUSER_IPC`, and `DSH_MULTIUSER_SOCKET`. [Shared Web overlay](deploy/web-picker.patch.yml) · [Tenant overlay](deploy/worker.patch.yml)

On Linux, set `workerIsolation` to `external` and point `worker.command` at an absolute launcher path. Give the worker access to its own directories, private IPC, required runtime files, and required service network. Use `allowUnconfined` for loopback development. [Podman launcher](deploy/podman-worker.sh) · [systemd unit](deploy/multi-user.service.example) · [Nginx example](deploy/nginx-location.conf.example)

Configure model defaults in the worker profile or its environment. For account administration, configure `adminSecret` before using `POST /__gw/internal/account` for provisioning, revocation, enablement, disablement, or UUID rotation. Password changes take effect on the next login. Revoke existing sessions if a password change also requires immediate sign-out.

<a id="migration"></a>
## Migrate existing workspaces

Prepare an operator-verified JSON array of mainland China mobile numbers (`phone`) and account-service `userId` values. Preserve the tenant’s original Home at `<legacyRoot>/<phone>` and workspace at `<legacyRoot>/<phone>/workspace`. Set `DSH_MULTIUSER_MIGRATION` to the absolute `input`, `legacyRoot`, `stateRoot`, and `workspaceRoot` paths. Use the shared service's state and workspace roots.

Run the migration overlay with `commit: false` to check the list. Confirm paths, permissions, and history using a copy. Run with `commit: true` after stopping the old writer. Re-running the same mapping is safe. [Migration overlay](deploy/migration.patch.yml)

<a id="discover"></a>
## Find it in plugin indexes

On a host with **Custom plugin indexes**, open **Plugins → Discover → Add index source**, then paste the project's raw index URL. The index pins a public Git commit. The repository's `dsh-plugin` topic makes it eligible for community discovery. [Project index](https://raw.githubusercontent.com/qinqinglin/dsh-multiuser-system/main/market/index.json) · [DSH plugin index guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md) · [Community inclusion rules](https://plugin.dshdesk.com/policy)

<a id="verify"></a>
## Build and verify

```sh
npm install
npm run build
npm test
npm pack
```

The bundle tests cover account service call counts, tenant mappings, browser sessions, request dispatch, and migration. The Harness smoke test uses a local account service fixture to exercise registration, login, and directory creation. Rebuild and commit `src/browser/client.js` when browser code changes so commit-pinned installs can load it. Validate authentication, model access, and worker isolation in the target production environment. [Bundle tests](tests/multiuser.test.mjs) · [Harness smoke test](tests/harness-smoke.mjs)
