import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const pairs=[
  ["shuttling guests from X to the hotel","Would you support taking guests from X to the hotel?","the station","the airport"],
  ["meeting in the pavilion when X","Would you support gathering in the pavilion when X?","it rains","it snows"],
  ["keeping parcel lockers near X","Would you support storage in parcel lockers near X?","the escalator","the elevator"],
  ["using X labels on lab samples","Would you back labels made of X on our lab samples?","copper","plastic"],
  ["opening the workshop roof X a storm","Where do you stand on letting the workshop roof open X a storm?","before","after"],
  ["replacing X","How do you feel about swapping X?","white towels with blue towels","blue towels with white towels"],
  ["saving newspaper clippings for X","Should we keep our newspaper clippings for X, in your opinion?","art students","math students"],
  ["cooling coffee with X","In your view, should coffee be chilled with X?","ice cubes","frozen grapes"],
  ["offering tax refunds to X","Would you support paying tax refunds to X this year?","new employees","employees who relocate"],
];

test("a shared object does not transfer a position across conditions, recipients or reversals",async()=>{
  for (const [proposal,invitation,left,right] of pairs) {
    for (const [one,two] of [[left,right],[right,left]]) {
      const f=companionFixture();
      try {
        const topic=(value:string)=>proposal.replace("X",value);
        const question=(value:string)=>invitation.replace("X",value);
        const seed=(value:string,first:boolean)=>{
          const subject=topic(value);
          const object=first?"the idea saves time every week":"it costs more than we can afford";
          const predicate=first?"agent_favors":"agent_opposes";
          return f.seed(first?"first":"second",at(first?1:4),(first?"I favor ":"I oppose ")+subject+" because "+object+".",
            {subject,predicate,object},assistant).id;
        };
        const sources=async(text:string,day=10)=>(await f.state(text,at(day),details))
          .opinions.flatMap(o=>o.basis.map(b=>b.source.memory_id));
        const a=seed(one,true);
        expect(await sources(question(one)),question(one)).toEqual([a]);
        expect(await sources(question(two)),question(two)).toEqual([]);
        const b=seed(two,false);
        expect(await sources(question(two),2),question(two)).toEqual([]);
        expect(await sources(question(one)),question(one)).toEqual([a]);
        expect(await sources(question(two)),question(two)).toEqual([b]);
        expect(await sources("What do you think of "+topic(one)+"?")).toEqual([a]);
        expect(await sources("Please summarize the costs of "+topic(one)+".")).toEqual([]);
        expect((await f.state(question(one),at(10))).opinions).toEqual([]);
        f.remove("first");
        expect(await sources(question(one)),question(one)).toEqual([]);
        expect(await sources(question(two)),question(two)).toEqual([b]);
      } finally { f.store.close(); }
    }
  }
},15_000);
