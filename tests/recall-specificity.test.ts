import {test,expect} from 'bun:test';
import {Store,now} from '../src/store.ts';
import {Memory,MemoryWorker,memoryTokens} from '../src/memory.ts';
import { at, companionFixture } from "./companion-fixture.ts";
function fixture(){
 const s=new Store(':memory:'),b=s.bootstrap('Fictional specificity regression'),a=s.authenticate(b.token);
 const inf={async curate(){throw Error('No provider in deterministic ranking regression');},async embed(){return {vectors:[[1,0]],model:'specificity-double'};}};
 const m=new Memory(s,inf),w=new MemoryWorker(s,inf);m.bind(a,a.id,'builder');
 const seed=(id:string,subject:string,predicate:string,object:string,at:string,similarity=1,content='independent fictional observation')=>{
  m.event(a,{client_id:'specificity',event_id:id,revision:1,operation:'upsert',agent_id:'builder',thread_id:id,role:'inter_agent',author_id:'agent:fictional-observer',occurred_at:at,observed_at:now(),content});
  const e=s.one('SELECT * FROM memory_events WHERE event_id=?',id);
  w.apply(e,{kind:'episode',scope:'agent:builder',subject,predicate,object,valid_from:at,valid_to:null,importance:.8,confidence:.9,evidence_event_ids:[id]},[similarity,Math.sqrt(1-similarity**2)],'specificity-double',['agent:builder']);
  return s.one('SELECT memory_id id FROM memory_supports WHERE event_pk=?',e.id).id;
 };
 const recall=(query:string,extra:any={})=>m.recall(a,{agent_id:'builder',thread_id:'query',query,token_budget:1200,...extra});
 return {s,seed,recall,m};
}
test('coded-topic syntax does not raise semantic admission for moderate paraphrases or aliases',async()=>{
 for(const topic of ['fictional','project','exercise','task','ticket','fixture'])for(const similarity of [.42,.5,.619]){
  const f=fixture();
  const alias=f.seed('moderate-alias','Candle Archive','calibrated_by','Nola','2026-01-01T00:00:00.000Z',similarity);
  const r=await f.recall(`What does ${topic} LDN7 say about furnace technicians?`);
  expect(r.memories.map(x=>x.id)).toContain(alias);
  expect(r.memories[0].semantic).toBeCloseTo(similarity,6);
  f.s.close();
 }
});
test('a close embedding cannot answer about the wrong person or property in a direct question',async()=>{
 const f=fixture(),at='2026-01-01T00:00:00.000Z';
 try{
  const owner=f.seed('one','Cypress','belongs_to','Jian',at,.63);
  const cost=f.seed('two','Cypress','monthly_fee','80 credits',at,.77);
  const other=f.seed('three','Juniper','owner','Aruna',at,.97);
  const agent=f.seed('four','Jian','resides_in','Dover',at,.93);
  const report=f.seed('five','Cypress','contains','blueprints',at,.57);
  for(const [question,want] of [
    ['Who owns Cypress?', [owner]],
    ['How much does Cypress cost?', [cost]],
    ['Who owns Juniper?', [other]],
    ['Where does Jian live?', [agent]],
    ['What does Cypress contain?', [report]],
    ['Who founded Cypress?', []],
    ['Who owns Hawthorn?', []],
    ['What does Hawthorn contain?', []],
    ['Where does Aruna live?', []],
  ] as const){
    expect([question,(await f.recall(question)).memories.map(m=>m.id)]).toEqual([question,[...want]]);
  }
 }finally{f.s.close()}
});

test('below-threshold unrelated evidence is excluded with or without a named code',async()=>{
 const f=fixture();
 f.seed('unrelated','Candle Archive','calibrated_by','Nola','2026-01-01T00:00:00.000Z',.419);
 for(const query of ['What does fictional LDN7 say about furnace technicians?','Who handles furnace maintenance?']){
  const r=await f.recall(query);expect(r.memories).toEqual([]);expect(r.pending_events).toEqual([]);expect(r.tokens_used).toBe(0);
 }
 f.s.close();
});
test('coded-topic syntax preserves ordinary lexical-only fallback without matching marker',async()=>{
 const f=fixture();
 const id=f.seed('lexical','kiln calibration','owner','Mira','2026-01-01T00:00:00.000Z',0);
 f.m.inference.embed=async()=>({vectors:[],model:'disabled'});
 const r=await f.recall('project LDN7 kiln calibration');
 expect(r.memories.map(x=>x.id)).toContain(id);expect(r.memories[0].semantic).toBe(0);expect(r.memories[0].lexical).toBeGreaterThanOrEqual(.34);
 f.s.close();
});
test('named topic can recall strong semantic alias and linked relationship without literal code; incidental code is not a gate',async()=>{
 const f=fixture(),at='2026-01-01T00:00:00.000Z';
 const owner=f.seed('owner','Lantern','owner','Nola',at,1,'fictional LDN7 archive: Lantern is owned by Nola');
 const relation=f.seed('relation','Nola','reviews','launch checklist',at,0);
 const alias=f.seed('alias','Candle Archive','true_color','amber',at,.9);
 const r=await f.recall('In the fictional LDN7 archive who owns Lantern?');
 expect(r.memories.map(x=>x.id)).toContain(owner);expect(r.memories.map(x=>x.id)).toContain(relation);expect(r.memories.map(x=>x.id)).toContain(alias);
 expect((await f.recall('GPT4, explain the archive')).memories.some(x=>x.id===owner)).toBe(true);
 expect((await f.recall('What observation happened around 2026-01-01T00:00 UTC?')).memories.some(x=>x.id===owner)).toBe(true);f.s.close();
});
test('explicit source topic/action/time beats generic older or wrong-topic receipt, without a newest-outcome rule',async()=>{
 const f=fixture();
 const target=f.seed('target','Atlas exercise t_3e1c1ed1','continuation_comment_posted','Comment 2030 posted; not repair completion or acceptance.','2026-11-07T07:23:51.384Z',.6597);
 f.seed('older','Atlas exercise t_3e1c1ed1','recall_repair_continuation_comment_posted','Comment 2017 posted; not repair completion or acceptance.','2026-11-07T06:37:25.565Z',.7158);
 f.seed('different','Atlas task t_9a4fc271','kanban_comment_posted','Comment 2026 posted; not completion.','2026-11-07T07:22:47.904Z',.7522);
 f.seed('later','Atlas exercise t_3e1c1ed1','continuation_comment_posted','Comment 3000 is a later posting, not acceptance.','2026-11-07T09:23:51.384Z',.7);
 const r=await f.recall('What durable event did the kanban tool confirm for the continuation comment on Atlas exercise t_3e1c1ed1 around 2026-11-07T07:23 UTC? Distinguish actual comment posting from repair completion and later acceptance.');
 expect(r.memories[0].id).toBe(target);expect(r.context).toContain('Comment 2030 posted; not repair completion or acceptance.');
 // Valid-at semantics are not replaced by the mentioned source timestamp.
 expect((await f.recall('Atlas exercise t_3e1c1ed1 around 2026-11-07T07:23 UTC',{valid_at:'2026-11-07T06:00:00Z'})).memories).toEqual([]);f.s.close();
});

function directory() {
  const f = companionFixture();
  let serial = 0;
  function add(subject: string, predicate: string, object: string, options: {link?:boolean, scope?:string} = {}) {
    const event = "note-" + (++serial);
    const { id } = f.seed(event, at(1), [subject, predicate, object].join(" "), {
      kind:"assertion", scope:options.scope ?? "user:alex", subject, predicate, object, object_entity: options.link === true
    });
    return {id, event};
  }
  const ids = async (query: string, ...recent: string[]) => {
    const result = await f.recall(query, at(5), { recent_context:recent.map(content => ({role:"user",content})) });
    return result.memories.map(m => m.id).sort();
  };
  return { ...f, add, ids };
}

test("complete names and the requested action win over coincidental prefixes and unrelated properties", async () => {
  const f = directory();
  try {
    const carol = f.add("Carol Diaz", "collects", "seed catalogs");
    const carole = f.add("Carole Diaz", "collects", "old maps");
    f.add("Diaz", "collects", "seashells");
    f.add("Carol", "collects", "books");
    f.add("Carol Diaz", "grows", "sage");
    f.add("Photo archive", "curated_by", "Carol Diaz", { link:true });
    expect(await f.ids("What does Carol Diaz collect?")).toEqual([carol.id]);
    expect(await f.ids("What does Carole Diaz collect?")).toEqual([carole.id]);
    expect(await f.ids("What does she collect?", "Is Carole Diaz coming?", "I meant Carol Diaz.")).toEqual([carol.id]);
    expect(await f.ids("What does she collect?", "Carol Diaz and Carole Diaz are coming.")).toEqual([]);
    expect(await f.ids("What does Carol Diaz collect?", "Please talk about Carole Diaz.")).toEqual([carol.id]);
    expect(await f.ids("What do Carol Diaz and Carole Diaz collect?")).toEqual([carol.id,carole.id].sort());
    expect(await f.ids("What does Carol Lake collect?")).toEqual([]);
    expect(await f.ids("What does she collect?")).toEqual([]);
    const bob = f.add("Bob Porter", "teaches", "design");
    f.add("Bob Porter", "teaches", "sociology");
    expect(await f.ids("What does Bob Porter teach?")).toContain(bob.id);
    expect(await f.ids("Who teaches design?")).toEqual([bob.id]);
  } finally { f.store.close(); }
});

test("a single event field neither imports the linked entities' profiles nor guesses an absent time or amount", async () => {
  const f = directory();
  try {
    const tea = f.add("Tea", "cost", "2 euros");
    const iced = f.add("Iced tea", "cost", "3 euros");
    f.add("Iced tea", "ingredients", "mint leaves");
    const venue = f.add("Poetry night","venue","Library", {link:true});
    const door = f.add("Library", "entrance","side garden");
    f.add("Library", "closes_at", "23:00");
    const start = f.add("Poetry night", "starts_at", "20:00");
    f.add("Folk night", "ends_at", "22:00");
    expect(await f.ids("How much does iced tea cost?")).toEqual([iced.id]);
    expect(await f.ids("Compare costs for tea and iced tea.")).toEqual([tea.id,iced.id].sort());
    expect(await f.ids("What is the venue for Poetry night?")).toEqual([venue.id]);
    expect(await f.ids("Where is Poetry night?")).toEqual([venue.id]);
    expect(await f.ids("When is Poetry night?")).toEqual([start.id]);
    expect(await f.ids("When does Poetry night end?")).toEqual([]);
    expect(await f.ids("Which entrance is at the Poetry night venue?")).toEqual([venue.id,door.id].sort());
    expect(await f.ids("What time does Poetry night end?")).toEqual([]);
    expect(await f.ids("How many speakers are there at Poetry night?")).toEqual([]);
  } finally { f.store.close(); }
});

test("a sibling's attributes need their specific supported relationship in the same scope", async () => {
  const f = directory();
  try {
    const brother = f.add("Alex", "has_brother", "Sam", {link:true});
    const sister = f.add("Alex", "has_sister", "Kim", {link:true});
    f.add("Alex", "has_sibling", "Parker", {link:true});
    f.add("Sam", "teaches", "biology");
    f.add("Parker", "teaches", "music");
    const math = f.add("Kim", "teaches", "algebra");
    f.add("Kim", "teaches", "private lessons", {scope:"agent:wren"});
    const contact = f.add("Kim", "preferred_contact_method", "phone calls");
    f.add("Parker", "preferred_contact_method", "text messages");
    expect(await f.ids("What does my sister teach?")).toEqual([sister.id,math.id].sort());
    expect(await f.ids("Does Kim prefer a call or a text?")).toEqual([contact.id]);
    expect(await f.ids("What's my sister's preferred contact method?")).toEqual([sister.id,contact.id].sort());
    expect(await f.ids("Who is my brother?")).toEqual([brother.id]);
    f.remove(sister.event);
    expect(await f.ids("What does my sister teach?")).toEqual([]);
    expect(await f.ids("What's my sister's preferred contact method?")).toEqual([]);
  } finally { f.store.close(); }
});

test("location by contents needs the source proving which container, even if only the answer fits", async () => {
  const f = directory();
  try {
    const answer = f.add("Top drawer", "located_in", "the study");
    const proof = f.add("Top drawer", "contains", "old stamps and a photo album");
    f.add("Bottom drawer", "located_in", "the kitchen");
    f.add("Bottom drawer", "contains", "cleaning cloths");
    f.add("Top drawer", "located_in", "another scope", {scope:"agent:wren"});
    const query = "Where is the drawer that contains the photo album?";
    const full = await f.recall(query);
    expect(full.memories.map(m => m.id)).toEqual([answer.id,proof.id]);
    expect(await f.ids("I need the old stamps. Where is the drawer that contains them?")).toEqual([answer.id,proof.id].sort());
    expect(await f.ids("Where is the drawer that contains the travel guide?")).toEqual([]);
    const budget = {token_budget:memoryTokens(full.context.split("\n")[0])};
    expect((await f.recall(query,at(5),budget)).memories.map(m=>m.id)).toEqual([answer.id]);
    const pending = f.recall(query,at(5),budget);
    f.remove(proof.event);
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(await f.ids(query)).toEqual([]);
  } finally { f.store.close(); }
});

test("distinguish same-subject fields with a shared head noun and decline unsupported attributes", async () => {
  const f = directory();
  try {
    const fee = f.add("Autumn School", "registration_fee", "thirty pounds");
    f.add("Autumn School", "registration_deadline", "23 September");
    f.add("Autumn School", "parking_fee", "two pounds");
    f.add("Autumn School", "contact_number", "555-0101");
    f.add("Spring School", "cancellation_deadline", "2 February");
    expect(await f.ids("What's the registration fee for Autumn School?")).toEqual([fee.id]);
    expect(await f.ids("What's the Autumn School registration fee?")).toEqual([fee.id]);
    expect(await f.ids("What is Autumn School’s registration fee?")).toEqual([fee.id]);
    expect(await f.ids("What is the cancellation deadline for Autumn School?")).toEqual([]);
    expect(await f.ids("What is the address for Autumn School?")).toEqual([]);
    expect(await f.ids("What's the registration fee for Autumn School North?")).toEqual([]);
  } finally { f.store.close(); }
});

test("a role description can ground an incoming typed relation only with independent evidence for that role", async () => {
  const f = directory();
  try {
    const proof = f.add("Lina Bell", "teaches", "ceramics");
    f.add("Lina Belle", "teaches", "sculpture");
    const loan = f.add("Cyan camera", "loaned_to", "Lina Bell", {link:true});
    f.add("Silver camera", "on_loan_to", "Lina Belle", {link:true});
    f.add("Gold camera", "lent_to", "Lina Bell");
    f.add("Emerald camera", "borrowed_from", "Lina Bell", {link:true});
    f.add("Ruby camera", "lent_to", "Lina Bell", {scope:"agent:wren",link:true});
    const query = "Which camera did the ceramics teacher borrow?";
    const full = await f.recall(query);
    expect(full.memories.map(m=>m.id)).toEqual([loan.id,proof.id]);
    expect(await f.ids("Which laptop did the ceramics teacher borrow?")).toEqual([]);
    expect(await f.ids("Which camera did the dance teacher borrow?")).toEqual([]);
    const budget = {token_budget:memoryTokens(full.context.split("\n")[0])};
    expect((await f.recall(query,at(5),budget)).memories.map(m=>m.id)).toEqual([loan.id]);
    const pending = f.recall(query,at(5),budget);
    f.remove(proof.event);
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(await f.ids(query)).toEqual([]);
  } finally { f.store.close(); }
});

test("birth location, birthday, and current place of residence are different fields", async () => {
  const f = directory();
  try {
    const town = f.add("Hana Lee","birthplace","Taichung");
    const home = f.add("Hana Lee","lives_in","Stirling");
    expect(await f.ids("When was Hana Lee born?")).toEqual([]);
    const birth = f.add("Hana Lee","birth_date","23 June");
    expect(await f.ids("When was Hana Lee born?")).toEqual([birth.id]);
    expect(await f.ids("Where was Hana Lee born?")).toEqual([town.id]);
    expect(await f.ids("What's Hana Lee's place of birth?")).toEqual([town.id]);
    expect(await f.ids("Where does Hana Lee live?")).toEqual([home.id]);
  } finally { f.store.close(); }
});

test("a strong semantic match for the same event is insufficient for a missing measurement", async () => {
  const f = fixture();
  const day = "2026-01-01T00:00:00.000Z";
  try {
    const ids = async (q:string) => (await f.recall(q)).memories.map(m => m.id);
    const start = f.seed("start", "Spring Fair", "opens_at", "11:00", day, .96);
    f.seed("host", "Spring Fair", "organized_by", "Ludmila", day, .90);
    f.seed("cost", "Spring Fair", "entry_fee", "12 crowns", day, .89);
    f.seed("other", "Winter Fair", "ends_at", "18:00", day, .98);
    f.seed("access", "Blue Theater", "entrance", "11 Broad Street", day, .84);
    f.seed("seats", "Blue Theater", "seat_color", "orange", day, .92);
    f.seed("capacity", "Pink Theater", "seat_count", "360", day, .97);
    expect(await ids("What time does Spring Fair end?")).toEqual([]);
    expect(await ids("When does Spring Fair start?")).toEqual([start]);
    expect(await ids("How many seats does Blue Theater have?")).toEqual([]);
    const capacity = f.seed("chairs", "Blue Theater", "seating_capacity", "175", day, .50);
    const finish = f.seed("closing", "Spring Fair", "programme", "Doors close at 8 pm.", day, .52);
    expect(await ids("When does Spring Fair end?")).toEqual([finish]);
    expect(await ids("How many seats are there at Blue Theater?")).toEqual([capacity]);
    expect(await ids("How many screens are there at Blue Theater?")).toEqual([]);
  } finally { f.s.close(); }
});

test("personal allergy questions preserve the complete owner and any specified allergen under semantic noise", async () => {
  const f = fixture();
  const day = "2026-01-01T00:00:00.000Z";
  try {
    const ids = async (q:string) => (await f.recall(q)).memories.map(m => m.id).sort();
    f.seed("first", "Ari", "allergic_to", "almonds", day, .95);
    f.seed("other", "Ari Beck", "allergic_to", "dairy", day, .90);
    f.seed("contact", "Ari Bell", "prefers", "text", day, .96);
    expect(await ids("Does Ari Bell have any allergies?")).toEqual([]);
    expect(await ids("What allergies does Ari Bell have?")).toEqual([]);
    const food = f.seed("known", "Ari Bell", "allergic_to", "almonds", day, .5);
    const other = f.seed("other-known", "Ari Bell", "has_allergy_to", "dust mites", day, .48);
    expect(await ids("Does Ari Bell have any allergies?")).toEqual([food,other].sort());
    expect(await ids("What allergies does Ari Bell have?")).toEqual([food,other].sort());
    expect(await ids("Is Ari Bell allergic to almonds?")).toEqual([food]);
    expect(await ids("Does Ari Bell have an allergy to dust mites?")).toEqual([other]);
    expect(await ids("Is Ari Bell allergic to dairy?")).toEqual([]);
  } finally { f.s.close(); }
});

test("a word in a full name cannot specify an endpoint, and a shared verb cannot lend another subject's memories", async () => {
  const f = fixture();
  const day = "2026-01-01T00:00:00.000Z";
  try {
    const ids = async (q:string) => (await f.recall(q)).memories.map(m => m.id).sort();
    const start = f.seed("start", "Open Space", "starts_at", "11:00", day, .93);
    const finish = f.seed("end", "Open Space", "ends_at", "19:00", day, .91);
    f.seed("fee", "Open Space", "parking_fee", "2 dollars", day, .96);
    f.seed("deadline", "Open Space", "registration_deadline", "Thursday", day, .9);
    f.seed("short", "Space", "ends_at", "17:00", day, .98);
    const subject = f.seed("first", "Dara", "collects", "leaves", day, .95);
    f.seed("second", "Dara Chen", "grows", "flowers", day, .97);
    expect(await ids("When is Open Space?")).toEqual([start,finish].sort());
    expect(await ids("When does Open Space close?")).toEqual([finish]);
    expect(await ids("When does Open Space start?")).toEqual([start]);
    expect(await ids("What is the registration fee for Open Space?")).toEqual([]);
    expect(await ids("What does Dara collect?")).toEqual([subject]);
    expect(await ids("What does Dara Chen collect?")).toEqual([]);
    expect(await ids("What does Dara Lee collect?")).toEqual([]);
  } finally { f.s.close(); }
});
