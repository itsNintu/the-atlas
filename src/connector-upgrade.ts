// A legacy credential signs its own change of key. The administrator must
// approve the same digests in a separate request before either key changes.
import { connectorPolicy } from "./connector.ts";
import { canonical, hash, id, now, type Actor, type Store } from "./store.ts";
import { fail, text } from "./errors.ts";
import { currentResetEpoch } from "./reset-state.ts";

export function authorizeUpgrade(store: Store, actor: Actor, b: any, prepare: boolean) {
  if(prepare){
    if(actor.is_admin||actor.kind!=="agent"||actor.id!==b.principal_id||actor.credential_id!==b.credential_id)
      fail(403,"connector_denied","Use the original bound agent credential");
  }else store.admin(actor);
}

export function upgradeConnector(store: Store, actor: Actor, b: any, prepare: boolean) {
  authorizeUpgrade(store,actor,b,prepare);
  if(Object.keys(b).some(k=>!["agent_id","principal_id","credential_id","token_hash","connector"].includes(k))||
    typeof b.token_hash!=="string"||!/^[a-f0-9]{64}$/.test(b.token_hash))
    fail(400,"invalid_connector","Supply the existing binding and new key digests");
  const principal=text(b.principal_id,"principal_id"),credential=text(b.credential_id,"credential_id");
  const client=connectorPolicy(b.connector,b.token_hash);
  const existing=store.one(`SELECT b.agent_id FROM memory_bindings b JOIN principals p ON p.id=b.principal_id
    WHERE p.workspace_id=? AND b.workspace_id=p.workspace_id AND b.principal_id=? AND b.agent_id=?
    AND p.kind='agent' AND p.is_admin=0`,actor.workspace_id,principal,text(b.agent_id,"agent_id"));
  if(!existing)fail(404,"not_found","No matching legacy binding");
  if(store.one("SELECT 1 FROM memory_connectors WHERE principal_id=?",principal))
    fail(409,"binding_conflict","This agent is already enrolled");
  const keys=store.all(`SELECT c.id FROM credentials c WHERE c.principal_id=? AND c.revoked_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM browser_credentials x WHERE x.credential_id=c.id) LIMIT 2`,principal);
  if(keys.length!==1||keys[0].id!==credential)
    fail(409,"binding_conflict","Review the active machine credentials for this agent");
  const grants=store.all("SELECT scope,action FROM memory_grants WHERE principal_id=? ORDER BY scope,action",principal);
  const allowed=["agent:"+existing.agent_id];
  if(client.sharing!=="private")allowed.push("user:alex");
  if(client.sharing==="personal_and_business")allowed.push("business:alex");
  if(grants.some(g=>!allowed.includes(g.scope))||allowed.some(scope=>!grants.some(g=>g.scope===scope))||
    !grants.some(g=>g.scope===allowed[0]&&g.action==="read"))
    fail(409,"binding_conflict","Select the existing scope policy. Upgrade never adds grants.");
  if(store.one("SELECT 1 FROM credentials WHERE token_hash IN (?,?)",b.token_hash,client.proof_hash)||
    store.one("SELECT 1 FROM memory_connectors WHERE proof_hash IN (?,?)",b.token_hash,client.proof_hash))
    fail(409,"binding_conflict","Use fresh key digests for upgrade");
  // Include the current grants and reset epoch. An intervening grant change
  // or a database reset invalidates the agent's previous approval.
  const digest=hash(canonical({request:b,grants,epoch:currentResetEpoch(store)}));
  if(prepare){
    const expires_at=Date.now()+600000;
    store.run("DELETE FROM memory_connector_upgrades WHERE expires_at<=?",Date.now());
    store.run("INSERT OR REPLACE INTO memory_connector_upgrades VALUES(?,?,?)",principal,digest,expires_at);
    return {id:principal,prepared:true,expires_at};
  }
  const ticket=store.one(`SELECT 1 FROM memory_connector_upgrades
    WHERE principal_id=? AND digest=? AND expires_at>?`,principal,digest,Date.now());
  if(!ticket)fail(409,"upgrade_unconfirmed","Obtain matching current approval from the active agent");
  // Original intake jobs are fenced by their original credential. Do not
  // strand a pending job or rewrite its provenance during an upgrade.
  if(store.one(`SELECT 1 FROM memory_events e JOIN memory_jobs j ON j.event_pk=e.id
    WHERE e.principal_id=? AND j.status IN ('queued','running','retry') LIMIT 1`,principal))
    fail(409,"pending_work","Drain or review active agent work before cutover");
  const at=now(),credential_id=id("key");
  store.run("INSERT INTO credentials VALUES (?,?,?,?,NULL)",credential_id,principal,b.token_hash,at);
  store.run("INSERT INTO memory_connectors VALUES(?,?,?,?,?)",principal,client.client_id,client.proof_hash,client.sharing,at);
  store.run("UPDATE credentials SET revoked_at=? WHERE id=? AND principal_id=?",at,credential,principal);
  store.run("DELETE FROM memory_connector_upgrades WHERE principal_id=?",principal);
  return {id:principal,principal_id:principal,workspace_id:actor.workspace_id,credential_id,
    previous_credential:credential,agent_id:existing.agent_id,client_id:client.client_id,sharing:client.sharing};
}
