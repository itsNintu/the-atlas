import {expect,test} from "bun:test";
import {eventAgreement,eventBinding,eventWords} from "../src/companion-bindings.ts";
import {directStatements} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

test("a named instructor must be tied to the event, owner and class in the question",async()=>{
  const f=companionFixture();
  try {
    const q="What was my sailing instructor's name when I tied that knot?";
    const opening="At my sailing lesson I tied a knot. ";
    const named="My instructor Inez tightened it.";
    const read=async (question=q,options={})=>{
      const p=await f.recall(question,at(8),{companion_details:true,unverified_speaker:false,...options});
      expect(p.memories).toEqual([]);
      return p.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    const others=[
      "At my climbing lesson I tied a knot. "+named,
      "At my sailing lesson Maya tied a knot. "+named,
      "At my sailing lesson I tied a knot chart. "+named,
      opening+"My climbing instructor Inez tightened it.",
      opening+"Her instructor Inez tightened it.",
      opening+"My instructor quickly tightened it.",
      opening+"My instructor Inez saw my life jacket and tightened it.",
      opening+"My instructor Inez said she did not see it.",
      opening+"My instructor Inez’s brother tightened it.",
      opening+"My instructor helped. Inez tightened it.",
    ];
    others.forEach((s,i)=>f.seed("other-"+i,at(1),s,{predicate:"personal_moment"}));
    expect(await read()).toEqual([]);
    f.seed("lesson",at(3),opening+named,{predicate:"personal_moment"});
    expect(await read()).toEqual(["lesson"]);
    for (const question of [q.replace("knot","rope"),q.replace("sailing","hiking"),q.replace("tied","found"),
      q.replace("instructor","guide"),"What's my sailing instructor's name?"])
      expect(await read(question),question).toEqual([]);
    for (const options of [{withhold_history:true},{unverified_speaker:true,thread_id:"visitor",conversation_scope:"thread"},{token_budget:1},
      {thread_id:"another",conversation_scope:"thread"},{recent_context:[{role:"user",content:"My screen is public."}]}])
      expect(await read(q,options)).toEqual([]);
    f.remove("lesson");
    expect(await read()).toEqual([]);
  } finally {f.store.close();}
});

test("a different lesson or object stays ineligible even for an optional comparison",()=>{
  const q="what was my vocal coach's name when i sang that unfinished song";
  const story="During my singing lesson I sang a song that lacked a final verse. My coach Lee recorded it.";
  const offer=eventAgreement(q,new Set()),exact=eventBinding(q,new Set());
  const evidence=(original:string)=>{
    const line=[...directStatements(original,true,true)].join(" ");
    return [offer(line,eventWords(line),original),exact(line,original)];
  };
  expect(evidence(story)).toEqual([false,false]);
  const literal=story.replace("singing lesson","vocal lesson").replace("song that lacked a final verse","unfinished song");
  expect(evidence(literal)).toEqual([true,true]);
  for (const s of [literal.replace("vocal","drama"),literal.replace("unfinished song","song"),
    literal.replace("unfinished song","polished song"),literal.replace("vocal lesson","vocal drama lesson")])
    expect(evidence(s),s).toEqual([false,false]);
  for (const s of [literal.replace("I sang","Luca sang"),literal.replace("song","hymn"),
    literal.replace("vocal lesson","concert"),literal.replace("coach","piano coach"),
    literal.replace("recorded it","wrote a score"),literal.replace("Lee recorded it","said Lee recorded it"),
    "“"+literal+"”"])
    expect(evidence(s),s).toEqual([false,false]);
});
