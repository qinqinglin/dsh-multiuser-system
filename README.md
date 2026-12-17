# DSH Multi-User System

**Multi-user support for teams extending DeepSeek Harness Web, built from a real production deployment.**

**English** · [简体中文](README.zh.md)

## Summary

DSH Multi-User System gives a compatible DeepSeek Harness Web deployment one entry point for a team. People sign in with existing BellAI accounts or register when enabled. Each account gets its own workspace, conversation history, settings, and tenant runtime.

- **Accounts and access** — delegated sign-in and registration, account administration, browser sessions, module permissions, and online presence.
- **Workspace and execution** — tenant-scoped project folders, uploads, file tools, model defaults, agent presets, and workflows. Choose a shared process or isolated worker processes.
- **Business integration** — route A2A conversations by phone account or external user ID, and open a tenant workspace or agent session inside an approved external site.
- **Engineering tools** — tenant-scoped CAD/CAE, drawing previews and downloads, dynamics, simulation, and deployment-provided tools.

This guide covers [v0.1.19](https://github.com/qinqinglin/dsh-multiuser-system/releases/tag/v0.1.19).

<a id="comparison"></a>
## Why use it for a custom build?

The comparison uses three public GitHub implementations as anonymous samples. Each cell describes a documented feature. An em dash indicates that the sample’s public documentation does not establish coverage.

| Capability | Sign-in extension sample | Project-based sample | Standalone gateway sample | **This bundle** |
| --- | --- | --- | --- | --- |
| Sign-in and registration | Sign-in and registration forms, with a demo account store or an external authentication API | Administrators create accounts per project. Users sign in with a project account. | Web sign-in portal with operator-provisioned accounts | The existing account service handles sign-in and optional self-service registration. Successful registration provisions a workspace. |
| Workspaces and files | — | Per-user folders link to project files. Administrators can refresh those links. | A private Home per user, with a browser drawer for uploads and downloads | A private default `workspace` per account. Users can create and register project folders inside it from the browser. |
| Sessions and worker isolation | The browser retains a session token across reloads. | One instance filters visible sessions by working directory and pins normal users to workspace-write mode. | Separate DSH instances run under separate OS accounts. | Choose tenant contexts in one Web process or on-demand workers with private IPC. Each tenant has its own `DSH_HOME` and workspace. |
| Account and tenant administration | Lists or removes accounts and toggles registration in demo mode. | Project and user management, account disabling, and directory binding | Command-line account creation, password changes, and removal. Per-user API keys. | Administrative API for provisioning, session revocation, account enablement and disablement, and UUID rotation |
| Deployment and existing data | Installs as a Web profile bundle. | Installs as a Web profile bundle and can bind existing project directories. | Runs a separate gateway service with configurable user directories and instance ports. | Installs into a compatible Web profile from npm. The migration overlay keeps existing users’ workspace and Home paths. |
| A2A routing to Web tenants | — | — | — | Authorized `user_phone` requests reach the corresponding Web tenant. Single-process mode also supports client-scoped `user_id` workspaces. |

**For a production cutover**, existing users keep their accounts and return to their previous workspaces. Authorized backend requests can reach the same tenants through A2A after the switch.

Production uses the existing account service and a compatible Web build. Choose a shared process behind local Nginx HTTPS or per-tenant processes with an isolation launcher. [Deployment requirements](#deploy) · [Migration steps](#migration)

![Multi-user sign-in form with account and password fields](docs/images/sign-in.jpg)

## Contents

- [Why use it for a custom build?](#comparison)
- [Install from npm](#install)
- [Sign-in and registration](#accounts)
- [Private workspaces](#workspace)
- [Runtime modes and request routing](#architecture)
- [Single-process tools and integrations](#tenant-capabilities)
- [A2A and external applications](#a2a)
- [Embed Web sessions in another site](#embed)
- [Configure for production](#deploy)
- [Migrate existing workspaces](#migration)
- [Find it in plugin indexes](#discover)
- [Build and verify](#verify)

<a id="install"></a>
## Install from npm

Use Node.js 24 or later and a compatible DSH Web build with request dispatch and workspace root enforcement. The package declares `0.2.1-rc.3` in `engines.dsh`. Single-process mode uses a compatible Bell Harness source checkout. Worker mode needs private IPC. [npm package](https://www.npmjs.com/package/dsh-multiuser-system/v/0.1.19) · [Package manifest](package.json)

```powershell
dsh plugin --profile web add dsh-multiuser-system@0.1.19
```

The `web` profile must already exist. From a compatible source checkout, prefix the install command with `pnpm`. Set `DSH_MULTIUSER_CONFIG` in the Web process environment with the [settings for your runtime mode](#deploy), then start `dsh web` (or `pnpm dsh web` from source). Open the configured public origin and sign in. [GitHub Releases](https://github.com/qinqinglin/dsh-multiuser-system/releases)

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

Open **Settings → General** to see the current account and sign out. Signing out revokes that account's browser sessions. Sessions expire after eight hours by default. The browser checks session status when it regains focus or reconnects and prompts the user to sign in again when the session expires.

With the BellAI proxy enabled, the signed-in browser loads account permissions for Agent Plaza, embodied tools, Knowledge, and Workshop. Agent Plaza, Knowledge, and Workshop use disabled, use, or manage access. The client exposes these permissions to Web plugins through `bellUserFeatures`. The browser also sends a presence heartbeat every 30 seconds while the authenticated page is open. Presence tracks the open page independently of model activity. [Account permissions](src/client/gatewayFeatures.ts) · [Presence](src/client/presence.ts)

### Account administration

Set `adminSecret` to enable `POST /__gw/internal/account`. Send `Authorization: Bearer <admin-secret>` with a JSON body containing `action`, the canonical account name in `phone`, and the account-service UUID in `userId`. Use `provision` to create a tenant mapping, `revoke` to sign the account out, `disable` or `enable` to manage access, and `rotate` with `previousUserId` to update the UUID while keeping the workspace and history attached. Password changes take effect on the next login. Use `revoke` when a password change also requires immediate sign-out. [Account management](src/index.mjs)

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
## Runtime modes and request routing

```mermaid
flowchart LR
  B["Browser"] --> H["Shared DSH Web"]
  C["A2A client"] --> H
  H -->|Verify account| A["BellAI account service"]
  H -->|Resolve tenant| S["SQLite tenant and browser sessions"]
  H -->|single-process| T["Tenant Cordis context"]
  H -->|worker| W["Tenant worker via private IPC"]
  T --> F["Tenant workspace and Harness Home"]
  W --> F
```

| Mode | What runs for each tenant | What the deployment supplies |
| --- | --- | --- |
| `single-process` | A Cordis context mounted on first use in the shared Web process, with its own sessions, settings, tools, and registered routes | A compatible Bell Harness source checkout. Tenants share the Web service's OS identity. Use an isolated worker when the deployment requires per-tenant OS process isolation. |
| `worker` (default) | A separate Web worker started on demand with its own `DSH_HOME` and `workspace`. HTTP and WebSocket traffic use private IPC. | A worker profile and an external isolation launcher in production. `maxWorkers` controls capacity and `workerIdleMs` controls idle shutdown. |

The gateway serves the sign-in page and static assets before login. HTTP calls and the browser WebSocket go to the authenticated tenant. In single-process mode, tenant plugins can register paths outside `/api/`, while the gateway handles login, shared assets, BellAI proxying, and A2A separately. Worker mode forwards `/api/` and `/bell-client/`, plus prefixes the operator lists in `workerRoutes`.

In single-process mode, approved read-only RPCs such as `GET /api/session/list` accept one optional `args` query parameter containing a URL-encoded JSON object. They return the regular RPC envelope. State changes use `POST`. The tenant's dynamic Cordis API can read its plugin inventory (`inventory`) and sync its inspection manifest (`syncInspectManifest`). Inventory also accepts `GET`. Use browser preview to open files from Web file cards. [Tenant Web dispatch](src/shared-tenant.mjs)

<a id="tenant-capabilities"></a>
## Single-process tools and integrations

The compatible Bell Harness checkout supplies the base Web presets and its platform preset configuration. The deployment selects which tools are available. With the BellAI host integration configured, the gateway serves the platform agent catalog at `GET /api/platform/agent-catalog` using service authentication. Add shared business plugins to the `tenant-services` group in `deployments/bell/services.patch.yml` and restart Web to load them for each tenant. A Cordis config expression can read tenant-specific service configuration through `ctx.get('tenantDeployment')`. [Preset loading](src/shared-presets.mjs) · [Service loading](src/shared-tenant.mjs)

### Workspace tools and agent execution

| Capability | What users can do |
| --- | --- |
| Workspace files and search | Upload files, search with glob patterns or regular expressions, and use workspace instructions and skills. Workspace skills can live under `.dsh/skills` or `.agents/skills`. |
| Conversations and tasks | Search or follow tenant conversations, set goals, answer approval prompts, and inspect scheduled or background jobs in the current account. The deployment selects which controls its Web UI exposes. |
| Project commands | Run workspace commands through the browser terminal or the enabled `bash` and `pwsh` tools. The workspace command adapter supports scoped operations such as navigation, listing, reading, and directory creation. |
| Code and workflows | Use `run_code` in the PTC preset to run TypeScript with erasable type syntax in a fresh QuickJS runtime and call the current session's tools. Workflows run scripts in a bounded guest runtime and can invoke in-process subagents. Job tools inspect work registered in the current tenant. |
| Deployment-provided capabilities | Compatible preset and service configurations can add industrial knowledge search, bearing and material analysis, topology optimization, virtual-lab assets, devices, or isolated Python. Each integration needs its own backend or service configuration. Device actions retain the deployment's approval and relay rules. |

In `account` layout, conversation file tools can read the tenant's Home, including `attachments/`, and write in its workspace. Resolved symlinks must stay inside the permitted root. In `split` layout the workspace is the file-tool root. [Filesystem adapter](src/shared-fs.mjs) · [Workspace skills](src/tenant-skills.mjs)

On Linux, native Bash supports pipes and redirection through Bubblewrap at `/usr/bin/bwrap`. Bash starts in the session workspace and mounts the tenant's Home in `account` layout or the workspace in `split` layout. It honors read-only and workspace-write access, runs without network access, uses a reset environment, and fails if Bubblewrap cannot start. In workspace-write mode with `account` layout, Bash can modify Home files such as attachments and session logs. Keep service credentials and host sockets outside the mount. Other platforms use the workspace command adapter. Unrestricted shell execution, host plugin installation, and hot reload remain deployment operations. [Bash confinement](src/tenant-bash.mjs) · [Workspace terminal](src/shared-terminal.mjs)

### Models, documents, and voice

| Capability | Setup and behavior |
| --- | --- |
| Shared model provider | Set `BELLAI_LOCAL_MODEL_API_KEY` and `BELLAI_LOCAL_MODEL_BASE_URL` to supply an OpenAI Chat Completions-compatible `bellai` provider. `BELLAI_LOCAL_MODEL_ID` defaults to `deepseek-v4-flash`. Set `BELLAI_LOCAL_VISION_MODEL_ID` for the ModLens image route or `BELLAI_LOCAL_MODEL_PROVIDER` to select a default route. |
| Per-account defaults | A model and reasoning effort selected in a conversation become the defaults for new conversations for that account. Existing conversations retain their selections. In HTTPS deployments, the deployment manages model endpoints. If a saved personal provider is unavailable in this mode, the account uses the deployment default until it selects an available model. |
| Document recognition | With the shared model endpoint and key configured, set `BELLAI_LOCAL_VISION_MODEL_ID=qwen3.6` to enable the single-process document preset. It uses the fixed `document-fixed` route for text and image input. The preset reports its configuration requirement when unavailable. |
| Managed voice transcription | Set `BELLAI_VOICE_TRANSCRIPTION_URL`, `BELLAI_VOICE_TRANSCRIPTION_MODEL`, and `BELLAI_VOICE_TRANSCRIPTION_API_KEY` together. The URL is a complete HTTPS `/audio/transcriptions` endpoint. Voice settings show the endpoint and model as read-only. The host sends the audio and keeps the API key on the server. |

[Model settings](src/shared-settings.mjs) · [Tenant model and document setup](src/shared-tenant.mjs) · [Voice configuration](src/config.mjs)

### Engineering tools and tenant-owned artifacts

| Capability | What users can do |
| --- | --- |
| CAD and CAE | Create parameterized boxes and spur gears, inspect existing models, generate meshes, and run static analysis. Reuse the project ID returned by the CAD tool when invoking the CAE tool. The tenant can preview and download its own project files. |
| Engineering Drawing Artisan | Use the configured drawing service to generate and revise drawings. Open authorized previews and current CAD views, and retrieve available PNG, SVG, DXF, or PDF artifacts. The preset reads the selected BellAI service credential or `ENGINEERING_DRAWING_API_KEY` / `DSH_ENGINEERING_DRAWING_API_KEY`. |
| Stress simulation | Send three forces in N and three moments in N·mm to the deployment's stress prediction service. Override its base URL with `DSH_MULTIUSER_SIMULATION_URL`. |
| Robot dynamics and kinematics | Load inline URDF or a `.urdf` workspace file, inspect the preserved robot structure, and run dynamics or kinematics solves. Set `DYNAMICS_SERVICE_URL` to the service base URL before `/dynamics`. The BellAI application service URL is the fallback. Model IDs live in the tenant runtime. Reload the model after a restart or eviction. |
| Other engineering artifacts | When enabled by the deployment, material analysis and topology optimization store artifacts under the tenant's Home and serve them through account-authenticated Web routes. |

The plugin persists CAD and drawing project IDs it records. Previews and downloads check tenant project ownership. Existing projects created outside the plugin still use the originating service's authorization. [CAD/CAE adapter](src/tenant-cad.mjs) · [Drawing adapter](src/tenant-drawing.mjs) · [Dynamics adapter](src/tenant-dynamics.mjs)

### Private CAD/CAE backends

A single-process deployment can use a shared CAD/CAE service through `DSH_CAE_ENDPOINT` and `DSH_CAE_API_KEY`, or assign each account an independent backend. Set `caeBackends` in `DSH_MULTIUSER_CONFIG` to an object keyed by the exact BellAI account name. Each entry has an `endpoint` and `apiKey`. Endpoints must be distinct across accounts and use HTTPS or loopback HTTP. Tools, previews, and downloads all use the backend assigned to that account. When the mapping is enabled, an account needs an entry to use CAD/CAE.

For updates without a Web restart, set `DSH_CAE_BACKENDS_FILE` to the absolute path of a protected JSON file with the same mapping. The file takes precedence over inline config. Publish mappings by atomic replacement. A changed entry recreates that tenant's runtime on its next request and can interrupt its active requests. An invalid initial file prevents startup. If a later refresh fails, the service retains the last valid mapping. [Mapping validation](src/config.mjs) · [Mapping reload](src/cae-backends.mjs)

<a id="a2a"></a>
## A2A and external applications

The shared Web gateway authenticates business requests with `X-A2A-Client-Id` and `Authorization: Bearer <service-key>`. Configure client keys in `a2aClients` or the `A2A_CLIENT_KEYS` environment variable. Keys must be at least 32 bytes. Keep them in the calling backend. A2A tenant chat and history use one identity field per request.

| Use case | Shared gateway mode | Identity |
| --- | --- | --- |
| Run in a Web user's workspace | Single process or worker | `user_phone`, the BellAI account's mainland China mobile number. An unmapped number can be resolved and provisioned through BellAI phone login. |
| Give external application users separate conversations and workspaces | Single process, for clients in `a2aExternalIdentityClients` or `A2A_EXTERNAL_IDENTITY_CLIENTS` | `user_id`, a stable string assigned by the calling backend. The client ID and user ID together identify the tenant, even when the external value happens to match a phone number or Web UUID. |
| Use a separate A2A deployment | Standalone A2A service configured for external identities | `user_id`, following that service's external-identity configuration. |

Authenticate the end user on your application backend before forwarding requests. Pass a string from 1 to 256 characters. Trim surrounding whitespace and exclude control characters. In worker mode, also configure the matching A2A client on the tenant's Web profile. Single-process tenant chat uses the deployment's `A2A_AGENT_PRESETS` mapping.

| Operation | Path |
| --- | --- |
| Discover the agent | `GET /a2a/.well-known/agent-card.json`, available through the host without a tenant identity |
| Start, stream, or respond to a tenant conversation | `POST /a2a/chat/start`, `/a2a/chat/stream`, or `/a2a/chat/respond` |
| List conversations or read a conversation | `GET /a2a/conversations` or `GET /a2a/conversations/<conversation_id>/events` or `GET /a2a/conversations/<conversation_id>/messages` |
| Create a skill session | `POST /a2a/skills/create` |
| Reach the configured host-level service | `POST /a2a` for JSON-RPC, or `POST /a2a/documents/extract` and `/a2a/documents/text` for document extraction. These routes use service credentials. |

Put the identity in the JSON body for writes and in the query string for conversation reads. For example, an external-identity client can start a conversation with:

```http
POST /a2a/chat/start
X-A2A-Client-Id: integration
Authorization: Bearer <service-key>
Content-Type: application/json

{"user_id":"account-7","content":"Summarize the project notes."}
```

A successful start returns `202 Accepted` with `conversation_id` and `session_id`. Query `GET /a2a/conversations?user_id=account-7` or `GET /a2a/conversations/<conversation_id>/messages?user_id=account-7` with the same client credentials. For a phone client, use `user_phone`, for example `GET /a2a/conversations?user_phone=13800138000`. [A2A request dispatch](src/index.mjs) · [External identity resolution](src/account.mjs)

<a id="embed"></a>
## Embed Web sessions in another site

Set `embedAllowedOrigins` to the exact origins allowed to host the iframe, including any nonstandard port. Use HTTPS in production and loopback HTTP for local testing. An empty list leaves embedding disabled.

1. From the parent site's backend, send `POST /__gw/internal/embed-ticket` with the verified mainland China mobile number in `phone` and the parent site's origin in `parentOrigin`. Authenticate with `X-Bell-Client-Id` and `X-Bell-Service-Key`, matching the configured account service credentials.
2. Use the returned `embedUrl` within 60 seconds. Set the iframe's `credentialless` attribute before assigning the URL. The flow requires a supporting browser such as a recent Chrome or Edge.
3. The iframe exchanges the one-time ticket for its own browser session and opens the tenant workspace. A ticket issued for a skill session opens that session directly.

To open a skill session, send `POST /a2a/skills/create` with `user_phone`, nonempty `content`, and `parentOrigin`. Send both the A2A and account-service headers. The response includes `embedUrl` and `expiresIn` alongside the session IDs. A request without `parentOrigin` uses the standard A2A response. `user_id` clients can create skill sessions through A2A, and embedding is available for phone accounts. [Ticket handling](src/embed.mjs) · [Embedded session routing](src/index.mjs)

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
| `runtimeMode`, `workerIsolation` | Pick `single-process` or `worker`. Set `workerIsolation` to `external` for production workers. |
| `workerStartupMs`, `workerIdleMs`, `maxWorkers`, `workerRoutes` | Worker startup timeout, idle shutdown, capacity, and extra tenant path prefixes. The default capacity is 16 and idle shutdown is disabled by default (`0`). |
| `registerEnabled`, `sessionSeconds`, `timeoutMs`, `adminSecret` | Sign-up switch, browser session lifetime, account-service timeout, and optional account administration credential. |
| `a2aClients`, `a2aExternalIdentityClients` | Business client keys and the single-process clients allowed to use `user_id`. See [A2A](#a2a). |
| `embedAllowedOrigins` | Parent site origins allowed to launch the iframe session. See [embedding](#embed). |
| `caeBackends` | Optional mapping from exact account names to private CAD/CAE backends. See [private backends](#tenant-capabilities). |

### Single process behind Nginx

Set `runtimeMode` to `single-process` and `publicOrigin` to the public HTTPS origin, including its port when nonstandard. Set the existing account service credentials. Omit the worker settings and `legacyUnixUserPrefix`. [Single-process configuration](deploy/single-process.config.example.json)

Start the Web profile with `--host 127.0.0.1 --port 33080`. Terminate TLS in a local Nginx server using the bundled location example. In Nginx's `http` block, map `$http_upgrade` to `$connection_upgrade` with `default upgrade;` and `'' close;`. Nginx must preserve the public Host and overwrite `X-Forwarded-Proto` and `X-Real-IP`. The plugin checks the loopback peer and HTTPS scheme on HTTP and WebSocket traffic. [Nginx example](deploy/nginx-location.conf.example) · [Nginx WebSocket guide](https://nginx.org/en/docs/http/websocket.html)

Use `workspaceLayout: "account"` to put new users under `<workspaceRoot>/<account>/workspace`. Keep existing tenant state and point `workspaceRoot` at the prepared account Homes. The service account needs private read and write access to those Homes. If the root changes, migrate the absolute paths in existing mappings, workspace records and Session data before switching traffic.

To verify the deployment, sign in with two accounts, open a project in each workspace, and confirm that each account sees its own sessions and settings. Check the integrations you enabled using real tenant requests.

### Isolated workers

Apply `deploy/web-picker.patch.yml` to the shared Web profile to enable the browser workspace picker. Use a separate Web profile for the worker with `worker.patch.yml` as the last overlay. The shared process supplies `DSH_HOME`, `DSH_MULTIUSER_WORKSPACE`, `DSH_MULTIUSER_IPC`, and `DSH_MULTIUSER_SOCKET`. [Shared Web overlay](deploy/web-picker.patch.yml) · [Tenant overlay](deploy/worker.patch.yml)

On Linux, set `workerIsolation` to `external` and point `worker.command` at an absolute launcher path. Give the worker access to its own directories, private IPC, required runtime files, and required service network. Use `allowUnconfined` for loopback development. [Podman launcher](deploy/podman-worker.sh) · [systemd unit](deploy/multi-user.service.example) · [Nginx example](deploy/nginx-location.conf.example)

Configure model defaults in the worker profile or its environment. Use the shared gateway for [account administration](#accounts) in either mode.

<a id="migration"></a>
## Migrate existing workspaces

Prepare an operator-verified JSON array of mainland China mobile numbers (`phone`) and account-service `userId` values. Preserve the tenant’s original Home at `<legacyRoot>/<phone>` and workspace at `<legacyRoot>/<phone>/workspace`. Set `DSH_MULTIUSER_MIGRATION` to the absolute `input`, `legacyRoot`, `stateRoot`, and `workspaceRoot` paths. Use the shared service's state and workspace roots.

Run the migration overlay with `commit: false` to check the list. Confirm paths, permissions, and history using a copy. Run with `commit: true` after stopping the old writer. Re-running the same mapping is safe. [Migration overlay](deploy/migration.patch.yml)

<a id="discover"></a>
## Find it in plugin indexes

In a compatible Web profile, open **Plugins → Experimental plugins → More** and enable **Custom plugin markets**. Open **Discover → Add index source**, paste the raw project index URL, and search for **DSH Multi-User System**. Select **Install** and confirm the Git source for v0.1.19. The index pins the release commit and lists DSH 0.2.1-rc.3 as the compatible host version. The repository's `dsh-plugin` topic makes it eligible for community discovery. [Project index](https://raw.githubusercontent.com/qinqinglin/dsh-multiuser-system/main/market/index.json) · [DSH plugin index guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md) · [Community inclusion rules](https://plugin.dshdesk.com/policy)

<a id="verify"></a>
## Build and verify

```sh
npm install
npm run build
npm test
npm pack
```

The bundle tests cover delegated sign-in and registration, tenant mappings, browser sessions, migration, managed model settings, URDF parsing, and the QuickJS runtime. The Harness smoke test uses a local account service fixture to exercise registration, login, and directory creation. Rebuild and commit `src/browser/client.js` when browser code changes so commit-pinned installs can load it. Validate authentication, model access, and worker isolation in the target production environment. [Bundle tests](tests/multiuser.test.mjs) · [Engineering and execution tests](tests/shared-engineering.test.mjs) · [Harness smoke test](tests/harness-smoke.mjs)
