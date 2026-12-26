import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const saying="What did our teacher say when we opened the gate?",price="How much did I pay for the trumpet?";
const both=saying+" "+price;
const quote="Our teacher said “Well done!” when we opened the gate.";
const paid="I paid sixty dollars for the trumpet.";

function scene(){
  const f=companionFixture();
  function tell(id:string,text:string,day:number,options:Record<string,unknown>={}){
    const {e,decision}=f.seed(id,at(day),text,{predicate:"personal_moment"},options);
    expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  }
  const ids=async(query:string)=>{
    const packet=await f.recall(query,at(20),{companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:300});
    return packet.companion?.recollections?.map(r=>[r.question,r.source.event_id])??[];
  };
  tell("voice",quote,1);
  tell("buy",paid,2);
  return {...f,tell,ids};
}

test("denying spoken words keeps the literal, speaker, action and occasion together",async()=>{
  const f=scene();
  try {
    for(const [i,other] of [
      "Our teacher never said ‘Good luck!’ when we opened the gate.",
      "Our teacher never said ‘Well done!’ before we opened the gate.",
      "Our teacher never said that when we opened the door.",
      "Our teacher didn't shout that when we opened the gate.",
      "My teacher didn't say that when we opened the gate.",
      "Our guide never said anything when we opened the gate.",
    ].entries()) f.tell("other"+i,other,3+i);
    expect(await f.ids(both)).toEqual([[1,"voice"],[2,"buy"]]);
    for(const [i,correction] of [
      "Our teacher never said ‘Well done!’ when we opened the gate.",
      "Our teacher didn't say that when we opened the gate.",
      'Our teacher did not say "Well done!" when we opened the gate.',
      "Our teacher didn't say 'Well done!' when we opened the gate.",
      "Our teacher never said “Well done!” when we opened the gate.",
      "Our teacher never said “Well done” when we opened the gate.",
      "Our teacher never said anything when we opened the gate.",
      "No, our teacher never said «Well done!» when we opened the gate.",
    ].entries()) {
      f.tell("no"+i,correction,10+i);
      expect(await f.ids(saying),correction).toEqual([]);
      expect(await f.ids(both),correction).toEqual([[2,"buy"]]);
      f.remove("no"+i);
      expect(await f.ids(saying)).toEqual([[undefined,"voice"]]);
    }
  } finally {f.store.close()}
});

test("an apostrophe inside the quoted words belongs to the speaker",async()=>{
  const f=scene(),ask="What did my coach shout while I was swimming?";
  try {
    f.tell("call","My coach shouted “Don't stop!” while I was swimming.",4);
    expect(await f.ids(ask)).toEqual([[undefined,"call"]]);
    f.tell("no","My coach never shouted ‘Don’t stop!’ while I was swimming.",5);
    expect(await f.ids(ask)).toEqual([]);
  } finally {f.store.close()}
});

test("only independent denials can resolve competing quotations",async()=>{
  const denial="Our teacher never said ‘Well done!’ when we opened the gate.";
  const f=scene();
  try {
    f.tell("other","Our teacher said “Now run!” when we opened the gate.",3);
    expect(await f.ids(saying)).toEqual([]);
    f.tell("dependent",denial,4,{causal_parent_ids:["voice"]});
    expect(await f.ids(saying)).toEqual([]);
    f.remove("other");
    expect(await f.ids(saying)).toEqual([]);
    f.remove("dependent");
    expect(await f.ids(saying)).toEqual([[undefined,"voice"]]);
    f.tell("other2","Our teacher said “Now run!” when we opened the gate.",5);
    f.tell("independent",denial,6);
    expect(await f.ids(saying)).toEqual([[undefined,"other2"]]);
    f.tell("denied","Our teacher never said anything when we opened the gate.",7);
    f.tell("tie",quote,7);
    expect(await f.ids(saying)).toEqual([]);
    f.tell("later",quote,8);
    expect(await f.ids(saying)).toEqual([[undefined,"later"]]);
  } finally {f.store.close()}
});

test("an emphasized denial can retire a payment without retracting another expense",async()=>{
  const f=scene();
  try {
    for(const [i,other] of [
      "I didn't really play the trumpet.",
      "We didn't really pay for the trumpet.",
      "I didn't pay sixty dollars for the trumpet case after all.",
      "I didn't actually pay for the violin.",
      "I didn't really pay for the case for the trumpet after all.",
    ].entries()) f.tell("other"+i,other,3+i);
    expect(await f.ids(both)).toEqual([[1,"voice"],[2,"buy"]]);
    for(const [i,correction] of [
      "I didn't really pay for the trumpet.",
      "I didn't pay sixty dollars for the trumpet after all.",
      "I did not pay sixty dollars for the trumpet, after all.",
      "I never really spent sixty dollars on the trumpet after all.",
    ].entries()) {
      f.tell("no"+i,correction,8+i);
      expect(await f.ids(price),correction).toEqual([]);
      expect(await f.ids(both),correction).toEqual([[1,"voice"]]);
      f.remove("no"+i);
      expect(await f.ids(price)).toEqual([[undefined,"buy"]]);
    }
  } finally {f.store.close()}
});
