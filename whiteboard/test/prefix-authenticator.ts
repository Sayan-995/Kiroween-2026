import type { Authenticator } from "@syncengine/contracts";

/** Test-only: role from the name prefix (`host…`, `observer…`, else editor), so tests can pick roles by name. */
export const prefixAuthenticator: Authenticator = {
  async authenticate(_conn, request) {
    const cred = request.credentials?.trim();
    if (!cred) return { actor: "guest", role: "editor" };
    if (cred.startsWith("host")) return { actor: cred, role: "host" };
    if (cred.startsWith("observer")) return { actor: cred, role: "observer" };
    return { actor: cred, role: "editor" };
  },
};
