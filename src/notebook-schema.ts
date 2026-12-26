import type { Store } from "./store.ts";

// The notebook owns no copy of a message. The ordinary event ledger holds
// revisions, retention state, evidence and withdrawal tombstones.
export const notebookSchema = `
CREATE TABLE IF NOT EXISTS hosted_notebooks (
 identity_key TEXT PRIMARY KEY REFERENCES browser_accounts(identity_key),
 workspace_id TEXT NOT NULL REFERENCES workspaces(id),
 principal_id TEXT NOT NULL UNIQUE REFERENCES principals(id),
 credential_id TEXT NOT NULL UNIQUE REFERENCES credentials(id),
 sharing TEXT NOT NULL CHECK(sharing IN ('private','personal')),
 created_at TEXT NOT NULL,
 sponsor_id TEXT REFERENCES principals(id),
 window_start INTEGER NOT NULL DEFAULT 0,
 submissions INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notebook_events ON memory_events(principal_id,accepted_at DESC)
 WHERE client_id='atlas-notebook';
`;

// Personal access can only be delegated from one existing, explicitly linked
// agent with the complete set of actions. A second notebook cannot sponsor it.
export function personalSponsor(store: Store, key: string, workspace: string, required?: string) {
  return store.one(`SELECT p.id FROM browser_accounts a
    JOIN browser_agent_access x USING(identity_key)
    JOIN principals p ON p.id=x.principal_id AND p.workspace_id=a.workspace_id
    JOIN memory_bindings b ON b.principal_id=p.id AND b.workspace_id=p.workspace_id
    WHERE a.identity_key=? AND a.workspace_id=? AND a.explicit_binding=1
      AND (? IS NULL OR p.id=?)
      AND NOT EXISTS(SELECT 1 FROM hosted_notebooks n WHERE n.principal_id=p.id)
      AND (SELECT count(*) FROM memory_grants g WHERE g.principal_id=p.id
        AND g.scope IN ('agent:'||b.agent_id,'user:alex'))=6
    ORDER BY b.agent_id LIMIT 1`, key, workspace, required ?? null, required ?? null)?.id as string | undefined;
}

export function notebookAccess(store: Store, principal: string) {
  const n = store.one("SELECT * FROM hosted_notebooks WHERE principal_id=?", principal);
  if (!n) return true;
  const owner = store.one(`SELECT 1 FROM browser_accounts a JOIN browser_agent_access x USING(identity_key)
    JOIN credentials c ON c.principal_id=x.principal_id
    WHERE a.identity_key=? AND a.workspace_id=? AND x.principal_id=? AND c.id=? AND c.revoked_at IS NULL`,
    n.identity_key, n.workspace_id, principal, n.credential_id);
  return !!owner && (n.sharing === "private" || !!n.sponsor_id &&
    personalSponsor(store, n.identity_key, n.workspace_id, n.sponsor_id) === n.sponsor_id);
}
