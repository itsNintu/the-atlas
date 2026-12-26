import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,supportScope,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const episode={predicate:"support_preference"};
const examples:[string,SupportStyle,string,string,string[],RegExp][]=[
  ["When I'm overwhelmed by the mess at home, offer me one small step to start cleaning.",
    "advise","I'm overwhelmed by the mess at home. I can't see my desk.","I'm overwhelmed by the mess at home",[
      "I'm overwhelmed by the mess at home.", "I'm overwhelmed by the mess in my inbox.",
      "I'm overwhelmed by the mess at home. My parents are fighting in the kitchen.",
      "I'm overwhelmed by the mess at home. There are piles of clothes everywhere. Just listen.",
      "I finished cleaning up the mess at home.", "My sister is overwhelmed by the mess at home."],/one practical option/],
  ["Whenever I'm overwhelmed by schoolwork, suggest one simple step I can take to start studying.",
    "advise","I'm overwhelmed by schoolwork.","I'm overwhelmed by schoolwork",[
      "I'm overwhelmed by my commute.", "I wish I'd finished my schoolwork. What's a prime number?",
      "I'm overwhelmed by schoolwork. Please just listen."],/one practical option/],
  ["Whenever I'm overwhelmed by packing for my trip, give me one first step to start packing.",
    "advise","I'm overwhelmed by packing for my trip.","I'm overwhelmed by packing for my trip",[
      "I'm overwhelmed by packing for a move.", "I packed for my trip.", "My dad is overwhelmed by packing for my trip."],/one practical option/],
  ["I take it hard when I don't get the part. Please be gentle with me whenever I mention that.",
    "gentle","I didn't get the part. I feel disappointed.","I don't get the part",[
      "My brother didn't get the part.", "I didn't get the job.", "I didn't get the part number.",
      "I thought I didn't get the part. I did.", "I didn't get the part. Actually, they called back and offered it to me.",
      "I didn't get the part. Can you look up the next audition?"],/Be gentle/],
  ["Something that helps me when a friend cancels on me at the last minute is having you just listen. I'd like that to be our usual way of handling it.",
    "listen","My friend canceled our lunch on short notice. I'm upset.","a friend cancels on me at the last minute",[
      "I cancelled on a friend at the last minute.", "My friend just cancelled our lunch.", "My friend cancelled on my sister at the last minute.",
      "My friend canceled on me at the last minute. I need a plan for lunch.", "My friend cancelled on me a week ahead of time."],/No advice/],
  ["Whenever my friend cancels on me at the last minute, please check before giving me advice.",
    "ask_first","My friend just bailed on lunch and I'm already at the cafe.","my friend cancels on me on short notice",[
      "I'm still at the cafe. My boss cancelled a meeting.", "My friend just bailed on lunch and I'm at home.",
      "I hope my friend doesn't cancel on me at the last minute.", "My friend bailed on lunch at the last minute. We arranged a different date."],/Hold advice/],
  ["When I tell you I'm losing my nerve before an audition, give me a pep talk.",
    "encourage","My audition starts in ten minutes and I'm losing my nerve.","I'm losing my nerve before an audition",[
      "I'm losing my nerve before a race.","My student's audition starts in ten minutes and I'm losing my nerve.",
      "The audition ended an hour ago and I'm losing my nerve.","My audition starts in ten minutes. How long do I have?",
      "I'm losing my nerve before an audition. What if you give me all the answers?",
      "I'm losing my nerve before an audition. Give me a plan."],/encouragement/],
  ["I could always use a little encouragement when I'm getting cold feet about teaching a workshop.",
    "encourage","I'm getting cold feet about teaching my first painting workshop tomorrow. What if I freeze?","I'm getting cold feet about teaching a workshop",[
      "I'm getting cold feet about attending a painting workshop.", "I'm getting cold feet about teaching my first class.",
      "I was getting cold feet about teaching a workshop yesterday.", "I'm getting cold feet about teaching a workshop. What if I need a plan?",
      "What if I get cold feet about teaching the workshop?", "I'm getting cold feet about teaching a workshop. I'm fine now."],/encouragement/],
  ["If I say I'm on my coffee break, keep it brief. I only have ten minutes.",
    "brief","I'm on my coffee break. Why do planes fly over the ocean?","I'm on my coffee break",[
      "I'm on my coffee break. Tell me everything.", "My colleague is on her coffee break.",
      "I'm on my lunch break.", "I'm on my coffee break?","My coffee break is over.",
      "I'm on my coffee break. Actually I'm back at work.", "I was on my coffee break.",
      "I'm on my coffee break. Give me a detailed explanation."],/one or two short sentences/],
  ["A request for our morning check-ins going forward. Leave out the pet names when you greet me, please.",
    "no_pet_names","Good morning, time for our regular check-in.","you greet me during our morning check-in",[
      "Good morning!","Morning, time for our regular check-in.","Good afternoon, time for our regular check-in.", "How do I start a morning check-in?",
      "Good morning, time for my team meeting.","She asked me to come to her morning check-in."],/without pet names/],
  ["Please avoid pet names when I feel homesick. Even a well-meant nickname bothers me then.",
    "no_pet_names","I'm feeling homesick today. I miss my friends.","I feel homesick",[
      "She feels homesick.", "My brother is visiting and I'm sad.", "I'm homesick?","I'm homesick. I'm fine now."],/without pet names/],
  ["Whenever I tell you I've made a mistake at school, skip the jokes. It takes me some time to see the lighter side.",
    "no_jokes","I made a mistake at school and put the books in the wrong room.","I make a mistake at school",[
      "My friend made a mistake at school.", "I made a mistake at home.", "School was fine. I made a mistake at work.",
      "If I made a mistake at school, what would happen?", "I messed up at school. It wasn't my mistake.",
      "I made a mistake at school. Make a joke."],/jokes and teasing/],
  ["When I complain about my supervisor, please check whether I want advice.",
    "ask_first","Here I am complaining about my supervisor again. I spent all day putting things right.","I complain about my supervisor",[
      "My supervisor is complaining about my hours.", "I'm complaining about my supervisor's brother.",
      "Here I go complaining about my paycheck. My supervisor quit.", "I am complaining about my supervisor. Please just listen."],/Hold advice/],
  ["When I'm upset about an argument with my brother, check whether I'm up for advice.",
    "ask_first","I'm upset. My brother and I had another argument about the car.","I'm upset about an argument with my brother",[
      "My brother and my sister had an argument.", "I'm upset. My uncle and I had an argument.",
      "I'm upset about the car. My brother and I had an argument.", "I'm upset. My brother and I had a disagreement.",
      "My brother and I had an argument and I'm upset. Tell me what to do."],/Hold advice/],
  ["When I mention my stammer, please leave the jokes out.",
    "no_jokes","My stammer was more noticeable while I was reading.","I mention my stammer",[
      "My stammering friend is arriving tomorrow.", "The announcer had a stammer.", "My cousin's stammer is noticeable.",
      "I have a book about a stammer. How is that word pronounced?", "My stammer was noticeable. Make me laugh."],/jokes and teasing/],
];

for (const [source,style,query,condition,foils,instruction] of examples) {
  test("a specific circumstance needs the owner's current report — "+source,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const {decision,e}=f.seed("preference",at(1),source,episode);
      const rule=parseSupport(source,"wren");
      expect(rule?.style,source).toBe(style);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(q=query,opt={})=>f.recall(q,at(9),{...owner,...opt});
      const packet=await read();
      expect(packet.companion?.response.preference,query).toMatchObject({style,source:{event_id:"preference"}});
      expect(atlasTurnInstructions(packet as AtlasPacket)).toMatch(instruction);
      expect(packet.agent_context).not.toContain(source);
      for (const q of [...foils,"My friend said, “"+query+"”", "For my script. "+query, "Tariq, "+query])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for (const opt of [{withhold_history:true},{companion_details:false},{unverified_speaker:true,thread_id:"guest",conversation_scope:"thread"}])
        expect((await read(query,opt)).companion?.response.preference).toBeUndefined();
      const withdrawal="I withdraw my request for when "+condition+".";
      const veto=parseSupport(withdrawal);
      expect(veto?.withdrawn,withdrawal).toBe(true);
      expect(supportScope(veto!)).toBe(supportScope(rule!));
      f.event("stop",withdrawal,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect((await read()).companion?.response.preference).toBeUndefined();
      f.remove("stop");
      expect((await read()).companion?.response.preference?.style).toBe(style);
      f.remove("preference");
      expect((await read()).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}
test("a reported request, timing exception or unrelated action cannot set a new default",()=>{
  for(const [source] of examples) for(const alternative of [
    "My brother says "+source, "“"+source+"”", "For this chat, "+source,
    source+" Never remember this.",source+" Unless you see me at home.",source+" Except on Mondays.",
  ]) expect(parseSupport(alternative),alternative).toBeUndefined();
  for(const source of [
    "If she says I'm homesick, give me advice.", "If I say I'm on my lunch break, always leave work early.",
    "Whenever I'm overwhelmed, give me one small step to start cleaning.",
    "Whenever I'm overwhelmed by schoolwork, offer one simple step to start packing.",
    "When I'm overwhelmed by the mess at home, offer one practical step to start cleaning my brother's house.",
    "One thing for his morning check-ins from now on. Leave the pet names out when you greet me.",
    "When I tell you I've made a mistake at school for the first time, skip the jokes.",
    "I take back my request for when you greet her during our morning check-in.",
  ]) expect(parseSupport(source),source).toBeUndefined();
});
