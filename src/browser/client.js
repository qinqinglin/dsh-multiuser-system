window.__ModuleLoader__.load({ id: "dsh-multiuser-system", factory: (require) => {
const module = { exports: {} }; const exports = module.exports;
var style = document.getElementById("dsh-multiuser-style");
if (!style) { style = document.createElement("style"); style.id = "dsh-multiuser-style"; style.textContent = "/* ../src/client/OnboardingSurface.module.css */\n.OnboardingSurface_onboardingOverlay {\n  position: fixed;\n  inset: 0;\n  z-index: 1100;\n}\n.OnboardingSurface_onboardingMask {\n  position: absolute;\n  left: 0px;\n  right: 0px;\n  top: 80px;\n  bottom: 0px;\n  background: rgba(0, 0, 0, 0.24);\n  backdrop-filter: blur(2px);\n}\n.OnboardingSurface_onboardingStage {\n  position: absolute;\n  z-index: 1;\n  inset: 0;\n  display: flex;\n  justify-content: center;\n  overflow: hidden;\n  background: var(--dsw-alias-bg-layer-1);\n}\n\n/* ../src/client/LoginGate.module.css */\n.LoginGate_stage {\n  display: flex;\n  align-items: stretch;\n  width: 100%;\n  min-height: 100%;\n  padding: 16px;\n  gap: clamp(32px, 4vw, 88px);\n  overflow: auto;\n  box-sizing: border-box;\n  background: #fff;\n}\n.LoginGate_expiredStage {\n  display: grid;\n  width: 100%;\n  place-items: center;\n  padding: 24px;\n  box-sizing: border-box;\n  background: #fff;\n}\n.LoginGate_expiredMessage {\n  margin: 12px 0 24px;\n  font-size: 14px;\n  line-height: 20px;\n  color: #5b606a;\n}\n.LoginGate_hero {\n  flex: none;\n  align-self: center;\n  width: min(45vw, calc((100vh - 32px) * 0.7421875));\n  max-height: calc(100vh - 32px);\n  aspect-ratio: 760 / 1024;\n  object-fit: contain;\n}\n.LoginGate_authPane {\n  display: flex;\n  flex: 1;\n  min-width: 0;\n  align-items: center;\n  justify-content: center;\n}\n.LoginGate_card {\n  display: flex;\n  flex-direction: column;\n  width: min(320px, 100%);\n  box-sizing: border-box;\n}\n.LoginGate_titleRow {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  margin-bottom: 32px;\n}\n.LoginGate_title {\n  margin: 0;\n  font-size: 20px;\n  line-height: 28px;\n  font-weight: 500;\n  color: #282c34;\n}\n.LoginGate_sparkle {\n  width: 20px;\n  height: 20px;\n}\n.LoginGate_form {\n  display: flex;\n  flex-direction: column;\n  gap: 20px;\n}\n.LoginGate_field {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n.LoginGate_label {\n  font-size: 14px;\n  line-height: 20px;\n  color: #5b606a;\n}\n.LoginGate_input {\n  display: flex;\n  width: 100%;\n  height: 42px;\n  padding: 0 14px;\n  border-color: transparent;\n  border-radius: 8px;\n  box-sizing: border-box;\n  background: #f6f7f9;\n}\n.LoginGate_input:focus-within {\n  border-color: #367bf5;\n  background: #fff;\n  box-shadow: 0 0 0 2px rgb(54 123 245 / 12%);\n}\n.LoginGate_input input {\n  font-size: 14px;\n  color: #282c34;\n}\n.LoginGate_input input::placeholder {\n  color: #b7bbc3;\n}\n.LoginGate_remember {\n  display: flex;\n  width: fit-content;\n  align-items: center;\n  gap: 7px;\n  margin-top: -4px;\n  font-size: 12px;\n  line-height: 18px;\n  color: #6f747d;\n  cursor: pointer;\n}\n.LoginGate_checkbox {\n  width: 14px;\n  height: 14px;\n  margin: 0;\n  accent-color: #367bf5;\n}\n.LoginGate_submit {\n  width: 100%;\n  height: 44px;\n  margin-top: 8px;\n  border-radius: 8px;\n  background: #367bf5;\n  font-size: 14px;\n  line-height: 20px;\n  color: #fff;\n}\n.LoginGate_submit:hover:not(:disabled) {\n  background: #246be6;\n}\n.LoginGate_accountPrompt {\n  margin: 26px 0 0;\n  font-size: 12px;\n  line-height: 18px;\n  color: #7b8089;\n  text-align: center;\n}\n.LoginGate_switch {\n  margin: 0 0 0 5px;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  color: #367bf5;\n  font: inherit;\n  cursor: pointer;\n}\n.LoginGate_switch:hover {\n  color: #246be6;\n}\n.LoginGate_switch:focus-visible {\n  border-radius: 2px;\n  outline: 2px solid #367bf5;\n  outline-offset: 2px;\n}\n.LoginGate_error {\n  margin: -8px 0 0;\n  font-size: 13px;\n  line-height: 20px;\n  color: #c45656;\n}\n@media (max-width: 900px) {\n  .LoginGate_stage {\n    justify-content: center;\n    padding: 32px 24px;\n  }\n  .LoginGate_hero {\n    display: none;\n  }\n  .LoginGate_authPane {\n    flex: none;\n    width: min(420px, 100%);\n  }\n}\n@media (max-height: 620px) {\n  .LoginGate_authPane {\n    align-items: flex-start;\n    padding: 40px 0;\n    box-sizing: border-box;\n  }\n}\n\n/* ../src/client/LogoutRow.module.css */\n.LogoutRow_row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 16px 0;\n  border-bottom: 1px solid var(--dsw-alias-border-l2);\n}\n.LogoutRow_rowText {\n  flex: 1;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  padding-right: 48px;\n}\n.LogoutRow_title {\n  font-size: 14px;\n  font-weight: 400;\n  line-height: 22px;\n  color: var(--dsw-alias-label-primary);\n}\n.LogoutRow_description {\n  font-size: 12px;\n  line-height: 18px;\n  color: var(--dsw-alias-label-tertiary);\n}\n.LogoutRow_error {\n  font-size: 12px;\n  line-height: 18px;\n  color: var(--dsw-alias-state-error-primary);\n}\n.LogoutRow_logoutButton {\n  flex: none;\n  color: var(--dsw-alias-state-error-primary);\n  border-color: var(--dsw-alias-state-error-primary);\n}\n.LogoutRow_logoutButton:hover:not(:disabled) {\n  background: var(--dsw-alias-interactive-bg-hover-danger);\n}\n"; document.head.appendChild(style); }
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../src/client/index.ts
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// ../src/client/LoginGate.tsx
var import_react2 = require("react");
var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");

// ../src/client/gatewayAuth.ts
var AUTH_USER_ID_STORAGE_KEY = "bell-harness.temporary-user-id";
var AUTH_USER_ID_CHANGED_EVENT = "bell-harness:user-id-changed";
var SESSION_SELECTION_STORAGE_KEY = "dsh.sessions.current";
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function isGatewayJson(response, body) {
  const contentType = response.headers.get("content-type") || "";
  return contentType.includes("application/json") && isRecord(body) && typeof body.ok === "boolean";
}
function rememberUserId(userId) {
  const normalized = typeof userId === "string" ? userId.trim() : "";
  let previous;
  if (typeof localStorage !== "undefined") {
    try {
      previous = localStorage.getItem(AUTH_USER_ID_STORAGE_KEY)?.trim() ?? "";
    } catch {
    }
    if (previous !== normalized) {
      try {
        localStorage.removeItem(SESSION_SELECTION_STORAGE_KEY);
      } catch {
      }
    }
    try {
      if (normalized === "") localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
      else localStorage.setItem(AUTH_USER_ID_STORAGE_KEY, normalized);
    } catch {
    }
  }
  if (previous !== normalized && typeof globalThis.dispatchEvent === "function" && typeof Event !== "undefined") {
    globalThis.dispatchEvent(new Event(AUTH_USER_ID_CHANGED_EVENT));
  }
  return normalized === "" ? null : normalized;
}
async function fetchCsrfToken(fetchFn) {
  const response = await fetchFn("/__gw/csrf", {
    credentials: "include",
    headers: { Accept: "application/json" }
  });
  const body = await response.json();
  const token = isRecord(body) && typeof body.token === "string" ? body.token : "";
  return response.ok ? token : "";
}
async function probeGateway(fetchFn = fetch, signal) {
  try {
    const timeout = AbortSignal.timeout(1e4);
    const requestSignal = signal === void 0 ? timeout : AbortSignal.any([signal, timeout]);
    const response = await fetchFn("/__gw/status", {
      cache: "no-store",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal: requestSignal
    });
    if (response.status >= 500) return { kind: "unavailable" };
    let body;
    try {
      body = await response.json();
    } catch {
      return { kind: "absent" };
    }
    requestSignal.throwIfAborted();
    if (!isGatewayJson(response, body)) return { kind: "absent" };
    if (response.status === 200 && body.ok === true && typeof body.user === "string") {
      return { kind: "authenticated", user: body.user, userId: rememberUserId(body.userId) };
    }
    if (response.status === 401 && body.ok === false) {
      rememberUserId(null);
      return { kind: "unauthenticated" };
    }
    return { kind: "absent" };
  } catch {
    return { kind: "unavailable" };
  }
}
async function csrfJsonPost(pathname, account, password, fetchFn) {
  try {
    const token = await fetchCsrfToken(fetchFn);
    if (token === "") return { ok: false, error: "" };
    const response = await fetchFn(pathname, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ username: account, password, csrf: token })
    });
    const body = await response.json().catch(() => null);
    if (response.ok && isRecord(body) && body.ok === true) {
      rememberUserId(body.userId);
      return { ok: true, user: typeof body.user === "string" ? body.user : account };
    }
    const error = isRecord(body) && typeof body.error === "string" ? body.error : "";
    return {
      ok: false,
      error,
      status: response.status,
      code: isRecord(body) && typeof body.code === "string" ? body.code : void 0
    };
  } catch {
    return { ok: false, error: "" };
  }
}
async function loginWithGateway(account, password, fetchFn = fetch) {
  return csrfJsonPost("/__gw/login", account, password, fetchFn);
}
async function registerWithGateway(account, password, fetchFn = fetch) {
  return csrfJsonPost("/__gw/register", account, password, fetchFn);
}
async function logoutWithGateway(fetchFn = fetch) {
  try {
    const token = await fetchCsrfToken(fetchFn);
    if (token === "") return { ok: false, error: "" };
    const response = await fetchFn("/__gw/logout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ csrf: token })
    });
    const body = await response.json().catch(() => null);
    if (response.ok && isRecord(body) && body.ok === true) {
      rememberUserId(null);
      return { ok: true };
    }
    return { ok: false, error: isRecord(body) && typeof body.error === "string" ? body.error : "" };
  } catch {
    return { ok: false, error: "" };
  }
}
function enterAppAfterLogin() {
  globalThis.location.reload();
}
function returnToLoginAfterLogout() {
  globalThis.location.reload();
}

// ../src/client/OnboardingSurface.tsx
var import_react_dom = require("react-dom");

// ../src/client/OnboardingSurface.module.css
var OnboardingSurface_default = {
  onboardingOverlay: "OnboardingSurface_onboardingOverlay",
  onboardingMask: "OnboardingSurface_onboardingMask",
  onboardingStage: "OnboardingSurface_onboardingStage"
};

// ../src/client/useAppRootInert.ts
var import_react = require("react");
var inertLeases = /* @__PURE__ */ new WeakMap();
function useAppRootInert() {
  (0, import_react.useEffect)(() => {
    const appRoot = document.getElementById("root");
    if (appRoot === null) return;
    const active = inertLeases.get(appRoot);
    if (active === void 0) {
      inertLeases.set(appRoot, { owners: 1, restore: appRoot.inert });
    } else {
      active.owners += 1;
    }
    appRoot.inert = true;
    return () => {
      const lease = inertLeases.get(appRoot);
      if (lease === void 0) return;
      if (lease.owners > 1) {
        lease.owners -= 1;
        return;
      }
      inertLeases.delete(appRoot);
      appRoot.inert = lease.restore;
    };
  }, []);
}

// ../src/client/OnboardingSurface.tsx
var import_jsx_runtime = require("react/jsx-runtime");
function OnboardingSurface({ children }) {
  useAppRootInert();
  return (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: OnboardingSurface_default.onboardingOverlay, role: "presentation", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: OnboardingSurface_default.onboardingMask, "aria-hidden": "true" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: OnboardingSurface_default.onboardingStage, children })
  ] }), document.body);
}

// ../src/client/LoginGate.module.css
var LoginGate_default = {
  stage: "LoginGate_stage",
  expiredStage: "LoginGate_expiredStage",
  expiredMessage: "LoginGate_expiredMessage",
  hero: "LoginGate_hero",
  authPane: "LoginGate_authPane",
  card: "LoginGate_card",
  titleRow: "LoginGate_titleRow",
  title: "LoginGate_title",
  sparkle: "LoginGate_sparkle",
  form: "LoginGate_form",
  field: "LoginGate_field",
  label: "LoginGate_label",
  input: "LoginGate_input",
  remember: "LoginGate_remember",
  checkbox: "LoginGate_checkbox",
  submit: "LoginGate_submit",
  accountPrompt: "LoginGate_accountPrompt",
  switch: "LoginGate_switch",
  error: "LoginGate_error"
};

// dataurl:D:\develop\dsh-multiuser-system\src\client\assets\login-hero.webp
var login_hero_default = "data:image/webp;base64,UklGRhQsAQBXRUJQVlA4WAoAAAAQAAAA9wIA/wMAQUxQSLQCAAABHCJtm82/8Z0eRcQEsPS1icjlaNt27NH9fkFl9lqA92GbrUunc1ZgLgALcMb60QUlP8xU4ffEH8p7FBETABSIv/8oIhKup5UOrn0+Mm6Etm+Mo8+rAyVp8HfBVMAWErcDk/m+iesNC5mHemP9kDRsCKEbQ4leqfpzIXW9Q/Mka0+IfTfTgyJTqP1XpVvatND7pOZK9KoQ/EqUC9GbQvEbUY7UgpD8quZkWmh+3EGZEH3VmzItprMy3qD2hOq31WutQvYNryRdsN1ZwksjQvcDL8QZfKfHPusVwu9+FmC8EIACofwcYIrzxoEg531Fms15dkqpkH7xEOv1r7He8ifW+3DCekc6611cs96V/Pe///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv//++++///7777///vvvv/+Efc16VzrrXZyw3tEn1vuwynpLg6zXV8J6RWk2592nIMB5X4ApzhsD8jkvG0CA8UIA0Mt43c9iDb7TY59hmO/68WLiOdudxr+EZrarw6tql+u21GvItJjOzMBbS5muGG+f5LlROFRzLLeiOUHUJsetR8F55AzDLUXBTTVOb/aogsuFBrf9LIf7GdvMtpUOL1X9Gavp7QoeJwzojHbZHw8fxnQH2SzQFQO/5ox/u2ex+69j2fB3SnHfysdD/Zq3rvXDj8t9RSlwHVZQOCA6KQEA8LoDnQEq+AIABD4dDoZCIQRqgzcEAHEsrd9+jyaY27WKhAhkFGHlUTONXN/r/yz8JmPfh/5z/J/s//lv2n+ZDkHuK9U/ef8x/n/75/7/939vn8P9ofxm9Ufcv9z/3vun967zT9l/039//y//I/yn///6n3M/2P/J/y3+s/6fy//pP+W/5n+Y/dr6Bv1S/y3+A/zv/I/w3/9/6/1i/8n/Ze9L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";

// dataurl:D:\develop\dsh-multiuser-system\src\client\assets\welcome-sparkle.svg
var welcome_sparkle_default = "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHZpZXdCb3g9IjAgMCAyMCAyMCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPHBhdGggZD0iTTguOTk5MDkgNS41OTMzM0w5LjAyMzI2IDUuNjQ4MzNMMTAuNjc2MiA5Ljc4MTY3TDE0LjgwOTEgMTEuNDM0MkMxNS41MDc0IDExLjcxMzMgMTUuNTA3NCAxMi43MDI1IDE0LjgwOTEgMTIuOTgxN0wxMC42NzU4IDE0LjYzNDJMOS4wMjMyNiAxOC43Njc1QzguNzUxNTkgMTkuNDQ2NyA3LjgwNzg0IDE5LjQ2NTQgNy40OTk5MyAxOC44MjI1TDcuNDc1NzYgMTguNzY3NUw1LjgyMzI2IDE0LjYzNDJMMS42ODk5MyAxMi45ODE3QzEuMDEwNzYgMTIuNzEgMC45OTIwMSAxMS43NjYzIDEuNjM0OTMgMTEuNDU4M0wxLjY4OTkzIDExLjQzNDJMNS44MjMyNiA5Ljc4MTI1TDcuNDc1NzYgNS42NDgzM0M3Ljc0NzQzIDQuOTY5MTcgOC42OTExOCA0Ljk1MDQyIDguOTk5MDkgNS41OTMzM1pNMTUuNDY1MyAxLjU5MDQyTDE1LjQ4OTEgMS42NDU4M0wxNi4yOTk1IDMuNjk5NThMMTguMzUyOCA0LjUwOTU4QzE5LjA1NjYgNC43ODcwOCAxOS4wNTY2IDUuNzgyNSAxOC4zNTI4IDYuMDZMMTYuMjk5NSA2Ljg2OTU4TDE1LjQ4OTEgOC45MjM3NUMxNS4yMTkxIDkuNjA4MzMgMTQuMjY5NSA5LjYyNzA4IDEzLjk2MjggOC45Nzk1OEwxMy45Mzg3IDguOTIzNzVMMTMuMTI4NyA2Ljg2OTU4TDExLjA3NDUgNi4wNkMxMC4zOTAzIDUuNzkgMTAuMzcyIDQuODQwNDIgMTEuMDE5NSA0LjUzMzc1TDExLjA3NDkgNC41MDk1OEwxMy4xMjg3IDMuNjk5NThMMTMuOTM4NyAxLjY0NTQyQzE0LjIwODcgMC45NjEyNTEgMTUuMTU4MyAwLjk0MjkxOCAxNS40NjUzIDEuNTkwNDJaIiBmaWxsPSJ1cmwoI3BhaW50MF9saW5lYXJfMjQxXzI4OCkiLz4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0icGFpbnQwX2xpbmVhcl8yNDFfMjg4IiB4MT0iMi45OTgyOSIgeTE9IjE2LjUwMSIgeDI9IjE2LjgwNzciIHkyPSIzLjc5Mzg4IiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+CjxzdG9wIHN0b3AtY29sb3I9IiMwMDRCRDYiLz4KPHN0b3Agb2Zmc2V0PSIwLjY0NTEzOCIgc3RvcC1jb2xvcj0iIzUwRUZGNSIvPgo8c3RvcCBvZmZzZXQ9IjAuOTQ3MTE1IiBzdG9wLWNvbG9yPSIjRjVCNzUwIi8+CjwvbGluZWFyR3JhZGllbnQ+CjwvZGVmcz4KPC9zdmc+Cg==";

// ../src/client/presence.ts
function startPresence(fetcher = fetch, onUnauthorized) {
  const controller = new AbortController();
  let busy = false;
  const pulse = async () => {
    if (busy || controller.signal.aborted) return;
    busy = true;
    try {
      const response = await fetcher("/bell-client/usage/heartbeat", {
        method: "POST",
        credentials: "include",
        headers: { "X-Bell-Presence": "1" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1e4)])
      });
      if (response.status === 401 && !controller.signal.aborted) onUnauthorized?.();
    } catch {
    } finally {
      busy = false;
    }
  };
  void pulse();
  const timer = setInterval(() => {
    void pulse();
  }, 3e4);
  return () => {
    clearInterval(timer);
    controller.abort();
  };
}

// ../src/client/LoginGate.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var failures = {
  account_disabled: "accountDisabled",
  registration_disabled: "registrationDisabled",
  account_created_workspace_pending: "workspacePending",
  invalid_registration: "invalidRegistration",
  rate_limited: "retryLater",
  account_busy: "retryLater"
};
var REMEMBERED_ACCOUNT_KEY = "dsh.login.remembered-phone";
function readRememberedAccount() {
  try {
    return localStorage.getItem(REMEMBERED_ACCOUNT_KEY) ?? "";
  } catch {
    return "";
  }
}
function updateRememberedAccount(account, remember) {
  const update = remember ? () => {
    localStorage.setItem(REMEMBERED_ACCOUNT_KEY, account);
  } : () => {
    localStorage.removeItem(REMEMBERED_ACCOUNT_KEY);
  };
  try {
    update();
  } catch {
  }
}
function LoginGate({
  useStore,
  actions,
  checkGateway,
  useSessionExpired,
  verifySession,
  t
}) {
  const phase = useStore((state) => state.phase);
  const expired = useSessionExpired((value) => value);
  (0, import_react2.useEffect)(
    () => phase === "open" && !expired ? startPresence(fetch, verifySession) : void 0,
    [expired, phase, verifySession]
  );
  const view = useStore((state) => state.view);
  const error = useStore((state) => state.error);
  const [initialAccount] = (0, import_react2.useState)(readRememberedAccount);
  const [account, setAccount] = (0, import_react2.useState)(initialAccount);
  const [password, setPassword] = (0, import_react2.useState)("");
  const [confirmPassword, setConfirmPassword] = (0, import_react2.useState)("");
  const [rememberAccount, setRememberAccount] = (0, import_react2.useState)(initialAccount !== "");
  const [submitting, setSubmitting] = (0, import_react2.useState)(false);
  const accountId = (0, import_react2.useId)();
  const passwordId = (0, import_react2.useId)();
  const confirmId = (0, import_react2.useId)();
  const titleId = (0, import_react2.useId)();
  const errorId = (0, import_react2.useId)();
  (0, import_react2.useEffect)(() => {
    let cancelled = false;
    void checkGateway().then((probe) => {
      if (cancelled) return;
      if (probe.kind === "authenticated") actions.open();
      else {
        actions.showLogin();
        if (probe.kind !== "unauthenticated") actions.setError(t("authUnavailable"));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [actions, checkGateway, t]);
  if (expired) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(OnboardingSurface, { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("main", { className: LoginGate_default.expiredStage, "data-login-expired": "", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: LoginGate_default.card, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h1", { className: LoginGate_default.title, children: t("sessionExpired") }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: LoginGate_default.expiredMessage, role: "alert", children: t("sessionExpiredHint") }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        import_dsh_client_ui_primitives.Button,
        {
          type: "button",
          variant: "primary",
          className: LoginGate_default.submit,
          autoFocus: true,
          onClick: () => {
            globalThis.location.reload();
          },
          children: t("refreshToLogin")
        }
      )
    ] }) }) });
  }
  if (phase === "open") return null;
  if (phase === "checking") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(OnboardingSurface, { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: LoginGate_default.stage, "data-login-gate-checking": "" }) });
  }
  const handleLoginSubmit = (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    void loginWithGateway(account, password).then((result) => {
      setSubmitting(false);
      if (!result.ok) {
        actions.setError(result.status === 401 ? t("invalidCredentials") : t(failures[result.code ?? ""] ?? "failed"));
        return;
      }
      updateRememberedAccount(result.user, rememberAccount);
      enterAppAfterLogin();
    });
  };
  const handleRegisterSubmit = (event) => {
    event.preventDefault();
    if (submitting) return;
    if (password !== confirmPassword) {
      actions.setError(t("mismatch"));
      return;
    }
    setSubmitting(true);
    void registerWithGateway(account, password).then((result) => {
      setSubmitting(false);
      if (!result.ok) {
        actions.setError(result.status === 409 ? t("accountTaken") : t(failures[result.code ?? ""] ?? "registerFailed"));
        return;
      }
      enterAppAfterLogin();
    });
  };
  const goRegister = () => {
    setPassword("");
    setConfirmPassword("");
    actions.showRegister();
  };
  const goLogin = () => {
    setPassword("");
    setConfirmPassword("");
    actions.showLogin();
  };
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(OnboardingSurface, { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: LoginGate_default.stage, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("img", { className: LoginGate_default.hero, src: login_hero_default, alt: t("heroAlt") }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("main", { className: LoginGate_default.authPane, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: LoginGate_default.card, "data-login-gate": "", "data-login-gate-view": view, children: view === "register" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: LoginGate_default.titleRow, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h1", { id: titleId, className: LoginGate_default.title, children: t("registerTitle") }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("img", { className: LoginGate_default.sparkle, src: welcome_sparkle_default, alt: "", "aria-hidden": "true" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("form", { className: LoginGate_default.form, "aria-labelledby": titleId, onSubmit: handleRegisterSubmit, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: LoginGate_default.field, htmlFor: accountId, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: LoginGate_default.label, children: t("account") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            import_dsh_client_ui_primitives.Input,
            {
              id: accountId,
              className: LoginGate_default.input,
              type: "text",
              autoComplete: "username",
              autoFocus: true,
              autoCapitalize: "none",
              spellCheck: false,
              placeholder: t("accountPlaceholder"),
              value: account,
              onChange: (event) => {
                setAccount(event.target.value);
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: LoginGate_default.field, htmlFor: passwordId, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: LoginGate_default.label, children: t("password") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            import_dsh_client_ui_primitives.Input,
            {
              id: passwordId,
              className: LoginGate_default.input,
              type: "password",
              autoComplete: "new-password",
              placeholder: t("passwordPlaceholder"),
              value: password,
              onChange: (event) => {
                setPassword(event.target.value);
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: LoginGate_default.field, htmlFor: confirmId, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: LoginGate_default.label, children: t("confirmPassword") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            import_dsh_client_ui_primitives.Input,
            {
              id: confirmId,
              className: LoginGate_default.input,
              type: "password",
              autoComplete: "new-password",
              placeholder: t("confirmPasswordPlaceholder"),
              value: confirmPassword,
              onChange: (event) => {
                setConfirmPassword(event.target.value);
              }
            }
          )
        ] }),
        error !== null && error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: errorId, className: LoginGate_default.error, role: "alert", children: error }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_dsh_client_ui_primitives.Button, { type: "submit", variant: "primary", className: LoginGate_default.submit, disabled: submitting, children: t("registerSubmit") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("p", { className: LoginGate_default.accountPrompt, children: [
        t("hasAccount"),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: LoginGate_default.switch, onClick: goLogin, children: t("backToLogin") })
      ] })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: LoginGate_default.titleRow, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h1", { id: titleId, className: LoginGate_default.title, children: t("title") }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("img", { className: LoginGate_default.sparkle, src: welcome_sparkle_default, alt: "", "aria-hidden": "true" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("form", { className: LoginGate_default.form, "aria-labelledby": titleId, onSubmit: handleLoginSubmit, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: LoginGate_default.field, htmlFor: accountId, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: LoginGate_default.label, children: t("account") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            import_dsh_client_ui_primitives.Input,
            {
              id: accountId,
              className: LoginGate_default.input,
              type: "text",
              autoComplete: "username",
              autoFocus: true,
              autoCapitalize: "none",
              spellCheck: false,
              placeholder: t("accountPlaceholder"),
              value: account,
              onChange: (event) => {
                setAccount(event.target.value);
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: LoginGate_default.field, htmlFor: passwordId, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: LoginGate_default.label, children: t("password") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            import_dsh_client_ui_primitives.Input,
            {
              id: passwordId,
              className: LoginGate_default.input,
              type: "password",
              autoComplete: "current-password",
              placeholder: t("passwordPlaceholder"),
              value: password,
              onChange: (event) => {
                setPassword(event.target.value);
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: LoginGate_default.remember, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "input",
            {
              className: LoginGate_default.checkbox,
              type: "checkbox",
              checked: rememberAccount,
              onChange: (event) => {
                setRememberAccount(event.target.checked);
              }
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: t("rememberAccount") })
        ] }),
        error !== null && error !== "" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: errorId, className: LoginGate_default.error, role: "alert", children: error }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_dsh_client_ui_primitives.Button, { type: "submit", variant: "primary", className: LoginGate_default.submit, disabled: submitting, children: t("submit") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("p", { className: LoginGate_default.accountPrompt, children: [
        t("noAccount"),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: LoginGate_default.switch, onClick: goRegister, children: t("register") })
      ] })
    ] }) }) })
  ] }) });
}

// ../src/client/LogoutRow.tsx
var import_react3 = require("react");
var import_dsh_client_ui_primitives2 = require("@deepseek-ai/dsh-client-ui-primitives");

// ../src/client/LogoutRow.module.css
var LogoutRow_default = {
  row: "LogoutRow_row",
  rowText: "LogoutRow_rowText",
  title: "LogoutRow_title",
  description: "LogoutRow_description",
  error: "LogoutRow_error",
  logoutButton: "LogoutRow_logoutButton"
};

// ../src/client/LogoutRow.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function LogoutRow({ t }) {
  const [user, setUser] = (0, import_react3.useState)(null);
  const [submitting, setSubmitting] = (0, import_react3.useState)(false);
  const [error, setError] = (0, import_react3.useState)(null);
  (0, import_react3.useEffect)(() => {
    let mounted = true;
    void probeGateway().then((result) => {
      if (mounted) setUser(result.kind === "authenticated" ? result.user : null);
    });
    return () => {
      mounted = false;
    };
  }, []);
  if (user === null) return null;
  const submit = () => {
    setSubmitting(true);
    setError(null);
    void logoutWithGateway().then((result) => {
      if (result.ok) {
        returnToLoginAfterLogout();
        return;
      }
      setSubmitting(false);
      setError(result.error || t("logoutFailed"));
    });
  };
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: LogoutRow_default.row, "data-logout-row": true, children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: LogoutRow_default.rowText, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: LogoutRow_default.title, children: t("currentLogin") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: LogoutRow_default.description, children: user }),
      error !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: LogoutRow_default.error, role: "alert", children: error })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
      import_dsh_client_ui_primitives2.Button,
      {
        variant: "outline",
        className: LogoutRow_default.logoutButton,
        disabled: submitting,
        "aria-busy": submitting,
        onClick: submit,
        children: submitting ? t("loggingOut") : t("logout")
      }
    )
  ] });
}

// ../src/client/stores.ts
var import_dsh_client_store = require("@deepseek-ai/dsh-client-store");
function createLoginGateStore() {
  return (0, import_dsh_client_store.defineStore)({
    init: () => ({ phase: "checking", view: "login", error: null }),
    actions: {
      showLogin: (d) => {
        d.phase = "login";
        d.view = "login";
        d.error = null;
      },
      showRegister: (d) => {
        d.phase = "login";
        d.view = "register";
        d.error = null;
      },
      open: (d) => {
        d.phase = "open";
        d.error = null;
      },
      setError: (d, error) => {
        d.error = error;
      }
    }
  });
}

// ../src/client/locales.ts
var zh = {
  title: "\u6B22\u8FCE\u767B\u5F55",
  sessionExpired: "\u767B\u5F55\u5DF2\u8FC7\u671F",
  sessionExpiredHint: "\u8BF7\u5237\u65B0\u9875\u9762\u5E76\u91CD\u65B0\u767B\u5F55 Bell Pilot\u3002",
  refreshToLogin: "\u5237\u65B0\u9875\u9762\u91CD\u65B0\u767B\u5F55",
  heroAlt: "Bell Agent \u6B63\u5411\u667A\u80FD\u8BBE\u8BA1\uFF1A\u7CBE\u7814\u673A\u68B0\uFF0C\u667A\u9020\u5185\u6838",
  account: "\u624B\u673A\u53F7\u6216\u7528\u6237\u540D",
  password: "\u5BC6\u7801",
  accountPlaceholder: "\u8BF7\u8F93\u5165\u624B\u673A\u53F7\u6216\u7528\u6237\u540D",
  passwordPlaceholder: "\u8BF7\u8F93\u5165\u5BC6\u7801",
  rememberAccount: "\u8BB0\u4F4F\u8D26\u53F7",
  submit: "\u767B\u5F55",
  failed: "\u767B\u5F55\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5",
  invalidCredentials: "\u8D26\u53F7\u6216\u5BC6\u7801\u9519\u8BEF",
  authUnavailable: "\u767B\u5F55\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5",
  accountDisabled: "\u8D26\u53F7\u5DF2\u505C\u7528\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458",
  registrationDisabled: "\u5F53\u524D\u6682\u672A\u5F00\u653E\u6CE8\u518C",
  workspacePending: "\u8D26\u53F7\u5DF2\u521B\u5EFA\uFF0C\u5DE5\u4F5C\u533A\u5C1A\u672A\u5C31\u7EEA\uFF0C\u8BF7\u7A0D\u540E\u767B\u5F55",
  invalidRegistration: "BellAI \u672A\u63A5\u53D7\u8BE5\u8D26\u53F7\u6216\u5BC6\u7801\uFF0C\u8BF7\u68C0\u67E5\u540E\u91CD\u8BD5",
  retryLater: "\u8BF7\u6C42\u8FC7\u591A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5",
  noAccount: "\u8FD8\u6CA1\u6709\u8D26\u53F7\uFF1F",
  register: "\u6CE8\u518C",
  registerTitle: "\u6B22\u8FCE\u6CE8\u518C",
  confirmPassword: "\u786E\u8BA4\u5BC6\u7801",
  confirmPasswordPlaceholder: "\u518D\u8F93\u5165\u4E00\u904D\u5BC6\u7801",
  registerSubmit: "\u6CE8\u518C",
  hasAccount: "\u5DF2\u6709\u8D26\u53F7\uFF1F",
  backToLogin: "\u767B\u5F55",
  mismatch: "\u4E24\u6B21\u5BC6\u7801\u4E0D\u4E00\u81F4",
  accountTaken: "\u8BE5\u8D26\u53F7\u5DF2\u88AB\u6CE8\u518C",
  registerFailed: "\u6CE8\u518C\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5",
  currentLogin: "\u5F53\u524D\u767B\u5F55",
  logout: "\u9000\u51FA\u767B\u5F55",
  loggingOut: "\u6B63\u5728\u9000\u51FA\u2026",
  logoutFailed: "\u9000\u51FA\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5"
};
var en = {
  title: "Welcome back",
  sessionExpired: "Your session has expired",
  sessionExpiredHint: "Refresh this page and sign in to Bell Pilot again.",
  refreshToLogin: "Refresh and sign in again",
  heroAlt: "Bell Agent forward intelligent design: precision machinery, intelligent engineering",
  account: "Phone number or username",
  password: "Password",
  accountPlaceholder: "Enter a phone number or username",
  passwordPlaceholder: "Enter a password",
  rememberAccount: "Remember account",
  submit: "Log in",
  failed: "Sign-in failed. Try again.",
  invalidCredentials: "Account or password is incorrect",
  authUnavailable: "Sign-in is unavailable. Reload to try again.",
  accountDisabled: "This account is disabled. Contact an administrator.",
  registrationDisabled: "Registration is currently closed.",
  workspacePending: "Your account was created. Sign in again later to open your workspace.",
  invalidRegistration: "BellAI rejected the account or password. Check both and try again.",
  retryLater: "Too many requests. Try again shortly.",
  noAccount: "No account yet?",
  register: "Register",
  registerTitle: "Create an account",
  confirmPassword: "Confirm password",
  confirmPasswordPlaceholder: "Enter the password again",
  registerSubmit: "Register",
  hasAccount: "Already have an account?",
  backToLogin: "Log in",
  mismatch: "Passwords do not match",
  accountTaken: "This account is already registered",
  registerFailed: "Registration failed. Try again.",
  currentLogin: "Signed in as",
  logout: "Sign out",
  loggingOut: "Signing out\u2026",
  logoutFailed: "Could not sign out. Try again."
};

// ../src/client/gatewayFeatures.ts
var import_dsh_client_store2 = require("@deepseek-ai/dsh-client-store");
var FULL_ACCESS = { agentPlaza: "manage", embodied: true, knowledge: "manage", workshop: "manage" };
var NO_ACCESS = { agentPlaza: "disabled", embodied: false, knowledge: "disabled", workshop: "disabled" };
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isAccessLevel(value) {
  return value === "disabled" || value === "use" || value === "manage";
}
function parseAccess(value, userId) {
  if (!isRecord2(value) || userId !== null && value.userId !== userId) return NO_ACCESS;
  if (!Object.hasOwn(value, "features")) return FULL_ACCESS;
  const features = value.features;
  if (!isRecord2(features) || typeof features.embodied !== "boolean" || !isAccessLevel(features.knowledge)) {
    return NO_ACCESS;
  }
  const oldPlaza = Object.hasOwn(features, "agentPlaza") ? features.agentPlaza : true;
  const agentPlaza = Object.hasOwn(features, "agentPlazaAccess") ? features.agentPlazaAccess : oldPlaza === true ? "manage" : oldPlaza === false ? "disabled" : void 0;
  const workshop = Object.hasOwn(features, "workshop") ? features.workshop : FULL_ACCESS.workshop;
  if (!isAccessLevel(agentPlaza) || !isAccessLevel(workshop)) return NO_ACCESS;
  return { agentPlaza, embodied: features.embodied, knowledge: features.knowledge, workshop };
}
function createGatewayFeatures(fetchFn = fetch) {
  const snapshot = (0, import_dsh_client_store2.createSnapshotStore)(void 0);
  const expired = (0, import_dsh_client_store2.createSnapshotStore)(false);
  const lifetime = new AbortController();
  let probe;
  let pendingCheck;
  let current;
  const refresh = async () => {
    if (lifetime.signal.aborted || probe?.kind !== "authenticated" || current !== void 0) return;
    const { userId } = probe;
    const controller = new AbortController();
    current = controller;
    try {
      const response = await fetchFn("/bell-client/permissions", {
        cache: "no-store",
        credentials: "include",
        signal: controller.signal,
        headers: { Accept: "application/json" }
      });
      const value = response.ok ? await response.json() : null;
      if (!controller.signal.aborted) snapshot.set(parseAccess(value, userId));
    } catch {
      if (!controller.signal.aborted) snapshot.set(NO_ACCESS);
    } finally {
      if (current === controller) current = void 0;
    }
  };
  const checkGateway = () => {
    if (lifetime.signal.aborted) return Promise.resolve({ kind: "unavailable" });
    if (expired.getSnapshot()) return Promise.resolve({ kind: "unauthenticated" });
    if (pendingCheck !== void 0) return pendingCheck;
    pendingCheck = probeGateway(fetchFn, lifetime.signal).then((next) => {
      if (lifetime.signal.aborted) return next;
      const wasAuthenticated = probe?.kind === "authenticated";
      const sameAccount = probe?.kind === "authenticated" && next.kind === "authenticated" && probe.user === next.user && probe.userId === next.userId;
      if (!sameAccount) {
        current?.abort();
        current = void 0;
      }
      probe = next;
      if (next.kind === "authenticated") {
        if (!sameAccount) snapshot.set(void 0);
        void refresh();
      } else {
        if (wasAuthenticated) expired.set(true);
        snapshot.set(NO_ACCESS);
      }
      return next;
    }).finally(() => {
      pendingCheck = void 0;
    });
    return pendingCheck;
  };
  const verifySession = () => {
    if (probe?.kind === "authenticated") void checkGateway();
  };
  const source = {
    getSnapshot: () => snapshot.getSnapshot(),
    subscribe: (listener) => snapshot.subscribe(listener),
    whenEnabled(module2, install) {
      let uninstall;
      const update = () => {
        const access = snapshot.getSnapshot()?.[module2];
        const enabled = access === true || access === "use" || access === "manage";
        if (enabled && uninstall === void 0) uninstall = install();
        if (!enabled && uninstall !== void 0) {
          uninstall();
          uninstall = void 0;
        }
      };
      update();
      const unsubscribe = snapshot.subscribe(update);
      return () => {
        unsubscribe();
        uninstall?.();
      };
    }
  };
  return {
    source,
    expired,
    checkGateway,
    verifySession,
    mount() {
      if (typeof window === "undefined") return () => {
      };
      const visibility = () => {
        if (document.visibilityState === "visible") verifySession();
      };
      const storage = (event) => {
        if (event.key === AUTH_USER_ID_STORAGE_KEY || event.key === null) void checkGateway();
      };
      window.addEventListener("focus", verifySession);
      document.addEventListener("visibilitychange", visibility);
      window.addEventListener("storage", storage);
      return () => {
        lifetime.abort();
        current?.abort();
        window.removeEventListener("focus", verifySession);
        document.removeEventListener("visibilitychange", visibility);
        window.removeEventListener("storage", storage);
      };
    }
  };
}

// ../src/client/index.ts
var NS = "login";
var inject = ["slots", "locale"];
function apply(ctx) {
  const features = createGatewayFeatures();
  ctx.effect(() => ctx.reflect.provide("bellUserFeatures", features.source), "ui-login-gate: account permissions");
  ctx.effect(features.mount, "ui-login-gate: refresh account permissions");
  ctx.inject(["connection"], (scope) => {
    const { state } = scope.get("connection");
    scope.effect(() => state.subscribe(() => {
      const next = state.getSnapshot();
      if (next === "connecting" || next === "disconnected") features.verifySession();
    }), "ui-login-gate: verify session on connection loss");
  });
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "ui-login-gate: dictionaries");
  ctx.slots.inject("shell.overlay", () => ctx.slots.register({
    name: "shell.overlay",
    id: "login-gate",
    order: -1e3,
    locale: NS,
    store: createLoginGateStore,
    inject: () => ({
      checkGateway: features.checkGateway,
      verifySession: features.verifySession,
      hooks: { sessionExpired: features.expired }
    })
  }, LoginGate));
  ctx.slots.inject("settings.general.item", () => ctx.slots.register({
    name: "settings.general.item",
    id: "logout",
    order: 1e3,
    locale: NS
  }, LogoutRow));
}

return module.exports;
} });
