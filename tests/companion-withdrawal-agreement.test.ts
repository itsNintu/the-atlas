import {expect,test} from "bun:test";
import {hash} from "../src/store.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Authored outcomes exercise the actual completion path. A shared
// assertion models an older publication. New captures stay private.
type Route="episode"|"shared"|"omitted";
const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const request={predicate:"support_preference"};
function history(route:Route) {
  const f=companionFixture(":memory:",{
    async embed(){return {model:"disabled",vectors:[]}},
    async curate({event}){
      if (route==="omitted") return {decisions:[]};
      const shared=route==="shared";
      return {decisions:[{
        kind:shared?"assertion":"episode",subject:shared?"Alex":"Speaker",
        predicate:shared?"takes_back":"support_preference",
        scope:shared?"business:alex":"agent:wren",object:shared?"a prior request":event.content,
        confidence:.9,importance:.6,object_entity:false,valid_from:event.occurred_at,valid_to:null,
        evidence_event_ids:[event.event_id],
      }]};
    }
  });
  const read=async(query:string,day=9)=>
    (await f.state(query,at(day),owner)).response.preference?.source.event_id;
  const stop=async(text:string,legacy=false)=>{
    expect(parseSupport(text,"wren")?.withdrawn).toBe(true);
    const job=f.event("stop",text,at(3)).job_id!;
    if (route==="shared") f.store.run(`UPDATE memory_event_controls SET visibility='shared'
      WHERE event_pk=(SELECT event_pk FROM memory_jobs WHERE id=?)`,job);
    expect(await f.worker.runOnce()).toBe(true);
    const {status,event_pk}=f.store.one("SELECT status,event_pk FROM memory_jobs WHERE id=?",job);
    expect(status).toBe("succeeded");
    expect(f.store.one("SELECT count(*) AS n FROM memory_supports WHERE event_pk=?",event_pk).n)
      .toBe(route==="omitted"?0:1);
    if (legacy) {
      // Earlier versions lost the subject of "I ask how X works".
      const parts=[...(route==="shared"?[]:["private"]),event_pk,JSON.stringify(["explanation",""])];
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",
        hash(JSON.stringify(parts)),event_pk);
    }
    expect(f.store.one("SELECT count(*) AS n FROM memory_preference_sources WHERE event_pk=? AND withdrawal_key IS NOT NULL",event_pk).n).toBe(1);
  };
  const retain=()=>{
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
  };
  return {...f,read,stop,retain};
}

for (const route of ["episode","shared","omitted"] as const) {
  for (const legacy of [false,true]) {
    test("an explanation withdrawal checks every eligible subject ("+route+", "+(legacy?"earlier":"current")+")",async()=>{
      const f=history(route);
      try {
        const engines="When you explain engines, use plain words.";
        const first="How does an engine work?",second="How does a camera work?";
        f.seed("engine",at(1),engines,request);
        f.seed("camera",at(2),"When you explain cameras, use plain words.",request);
        f.seed("work",at(2),"When I ask for feedback on photographs, be gentle.",request);
        expect(await f.read(first)).toBe("engine");
        expect(await f.read(second)).toBe("camera");
        await f.stop(legacy?"I withdraw my request for when I ask how an engine works.":
          "I withdraw my request for when you explain things.",legacy);
        expect(await f.read(first,2)).toBe("engine");
        expect(await f.read(first)).toBeUndefined();
        expect(await f.read(second)).toBeUndefined();
        f.retain();
        expect(await f.read(first)).toBeUndefined();
        expect(await f.read(second)).toBeUndefined();
        expect(await f.read("What do you think about my photograph?")).toBe("work");
        f.seed("renewal",at(5),engines,request);
        expect(await f.read(first)).toBe("renewal");
        expect(await f.read(second)).toBeUndefined();
        f.remove("renewal");
        expect(await f.read(first)).toBeUndefined();
        f.remove("stop");
        expect(await f.read(first)).toBe("engine");
        expect(await f.read(second)).toBe("camera");
      } finally {f.store.close()}
    });
  }

  for (const [subject,retired,query] of [
    ["draft emails","draft email","What do you think about my draft email?"],
    ["messages","draft email","How does my draft email sound?"],
    ["draft replies","draft reply",'Here is my draft reply. "No thanks." Is that too much?'],
  ]) {
    test("a request about "+subject+" honors a "+retired+" withdrawal ("+route+")",async()=>{
      const f=history(route);
      try {
        f.seed("draft",at(1),"When I ask for feedback on "+subject+", be gentle.",request);
        f.seed("other",at(2),"When I ask for feedback on poems, give me your honest opinion.",request);
        expect(await f.read(query)).toBe("draft");
        await f.stop("I withdraw my request for when I ask for feedback on "+retired+".");
        expect(await f.read(query)).toBeUndefined();
        f.retain();
        expect(await f.read(query)).toBeUndefined();
        expect(await f.read("What do you think of my poem?")).toBe("other");
        f.seed("renew",at(5),"When I ask for feedback on "+retired+", be gentle.",request);
        expect(await f.read(query)).toBe("renew");
        f.remove("renew");
        expect(await f.read(query)).toBeUndefined();
        f.remove("stop");
        expect(await f.read(query)).toBe("draft");
      } finally {f.store.close()}
    });
  }
}

for (const route of ["episode","shared","omitted","stored"] as const) {
  test("a whole withdrawal wins a tie without vetoing a different later request ("+route+")",async()=>{
    const f=history(route==="stored"?"episode":route);
    try {
      const when="when I'm nervous";
      f.seed("old",at(3),"Please listen first "+when+".",request);
      const withdrawal="I withdraw my request for "+when+".";
      if(route==="stored") f.seed("stop",at(3),withdrawal,request);
      else await f.stop(withdrawal);
      const query="I'm nervous.";
      expect(await f.read(query)).toBeUndefined();
      f.seed("new",at(4),"When I'm nervous, please give me practical advice.",request);
      expect(await f.read(query,3)).toBeUndefined();
      expect(await f.read(query)).toBe("new");
      f.retain();
      expect(await f.read(query)).toBe("new");
      f.remove("new");
      expect(await f.read(query)).toBeUndefined();
      f.remove("stop");
      expect(await f.read(query)).toBe("old");
    } finally {f.store.close()}
  });
}

// Each exception must also work without its original positive source.
// A direct statement can identify a subject for a veto only.
const situations=[
  ["I'm worried","I'm worried about Dad",[
    "I'm very anxious about my father.","I've been worried about Dad.",
    "I feel quite nervous about Dad.","I just feel worried about Dad.",
    "I'm worried about my father this morning.","I've got butterflies about Dad.",
  ],["I'm very anxious about my mother.","I'm nervous about my father's boss."]],
  ["I'm nervous","I'm nervous about a job interview",[
    "I'm nervous about my job interview tomorrow.","I'm a bit nervous about my job interview.",
    "I'm nervous about my job interview next week.",
  ],["I'm nervous about my next job interview.","I'm nervous about my driving test tomorrow."]],
  ["I'm upset","I'm upset about Dad",[
    "I'm worried about my father.","I'm very angry with Dad.","I'm still grieving for Dad.","I'm sad about Dad.",
  ],["I'm nervous about my mom.","I'm very angry with my brother."]],
  ["I'm upset","I'm upset after a fight with my sister",[
    "My sister and I had a fight. I'm upset.","I had a fight with my sister. I'm upset.",
    "I'm upset. I had a fight with my sister.",
  ],["My brother and I had a fight. I'm upset.","I had a fight with my older sister. I'm upset.",
    "My sister and I had an argument. I'm upset.","My sister and I had a fight. I'm upset about work."]],
  ["I'm angry","I'm furious with Jun",[
    "I'm very angry with Jun.","I feel so mad at Jun.","I'm mad with Jun because of the mess.",
    "I'm furious with my friend Jun.","I'm furious with Jun all over again tonight.",
    "I'm mad at Jun once again.","I'm still angry with Jun again this evening.",
    "I'm furious with Jun all over again. I know she fixed it. I'm furious anyway.",
  ],["I'm very angry with June.","I'm furious with Jun's roommate.","I'm mad at Pat because of Jun.",
    "I'm mad at Jun's coach again today.","I'm angry with Sam all over again because of Jun.",
    "I'm furious with Jun Lee all over again tonight.",
    "I'm very angry with Jun. I'm furious with Pat.","I'm angry with Jun. I'm furious with Pat."]],
  ["I'm sad","I'm sad about the concert",[
    "I'm very sad about the concert.","I am feeling really sad about the concert.",
    "I'm upset about the concert.","I have been upset about the concert.",
  ],["I'm very sad about the lecture.","I'm upset about the lecture."]],
  ["I'm nervous","I'm nervous before performing",[
    "I'm feeling nervous backstage.","I'm nervous about my recital.",
  ],["I'm very nervous about the exams."]],
] as const;

for (const route of ["episode","shared","omitted"] as const) {
  for (const [broad,subject,affected,other] of situations) {
    test("an emotional exception follows the current subject ("+route+", "+subject+")",async()=>{
      const f=history(route);
      try {
        const all=async(id:string|undefined)=>{
          for (const query of affected) expect(await f.read(query),query).toBe(id);
          for (const query of other) expect(await f.read(query),query).toBe("wide");
        };
        const general="When "+broad+", please listen first.";
        const specific="When "+subject+", please listen first.";
        f.seed("wide",at(1),general,request);
        f.seed("narrow",at(2),specific,request);
        await all("narrow");
        f.remove("narrow");
        await all("wide");
        await f.stop("I withdraw my request for listening when "+subject+".");
        await all(undefined);
        f.retain();
        f.seed("repeat",at(4),general,request);
        for (const query of affected) expect(await f.read(query),query).toBeUndefined();
        for (const query of other) expect(await f.read(query),query).toBe("repeat");
        f.seed("renew",at(5),specific,request);
        for (const query of affected) expect(await f.read(query),query).toBe("renew");
        f.remove("renew");
        expect(await f.read(affected[0])).toBeUndefined();
        f.remove("stop");
        expect(await f.read(affected[0])).toBe("repeat");
      } finally {f.store.close()}
    });
  }
}

test("a named emotional request and its veto recognize the same direct reports",()=>{
  const moods=[["worried about","very anxious about"],["angry with","absolutely furious with"],
    ["grieving for","really grieving for"],["sad about","so sad about"],["upset about","just upset about"]];
  const subjects=moods.flatMap(([mood,variant])=>["Sam","João","O'Neill","李","Anne-Marie","my dad"].map(person=>({
    rule:parseSupport("When I'm "+mood+" "+person+", please listen first.")!,
    queries:["I'm "+mood+" "+person+".","I feel "+variant+" "+person+" today.","I've been "+mood+" "+person+".",
      "I'm "+mood+" "+person+" all over again tonight.",
      ...(mood==="upset about" ? ["I get upset about "+person+"."] : [])],
  })));
  for (const {queries} of subjects) for (const query of queries) {
    const turn=responseTurn(query);
    const scopes=new Set(currentSupportConditions(query,"wren")?.map(supportScope));
    for (const {rule} of subjects) {
      const scope=supportScope(rule);
      expect(scopes.has(scope),query+" "+scope).toBe(supportMatch(rule,query,turn,[],"wren")>0);
    }
  }
});
