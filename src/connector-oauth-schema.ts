// Issuer state is private to hosted Atlas. No code, access token, refresh
// token, consent nonce or login cookie preimage belongs in these tables.
export const connectorOAuthSchema = `
CREATE TABLE IF NOT EXISTS connector_oauth_clients (
 id TEXT PRIMARY KEY, redirects_json TEXT NOT NULL, offline INTEGER NOT NULL,
 expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS connector_oauth_clients_expiry ON connector_oauth_clients(expires_at);

CREATE TABLE IF NOT EXISTS connector_oauth_flows (
 flow_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES connector_oauth_clients(id),
 redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, state TEXT,
 offline INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 session_hash TEXT REFERENCES browser_sessions(token_hash), nonce_hash TEXT);
CREATE INDEX IF NOT EXISTS connector_oauth_flows_expiry ON connector_oauth_flows(expires_at);
CREATE INDEX IF NOT EXISTS connector_oauth_flows_client ON connector_oauth_flows(client_id);

-- A NULL flow selects the fixed /connect destination. The mapping dies with
-- the same single-use login transaction used by the Creator broker.
CREATE TABLE IF NOT EXISTS connector_oauth_logins (
 cookie_hash TEXT PRIMARY KEY REFERENCES browser_login_transactions(cookie_hash) ON DELETE CASCADE,
 flow_hash TEXT);

CREATE TABLE IF NOT EXISTS connector_oauth_grants (
 id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES connector_oauth_clients(id),
 redirect_uri TEXT NOT NULL, resource TEXT NOT NULL, challenge TEXT NOT NULL,
 session_hash TEXT NOT NULL REFERENCES browser_sessions(token_hash),
 identity_key TEXT NOT NULL, workspace_id TEXT NOT NULL, owner_id TEXT NOT NULL,
 principal_id TEXT NOT NULL, credential_id TEXT NOT NULL, agent TEXT NOT NULL,
 scopes_json TEXT NOT NULL, offline INTEGER NOT NULL, created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL, activated_at INTEGER, last_used_at INTEGER,
 refresh_count INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS connector_oauth_grants_expiry ON connector_oauth_grants(expires_at);
CREATE INDEX IF NOT EXISTS connector_oauth_grants_owner ON connector_oauth_grants(identity_key,workspace_id,owner_id);
CREATE INDEX IF NOT EXISTS connector_oauth_grants_client ON connector_oauth_grants(client_id);

-- Consumed refresh digests survive until disconnect/expiry to detect reuse.
CREATE TABLE IF NOT EXISTS connector_oauth_tokens (
 token_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES connector_oauth_grants(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('code','access','refresh')),
 expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE INDEX IF NOT EXISTS connector_oauth_tokens_grant ON connector_oauth_tokens(grant_id,kind);
`;
