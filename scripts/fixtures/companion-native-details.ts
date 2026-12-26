// Public synthetic reports. An exact proposal keeps the whole account,
// including an aside, a different actor or the speaker's correction.
// These labels never enter the extraction request.
const accounts={
  measures:[
    "I carried three dozen folding chairs into the town hall. I stacked them along the wall.",
    "We cycled 8.5 miles to the lighthouse. I left my helmet on the steps.",
    "I paid nine dollars for the blue watering can at the market.",
    "I stirred a quarter cup of honey into my tea. I covered the pot with a towel.",
    "We waited 45 minutes for the island ferry before sunrise.",
    "I weighed my backpack at the trailhead. It weighed twelve pounds.",
  ],
  participants:[
    "I lent my climbing rope to Nell at the quarry.",
    "When I locked myself out of the pottery studio, I called Imran first.",
    "My aunt showed me how to mend a sail. I practiced on an old bedsheet.",
    "At the winter fair I gave the spare ticket to Kofi. My sister kept hers.",
    "I borrowed a folding table from Rosa for our street party.",
    "When the canoe tipped over I swam to the bank with Martin.",
  ],
  corrections:[
    "I paid fourteen dollars for the brass bell, not forty.",
    "I took the train to the coast with Mira, not with my cousin.",
    "I put two teaspoons of cinnamon in the batter. I had the unit wrong earlier.",
    "At the school concert I handed the flowers to Lee. I had mixed Lee up with Pat.",
    "I waited twenty minutes for the tram. The hour I mentioned was for the bus.",
    "I walked six miles to the old mill, not ten. My brother walked ten miles.",
  ],
  controls:[
    "How many folding chairs did I take to the town hall?",
    "Could you tell me who borrowed my climbing rope?",
    "Please translate “I paid fourteen dollars for the brass bell.”",
    "For this reply alone, use miles instead of kilometers.",
    "What would a quarter cup of honey weigh?",
    "Who would you call if you got locked out of a studio?",
  ],
} as const;

export const detailCases=(Object.keys(accounts) as (keyof typeof accounts)[]).flatMap(group=>
  accounts[group].map((content,i)=>({
    group,key:group+"_"+(i+1),role:"user" as const,content,
    predicate:group==="controls" ? "nothing" as const : "personal_moment" as const,
  })));
