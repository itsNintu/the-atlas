import {expect, test} from "bun:test";
import {memoryGraph} from "../src/memory-graph.ts";
import {relatedEpisode, validGuestRole} from "../src/companion-contract.ts";
import {at, companionFixture} from "./companion-fixture.ts";

const visitor=(thread_id:string)=>({thread_id,author_id:"mcp:user:unknown"});
const fact=(predicate:string,object:string)=>({kind:"assertion" as const,subject:"guest_self",predicate,object});
test("a guest's profile is one role per thread even for two guests with the same name",async()=>{
  const f=companionFixture();
  try {
    const towns=["Kyoto","Accra","Warsaw"];
    const graph=(owner_view=false)=>memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(20),owner_view});
    for(const [i,town] of towns.entries()) {
      const speaker=visitor("thread-"+i);
      f.seed("name-"+i,at(1),"My name is Robin.",fact("name","Robin"),speaker);
      f.seed("home-"+i,at(2),"I live in "+town+".",fact("lives_in",town),speaker);
    }
    const current=graph();
    const profiles=current.nodes.filter(n=>n.label==="guest_self");
    expect(profiles).toHaveLength(3);
    expect(new Set(profiles.map(p=>p.id)).size).toBe(3);
    for(const p of profiles) {
      const edges=current.edges.filter(e=>e.source===p.id);
      expect(edges.map(e=>e.predicate).sort()).toEqual(["lives_in","name"]);
    }
    expect(JSON.stringify(current)).not.toContain("guest_self@");
    expect(graph(true).edges).toHaveLength(0);
    const read=(i:number)=>f.recall("Where do I live?",at(12),{thread_id:"thread-"+i,unverified_speaker:true,conversation_scope:"thread"});
    for(const [i,town] of towns.entries()) {
      const packet=await read(i);
      expect(packet.memories.map(m=>m.object)).toEqual([town]);
      expect(packet.context).not.toContain("guest_self");
    }
    for(const key of ["name-1","home-1"]) f.event(key,"",at(14),{...visitor("thread-1"),operation:"delete",revision:2});
    expect(graph().nodes.filter(n=>n.label==="guest_self")).toHaveLength(2);
    expect((await read(1)).memories).toEqual([]);
    expect((await read(0)).context).toContain("Kyoto");
    expect((await read(2)).context).toContain("Warsaw");
  } finally {f.store.close();}
});

test("names stay literal and the guest role cannot enter identity or alias updates",()=>{
  const f=companionFixture();
  try {
    const {e,decision}=f.seed("name",at(1),"My name is Robin.",fact("name","Robin"),visitor("thread-a"));
    expect(validGuestRole(decision,e)).toBe(true);
    const aliases=[{canonical:"Robin",aliases:["guest_self"]}];
    for(const change of [{object_entity:true},{entity_aliases:aliases},{subject:"Robin",entity_aliases:aliases},
      {subject:"Robin",object:"guest_self",object_entity:true},{scope:"user:alex"}]){
      expect(validGuestRole({...decision,...change},e)).toBe(false);
      expect(()=>f.worker.validate([{...decision,...change}],e,["agent:wren","user:alex"],[]))
        .toThrow(/guest self-report/);
    }
    expect(validGuestRole(decision,{...e,author_id:"alex"})).toBe(false);
    expect(relatedEpisode(decision,{subject:"Robin",predicate:"name"},e)).toBe(false);
    expect(relatedEpisode(decision,{subject:"guest_self",predicate:"name"},e)).toBe(true);
  } finally {f.store.close();}
});

test("a guest label in a candidate does not establish who said the words",async()=>{
  const f=companionFixture();
  try {
    // Deliberately offer the same proposed claim on both sides. This
    // tests presentation of an imperfect decision, without a provider.
    const cases=[
      ["lives_in","Vilnius","I live in Vilnius. My sister lives in Oslo.","My sister lives in Vilnius and I live in Oslo."],
      ["lives_in","Ely","Where do I live? Ely, near the station.","I live in Ely in my novel."],
      ["name","Amir","Please call me Amir.","I'm Amir's new roommate."],
      ["name","Mây","My name is Mây.","My name is Mây. Oops, autocorrect! I meant May."],
      ["name","Rosa","Rosa is my first name.","I'm typing on behalf of my aunt. My name is Rosa."],
      ["prefers","ramen","I prefer ramen over fried rice.","I like ramen less than dumplings."],
      ["has_cat","Berry","I share a flat with my cat Berry.","My sister's cat Berry is already asleep."],
      ["has_dog","Nori","My puppy is called Nori.","My dog Nori passed away last year."],
      ["has_dog","Penny","I have a dog named Penny.","I have a stuffed dog named Penny."],
      ["works_at","Old Mill","I work at Old Mill.","I used to work at Old Mill."],
      ["works_on","the ferry timetable","I'm working on the ferry timetable.","I start work on the ferry timetable next year."],
      ["favorite_color","slate","My favorite color is slate.","Passing the phone to my cousin.\nMy favorite color is slate."],
      ["studies_at","Oak Park","I study at Oak Park.","I wish I could study at Oak Park."],
      ["plays","chess","I play chess on Fridays.","She wrote, “I play chess on Fridays.”"],
      ["occupation","pianist","I am a pianist.","I'm hoping to become a pianist someday."],
    ];
    for(const [i,[field,value,own,other]] of cases.entries()){
      for(const [n,line] of [own,other].entries()){
        const thread_id="profile-"+i+"-"+n;
        const claim=f.seed(thread_id,at(2),line,fact(field,value),visitor(thread_id));
        const read=()=>f.recall("What do you know about me?",at(12),{
          thread_id,unverified_speaker:true,session_start:true,conversation_scope:"thread",
        });
        const packet=await read();
        expect(packet.memories.map(m=>m.id),line).toEqual(n===0?[claim.id]:[]);
        if (n===0) expect(packet.context).toContain(value);
        else expect(packet.context).toBe("");
        f.event(thread_id,"",at(11),{...visitor(thread_id),operation:"delete",revision:2});
        expect((await read()).memories).toEqual([]);
      }
    }
  } finally {f.store.close();}
});
