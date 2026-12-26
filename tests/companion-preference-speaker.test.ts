import {expect,test} from "bun:test";
import {companionEpisodeAllowed,relatedEpisode} from "../src/companion-contract.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const original="Whenever I mention my sister, please ask whether I want company or suggestions.";
const request="I'm missing my sister tonight.";
const change=(listener:string)=>listener+", you can stop asking me to choose between company and ideas every time I mention my sister. Just listen first.";

test("only the addressed agent can accept or reconcile a standing change",async()=>{
  for(const listener of ["Wren","Sasha","Mom"]) {
    const f=companionFixture();
    try {
      const first=f.seed("initial",at(1),original,{predicate:"support_preference"});
      const second=f.seed("changed",at(3),change(listener),{predicate:"support_preference"});
      const older={predicate:"support_preference",subject:"Speaker",object:original,supports:[first.e]};
      expect(companionEpisodeAllowed(second.decision,second.e),listener).toBe(listener==="Wren");
      expect(relatedEpisode(second.decision,older,second.e),listener).toBe(listener==="Wren");
      const read=async()=>(await f.state(request,at(6),owner)).response.preference?.source.event_id;
      expect(await read()).toBe(listener==="Wren"?"changed":"initial");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read()).toBe(listener==="Wren"?"changed":"initial");
    } finally { f.store.close() }
  }
});

test("a message for another person cannot summon the owner's stored response",async()=>{
  const f=companionFixture();
  try {
    f.seed("first",at(1),"When I'm worried about my brother, offer a practical step.",{predicate:"support_preference"});
    const read=async(q:string)=>(await f.state(q,at(4),owner)).response.preference?.style;
    for (const q of ["Wren, I'm worried about my brother.","I'm worried about my brother, Wren.","I'm worried about my brother."])
      expect(await read(q),q).toBe("advise");
    for (const q of ["Mara, I'm worried about my brother.","I'm worried about my brother, Mara.",
      "Mum, I'm worried about my brother.","Hey Mara, I'm worried about my brother.","mara, I'm worried about my brother."])
      expect(await read(q),q).toBeUndefined();
  } finally { f.store.close() }
});
