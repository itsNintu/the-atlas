import {expect,test} from "bun:test";
import {directStatements} from "../src/companion-cues.ts";
import {directView,companionEpisodeAllowed} from "../src/companion-contract.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const topic="a final line at dawn";
const first="it helps listeners stay immersed in the novel";
const second="the bells tell the audience the concert is over";
const opening=(reason:string)=>"I support "+topic+" because "+reason+".";
const valid=(text:string,reason:string)=>directView(text,"agent_favors",topic,reason);

test("an audience reaction can explain a position while all other report checks remain active",()=>{
  for (const reason of [first,second,"visitors can get lost in the game",
    "bells let kids know the tour is finished"]){
    const text=opening(reason);
    expect(valid(text,reason),reason).toBe(true);
    expect([...directStatements(text,true)],text).toEqual([]);
    expect(directView(text,"agent_opposes",topic,reason)).toBe(false);
    expect(valid(text,reason.slice(4))).toBe(false);
    expect(valid(text,reason.toUpperCase())).toBe(false);
    for (const line of ["In a story. "+text,"I was told to write this. "+text,"Example: "+text,
      "Pretend to be me. "+text,"He wrote, "+text,"“"+text+"”","Audience: "+text,
      text+" I made that up.", text+" That's a line from the script.",text+" I withdraw that.",
      text.slice(0,-1)+"?",text.replace("because","if we have time because")])
      expect(valid(line,reason),line).toBe(false);
    const decision={kind:"episode" as const,scope:"agent:wren",predicate:"agent_favors",
      subject:topic,object:reason,object_entity:false};
    for (const speaker of [{role:"user",author_id:"alex"}, {...assistant,author_id:"agent:lee"},
      {...assistant,metadata_json:'{"part_count":2}'}])
      expect(companionEpisodeAllowed(decision,{...speaker,agent_id:"wren",content:text})).toBe(false);
  }
  for (const reason of ["in the novel it helps listeners stay immersed in the novel",
    "people say visitors can get lost in the game","a character helps listeners stay immersed in the novel",
    "the opening line of the script is everyone should get lost in the game",
    "people are asked to repeat get lost in the game","I am performing for children who get immersed in the novel",
    "people get lost in the game if it starts at dusk","the audience in the story knows the concert is over",
    "it helps listeners stay immersed in the novel while the narrator speaks"])
    expect(valid(opening(reason),reason),reason).toBe(false);
});

test("an authored reason remains attached to its actual revision and disappears on erasure",async()=>{
  const f=companionFixture();
  try{
    const prior=f.seed("opening",at(2),opening(first),{subject:topic,predicate:"agent_favors",object:first},assistant);
    f.seed("closing",at(4),"I oppose "+topic+" because "+second+".",
      {subject:topic,predicate:"agent_opposes",object:second,change:{type:"state_change",target_ids:[prior.id]}},assistant);
    const ask=()=>f.state("Have you changed your mind about "+topic+"?",at(14),
      {unverified_speaker:false,companion_details:true});
    expect(await ask()).toMatchObject({
      opinions:[{topic,view:"oppose",basis:[{reason:second,source:{event_id:"closing"}}]}],
      earlier_opinions:[{topic,reason:first,source:{event_id:"opening"},replaced_by:{event_id:"closing"}}],
    });
    f.remove("closing");
    expect((await ask()).opinions).toMatchObject([{topic,view:"favor",basis:[{reason:first}]}]);
    expect((await ask()).earlier_opinions).toBeUndefined();
    f.remove("opening");
    expect((await ask()).opinions).toEqual([]);
  } finally {f.store.close();}
});
