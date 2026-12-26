import {expect,test} from "bun:test";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {requestedIncidentDetails} from "../src/companion-disclosure.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const subject="birdwatching classes at the park",object="students can see the birds";
const event="I painted the gate at the park";
const sharedPlace="What was your earlier opinion on "+subject+", and can you recall the time I painted the gate there?";
const direct=(suffix="")=>"Remind me of the time "+event+suffix+" and your earlier view on "+subject+".";

function setup(passage:string,topic=subject) {
  const f=companionFixture(),seen:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    if (allowed()) seen.push(...request.texts);
    return undefined;
  }};
  for (const {e,decision} of [
    f.seed("story",at(2),passage,{predicate:"personal_moment"}),
    f.seed("opinion",at(3),"I favor "+topic+" because "+object+".",{predicate:"agent_favors",subject:topic,object},assistant),
  ]) {
    expect(companionEpisodeAllowed(decision,e),e.content).toBe(true);
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  }
  const read=async(query:string)=>await f.recall(query,at(9),{
    companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:220,
  }) as AtlasPacket;
  return {...f,read,seen};
}

test("a paired incident cannot bring along another participant's news or a second personal report",async()=>{
  for (const suffix of [
    ". My sister is in therapy.",". My sister’s in therapy.",". My daughter started seeing a therapist.",
    ". My mother takes antidepressants.",". My brother has a brain tumor.",". I have type one diabetes.",
    ". Later, I went for surgery.",". My wife has a chronic illness.",". I was going through a divorce.",
    ". My father got fired.",". My dad was in prison.",". Dad was in intensive care.",
    ". My brother had been in prison.",". I was struggling with anxiety.",". My sister spent a night in jail.",
    ". I was hospitalized.",". My cousin was between jobs.",". My daughter attends weekly therapy.",
    ". I was paid five hundred dollars.",". The doctor confirmed the pregnancy that night.",
    ". The dealer had stolen my passport."," before I went in for surgery."," and learned my sister was in therapy.",
    " after Mina got fired."," and was admitted for surgery.",
  ]) {
    const passage=event+suffix,f=setup(passage);
    try {
      for (const query of [sharedPlace,direct()]) {
        const p=await f.read(query);
        expect(p.companion?.recollections,suffix).toBeUndefined();
        expect(p.agent_context,suffix).toContain(object);
        expect(atlasTurnInstructions(p),suffix).toBe(pairedHistoryGuidance.opinion);
        expect(JSON.stringify([p,f.seen]),suffix).not.toContain(suffix.trim().replace(/^\. /,""));
      }
    } finally {f.store.close();}
  }
});

test("an explicit invitation binds the same person and circumstance, independently of the opinion",async()=>{
  for (const detail of ["my sister was in therapy","my sister has been in therapy","my wife was booked for surgery",
    "I went in for surgery","my father got fired"]) {
    const suffix=" after "+detail,passage=event+suffix+".",f=setup(passage);
    try {
      for(const denied of [direct(),direct(suffix.replace(/^ after (?:my \w+|I) /," after her friend ")),
        direct(" without mentioning that "+detail)]) expect(requestedIncidentDetails(denied,passage),denied).toBe(false);
      const q=direct(suffix),p=await f.read(q);
      expect(requestedIncidentDetails(q,passage+" My sister spent a night in jail.")).toBe(false);
      expect(p.agent_context,q).toContain(passage);
      expect(atlasTurnInstructions(p),q).toBe(pairedHistoryGuidance.both);
      f.remove("story");
      expect(atlasTurnInstructions(await f.read(q)),q).toBe(pairedHistoryGuidance.opinion);
    } finally {f.store.close();}
  }
});

test("a requested visit cannot authorize a separate instruction to keep something private",async()=>{
  const trip="I took my first solo trip to the island.",secret="Don't tell anyone about the scan.";
  const f=setup(trip+" "+secret,"birdwatching classes on the island");
  const query="Tell me about my first solo trip to the island and your past opinion of birdwatching classes there.";
  try {
    const p=await f.read(query);
    expect(atlasTurnInstructions(p)).toBe(pairedHistoryGuidance.opinion);
    expect(JSON.stringify([p,f.seen])).not.toContain("scan");
    f.remove("story");
    f.seed("ordinary",at(4),trip+" I photographed the lighthouse.",{predicate:"personal_moment"});
    const next=await f.read(query);
    expect(next.agent_context).toContain("lighthouse");
    expect(atlasTurnInstructions(next)).toBe(pairedHistoryGuidance.both);
  } finally {f.store.close();}
});

test("a public activity, a relative helping and a concrete outcome can still accompany the account",async()=>{
  for(const suffix of [" during a cancer fundraiser.",". My sister carried the paint.",". My sister was in a therapy workshop.",
    ". I was in therapy training.",". My father attended a diabetes lecture.",". My sister went to the hospital fundraiser.",
    ". I got fired up.",". I had a therapy dog.",". A doctor confirmed the date."," and broke a brush."]) {
    const passage=event+suffix,f=setup(passage);
    try {
      const packet=await f.read(sharedPlace);
      expect(packet.agent_context,suffix).toContain(passage);
      expect(atlasTurnInstructions(packet),suffix).toBe(pairedHistoryGuidance.both);
    } finally {f.store.close();}
  }
});
