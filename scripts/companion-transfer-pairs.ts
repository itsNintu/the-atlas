// Public synthetic transfer study. The question and its expected sources stay
// fixed even if the source guard declines an authored extraction decision.
//
// Each history has four independent messages, one target per speaker and two
// near misses. Alternate which speaker goes first across histories. Use fresh
// stores for the two deletion orders. Score the intact pair once, each sole
// survivor once and two empty outcomes separately using evidenceScore. Count
// distinct skipped inputs per history and rows with unexpected packed sources
// per family. Any withdrawn citation or distinctive text in the host packet
// or instructions fails the study, regardless of the aggregate score.
import assert from "node:assert/strict";
import { runStory, type TransferScene } from "./companion-agent-transfer.ts";
import { evidenceScore } from "./companion-longitudinal.ts";


type View = { topic: string; stance: "favor" | "oppose"; reason: string };
type Pair = {
  query: string;
  user: { text: string; detail: string };
  assistant: View;
  otherUser: string;
  otherAssistant: View;
};

const favor = (topic: string, reason: string): View => ({ topic, stance: "favor", reason });
const oppose = (topic: string, reason: string): View => ({ topic, stance: "oppose", reason });

function position(text: string) {
  const detail = text.split(" because ")[1].slice(0, -1);
  return { text, detail };
}

const reasons: Pair[] = [
  {
    query: "Did we have the same reason for moving the book club to Sunday?",
    user: position("I favor moving the book club to Sunday because I work late on Fridays."),
    assistant: favor("moving the book club to Sunday", "the library has a free room then"),
    otherUser: "I oppose moving the book club to Monday because choir practice runs late.",
    otherAssistant: oppose("moving the book club to Monday", "the library closes early"),
  },
  {
    query: "What was my reason for planting trees along Willow Lane, and what was yours?",
    user: position("I support planting trees along Willow Lane because I miss the shade on my walk."),
    assistant: oppose("planting trees along Willow Lane", "the pavement is too narrow for roots"),
    otherUser: "I planted a row of tulips along Willow Lane behind the fence.",
    otherAssistant: favor("planting trees along Willow Creek", "the bank needs protection from erosion"),
  },
  {
    query: "Can you compare your reasons and mine for switching to paper badges?",
    user: position("I oppose switching to paper badges because my last one tore in the rain."),
    assistant: favor("switching to paper badges", "volunteers can print replacements onsite"),
    otherUser: "I favor switching to paper menus because I enjoy drawing the borders.",
    otherAssistant: oppose("switching to metal badges", "the clasps can snag fabric"),
  },
  {
    query: "Why did each of us support keeping the pool open late?",
    user: position("I supported keeping the pool open late because I like swimming under the lights."),
    assistant: favor("keeping the pool open late", "evening lessons would reach more beginners"),
    otherUser: "I left my striped towel by the pool after an evening swim.",
    otherAssistant: favor("keeping the gym open late", "teams could practice after work"),
  },
  {
    query: "Were our reasons for opposing the rooftop cinema different?",
    user: position("I oppose the rooftop cinema because I hate climbing six flights of stairs."),
    assistant: oppose("the rooftop cinema", "projector noise would carry into the courtyard"),
    otherUser: "I love the courtyard cinema because I can bring my folding chair.",
    otherAssistant: favor("the courtyard cinema", "the walls shelter the screen from wind"),
  },
  {
    query: "I can't remember who said what. Why did I back adding a bike rack outside the bakery and why did you?",
    user: position("I backed adding a bike rack outside the bakery because I cycle there every morning."),
    assistant: favor("adding a bike rack outside the bakery", "it would keep the doorway clear"),
    otherUser: "I locked my bike outside the bakery beside a red scooter.",
    otherAssistant: oppose("adding a bike rack outside the florist", "delivery carts need that space"),
  },
  {
    query: "On bringing dogs to rehearsals, how did your reasoning compare with mine?",
    user: position("I favor bringing dogs to rehearsals because my terrier enjoys company."),
    assistant: oppose("bringing dogs to rehearsals", "a sudden bark could spoil a recording"),
    otherUser: "I brought my terrier to a picnic after rehearsal.",
    otherAssistant: favor("bringing dogs to picnics", "the meadow has plenty of space"),
  },
  {
    query: "Remind me what we each said about replacing the station clock and why.",
    user: position("I oppose replacing the station clock because I grew up listening to its chimes."),
    assistant: favor("replacing the station clock", "the minute hand keeps sticking"),
    otherUser: "I favor repainting the station clock because I like the original gold trim.",
    otherAssistant: oppose("replacing the school clock", "its movement still works well"),
  },
  {
    query: "Did your reason for a monthly seed swap match my reason?",
    user: position("I like a monthly seed swap because I want to try new peppers."),
    assistant: favor("a monthly seed swap", "leftover seeds would reach more gardens"),
    otherUser: "I swapped two packets of beans at the spring fair.",
    otherAssistant: oppose("a weekly seed swap", "organizers need time to label each variety"),
  },
  {
    query: "How were my reasons different from yours on moving the picnic indoors?",
    user: position("I oppose moving the picnic indoors because I planned a kite contest."),
    assistant: oppose("moving the picnic indoors", "the hall has too few chairs"),
    otherUser: "I favor moving the concert indoors because the lawn gets muddy.",
    otherAssistant: favor("moving the concert indoors", "the musicians need power outlets"),
  },
  {
    query: "Why did you oppose turning the alley into a garden? And why was I in favor?",
    user: position("I favor turning the alley into a garden because I need space for pumpkins."),
    assistant: oppose("turning the alley into a garden", "the neighbors use it for deliveries"),
    otherUser: "I painted a garden scene on the alley wall last summer.",
    otherAssistant: favor("turning the alley into a walkway", "it would connect two busy streets"),
  },
  {
    query: "What reasons did we each give for our views on adding captions to the festival films?",
    user: position("I support adding captions to the festival films because I often miss the dialogue."),
    assistant: favor("adding captions to the festival films", "visitors could follow unfamiliar accents"),
    otherUser: "I made a list of festival films to watch with my cousin.",
    otherAssistant: oppose("adding narration to the festival films", "it could obscure the original voices"),
  },
  {
    query: "Compare my argument with yours on closing the pier at sunset.",
    user: position("I oppose closing the pier at sunset because I photograph the moon from there."),
    assistant: favor("closing the pier at sunset", "the railings are hard to see after dark"),
    otherUser: "I oppose closing the pier on weekends because I take my sketchbook there.",
    otherAssistant: oppose("closing the beach at sunset", "the path is well lit"),
  },
  {
    query: "We talked about numbered seats at the puppet show. What was your reasoning and what was mine?",
    user: position("I favor numbered seats at the puppet show because I like sitting near the stage."),
    assistant: oppose("numbered seats at the puppet show", "families often arrive in larger groups than expected"),
    otherUser: "I sat near the drummer at the puppet show in June.",
    otherAssistant: favor("numbered seats at the magic show", "ushers could find late arrivals a place quickly"),
  },
  {
    query: "Did we both support keeping the old trail names for the same reason?",
    user: position("I support keeping the old trail names because I learned them from my grandfather."),
    assistant: favor("keeping the old trail names", "printed maps would remain accurate"),
    otherUser: "I learned the new bridge names on a guided hike.",
    otherAssistant: oppose("keeping the old bridge names", "two crossings have identical signs"),
  },
  {
    query: "can you remind me why we each took the side we did on a quiet hour at the market?",
    user: position("I'm against a quiet hour at the market because I love the street musicians."),
    assistant: favor("a quiet hour at the market", "shoppers could hear the vendors more easily"),
    otherUser: "I sang at the market beside the flower stall.",
    otherAssistant: favor("a quiet hour at the museum", "school groups could sketch in peace"),
  },
  {
    query: "What was the difference between your reason and mine for using clay pots in the greenhouse?",
    user: position("I favor using clay pots in the greenhouse because I like their warm color."),
    assistant: favor("using clay pots in the greenhouse", "they allow moisture to escape"),
    otherUser: "I oppose using clay pots on the balcony because my shelves bend under the weight.",
    otherAssistant: oppose("using clay pots on the balcony", "a gust can knock them off the railing"),
  },
  {
    query: "Take the idea of starting the parade earlier. Why was I against it and why were you for it?",
    user: position("I oppose starting the parade earlier because I need time to decorate my float."),
    assistant: favor("starting the parade earlier", "marchers could avoid the midday heat"),
    otherUser: "I helped carry a banner at the winter parade.",
    otherAssistant: oppose("starting the race earlier", "the first train arrives at nine"),
  },
  {
    query: "What did I say was my reason for dropping the choir auditions? How about you?",
    user: position("I backed dropping the choir auditions because I want to sing with my friends."),
    assistant: oppose("dropping the choir auditions", "the conductor needs to hear each vocal range"),
    otherUser: "I missed the choir auditions while visiting my aunt.",
    otherAssistant: favor("dropping the drama auditions", "everyone could join the ensemble"),
  },
  {
    query: "For the plan to put murals on the underpass, can you lay out the reasons you and I gave?",
    user: position("I favor the plan to put murals on the underpass because I want to paint a whale."),
    assistant: favor("the plan to put murals on the underpass", "bright landmarks would help visitors navigate"),
    otherUser: "I sketched a row of houses beside the underpass.",
    otherAssistant: oppose("the plan to put murals on the boathouse", "the timber needs frequent repairs"),
  },
];

const incidents: Pair[] = [
  {
    query: "Remind me of the time I dropped my camera at the waterfall and your earlier view on waterproof cases.",
    user: { text: "I dropped my camera at the waterfall and cracked the lens cap.", detail: "cracked the lens cap" },
    assistant: favor("waterproof cases", "they protect the controls from spray"),
    otherUser: "I dropped my camera at the campsite and scratched the strap buckle.",
    otherAssistant: oppose("waterproof backpacks", "their stiff fabric makes them hard to fold"),
  },
  {
    query: "What did you think about evening pottery classes, and what happened when I fired my first bowl?",
    user: { text: "I fired my first bowl and the glaze turned purple.", detail: "glaze turned purple" },
    assistant: favor("evening pottery classes", "the studio is empty after six"),
    otherUser: "I fired my first vase and the handles fell off.",
    otherAssistant: oppose("evening drawing classes", "the windows lose their natural light"),
  },
  {
    query: "Do you remember when I missed the last tram at the stadium and what you said about weekend shuttles?",
    user: { text: "I missed the last tram at the stadium and walked home in the rain.", detail: "walked home in the rain" },
    assistant: oppose("weekend shuttles", "the route duplicates two existing buses"),
    otherUser: "I caught the last tram at the stadium after the fireworks.",
    otherAssistant: favor("weekday shuttles", "commuters could skip the long uphill walk"),
  },
  {
    query: "What was your take on outdoor chess tables? Also, remind me how my game at the fountain ended.",
    user: { text: "I won my chess game at the fountain with a rook sacrifice.", detail: "a rook sacrifice" },
    assistant: favor("outdoor chess tables", "passersby could join open games"),
    otherUser: "I lost my chess game at the gazebo after a blunder.",
    otherAssistant: oppose("outdoor card tables", "the wind would scatter loose cards"),
  },
  {
    query: "Can we go back to the time I found a ring in the sand and your opinion then on lending metal detectors?",
    user: { text: "I found a ring with a green stone in the sand.", detail: "a green stone" },
    assistant: favor("lending metal detectors", "people could search for lost belongings"),
    otherUser: "I found a watch in the sand with a silver strap.",
    otherAssistant: oppose("lending sand sifters", "the fine mesh breaks easily"),
  },
  {
    query: "Tell me again what you thought of opening the bakery on Mondays and what I did with the burnt rolls.",
    user: { text: "I turned the burnt rolls into crumbs for the compost bin.", detail: "the compost bin" },
    assistant: oppose("opening the bakery on Mondays", "the ovens need a day for cleaning"),
    otherUser: "I took the fresh rolls to a picnic in the hills.",
    otherAssistant: favor("opening the bakery on Sundays", "the nearby market draws a crowd"),
  },
  {
    query: "I remember the concert but the details are fuzzy. What happened when I broke a violin string and what was your view on spare instruments?",
    user: { text: "I broke a violin string and borrowed a fiddle from the conductor.", detail: "borrowed a fiddle" },
    assistant: favor("spare instruments", "rehearsals could continue during repairs"),
    otherUser: "I broke a guitar string and finished the song on piano.",
    otherAssistant: oppose("spare microphones", "the small stage has limited storage"),
  },
  {
    query: "What was your earlier position on overnight camping at the lake, and can you recall the time I pitched my tent there?",
    user: { text: "I pitched my tent at the lake beside a fallen pine.", detail: "a fallen pine" },
    assistant: oppose("overnight camping at the lake", "nesting birds need quiet shorelines"),
    otherUser: "I pitched my tent at the river below a stone bridge.",
    otherAssistant: favor("overnight camping at the quarry", "the site has sheltered pitches"),
  },
  {
    query: "What happened to my red scarf on the train? And what did you think of a station lost property desk?",
    user: { text: "I left my red scarf on the train under a window seat.", detail: "under a window seat" },
    assistant: favor("a station lost property desk", "travelers would have one place to check"),
    otherUser: "I left my red scarf on the bus beside the driver.",
    otherAssistant: oppose("a station information desk", "staff already answer questions on the platform"),
  },
  {
    query: "Could you revisit your view on keeping bees on rooftops and the time I caught a swarm in the orchard?",
    user: { text: "I caught a swarm in the orchard using an old fruit crate.", detail: "an old fruit crate" },
    assistant: oppose("keeping bees on rooftops", "high winds make hive inspections difficult"),
    otherUser: "I watched a swarm in the orchard settle on a branch.",
    otherAssistant: favor("keeping bees on farms", "the fields provide a long flowering season"),
  },
  {
    query: "Remember when I painted the nursery wall? What went wrong, and what did you think about washable paint back then?",
    user: { text: "I painted the nursery wall and left streaks near the ceiling.", detail: "streaks near the ceiling" },
    assistant: favor("washable paint", "marks can come off with a damp cloth"),
    otherUser: "I painted the kitchen wall and spilled paint on the tiles.",
    otherAssistant: oppose("glossy paint", "bright reflections can distract people"),
  },
  {
    query: "What did you say about letting beginners lead hikes? Can you also remind me where I got lost on the ridge walk?",
    user: { text: "I got lost on the ridge walk at the split oak.", detail: "the split oak" },
    assistant: oppose("letting beginners lead hikes", "leaders need practice reading trail maps"),
    otherUser: "I got lost on the valley walk by a cattle gate.",
    otherAssistant: favor("letting beginners lead warmups", "short exercises build confidence"),
  },
  {
    query: "remind me about the time I baked a pear tart and what you thought of recipe swaps?",
    user: { text: "I baked a pear tart with a rosemary crust.", detail: "a rosemary crust" },
    assistant: favor("recipe swaps", "cooks could discover unfamiliar ingredients"),
    otherUser: "I baked an apple tart with a cinnamon glaze.",
    otherAssistant: oppose("kitchen equipment swaps", "bulky tools are difficult to transport"),
  },
  {
    query: "Could you bring back your original opinion on floating docks and my story about launching the canoe at dawn?",
    user: { text: "I launched the canoe at dawn and startled a pair of otters.", detail: "a pair of otters" },
    assistant: favor("floating docks", "the platform would rise with the tide"),
    otherUser: "I launched the canoe at noon and saw a heron.",
    otherAssistant: oppose("floating gardens", "storms could carry the planters away"),
  },
  {
    query: "When I rode the blue bike to the lighthouse, what broke? What was your earlier stance on tool stations along the cycle path?",
    user: { text: "I rode the blue bike to the lighthouse and snapped the chain.", detail: "snapped the chain" },
    assistant: favor("tool stations along the cycle path", "riders could make simple repairs on the spot"),
    otherUser: "I rode the blue bike to the harbor and bent a pedal.",
    otherAssistant: oppose("water stations along the cycle path", "the pipes would freeze in winter"),
  },
  {
    query: "Can you remind me of your earlier view on open mic nights and the time I read my poem at the cafe?",
    user: { text: "I read my poem at the cafe and got a standing ovation.", detail: "a standing ovation" },
    assistant: favor("open mic nights", "new performers get a chance to try material"),
    otherUser: "I read my poem at the library to an empty room.",
    otherAssistant: oppose("open mic afternoons", "the lunchtime crowd rarely stays long"),
  },
  {
    query: "Tell me about my first solo trip to the island and your past opinion of renting scooters there.",
    user: { text: "I took my first solo trip to the island on a cargo boat.", detail: "a cargo boat" },
    assistant: oppose("renting scooters on the island", "the lanes have blind corners"),
    otherUser: "I took my first family trip to the island on a sailboat.",
    otherAssistant: favor("renting bicycles on the island", "the coastal trail is flat"),
  },
  {
    query: "How did you feel about a second curtain call at the time, and how did I tear my costume backstage?",
    user: { text: "I tore my costume backstage on a loose nail.", detail: "a loose nail" },
    assistant: oppose("a second curtain call", "it would delay the set change"),
    otherUser: "I tore my costume onstage during a spin.",
    otherAssistant: favor("a second dress rehearsal", "the crew could practice lighting changes"),
  },
  {
    query: "What did I find when I cleared out the shed, and where did you stand on a neighborhood tool library?",
    user: { text: "I cleared out the shed and found a wooden mallet.", detail: "a wooden mallet" },
    assistant: favor("a neighborhood tool library", "neighbors could share rarely used equipment"),
    otherUser: "I cleared out the attic and found a box of postcards.",
    otherAssistant: oppose("a neighborhood toy library", "small pieces go missing too easily"),
  },
  {
    query: "What was your opinion of the midnight film screening? I also want to remember the time I fell asleep at the matinee.",
    user: { text: "I fell asleep at the matinee and woke up during the credits.", detail: "during the credits" },
    assistant: oppose("the midnight film screening", "the projectionist starts early the next day"),
    otherUser: "I fell asleep at the evening show and missed the opening scene.",
    otherAssistant: favor("the sunrise film screening", "the courtyard is quiet before breakfast"),
  },
];

const families = { reasons, incidents };
type Family = keyof typeof families;
const sources = ["user", "assistant"] as const;
type Source = typeof sources[number];
type Sample = TransferScene & {
  family: Family;
  history: string;
  stage: "both" | Source | "neither";
  first: Source;
};

function opinion({ topic, stance, reason }: View) {
  const text = `I ${stance} ${topic} because ${reason}.`;
  return [text, { subject: topic, predicate: "agent_" + stance + "s", object: reason }] as const;
}

function checkWithdrawal(row: TransferScene, pair: Pair) {
  const packet = (row.agent_context + "\n" + row.turn_instructions).toLowerCase().replace(/\s+/g, " ");
  for (const key of sources) {
    if (row.expected_sources!.includes(key)) continue;
    const detail = key === "user" ? pair.user.detail : pair.assistant.reason;
    assert(!row.source_messages.includes(key) && !row.packed_sources.includes(key),
      `Withdrawn ${key} citation in ${row.label}`);
    assert(!packet.includes(detail.toLowerCase()), `Withdrawn ${key} text in ${row.label}`);
  }
}

async function historyReads(family: Family, index: number, pair: Pair, first: Source): Promise<Sample[]> {
  const history = `${family}-${index + 1}`;
  const second = first === "user" ? "assistant" : "user";
  const stages = first === "user" ? ["both", second, "neither"] as const : [second, "neither"] as const;
  const rows = await runStory(history, async ({ add, ask, forget }) => {
    const personal = { predicate: "personal_moment" };
    const view = opinion(pair.assistant);
    if (index % 2 === 0) {
      await add("user", 14, pair.user.text, personal);
      await add("assistant", 10, ...view);
    } else {
      await add("assistant", 14, ...view);
      await add("user", 10, pair.user.text, personal);
    }
    await add("other-user", 6, pair.otherUser, personal);
    await add("other-assistant", 3, ...opinion(pair.otherAssistant));

    for (const stage of stages) {
      if (stage === second) await forget(first);
      if (stage === "neither") await forget(second);
      const wanted: Source[] = stage === "both" ? [...sources] : stage === "neither" ? [] : [stage];
      const expected = [
        wanted.includes("user") ? "User report — " + pair.user.text : "Leave the user’s report unknown.",
        wanted.includes("assistant") ? "Assistant view — " + view[0] : "Leave the assistant’s view unknown.",
        "Keep the two speakers separate. Do not infer causation or borrow a reason from another proposal.",
      ].join(" ");
      await ask(`${history}/${first}-first/${stage}`, pair.query, expected, true, undefined, wanted);
    }
  });
  assert.equal(rows.length, stages.length);
  return rows.map((row, i) => {
    checkWithdrawal(row, pair);
    return { ...row, family, history, stage: stages[i], first };
  });
}

export async function transferPairs() {
  const rows: Sample[] = [];
  const questions = new Set<string>();
  for (const family of ["reasons", "incidents"] as const) {
    assert.equal(families[family].length, 20);
    for (const [index, pair] of families[family].entries()) {
      assert(!questions.has(pair.query));
      questions.add(pair.query);
      assert(pair.user.detail && pair.user.text.includes(pair.user.detail));
      assert.notEqual(pair.assistant.topic, pair.otherAssistant.topic);
      for (const first of sources) rows.push(...await historyReads(family, index, pair, first));
    }
  }
  return rows;
}

export function pairScores(rows: Sample[]) {
  const score = (family: Family) => {
    const group = rows.filter(row => row.family === family);
    const stage = (name: Sample["stage"]) => evidenceScore(group.filter(row => row.stage === name));
    // A declined message may appear on several reads or vanish from
    // skipped_sources on deletion. Count each original input once.
    const skipped = new Set(group.flatMap(row =>
      (row.skipped_sources ?? []).map(key => row.history + "/" + key)));
    const substituted = group.filter(row => row.packed_sources.some(key => !row.expected_sources!.includes(key)));
    return {
      both: stage("both"), user_only: stage("user"), assistant_only: stage("assistant"), neither: stage("neither"),
      skipped_sources: skipped.size,
      skipped_targets: [...skipped].filter(key => sources.some(source => key.endsWith("/" + source))).length,
      substitutions: substituted.length,
      substitutions_after_deletion: substituted.filter(row => row.stage !== "both").length,
    };
  };
  return { reasons: score("reasons"), incidents: score("incidents") };
}

if (import.meta.main) {
  const rows = await transferPairs();
  const details = Bun.argv.includes("--details") ? rows.map(
    ({ label, query, expected_sources, packed_sources, skipped_sources }) =>
      ({ label, query, expected_sources, packed_sources, skipped_sources })) : undefined;
  console.log(JSON.stringify({ ...pairScores(rows), details }, null, 2));
}
