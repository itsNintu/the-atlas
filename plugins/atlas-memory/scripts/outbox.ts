import { Database } from "bun:sqlite";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { keyOf, machineText, request, scrub, sha256, speechFields, type Credential, type Speech, type Http } from "./wire.ts";

const PART=90_000, DAY=86400000, MAX_PENDING=8192, MAX_BYTES=32*1024*1024;
const BUSY_MS=350, LOCK_SLICE_MS=5;

// SQLite can bypass its busy handler during the first switch to WAL.
// Sleep even on an immediate refusal. At BEGIN, stop retrying as soon as
// the callback starts so no work or uncertain commit can be replayed.
function waitForLock<T>(attempt:()=>T,entered?:()=>boolean):T{
  const deadline=performance.now()+BUSY_MS;
  for(;;){
    try{return attempt()}
    catch(e){
      if(entered?.() || (e as any)?.code!=="SQLITE_BUSY")throw e;
      Bun.sleepSync(1);
      if(performance.now()+LOCK_SLICE_MS>=deadline)throw e;
    }
  }
}

const retention=(days:number)=>DAY*(Number.isFinite(days)?Math.max(1,Math.min(90,days)):30);
const bounded=(v:unknown,n=512):v is string=>typeof v==="string" && !!v.trim() && v.length<=n && !v.includes("\0");
const canonical=(v:unknown)=>JSON.stringify(v,(_,x)=>x && typeof x==="object" && !Array.isArray(x)
  ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
type Outcome="duplicate"|"captured"|"stale"|"private"|"ignored"|"quarantined"|"blocked"|"backpressure";
type Block="auth_lost"|"grant_denied"|"binding_changed";
type Privacy="session"|"project"|"global";
type RecordState={revision:number; parts:string[]; serial:number; occurred_at:string; producer:Speech["producer"];
  peer?:string; context?:string; reply?:string; external?:number; visibility:string; deleted?:boolean; hidden?:boolean; digest?:string};
type Row={sequence:number; id:string; revision:number; body:string; operation:string; attempts:number;
  stream:string; lease:string; created:number; source:string; integrity:string};
function safeFile(dir:string) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  const d=lstatSync(dir);
  if(!d.isDirectory() || process.platform!=="win32" && (d.uid!==process.getuid!() || (d.mode&0o077)))throw Error("unsafe_directory");
  // Never open the old Claude 1.0.1 database or its receipts for migration.
  const path=join(dir,"connect-v1.sqlite");
  const fd=openSync(path,constants.O_RDWR|constants.O_CREAT|(constants.O_NOFOLLOW??0),0o600);
  try {
    const s=fstatSync(fd);
    if(!s.isFile() || s.nlink!==1 || process.platform!=="win32" && (s.uid!==process.getuid!() || (s.mode&0o077)))throw Error("unsafe_spool");
  }finally{closeSync(fd)}
  return path;
}
function receipt(row:Row,h:Http) {
  const r=h.data;
  return h.status===200 && r?.durable===true && r.event_id===row.id && r.revision===row.revision &&
    ["accepted","duplicate","stale"].includes(r.status) &&
    (row.operation==="delete"?r.job_id===null:r.status==="stale" && r.job_id===null || /^mjob_[a-f0-9-]{36}$/.test(r.job_id));
}

const readyStream=`(d.operation='delete' OR NOT EXISTS(SELECT 1 FROM deliveries a WHERE a.state='pending'
  AND a.stream=d.stream AND a.sequence<d.sequence))`;

/** Local state belongs to one credential and host. No conversation archive or packet cache. */
export class Outbox {
  readonly db:Database;
  private readonly legacyDetected:boolean;
  private clockReady=false;
  private lastMaintenance=0;
  constructor(dir:string, readonly cred:Credential, retentionDays?:number) {
    this.db=new Database(safeFile(dir),{create:true});
    this.legacyDetected=existsSync(join(dir,"outbox.sqlite"));
    try{
      this.db.exec(`PRAGMA busy_timeout=${LOCK_SLICE_MS}`);
      waitForLock(()=>this.db.exec("PRAGMA journal_mode=WAL"));
      this.db.exec(`PRAGMA busy_timeout=${BUSY_MS}; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON`);
      this.atomic(()=>{
        // Never deliver pre-upgrade (unattested) payloads with a new identity.
        this.db.exec(`CREATE TABLE IF NOT EXISTS local_state(k TEXT PRIMARY KEY,v TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS sources(k TEXT PRIMARY KEY,stream TEXT NOT NULL,project TEXT NOT NULL,v TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS source_stream ON sources(stream);
          CREATE TABLE IF NOT EXISTS erased(stream TEXT PRIMARY KEY, pending_thread TEXT);
          CREATE TABLE IF NOT EXISTS withdrawals(id TEXT PRIMARY KEY,source TEXT NOT NULL,stream TEXT NOT NULL,renew INTEGER NOT NULL DEFAULT 0);
          CREATE INDEX IF NOT EXISTS withdrawal_source ON withdrawals(source,renew);
          CREATE INDEX IF NOT EXISTS withdrawal_stream ON withdrawals(stream);
          CREATE TABLE IF NOT EXISTS deliveries(sequence INTEGER PRIMARY KEY AUTOINCREMENT,source TEXT NOT NULL,
            id TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,operation TEXT NOT NULL,stream TEXT NOT NULL,
            body TEXT,integrity TEXT,bytes INTEGER NOT NULL,created INTEGER NOT NULL,state TEXT NOT NULL,
            next_at INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,lease TEXT,lease_until INTEGER NOT NULL DEFAULT 0,
            error TEXT,job TEXT);
          CREATE INDEX IF NOT EXISTS delivery_stream ON deliveries(stream,sequence) WHERE state='pending';
          CREATE INDEX IF NOT EXISTS delivery_priority ON deliveries((operation='delete') DESC,sequence) WHERE state='pending';
          CREATE INDEX IF NOT EXISTS delivery_time ON deliveries(state,next_at,sequence);
          CREATE INDEX IF NOT EXISTS delivery_source ON deliveries(source);
          CREATE INDEX IF NOT EXISTS delivery_created ON deliveries(created);
          CREATE INDEX IF NOT EXISTS delivery_expiry ON deliveries(created) WHERE body IS NOT NULL;
          CREATE TABLE IF NOT EXISTS spool_size(n INTEGER NOT NULL,bytes INTEGER NOT NULL);
          CREATE TRIGGER IF NOT EXISTS spool_insert AFTER INSERT ON deliveries WHEN NEW.body IS NOT NULL
            BEGIN UPDATE spool_size SET n=n+1,bytes=bytes+NEW.bytes; END;
          CREATE TRIGGER IF NOT EXISTS spool_delete AFTER DELETE ON deliveries WHEN OLD.body IS NOT NULL
            BEGIN UPDATE spool_size SET n=n-1,bytes=bytes-OLD.bytes; END;
          CREATE TRIGGER IF NOT EXISTS spool_update AFTER UPDATE OF body,bytes ON deliveries
            BEGIN UPDATE spool_size SET n=n+(NEW.body IS NOT NULL)-(OLD.body IS NOT NULL),bytes=bytes+NEW.bytes-OLD.bytes; END;
          CREATE TABLE IF NOT EXISTS receipts(sequence INTEGER PRIMARY KEY,kind TEXT NOT NULL,session TEXT,details TEXT NOT NULL,created REAL NOT NULL);
          CREATE TABLE IF NOT EXISTS activity(kind TEXT PRIMARY KEY,n INTEGER NOT NULL,last_at INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS quarantine(sequence INTEGER PRIMARY KEY,k TEXT NOT NULL UNIQUE,reason TEXT NOT NULL,created INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS privacy(k TEXT PRIMARY KEY);
          CREATE TABLE IF NOT EXISTS turns(k TEXT PRIMARY KEY,created INTEGER NOT NULL);
          CREATE INDEX IF NOT EXISTS turn_created ON turns(created);`);
        if(!this.one("SELECT 1 FROM spool_size LIMIT 1"))
          this.run("INSERT INTO spool_size SELECT COUNT(*),COALESCE(SUM(bytes),0) FROM deliveries WHERE body IS NOT NULL");
        const fingerprint=keyOf(cred.url,cred.agent_id,cred.client_id,cred.token,cred.capture_key||"legacy",cred.sharing||"private");
        if(this.get("binding") && this.get("binding")!==fingerprint)throw Error("binding_changed");
        this.set("binding",fingerprint);
        // The signed-in host owns this setting. Reopening for an operator
        // command, relay or tool server must never reset the host's policy.
        if(retentionDays!==undefined){
          if(!Number.isFinite(retentionDays))throw Error("bad_input");
          this.set("retention_days",retention(retentionDays)/DAY);
        }
      });
      this.clockReady=true;
      this.maintain();
    }catch(e){this.close();throw e}
  }
  atomic<T>(fn:()=>T):T {
    if(this.db.inTransaction)return this.db.transaction(fn).immediate();
    // SQLite's default backoff can sleep through several short writes
    // when independent host processes start together. Slice only the
    // BEGIN IMMEDIATE wait, restoring the full timeout inside the write.
    let entered=false;
    const transaction=this.db.transaction(()=>{
      entered=true;
      this.db.exec(`PRAGMA busy_timeout=${BUSY_MS}`);
      if(this.clockReady)this.checkClock();
      return fn();
    });
    this.db.exec(`PRAGMA busy_timeout=${LOCK_SLICE_MS}`);
    try{return waitForLock(()=>transaction.immediate(),()=>entered)}
    finally{if(!entered)this.db.exec(`PRAGMA busy_timeout=${BUSY_MS}`)}
  }
  // A corrected device clock must not resurrect a signed turn or stretch a
  // retry window by days. Rebase relative local timers in the same WAL write
  // transaction, once across concurrent clients. Never edit wire timestamps,
  // payloads, source identity, revision or an idempotency key.
  private checkClock(){
    const now=Date.now(),last=this.get("clock")??0;
    if(last>now+2000){
      const delta=last-now;
      this.run(`UPDATE deliveries SET created=created-?,
        next_at=max(0,min(?,next_at-?)),lease_until=max(0,min(?,lease_until-?))`,delta,now+DAY,delta,now+15000,delta);
      for(const table of ["quarantine","turns"])this.run("UPDATE "+table+" SET created=created-?",delta);
      this.run("UPDATE receipts SET created=created-?",delta/1000);
      this.run("UPDATE activity SET last_at=last_at-?",delta);
      const retry=this.get("retry_until")-delta;
      this.set("retry_until",retry>now?Math.min(now+DAY,retry):undefined);
      this.run("DELETE FROM local_state WHERE k GLOB 'ticket:*' OR k GLOB 'active:*'");
      // Keep reply ancestry until its ordinary expiry, with no active offer.
      this.run(`UPDATE local_state SET v=json_remove(json_set(v,'$.expires',json_extract(v,'$.expires')-?),'$.emitted')
        WHERE k GLOB 'answer:*'`,delta);
      this.set("privacy_epoch",1+(this.get("privacy_epoch")||0));
      this.tick("clock_adjusted");
    }
    if(last<now || last>now+2000)this.set("clock",now);
  }
  close(){this.db.close()}
  private one(sql:string,...args:any[]){return this.db.query(sql).get(...args) as any}
  private run(sql:string,...args:any[]){return this.db.query(sql).run(...args)}
  get(k:string):any{
    // Read the value and its clock together. An idle client can miss another
    // writer's clock advance, and a failed transaction can roll a rebase back.
    const row=this.db.inTransaction?this.one("SELECT v FROM local_state WHERE k=?",k):
      this.one("SELECT (SELECT v FROM local_state WHERE k=?) v,(SELECT v FROM local_state WHERE k='clock') clock",k);
    if(row?.clock && Number(row.clock)>Date.now()+2000)return this.atomic(()=>this.get(k));
    return row?.v==null?undefined:JSON.parse(row.v);
  }
  set(k:string,value:unknown){
    if(this.clockReady && !this.db.inTransaction){this.atomic(()=>this.set(k,value));return}
    if(value===undefined)this.run("DELETE FROM local_state WHERE k=?",k);
    else this.run("INSERT OR REPLACE INTO local_state VALUES(?,?)",k,JSON.stringify(value));
  }
  tick(kind:string){
    if(!/^[a-z0-9_]{1,64}$/.test(kind))throw Error("bad_kind");
    this.run("INSERT INTO activity VALUES(?,1,?) ON CONFLICT(kind) DO UPDATE SET n=n+1,last_at=excluded.last_at",kind,Date.now());
  }
  audit(kind:string,session:string,details:Record<string,number|boolean>={}){
    this.tick(kind);
    this.run("INSERT INTO receipts(kind,session,details,created) VALUES (?,?,?,?)",kind,sha256(session),JSON.stringify(details),Date.now()/1000);
    this.run("DELETE FROM receipts WHERE sequence<=(SELECT MAX(sequence)-1024 FROM receipts)");
  }
  thread(session:string){return this.cred.protocol?keyOf("thread",this.cred.client_id,this.cred.agent_id,session):session}
  private identity(s:Speech){return keyOf(this.cred.client_id,this.cred.agent_id,s.session,s.source)}
  private stream(session:string){return keyOf("session",session)}
  projectKey(project=""){return keyOf("project",project)}
  private scope(kind:Privacy,value:string){return keyOf(kind,kind==="global"?"":value)}
  private projectRequired(){return !!this.one("SELECT 1 FROM local_state WHERE k GLOB 'paused_project:*' LIMIT 1")}
  disabled(session:string,project=""){
    // Empty session is a global status probe before the project is known.
    // Unlabelled speech cannot be attributed to an unpaused project.
    return (!!session&&!project&&this.projectRequired())||
      !!this.one("SELECT 1 FROM privacy WHERE k IN (?,?,?) UNION ALL SELECT 1 FROM erased WHERE stream=?",
      this.scope("global",""),this.stream(session),this.projectKey(project),this.stream(session));
  }
  privacy(kind:Privacy,value:string,hide:boolean) {
    const k=this.scope(kind,value);
    if(kind!=="global" && !bounded(value,4096))throw Error("bad_scope");
    this.atomic(()=>{
      if(hide){
        this.run("INSERT OR IGNORE INTO privacy VALUES(?)",k);
        // A pause never silently uploads speech withheld by the user. A pending
        // deletion still goes through. Already submitted requests cannot be recalled.
        const filter=kind==="global"?"1=1":kind==="session"?"stream=?":"project IN (?,?)";
        const args=kind==="global"?[]:kind==="session"?[k]:[k,this.projectKey()];
        this.run("UPDATE sources SET v=json_set(v,'$.hidden',1) WHERE "+filter+
          " AND k IN(SELECT source FROM deliveries WHERE body IS NOT NULL AND operation='upsert')",...args);
        this.run("UPDATE deliveries SET state='withheld',body=NULL,bytes=0,lease=NULL WHERE operation='upsert' AND body IS NOT NULL AND source IN(SELECT k FROM sources WHERE "+filter+")",...args);
      }else this.run("DELETE FROM privacy WHERE k=?",k);
      if(kind==="project")this.set("paused_project:"+k,hide?true:undefined);
      this.set("privacy_epoch",1+(this.get("privacy_epoch")||0));
      this.tick(hide?"privacy_on":"privacy_off");
    });
  }
  block(reason:Block){this.atomic(()=>{this.set("blocked",reason);this.tick(reason)})}
  authorize(epoch:number) {
    if(!Number.isSafeInteger(epoch)||epoch<0)throw Error("bad_input");
    return this.atomic(()=>{
      const old=this.get("capture_epoch")??0;
      if(epoch<old)throw Error("authorization_required");
      let withheld=0;
      if(epoch!==old) {
        // No old body can be signed into a new grant generation. Keep the
        // source hashes to suppress a late duplicate callback after restart.
        withheld=this.run(`UPDATE deliveries SET state='withheld',error='capture_epoch_changed',
          body=NULL,bytes=0,lease=NULL WHERE body IS NOT NULL`).changes;
        // Stop even a partially staged erasure at the authorization boundary.
        // Preserve the fence and ID-only intent. No unsent body is re-signed.
        this.run("UPDATE erased SET pending_thread='' WHERE pending_thread IS NOT NULL");
        this.run("UPDATE withdrawals SET renew=0 WHERE renew=1");
        this.set("capture_epoch",epoch);
        this.set("privacy_epoch",1+(this.get("privacy_epoch")||0));
        this.tick("grant_changed");
      }
      this.set("blocked",undefined);
      return {withheld};
    });
  }
  flag(session:string,source:string,reason:string){
    if(!/^[a-z_]{1,48}$/.test(reason))throw Error("bad_kind");
    const changed=this.run("INSERT OR IGNORE INTO quarantine(k,reason,created) VALUES (?,?,?)",
      keyOf(session,source),reason,Date.now()).changes;
    if(changed){
      this.tick("quarantine_opened");
      this.run("DELETE FROM quarantine WHERE sequence<=(SELECT MAX(sequence)-512 FROM quarantine)");
    }
  }
  resolve(session:string,source:string){
    if(this.run("DELETE FROM quarantine WHERE k=?",keyOf(session,source)).changes)this.tick("quarantine_resolved");
  }
  reserve(session:string,turn:string){
    return this.run("INSERT OR IGNORE INTO turns VALUES(?,?)",keyOf("turn",session,turn),Date.now()).changes===1;
  }
  private replySource(session:string,turn:string){
    const key=keyOf(session,turn);
    const v=this.get("answer:"+key)??this.get("parent:"+key);
    return typeof v==="string"?{id:v}:v;
  }
  replyParent(session:string,turn:string):string|undefined{
    return this.replySource(session,turn)?.id;
  }

  capture(s:Speech,project=""):Outcome {
    return this.atomic(()=>{
      const result=this.put(s,project);
      if(result==="quarantined"&&bounded(s?.session)&&bounded(s?.source))this.flag(s.session,s.source,"invalid_message");
      if(result==="captured")this.resolve(s.session,s.source);
      this.tick(result);
      return result;
    });
  }
  forgetSession(session:string) {
    if(!bounded(session))throw Error("bad_input");
    this.atomic(()=>{
      this.privacy("session",session,true);
      const stream=this.stream(session);
      // Empty thread indicates a withdrawal that needs explicit renewal.
      this.run("INSERT OR REPLACE INTO erased VALUES(?,?)",stream,this.get("blocked")?"":this.thread(session));
      if(!this.get("blocked")){
        this.run(`UPDATE withdrawals SET renew=1 WHERE stream=? AND NOT EXISTS(
          SELECT 1 FROM deliveries d WHERE d.id=withdrawals.id AND d.state='pending')`,stream);
      }
    });
    this.planDeletes();
  }
  private planDeletes(){
    // Keep the fence through interrupted batches. The Connect thread is
    // already a hash. Only a legacy endpoint needs the original identifier.
    this.atomic(()=>{
      if(this.get("blocked"))return;
      const r=this.one("SELECT * FROM erased WHERE pending_thread<>'' LIMIT 1");
      if(!r)return;
      const rows=this.db.query(`SELECT k,v FROM sources s WHERE stream=? AND
        (json_array_length(v,'$.parts')>0 OR EXISTS(SELECT 1 FROM withdrawals w WHERE w.source=s.k AND w.renew=1))
        LIMIT 32`).all(r.stream) as any[];
      let more=false;
      for(const item of rows){
        const state:RecordState=JSON.parse(item.v);
        const renewed=this.db.query("SELECT id FROM withdrawals WHERE source=? AND renew=1 LIMIT 24").all(item.k) as {id:string}[];
        more ||= renewed.length===24;
        const result=this.put({source:item.k,session:r.pending_thread,text:"",operation:"delete",producer:state.producer,
          occurred_at:state.occurred_at,peer:state.peer,revision:Math.max(state.external||0,state.revision+1)},"",
          {key:item.k,stream:r.stream,thread:r.pending_thread,renewed:renewed.map(x=>x.id)});
        if(result!=="captured"){
          if(result!=="backpressure")this.run("UPDATE erased SET pending_thread='' WHERE stream=?",r.stream);
          this.tick("erase_pending");return;
        }
      }
      if(!more&&rows.length<32)this.run("UPDATE erased SET pending_thread=NULL WHERE stream=?",r.stream);
    });
  }
  private put(s:Speech,project:string,plan?:{key:string;stream:string;thread:string;renewed:string[]}):Outcome {
    if(!s || project!==""&&!bounded(project,4096)|| !plan&&Object.keys(s).some(k=>!speechFields.includes(k)) ||
       !bounded(s.session) || !bounded(s.source) || !["owner_input","peer_message","assistant_reply"].includes(s.producer)
       || (s.reply_to!==undefined && (s.producer!=="assistant_reply" || !bounded(s.reply_to)))
       || (s.producer==="peer_message"?!bounded(s.peer):s.peer!==undefined)
       || s.operation!==undefined && !["upsert","delete"].includes(s.operation)
       || s.visibility!==undefined && !["private","shared"].includes(s.visibility)
       || s.revision!==undefined && (!Number.isSafeInteger(s.revision)||s.revision<=0||s.revision>2147483647)
       || typeof s.text!=="string" || s.text.length>2_000_000 || !bounded(s.occurred_at,40)
       || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(s.occurred_at) || !Number.isFinite(Date.parse(s.occurred_at))
       || new Date(s.occurred_at).toISOString().slice(0,19)!==s.occurred_at.slice(0,19))
      return "quarantined";
    const k=plan?.key||this.identity(s),stream=plan?.stream||this.stream(s.session),p=this.projectKey(project);
    const prev=this.one("SELECT * FROM sources WHERE k=?",k);
    const c=this.cred;
    const del=s.operation==="delete";
    const parent=s.reply_to?this.replySource(s.session,s.reply_to):undefined;
    const reply=s.reply_to?keyOf(s.session,s.reply_to):undefined;
    if(!del&&(prev&&prev.project!==p||parent?.project&&parent.project!==p))return "quarantined";
    const state:RecordState=prev?JSON.parse(prev.v):{revision:0,parts:[],serial:0,occurred_at:new Date(s.occurred_at).toISOString(),
      context:parent?.id,reply,
      producer:s.producer,peer:s.peer?sha256(s.peer):undefined,visibility:s.visibility==="shared"&&c.sharing!=="private"&&s.producer==="owner_input"?"shared":"private"};
    if(state.producer!==s.producer || state.peer!==(plan?s.peer:s.peer?sha256(s.peer):undefined))return "quarantined";
    // The original reply is bound to the same host turn even if no memory
    // was placed. Do not present a later informed response as independent.
    if(!del&&(state.reply!==reply||state.context!==parent?.id))return "quarantined";
    if(state.deleted && !del || state.external!==undefined && (s.revision??0)<state.external)return "stale";
    const save=()=>this.run("INSERT OR REPLACE INTO sources VALUES(?,?,?,?)",k,stream,prev?.project??p,JSON.stringify(state));
    if(!del && (state.hidden || this.disabled(s.session,project) || this.get("blocked"))){
      state.hidden=true;save();
      this.run("UPDATE deliveries SET state='withheld',body=NULL,bytes=0,lease=NULL WHERE operation='upsert' AND body IS NOT NULL AND source=?",k);
      return this.get("blocked")?"blocked":"private";
    }
    if(!del && machineText(s.text))return "ignored";
    // Every shared revision needs its own positive choice. A later edit
    // cannot widen a source after its audience has narrowed.
    if(!del && s.visibility!=="shared")state.visibility="private";
    const text=del?"":scrub(s.text);
    const digest=keyOf(del?"delete":"upsert",text,state.visibility);
    if(plan?.renewed.length)state.parts=[...new Set([...state.parts,...plan.renewed])];
    // A native revision can advance even if its exposed text is unchanged.
    // Send that ordering information so a delayed edit on another device
    // cannot win. The service reuses the original evidence and job.
    if(!plan&&state.digest===digest&&(!c.protocol||del||s.revision===undefined||s.revision<=state.revision)){
      if(s.revision!==undefined&&state.external!==s.revision){state.external=s.revision;save()}
      return "duplicate";
    }
    if(!del && s.revision!==undefined && s.revision===state.external)return "quarantined";
    const chunks:string[]=[];
    for(let i=0;i<text.length;){
      let end=Math.min(i+PART,text.length);
      if(end<text.length && /[\ud800-\udbff]/.test(text[end-1]!))end--;
      chunks.push(text.slice(i,end));i=end;
    }
    const base=c.protocol?k:[c.client_id,c.agent_id,s.session,s.source].join(":");
    const at=new Date().toISOString();
    state.revision=Math.max(state.revision+1,s.revision||0);
    state.external=s.revision??state.external;
    state.digest=digest;
    state.deleted=del;
    // Keep one permanent head. For additional Connect pieces, assign a
    // deterministic serial per revision, including after a reinstall. Never
    // recycle a serial a different observer may already have withdrawn.
    const live=chunks.map((_,i)=>c.protocol
      ?base+":part:"+(i===0?0:(state.revision-1)*64+i)
      :state.parts[i]??base+":part:"+state.serial++);
    const retired=state.parts.filter(id=>!live.includes(id));
    if(!live.length&&!retired.length)retired.push(base+":part:0");
    const items=[];
    for(const [i,id] of [...live,...retired].entries()){
      const deleting=i>=live.length;
      const common={client_id:c.client_id,agent_id:c.agent_id,event_id:id,thread_id:plan?.thread??this.thread(s.session),revision:state.revision,
        occurred_at:state.occurred_at,observed_at:at,operation:deleting?"delete":"upsert",content:chunks[i]??""};
      const body=canonical(c.protocol?{...common,protocol:c.protocol,capture_epoch:this.get("capture_epoch")??0,
        producer:s.producer,peer_id:state.peer,visibility:state.visibility,context_id:deleting?undefined:state.context}:
        {...common,role:s.producer==="owner_input"?"user":s.producer==="assistant_reply"?"assistant":"inter_agent",
          author_id:s.producer==="owner_input"?"alex":s.producer==="assistant_reply"?"agent:"+c.agent_id:"peer:"+state.peer,
          evidence_root_ids:[id],metadata:{source:c.client_id,visibility:"private"}});
      items.push({id,body,operation:common.operation,bytes:Buffer.byteLength(body)});
    }
    state.parts=live;
    const load=this.one("SELECT * FROM spool_size");
    // A prior shrink may still have tombstones in the queue. Discount only
    // the rows replaced by this edit. Retired part IDs are never reused.
    const old=this.one("SELECT COUNT(*) n,COALESCE(sum(bytes),0) bytes FROM deliveries WHERE body IS NOT NULL AND id IN ("+
      items.map(()=>"?").join(",")+")",...items.map(x=>x.id));
    if(load.n-old.n+items.length>MAX_PENDING+(del?256:0)|| load.bytes-old.bytes+items.reduce((n,x)=>n+x.bytes,0)>MAX_BYTES+(del?1048576:0))
      return "backpressure";
    save();
    for(const row of items){
      if(row.operation==="delete")this.run("INSERT OR REPLACE INTO withdrawals(id,source,stream) VALUES(?,?,?)",row.id,k,stream);
      this.run("DELETE FROM deliveries WHERE id=?",row.id);
      this.run(`INSERT INTO deliveries(source,id,revision,operation,stream,body,integrity,bytes,created,state)
        VALUES(?,?,?,?,?,?,?,?,?,'pending')`,k,row.id,state.revision,row.operation,stream,row.body,sha256(row.body),row.bytes,Date.now());
    }
    return "captured";
  }
  private claim():Row|undefined {
    return this.atomic(()=>{
      if(this.get("blocked"))return;
      const at=Date.now();
      if(this.get("retry_until")>at)return;
      // A deadline can pass between two requests of the same flush. Check
      // under the claim lock, using the latest policy from any other writer.
      this.expireDue(at);
      const row=this.one(`SELECT * FROM deliveries d INDEXED BY delivery_priority WHERE state='pending'
        AND next_at<=? AND lease_until<=? AND ${readyStream}
        ORDER BY operation='delete' DESC, sequence LIMIT 1`,at,at);
      if(row){
        row.lease=crypto.randomUUID();
        this.run("UPDATE deliveries SET lease=?,lease_until=? WHERE sequence=?",row.lease,at+15000,row.sequence);
        return row;
      }
    });
  }
  private complete(row:Row,h:Http){
    return this.atomic(()=>{
      if(!this.one("SELECT 1 FROM deliveries WHERE sequence=? AND lease=?",row.sequence,row.lease))return "superseded";
      let state:string, next=0, error=h.code||"invalid_receipt",job=null;
      const attempts=row.attempts+1;
      if(receipt(row,h)){
        state=h.data.status==="stale"?"stale":"delivered";
        error="";job=h.data.job_id;
      }else if(h.status===401||h.status===403){
        state="blocked";error=h.status===401?"auth_lost":"grant_denied";
        this.block(h.status===401?"auth_lost":"grant_denied");
      }else if(h.status===400 && h.code==="automatic_status_notification")state="skipped";
      else if([400,404,405,409,410,413,415,422].includes(h.status)&&!h.retryable)state="rejected";
      else if(h.code==="corrupt_body"||attempts>=12)state="quarantined";
      else{
        state="pending";
        const backoff=Math.min(3600000,1000*2**(attempts-1))*(1+Math.random()/2);
        next=Date.now()+Math.ceil(Math.max(backoff,h.retryAfter||0));
      }
      if(h.status===429 || h.status===503&&h.retryAfter){
        if(h.status===429)error="rate_limited";
        // All uploaders on the same credential share the server's window.
        // Retention, recall and local capture stay independent.
        const until=Math.max(this.get("retry_until")||0,next,Date.now()+(h.retryAfter||0));
        this.set("retry_until",until);
      }
      const purge=["skipped","delivered","stale","rejected"].includes(state);
      this.run(`UPDATE deliveries SET attempts=?,next_at=?,lease=NULL,lease_until=0,state=?,job=?,error=?,
        body=CASE WHEN ? THEN NULL ELSE body END,bytes=CASE WHEN ? THEN 0 ELSE bytes END WHERE sequence=?`,
        attempts,next,state,job,error||null,+purge,+purge,row.sequence);
      this.tick(state==="pending"?"retry":state);
      if(state==="delivered"&&row.operation==="delete"){
        this.tick("withdrawn");
        this.run("DELETE FROM withdrawals WHERE id=?",row.id);
      }
      if(state==="delivered"&&job){
        this.tick("accepted");
        this.set("last_job",job);
        const producer=JSON.parse(row.body).producer;
        if(["owner_input","assistant_reply","peer_message"].includes(producer))
          this.set("last_job:"+producer,job);
      }
      return state;
    });
  }
  async flush(ms=1500,limit=64) {
    const end=performance.now()+Math.min(30000,ms);
    this.maintainIfDue();
    if(this.get("blocked"))return 0;
    this.planDeletes();
    if(!this.cred.protocol){
      // Do not hand an opted-in legacy private event to an old service
      // that would ignore its private-only visibility flag.
      const c=this.cred,h=await request(c,"/v1/memory/connector",Math.max(1,Math.min(ms,700)));
      if(h.data?.capture!=="legacy"||h.data.protocol!=="atlas-connect-v1"||h.data.agent_id!==c.agent_id){
        if(h.status===401||h.status===403)this.block(h.status===401?"auth_lost":"grant_denied");
        this.tick("legacy_unavailable");return 0;
      }
    }
    let delivered=0;
    for(let i=0;i<Math.min(512,limit)&&performance.now()<end-5;i++){
      const row=this.claim();if(!row)break;
      // Transport retries are identical bytes. A second observer may have
      // another observed_at for the same source revision. Leave semantic
      // deduplication and conflict detection to the authority in that case.
      const key="atlas:"+keyOf(this.cred.agent_id,this.cred.client_id,row.id,row.revision,row.integrity);
      const h=row.body && sha256(row.body)===row.integrity
        ?await request(this.cred,"/v1/events",Math.max(1,Math.min(4000,end-performance.now())),row.body,key)
        :{status:0,code:"corrupt_body"};
      const state=this.complete(row,h);
      if(state==="delivered")delivered++;
      if(state==="pending"||state==="blocked")break;
    }
    return delivered;
  }
  /** Manual, scoped retry after operator inspection. No implicit replay on rotation. */
  release(sequence:number){
    return this.atomic(()=>{
      if(!Number.isSafeInteger(sequence)||sequence<=0||this.get("blocked"))throw Error("retry_denied");
      const row=this.one("SELECT body,integrity FROM deliveries WHERE sequence=? AND state IN ('quarantined','blocked')",sequence);
      if(!row?.body||sha256(row.body)!==row.integrity)return 0;
      this.tick("retry_released");
      return this.run("UPDATE deliveries SET next_at=0,attempts=0,state='pending',error=NULL WHERE sequence=?",sequence).changes;
    });
  }
  private get retentionDays():number{return this.get("retention_days")??30}
  private expireDue(now:number){
    const days=this.retentionDays;
    if(this.one("SELECT 1 FROM deliveries WHERE body IS NOT NULL AND created<=? LIMIT 1",now-retention(days)))
      this.maintain();
  }
  private maintainIfDue(){
    const now=Date.now();
    if(now-this.lastMaintenance>=60000 || now<this.lastMaintenance)this.maintain();
    else this.expireDue(now);
  }
  maintain(days?:number){
    const now=Date.now();
    this.atomic(()=>{
      const before=now-retention(days??this.retentionDays);
      const n=this.run("UPDATE deliveries SET body=NULL,bytes=0,state='expired',lease=NULL,error='expired' WHERE body IS NOT NULL AND created<=?",before).changes;
      if(n)this.tick("retention_expired");
      this.run("DELETE FROM deliveries WHERE created<? AND body IS NULL AND state IN('delivered','stale','withheld','skipped')",before);
      this.run("DELETE FROM receipts WHERE created<?",before/1000);
      this.run("DELETE FROM quarantine WHERE created<?",before);
      this.run("DELETE FROM turns WHERE created<?",before);
      if(this.get("retry_until")<=now)this.set("retry_until",undefined);
      // Expire the ability to use a packet independently of its provenance.
      // A delayed callback must never turn a reply into a new, independent
      // source just because the short-lived placement receipt has expired.
      this.run(`INSERT OR IGNORE INTO local_state(k,v)
        SELECT 'parent:'||substr(k,8),json_object('id',json_extract(v,'$.id'),'project',json_extract(v,'$.project')) FROM local_state
        WHERE k GLOB 'answer:*' AND json_extract(v,'$.expires')<?`,now);
      this.run("DELETE FROM local_state WHERE (k GLOB 'ticket:*' OR k GLOB 'active:*' OR k GLOB 'answer:*') AND json_extract(v,'$.expires')<?",now);
      this.run("DELETE FROM deliveries WHERE sequence IN (SELECT sequence FROM deliveries WHERE body IS NULL ORDER BY sequence DESC LIMIT -1 OFFSET 8192)");
    });
    this.lastMaintenance=now;
  }
  status(){
    this.maintainIfDue();
    const counts=this.db.query("SELECT state,COUNT(*) n FROM deliveries GROUP BY state").all() as any[];
    const activity=this.db.query("SELECT * FROM activity").all() as any[];
    const oldest=this.one("SELECT MIN(created) AS at FROM deliveries WHERE body IS NOT NULL").at;
    const problems=this.db.query(`SELECT sequence,state,attempts,next_at,error FROM deliveries WHERE error IS NOT NULL
      AND state NOT IN('withheld','skipped') ORDER BY sequence DESC LIMIT 16`).all();
    const due=this.one(`SELECT MIN(max(next_at,lease_until)) due FROM deliveries d WHERE state='pending' AND ${readyStream}`).due;
    const retryUntil=this.get("retry_until")||0;
    const lastSignal=activity.filter(x=>["captured","delivered","recall","emitted","injected","placed",
      "unattested","quarantined","duplicate","recall_failure","backpressure","retry"].includes(x.kind)||x.kind.startsWith("skip_"))
      .reduce((latest,x)=>Math.max(latest,x.last_at),0);
    const signal=this.get("blocked")?"blocked":this.disabled("")?"paused":!lastSignal?"unseen":
      lastSignal<Date.now()-DAY?"quiet":lastSignal>Date.now()+120000?"clock_skew":"recent";
    return {outbox:Object.fromEntries(counts.map(x=>[x.state,x.n])) as Record<string,number>,oldest_ms:oldest==null?null:Math.max(0,Date.now()-oldest),
      signal,last_signal_at:lastSignal||null,
      retention_days:this.retentionDays,next_expiry_at:oldest==null?null:oldest+retention(this.retentionDays),
      next_at:due==null?null:Math.max(due,retryUntil),retry_until:retryUntil>Date.now()?retryUntil:null,
      activity:Object.fromEntries(activity.map(x=>[x.kind,{n:x.n,last_at:x.last_at}])),blocked:this.get("blocked")??null,
      paused:this.disabled(""),project_required:this.projectRequired(),private_scopes:this.one("SELECT COUNT(*) n FROM privacy").n,problems,
      legacy_detected:this.legacyDetected,legacy_pending:this.legacyDetected?null:0,
      pending_erasures:this.one("SELECT COUNT(*) n FROM erased WHERE pending_thread<>''").n,
      unconfirmed_erasures:this.one("SELECT COUNT(*) n FROM erased WHERE pending_thread=''").n,
      pending_deletions:this.one("SELECT COUNT(*) n FROM withdrawals").n,
      unconfirmed_deletions:this.one(`SELECT COUNT(*) n FROM withdrawals w WHERE w.renew=0
        AND NOT EXISTS(SELECT 1 FROM deliveries d WHERE d.id=w.id AND d.state='pending')`).n,
      spool:this.one("SELECT * FROM spool_size"),
      quarantined:this.one("SELECT COUNT(*) n FROM quarantine").n,
      quarantine:this.db.query("SELECT sequence,reason,created FROM quarantine ORDER BY sequence DESC LIMIT 16").all()};
  }
}
