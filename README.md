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

Production uses the existing account service and a compatible Web build. Choose a shared process behind local Nginx HTTPS or per-tenant processes with an isolation launcher. [Deployment requirements](#deploy) · [Migration steps](#migration)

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

Use Node.js 24 or later and a compatible DSH Web build with request dispatch and workspace root enforcement. Worker mode also needs private IPC. [npm package](https://www.npmjs.com/package/dsh-multiuser-system)

```powershell
dsh plugin --profile web add dsh-multiuser-system
```

From a compatible source checkout, run `pnpm dsh plugin --profile web add dsh-multiuser-system`. The profile must already exist. After installation, supply the account service credentials and the settings for the chosen runtime mode, then start the Web profile. [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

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

The workspace contains files and project folders. In the default `split` layout, new tenants receive `<stateRoot>/homes/<tenantId>` as their `DSH_HOME` for Harness state and session history. The plugin generates `tenantId` locally and stores it alongside the account service UUID. The worker starts in the tenant's workspace. Both the folder picker and workspace registration service use that workspace as their root.

Set `workspaceLayout` to `account` to use `<workspaceRoot>/<account-directory>` as each tenant's `DSH_HOME` and its `workspace` subdirectory as the default workspace. An existing phone account signs in through the account service before its intact original Home is bound. New accounts create both directories under the same root. Use a trusted workspace root and verify the ownership of any reassigned phone numbers before enabling automatic binding.

For an existing Linux installation with local users named `dsh-<phone>`, set `legacyUnixUserPrefix` to `dsh-`. Automatic binding checks that the account's Home in `/etc/passwd` matches the directory and that the user owns both directories. A recognized legacy account with an unavailable directory reports an error. The shared service needs permission to create new entries and traverse original paths. The tenant launcher needs access under the original Linux identity. Previously stored tenant bindings keep their recorded paths.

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

### Single-process Web in a compatible source checkout

Bell Harness loads the `tenant-services` group from `deployments/bell/services.patch.yml` for each single-process tenant. Add each shared business plugin to that group and restart Web to apply the deployment to all tenants. Cordis config expressions can use `ctx.get('tenantDeployment')` for tenant-specific service configuration.

Set `BELLAI_VOICE_TRANSCRIPTION_URL`, `BELLAI_VOICE_TRANSCRIPTION_MODEL`, and `BELLAI_VOICE_TRANSCRIPTION_API_KEY` in the service environment or the Harness home's `.env` to enable shared voice recognition. Use the complete HTTPS `/audio/transcriptions` URL. Existing and new accounts inherit the Custom OpenAI-compatible backend. Voice settings display the endpoint and model as read-only. The host sends each recording to the configured endpoint and keeps the API key on the server.

Set `runtimeMode` to `"single-process"` in the launch configuration. The shared Web process mounts each tenant's own Cordis context on first use. It provides authentication, routing, default workspace registration and preset selection. It uses the existing account mappings and Session data.

After sign-in, application HTTP requests can reach any path registered by the current tenant's runtime, including paths outside `/api/`. Login, shared assets, the BellAI proxy, and A2A retain their dedicated handlers. Tenant requests retain workspace and deployment credential checks. File cards report that native desktop opening is unavailable and remain available for browser preview.

Approved read-only RPCs also accept `GET`. For example, open `/api/session/list` while signed in. For a read that takes parameters, pass the RPC's named argument object as URL-encoded JSON in a single `args` query parameter. The response uses the regular RPC envelope. RPCs that modify state use `POST`.

The dynamic Cordis RPCs available to shared tenants are `inventory` and `syncInspectManifest`. Each tenant reads its own inventory and updates its own inspection manifest. Inventory also accepts `GET`.

With `workspaceLayout: "account"`, conversation file tools can read the account's whole Home, including uploaded files under `attachments/`. Paths and resolved symlink targets must stay in that Home. File writes and the default working directory use `workspace/`. Store shared service credentials outside account Homes.

The checkout supplies exclusive Web dispatch, rooted workspace and directory picking, and the A2A route-mount interface. In this mode A2A chat and history can use the provisioned `user_phone`, or `user_id` for clients in `a2aExternalIdentityClients`.

Code and PTC present the native `run_code` tool. Each call runs TypeScript with erasable type syntax in a fresh QuickJS runtime and can call tools from its current session. Workflow scripts run in the same bounded guest runtime and can call in-process subagents from that tenant. Workspace glob and regular-expression search, workspace instructions and skills, and the tenant job registry use the tenant's services. Background job commands can inspect jobs registered by those services.

The simulation preset sends six load components to the deployment's stress prediction service. Use `DSH_MULTIUSER_SIMULATION_URL` to override the service base URL from the shipped deployment preset. Dynamics loads inline URDF or `.urdf` files through the current workspace, then supports inspection and dynamics and kinematics solves. Set `DYNAMICS_SERVICE_URL` to the dynamics service base URL before `/dynamics`. The application service URL is the fallback. Dynamics model IDs belong to the current tenant runtime. Load the model again after it restarts or evicts an older ID.

Shared Web applies the checkout's platform preset configuration to every account. The deployment controls tool enablement. Shared Web supplies tenant adapters for workspace access, commands and tenant-specific backends. Provision the service endpoints and credentials for the features your deployment uses. Material and topology artifacts live under the account home and their Web routes require the account's login session. Hardware task approval and browser relay follow the device configuration.

On Linux, the shared Web `bash` tool runs native Bash with pipelines and redirection. Install Bubblewrap at `/usr/bin/bwrap` and enable the namespaces it requires. Each command runs in a private network namespace with a reset environment and read-only runtime binaries and libraries. In account layout, Bash can run anywhere in the current tenant's Home and mounts that Home read-write in workspace-write mode or read-only in read-only mode. In split layout, Bash mounts the current workspace as the tenant directory. Both layouts start Bash in the Session's workspace directory by default. Account-mode writes can change application-managed files such as attachments and Session logs. Keep service credentials and host sockets outside the Bash mount. The tool rejects unrestricted access and reports an error if Bubblewrap cannot start. Other platforms use the workspace command adapter.

Parameterized CAD boxes, CAE meshing and static analysis, and drawing and CAD downloads check the current tenant's project IDs. IDs recorded by this plugin survive Web restarts. Projects created outside the plugin still use the originating service's authorization. Keep host runtime management and unrestricted process execution outside the shared tenant configuration.

Workspace tools, commands, uploads, and enabled preset plugins run in the tenant context. Presets requiring other execution environments or business services display the reason for unavailability. The host's unrestricted Shell, plugin installation, and hot reload are deployment operations in this composition.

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
| `stateRoot`, `workspaceRoot` | Absolute paths for tenant state and the workspace root. |
| `workspaceLayout`, `legacyUnixUserPrefix` | Set `workspaceLayout` to `account` for a shared Home and workspace root. On Linux, `legacyUnixUserPrefix` verifies local legacy ownership. |
| `worker.command`, `worker.args`, `worker.env` | Worker launcher, named profile arguments, and worker environment such as model defaults. |
| `workerIsolation`, `registerEnabled` | Production launcher type and self-service registration switch. |
| `a2aClients` | Map of authorized business client IDs and keys for routing A2A requests to provisioned phone tenants. |

### Single process behind Nginx

Use bundle `0.1.9` or later. Set `runtimeMode` to `single-process` and `publicOrigin` to the public HTTPS origin, including its port when nonstandard. Set the existing account service credentials. Omit the worker settings and `legacyUnixUserPrefix`. [Single-process configuration](deploy/single-process.config.example.json)

Start the Web profile with `--host 127.0.0.1 --port 33080`. Terminate TLS in a local Nginx server using the bundled location example. In Nginx's `http` block, map `$http_upgrade` to `$connection_upgrade` with `default upgrade;` and `'' close;`. Nginx must preserve the public Host and overwrite `X-Forwarded-Proto` and `X-Real-IP`. The plugin checks the loopback peer and HTTPS scheme on HTTP and WebSocket traffic. [Nginx example](deploy/nginx-location.conf.example) · [Nginx WebSocket guide](https://nginx.org/en/docs/http/websocket.html)

Use `workspaceLayout: "account"` to put new users under `<workspaceRoot>/<account>/workspace`. Keep existing tenant state and point `workspaceRoot` at the prepared account Homes. The service account needs private read and write access to those Homes. If the root changes, migrate the absolute paths in existing mappings, workspace records and Session data before switching traffic.

All tenants share the service's OS user. In HTTPS mode the deployment manages model endpoints. Selecting an available model in a conversation saves the route and reasoning effort for that account's new conversations. Existing conversations keep their saved selections. A preference for a personal provider disabled by HTTPS mode stays on disk and the deployment default applies until the account selects an available model.

### Isolated workers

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
