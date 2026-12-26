import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

test("each clock independently limits a participant and a later denial, without passage comparison",async()=>{
  const f=companionFixture();
  const query="Who joined me at the winter festival?";
  const text="Ana joined me at the winter festival.";
  const tell=(id:string,day:number,passage:string)=>{
    const {receipt}=f.seed(id,at(day),passage,{predicate:"personal_moment"});
    return f.store.one("SELECT completed_at FROM memory_jobs WHERE id=?",receipt.job_id).completed_at as string;
  };
  const read=async(day:number,recorded_at?:string)=>{
    const p=await f.recall(query,at(day),{companion_details:true,unverified_speaker:false,recorded_at});
    expect(p.retrieval.reader_status).toBeUndefined();
    return p.companion?.recollections?.map(r=>r.source.event_id)??[];
  };
  let calls=0;
  try {
    f.memory.reader={enabled:()=>true,async score({texts}){calls++;return texts.map(()=>99);}};
    const earlier=tell("earlier",2,text);
    await Bun.sleep(4);
    const denied=tell("denial",5,"Ana didn't join me at the winter festival.");
    await Bun.sleep(4);
    const later=tell("later",7,"Jay joined me at the winter festival.");
    expect(await read(1,later)).toEqual([]);
    expect(await read(4,later)).toEqual(["earlier"]);
    expect(await read(6,later)).toEqual([]);
    expect(await read(8,earlier)).toEqual(["earlier"]);
    expect(await read(8,denied)).toEqual([]);
    expect(await read(8,later)).toEqual(["later"]);
    f.remove("earlier");
    expect(await read(4,earlier)).toEqual([]);
    expect(await read(8,later)).toEqual(["later"]);
    f.remove("later");
    expect(await read(8,later)).toEqual([]);
    expect(calls).toBe(0);
  } finally { f.store.close(); }
});
