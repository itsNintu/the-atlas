import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const named="How did Mira reply to my letter about the studio?";
const sent="I sent Mira a letter about the studio.";
const group="How did the tenants downstairs respond to my note about the leak?";
const note="I left a note for the downstairs tenants about the leak.";
const relative="How did my sister answer my text about the train?";
const reports=[
  [named, sent+" She wrote back with a sketch of the new layout.", sent+" I used my best stationery."],
  [group, note+" They apologized for the damage.", note+" The upstairs tenants apologized."],
  [relative, "I texted my sister about the train. She never got back to me.",
    "I sent my sister a text about the train. My brother called back."],
  ["How did Ben respond to our email about the meeting?",
    "We sent Ben an email about the meeting. Ben answered with a new date.",
    "We sent Ben an email about the meeting. Ben answered a letter from his manager."],
] as const;

for(const [question,answer,other] of reports) {
  test("the reply belongs to one message and responder — "+question,async()=>{
    for(const useReader of [false,true]) {
      const f=companionFixture(),offered:string[]=[];
      try {
        if (useReader) f.memory.reader={enabled:()=>true,async score(r){
          offered.push(...r.texts);
          return r.texts.map(t=>t===answer ? 20 : 30);
        }};
        const put=(key:string,day:number,text:string)=>{
          const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
          expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
        };
        const read=async(expected:string[],options={})=>{
          const packet=await f.recall(question,at(10),{
            valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220,...options,
          });
          expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[],question).toEqual(expected);
          expect(packet.agent_context).not.toContain(other);
          if (expected.length) expect(packet.agent_context).toContain(answer);
          else expect(packet.agent_context).not.toContain(answer);
        };
        put("other",1,other);
        await read([]);
        expect(offered).toEqual([]);
        put("answer",2,answer);
        await read(["answer"]);
        expect(offered.every(t=>t===answer)).toBeTrue();
        if (useReader) expect(offered).toContain(answer);
        offered.length=0;
        await read([],{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"});
        await read([],{withhold_history:true});
        await read([],{companion_details:false});
        f.remove("answer");
        await read([]);
        expect(offered).toEqual([]);
        f.remove("other");
        put("alone",3,answer);
        await read(["alone"]);
      } finally {f.store.close()}
    }
  });
}

test("a direct account can report a reply, its words, or explicit silence",()=>{
  for(const text of [
    sent+" Mira answered with a postcard.", sent+" She said she could help.",
    sent+" She wrote back, “Let's meet in May.”", sent+" She never replied.",
    sent+" I never heard back.", sent+" I didn't get a reply from Mira.",
    "I sent a letter to Mira about the studio and she called me back.",
    "Mira responded to my letter about the studio by sending a map.",
    "Mira never answered my letter about the studio.",
    "I sent Mira a letter about the studio, but she never wrote back.",
    "I sent Mira a letter about the studio. She apologized to me.",
    "I sent Mira a letter about the studio after visiting Hana. Mira wrote back with a sketch.",
    "Mira replied to my letter about the studio, “Come on Monday.”",
    "I got a reply from Mira to my letter about the studio. She agreed to visit.",
    "I sent Mira a letter about the studio. She called back to apologize.",
    "I sent Mira a letter about my studio. She agreed to visit.",
    sent+" She replied to me with a historical map.",
  ]) expect(passageRelevant(named,text),text).toBeTrue();
  for(const text of [note+" They replied, ‘We fixed it.’",
    note+" They didn't answer.",note+" The downstairs tenants wrote back to apologize."])
    expect(passageRelevant(group,text),text).toBeTrue();
});

test("the original message, an unrelated reply and a hypothetical exchange cannot settle a response",()=>{
  for(const text of [
    sent, sent+" I rewrote it twice before posting it.", sent+" I asked her to reply.",
    sent+" She wrote back to apologize to my mother.", sent+" She said yes to my sister.",
    sent+" She promised to write to her sister.", sent+" She said she replied to her mother.",
    sent+" She wrote back. Actually I never sent it.", sent+" She replied, “”.",
    "I got a reply from Mira to my letterpress about the studio. She agreed to visit.",
    "I got a reply from Mira to my letter about the studio. I never heard back.",
    "I got a reply from Mira to my letter about the studio. She never replied.",
    sent+" She replied.", sent+" My brother said she replied by post.",
    sent+" She apologized to my mother.", sent+" She agreed to write back.",
    sent+" She wrote back to Jo.",sent+" She answered the phone.",
    "I sent Mira a letter about the studio after talking to Kim. She called back to apologize.",
    "I sent Mira a letter about my sister at the studio. She said she was free.",
    "I sent a letter to Mira about the studio and another to Kit. She agreed to visit.",
    "I sent a letter to Mira about the studio and another to Kit. I never heard back.",
    "I texted Mira about the studio. She answered my brother's letter.",
    sent+" I replied with my new address.", sent+" I hoped she would call back.",
    sent+" I never heard back from Alex.", sent+" She replied to my other letter with a map.",
    sent+" She wrote back to my mother.", sent+" She called my sister back.",
    sent+" Someone else joined us. She wrote back with a sketch.",
    sent+" ‘Mira answered with a new date.’", sent+" If she answered I would know.",
    sent+" She never answered. I got that wrong.",
    "Mira replied to my letter about the studio.", "I sent Mira's aunt a letter about the studio. She agreed to visit.",
    "I sent Mira and Kit a letter about the studio. She said yes.",
    "I sent Mira a letter about the bakery. She wrote back with the studio address.",
    "I sent a text to Mira about the studio. She replied to the text.",
    "Mira sent me a letter about the studio. I replied with a sketch.",
    "I didn't send Mira a letter about the studio. She wrote back to me.",
  ]) {
    expect(passageRelevant(named,text),text).toBeFalse();
    expect(passageRelevant(named.toLowerCase(),text),text).toBeFalse();
  }
  for(const text of [
    note+" My landlord wrote back.",note+" The upstairs tenants wrote back.",
    "I left a note for the upstairs tenants about the leak. The tenants downstairs agreed to help.",
    "I left a note for the downstairs tenants about the leak. I talked to the landlord. They replied by email.",
  ]) expect(passageRelevant(group,text),text).toBeFalse();
});
