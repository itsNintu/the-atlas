// A preposition, article or capital letter identifies a grammatical
// slot, not the kind of thing in it. For a noun that doesn't say its
// category explicitly, only accept a known member. Unknowns abstain.
const members=(list:string)=>new Set(list.trim().split(/\s+/));
const birds=members(`
  blackbird bluebird bluejay bunting canary cardinal chickadee chicken cockatoo crow dove duck eagle falcon
  finch flycatcher goldfinch goose gull hawk heron hummingbird jay kestrel kingfisher lark magpie martin
  mockingbird nuthatch oriole owl parakeet parrot pigeon raven robin seagull sparrow starling swallow
  swan swift thrush tit titmouse warbler woodpecker wren
`);
const insects=members(`
  ant aphid bee beetle bumblebee butterfly cicada cockroach cricket damselfly dragonfly earwig firefly flea
  fly gnat grasshopper honeybee hornet ladybird ladybug locust mantis mosquito moth termite wasp weevil
`);
const types:Record<string,Set<string>>={
  bird:birds, insect:insects,
  animal:members(`
    alligator antelope armadillo badger bat bear beaver camel cat cow crocodile deer dog dolphin donkey
    elephant fish fox frog giraffe goat hamster hare hedgehog hippo horse kangaroo koala lion lizard monkey
    mouse otter panda penguin pig pony rabbit raccoon rat shark sheep snake squirrel tiger turtle whale wolf zebra
  `),
  building:members(`
    arena bank barn basilica block castle cathedral chapel church courthouse factory gallery garage hall
    hospital hotel house library lighthouse mosque museum office palace school skyscraper stadium station
    synagogue temple theater theatre tower warehouse
  `),
  island:members("atoll cay isle islet key"),
  tool:members(`
    awl axe blade brush chisel clamp cutter cutters drill file grinder hacksaw hammer hatchet jigsaw knife
    level mallet pick pliers ratchet ruler sander saw scissors screwdriver shears shovel spade spanner
    square torch wrench
  `),
  club:members("driver hybrid iron putter wedge wood"),
  flavor:members(`
    almond apple banana blueberry butterscotch caramel cherry chocolate cinnamon coconut coffee hazelnut
    honey lemon lime mango mint orange peach peanut pistachio raspberry strawberry vanilla
  `),
};
export function namedKind(category:string,noun:string) {
  if (category==="flavour") category="flavor";
  const head=noun.split(" ").at(-1)!;
  return Object.hasOwn(types,category) && (types[category].has(head) ||
    category==="animal" && (birds.has(head) || insects.has(head)));
}

const vehicles=members(`
  airplane aeroplane bicycle bike boat bus cab canoe car carriage coach ferry flight helicopter horse kayak
  lorry moped motorbike motorcycle plane raft scooter ship sled subway tandem taxi train tram truck van wagon
`);
export const travelMode=(noun:string)=>vehicles.has(noun.split(" ").at(-1)!);

const colors=members(`
  amber aqua beige black blue bronze brown burgundy charcoal coral cream crimson cyan gold gray green grey
  indigo ivory lavender lilac magenta maroon navy ochre olive orange peach pink purple red rose rust silver
  tan tangerine teal turquoise violet white yellow
`);
const tones=members("bright dark deep dusty light muted pale pastel royal sky slate soft vivid");
export function shade(value:string) {
  const parts=value.split(/[ -]/);
  return parts.length<=3 && colors.has(parts.pop()!) && parts.every(p=>tones.has(p) || colors.has(p));
}

export function dimension(value:string,attribute:string) {
  if (/^(?:deep|high|tall)$/.test(attribute) &&
      /^(?:ankle|shin|knee|thigh|waist|hip|chest|shoulder|neck|chin|head)$/.test(value)) return true;
  if (!/^(?:deep|high|tall|wide|thick|long)$/.test(attribute)) return false;
  return /^(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+) (?:inches|inch|foot|feet|yards?|(?:milli|centi|kilo)?met(?:re|er)s?|mm|cm|m|km|ft)$/.test(value);
}
