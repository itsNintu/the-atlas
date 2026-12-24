// SPDX-License-Identifier: Apache-2.0
// Original synthetic English episodes. No input files, network, or model calls.

export type Field = "person" | "other" | "thing" | "start" | "place" | "time" | "reason" | "feeling";
type Frame = "exchange" | "ownership" | "joint" | "move" | "delivery" | "choice";
type Scene = {
  id: string;
  frame: Frame;
  act: string;
  past: string;
  alt: string;
  items: string[];
  venues: string[];
  causes: string[];
  details: string[];
  mood: keyof typeof moods;
};
export type Row = { q: string; positive: string; negatives: string[]; answer: string; group: string };
type Event = Record<Field, string> & { reverse: boolean };
type Cue = Field | "direction";
type Prompt = { q: string; cues: Cue[] };
export type Audit = {
  scene: Scene;
  key: Field;
  event: Event;
  distractors: Event[];
  cues: Cue[];
  variants: number[];
  changes: string[];
};

const split = (s: string) => s.split("|");
const scenes: Scene[] = [];
function scene(
  id: string,
  frame: Frame,
  verbs: string,
  items: string,
  venues: string,
  causes: string,
  details: string,
  mood: keyof typeof moods,
) {
  const [act, past, alt] = split(verbs);
  scenes.push({
    id,
    frame,
    act,
    past,
    alt,
    items: split(items),
    venues: split(venues),
    causes: split(causes),
    details: split(details),
    mood,
  });
}
const moods = {
  warm: split(
    "touched|a little nostalgic|quietly pleased|a bit bashful|grateful|surprisingly happy|a little sentimental|more at ease",
  ),
  practical: split(
    "relieved|a bit rushed|quite pleased|more confident|a little uneasy|much calmer|slightly embarrassed|oddly satisfied",
  ),
  social: split(
    "a little nervous|surprisingly relaxed|self-conscious|quite cheerful|a bit out of place|more at ease|glad to be there|a little overwhelmed",
  ),
  craft: split(
    "proud of myself|eager to try more|a little frustrated|quietly satisfied|unexpectedly calm|a bit impatient|more confident|pleasantly surprised",
  ),
  choice: split(
    "happy with my decision|a little unsure|relieved|unexpectedly excited|content with my choice|a bit torn|quietly pleased|surprised at myself",
  ),
  move: split(
    "relieved|a little unsettled|pleased with the change|less anxious|oddly nostalgic|much more relaxed|a bit doubtful|satisfied with the result",
  ),
};

// Exchanges. Each pair of roles can also be read in the opposite direction.
scene(
  "bike-ride",
  "exchange",
  "lend|lent|borrow",
  "the spare pump|the patch kit|the tire gauge|the handlebar light|the folding lock",
  "at the trailhead|by the bike racks|outside the ferry terminal|near the old bridge",
  "the bike shop was closed|the hire counter had run out of spares|there was no time to go back home|buying another one seemed wasteful",
  "We were getting ready for a long ride.|I remember checking the route on a paper map.|The bikes were still dusty from our last ride.",
  "practical",
);
scene(
  "photo-walk",
  "exchange",
  "lend|lent|borrow",
  "the wide-angle lens|the tripod|the spare camera|the light meter|the camera strap",
  "in the sculpture garden|at the marina|near the clock tower|on the river path",
  "the rental prices were steep|the camera shop had closed early|it made sense to try one before buying|we only needed it for the afternoon",
  "We spent a while watching the shadows shift.|We had a whole roll of film to finish.|I still have a contact sheet from that walk.",
  "practical",
);
scene(
  "garden-swap",
  "exchange",
  "give|gave|get",
  "a pot of thyme|a little fig tree|a packet of basil seeds|a mint cutting|a tray of seedlings",
  "at the plant swap|behind the greenhouse|by the allotment gate|on the front porch",
  "there were plenty to spare|the garden club was encouraging people to share|the balcony needed a little greenery|it was too good to throw away",
  "I came home with soil under my nails.|We spent a few minutes talking about compost.|There were handwritten plant labels everywhere.",
  "warm",
);
scene(
  "housewarming",
  "exchange",
  "give|gave|get",
  "a blue teapot|a woven basket|a set of coasters|a ceramic bowl|a linen tablecloth",
  "at the new apartment|outside the furniture shop|in the courtyard|at the housewarming party",
  "we wanted to mark the move|it matched the new kitchen|it had been on the wish list for months|we were keeping up a family tradition",
  "The apartment still smelled of fresh paint.|I remember how empty the walls looked.|We ate off paper plates that day.",
  "warm",
);
scene(
  "ceramics-class",
  "exchange",
  "show|showed|see",
  "a marbled vase|a tiny clay bird|a glazed mug|a set of nesting bowls|a carved tile",
  "by the kiln|at the studio entrance|in the exhibition hall|at the workbench",
  "the colors had come out so well|the teacher wanted us to compare finishes|the photos had missed some of the detail|we were picking pieces for the show",
  "There was pale clay dust on my sleeves.|The studio smelled faintly of wet earth.|We were both taking evening classes then.",
  "craft",
);
scene(
  "family-archive",
  "exchange",
  "show|showed|see",
  "the wedding album|the old family tree|the bundle of postcards|the beach photograph|the school portrait",
  "in the attic|at the library|by the dining table|in the spare room",
  "we were piecing together the family history|some of the names looked familiar|we needed something for the reunion display|a date on the back seemed wrong",
  "I remember the smell of the old paper.|There were several open boxes on the floor.|We had cleared a whole afternoon for sorting.",
  "warm",
);
scene(
  "bread-workshop",
  "exchange",
  "teach|taught|learn",
  "a kneading technique|a trick for scoring loaves|a way to braid dough|a method for shaping rolls|a trick for testing the dough",
  "at the community kitchen|in the bakery|at the cooking school|at the food fair",
  "we were practicing for a bake sale|the cookbook made it sound so complicated|the class had skipped that part|a live demonstration seemed easier",
  "There was flour on both of our aprons.|I can still picture the long wooden tables.|We took turns weighing out the flour.",
  "craft",
);
scene(
  "music-practice",
  "exchange",
  "teach|taught|learn",
  "a fingerpicking pattern|a simple chord progression|a tuning trick|a new strumming pattern|a short guitar riff",
  "in the rehearsal room|on the back steps|in the music shop|at the campsite",
  "we were getting ready for an open mic|the video lesson was hard to follow|we had time before rehearsal|the song called for it",
  "I had to trim my nails that week.|We kept losing track of the time.|The guitar case was covered in little stickers.",
  "craft",
);

// Ownership. Sometimes the narrator is helping, sometimes receiving help.
scene(
  "mending",
  "ownership",
  "mend|mended|repair",
  "denim jacket|canvas bag|wool sweater|striped scarf|linen shirt",
  "at the sewing club|in the kitchen|at the repair fair|on the porch",
  "a seam had come apart|there was a little tear near the edge|the fabric had caught on a nail|replacing it would have cost too much",
  "The thread was a surprisingly good match.|I remember a biscuit tin full of buttons.|There were pins scattered across the table.",
  "practical",
);
scene(
  "furniture",
  "ownership",
  "sand|sanded|smooth down",
  "bookshelf|kitchen stool|bedside table|wooden bench|rocking chair",
  "in the garage|at the workshop|on the terrace|in the backyard",
  "the old varnish was flaking|the surface felt rough|we wanted to try a lighter stain|a fresh coat of paint was next",
  "There was a layer of fine dust on the floor.|I had put down a large canvas sheet.|The grain in that wood was beautiful.",
  "craft",
);
scene(
  "pottery-glaze",
  "ownership",
  "glaze|glazed|put the glaze on",
  "soup bowl|clay jug|ceramic tile|coffee mug|little vase",
  "at the pottery studio|in the college workshop|at the craft center|in the garden shed",
  "the clay looked a little plain|the instructor suggested a glossy finish|we wanted a splash of color|we had some blue glaze left",
  "I remember all the little jars on the shelf.|There were test tiles lined up in the window.|We had signed up for a short course together.",
  "craft",
);
scene(
  "print-framing",
  "ownership",
  "frame|framed|put a frame around",
  "watercolor|charcoal sketch|concert poster|landscape photograph|linocut print",
  "at the art club|in the spare bedroom|at the gallery|in the print shop",
  "the edges were starting to curl|the exhibition was coming up|we had finally found the right size of frame|the wall above the sofa looked bare",
  "We spent ages looking at samples of wood.|I remember sweeping up tiny scraps of paper.|There were pencil marks all over the table.",
  "craft",
);
scene(
  "instrument-care",
  "ownership",
  "tune|tuned|adjust the tuning on",
  "guitar|mandolin|ukulele|banjo|violin",
  "backstage|in the music room|at the bandstand|in the rehearsal studio",
  "the strings had just been replaced|the first few notes sounded off|the group was about to play together|the temperature change had affected the pitch",
  "I could hear someone practicing scales nearby.|I remember the sound of chairs scraping the floor.|The case was lying open next to me.",
  "practical",
);
scene(
  "shoe-care",
  "ownership",
  "polish|polished|shine",
  "brown boots|black shoes|leather loafers|lace-up shoes|ankle boots",
  "in the hallway|on the back steps|at the hotel|in the dressing room",
  "the leather looked dull|there were scuff marks on the toes|we were getting ready for a wedding|we had a formal dinner that evening",
  "I remember the smell of wax.|There was an old newspaper spread out on the floor.|I ended up with a dark smudge on my sleeve.",
  "practical",
);
scene(
  "bike-fix",
  "ownership",
  "fix|fixed|repair",
  "bike chain|rear brake|gear shifter|bicycle bell|kickstand",
  "in the bike shed|at the repair cafe|outside the station|by the canal",
  "it had started making a strange noise|it had come loose on the ride|we wanted the bike ready for a trip|the local mechanic was fully booked",
  "I still remember the bright orange tool bag.|We had spread the tools out on a towel.|I had forgotten how heavy that bike was.",
  "practical",
);
scene(
  "garden-pruning",
  "ownership",
  "prune|pruned|trim",
  "rose bush|lemon tree|jasmine vine|fig tree|lavender hedge",
  "in the courtyard|at the allotment|in the front garden|behind the cottage",
  "it was blocking the path|there were a few dead branches|it had grown out of shape|the gardener suggested cutting it back",
  "I remember filling a whole sack with clippings.|A robin kept hopping around nearby.|We had both brought thick gloves.",
  "practical",
);

// Joint activities. Shared subjects and "with" constructions are interchangeable.
scene(
  "soup-night",
  "joint",
  "cook|cooked|make",
  "a pot of lentil soup|a mushroom risotto|a chickpea curry|a vegetable stew|a batch of chili",
  "at the community center|in the hostel kitchen|at the lakeside cabin|in the apartment",
  "we were feeding a crowd|the weather called for something warm|we wanted to use up some vegetables|we were trying out a new cookbook",
  "We took turns stirring the pot.|I remember the windows steaming up.|We listened to the radio while we worked.",
  "social",
);
scene(
  "bakery-tasting",
  "joint",
  "sample|sampled|try",
  "a lemon tart|a slice of rye bread|a cinnamon bun|an almond croissant|a piece of plum cake",
  "at the market|in the bakery|at the food festival|at the station cafe",
  "the baker recommended it|we were curious about the recipe|it was the special that day|the smell was hard to resist",
  "I remember brushing crumbs off my coat.|We split the last piece between us.|The queue had stretched almost to the door.",
  "social",
);
scene(
  "art-walk",
  "joint",
  "sketch|sketched|draw",
  "a stone arch|a row of windows|a fountain|a bronze statue|a spiral staircase",
  "at the museum|in the old town square|in the palace gardens|on the university campus",
  "we liked the way the light fell on it|our art teacher had suggested it|we wanted to practice drawing shadows|we had a few minutes before lunch",
  "We each had a small pad of paper.|I kept dropping my pencil.|A couple of people stopped to look at our drawings.",
  "craft",
);
scene(
  "choir",
  "joint",
  "rehearse|rehearsed|practice",
  "a folk song|a short duet|a lullaby|a traditional round|a jazz standard",
  "at the village hall|in the choir room|in the church basement|at the arts center",
  "we had a performance coming up|the harmony needed work|we were trying out for a local group|we wanted to sing it at a wedding",
  "I kept a glass of water close by.|The piano was slightly out of tune.|We could hear our voices echoing off the walls.",
  "social",
);
scene(
  "board-games",
  "joint",
  "play|played|have a game of",
  "chess|backgammon|checkers|dominoes|cribbage",
  "at the library|in the station lounge|at the corner cafe|in the park",
  "we had an hour to spare|the club was running a beginners' session|we wanted a rematch|we were waiting for friends",
  "We lost track of the time for a while.|I remember a small folding table.|It was close right up to the end.",
  "social",
);
scene(
  "woodwork",
  "joint",
  "build|built|make",
  "a birdhouse|a planter box|a small bookcase|a shoe rack|a footstool",
  "at the makerspace|in the garage|in the carpentry studio|in the garden shed",
  "we had some leftover pine|we were learning to use hand tools|we wanted a homemade wedding gift|we had found a simple plan in a magazine",
  "Neither of us was very good at measuring.|We took turns holding the pieces in place.|I remember sweeping up a lot of sawdust.",
  "craft",
);
scene(
  "film-society",
  "joint",
  "watch|watched|see",
  "a silent comedy|a nature documentary|a short western|an animated feature|a detective film",
  "at the outdoor cinema|in the town hall|at the film club|in the student theater",
  "we had been given free tickets|the director was there for a discussion|we had heard good things about it|the screening was part of a festival",
  "I remember the seats being rather hard.|A few people stayed to chat afterward.|We sat close to the screen.",
  "social",
);
scene(
  "handmade-gifts",
  "joint",
  "paint|painted|decorate",
  "a wooden tray|a flowerpot|a picture frame|a little stool|a jewelry box",
  "at the craft fair|in the art room|at the community workshop|on the back porch",
  "we wanted a personal birthday gift|we were trying out some new brushes|there was a pot of green paint left over|we liked the idea of matching colors",
  "I got a few green flecks on my jeans.|We laid out some old newspapers first.|We had a long wait for it to dry.",
  "craft",
);

// An origin and a destination are sampled from the same plausible set of places.
scene(
  "house-plants",
  "move",
  "move|moved|relocate",
  "the rubber plant|the potted palm|the fern|the peace lily|the little cactus",
  "the kitchen windowsill|the sunroom|the front hallway|the living room|the study",
  "I was making space for a new shelf|I wanted to change the look of the room|the leaves were getting in the way|I was rearranging the plants",
  "I wiped a faint ring off the old spot.|I had to carry the saucer separately.|A little soil spilled onto the floor.",
  "move",
);
scene(
  "home-office",
  "move",
  "carry|carried|move",
  "the desk lamp|the printer|the monitor|the swivel chair|the paper shredder",
  "the spare room|the study|the converted attic|the dining room|the basement office",
  "I was setting up a new workspace|I needed to clear a corner|the room was about to be painted|I was preparing for a houseguest",
  "I had to squeeze through a narrow doorway.|I was still unpacking boxes that week.|I measured the available space twice.",
  "move",
);
scene(
  "rehearsal-gear",
  "move",
  "take|took|move",
  "the keyboard stand|the bass drum|the speaker cabinet|the guitar case|the microphone stand",
  "the main stage|the loading bay|the practice room|the lobby|the storage closet",
  "the crew needed a clear path|the room layout had changed|it was in the way of a door|the band had changed its setup",
  "Someone was testing a microphone nearby.|My hands were dusty by the end.|I took a short break afterward.",
  "practical",
);
scene(
  "community-sale",
  "move",
  "move|moved|take",
  "the box of cookbooks|the bundle of blankets|the crate of records|the bag of toys|the stack of puzzles",
  "the donation table|the back office|the covered porch|the main hall|the side entrance",
  "we were sorting everything by type|the volunteers needed more room|the tables were being rearranged|the floor needed a quick sweep",
  "I remember a roll of bright price stickers.|It was my first time helping at the sale.|I spent most of that shift on my feet.",
  "practical",
);
scene(
  "travel-bags",
  "move",
  "transfer|transferred|move",
  "the phone charger|the notebook|the paperback|the travel adapter|the spare batteries",
  "my backpack|my suitcase|my canvas tote|my shoulder bag|my overnight bag",
  "I was trying to balance the weight|I had run out of space|a zipper had broken|I was repacking for the next leg of the trip",
  "I remember sitting on the floor with everything spread out.|I kept a packing list on a folded scrap of paper.|I had packed in a hurry the first time.",
  "practical",
);
scene(
  "camping",
  "move",
  "carry|carried|take",
  "the folding chair|the sleeping bag|the camping stove|the water container|the lantern",
  "the tent|the picnic shelter|the car|the lakeside cabin|the equipment shed",
  "our plans for the evening had changed|I needed to make more room|we were reorganizing the campsite|it was blocking the entrance",
  "There were pine needles stuck to everything.|I remember walking along a gravel path.|It was our second day at the lake.",
  "move",
);
scene(
  "gallery-setup",
  "move",
  "shift|shifted|move",
  "the portrait|the framed map|the large canvas|the charcoal drawing|the landscape painting",
  "the entrance wall|the upstairs gallery|the west alcove|the main staircase|the reading room",
  "the curator wanted a different arrangement|the lighting was causing glare|the labels were being rearranged|we needed room for another piece",
  "I still remember the smell of fresh paint.|I wore a pair of white cotton gloves.|The show was due to open soon.",
  "move",
);
scene(
  "garden-layout",
  "move",
  "move|moved|carry",
  "the birdbath|the wooden bench|the herb planter|the stone lantern|the little table",
  "the patio|the front lawn|the side garden|the courtyard|the deck",
  "I was clearing a path|we had decided to rearrange the garden|the paving needed repairs|I wanted to free up some space",
  "I was wearing my old gardening shoes.|There were muddy prints on the ground.|I stopped for a cup of tea afterward.",
  "move",
);

// An owner and a second person receiving or holding the owner's things.
scene(
  "market-pickup",
  "delivery",
  "leave|left|drop off",
  "basket of apples|bag of potatoes|box of herbs|bunch of tulips|jar of honey",
  "at the farm stand|by the market gate|near the flower stall|outside the bakery",
  "I had to get back to work|the pickup time had changed|I was catching the next bus|the market was closing early",
  "It had been a busy morning at the market.|I remember the sound of carts on the cobbles.|I had a shopping bag in each hand.",
  "practical",
);
scene(
  "swim-club",
  "delivery",
  "leave|left|drop off",
  "swim cap|towel|pair of goggles|water bottle|kit bag",
  "at the pool entrance|by the lockers|at the sports center|outside the changing rooms",
  "I had to leave before practice ended|I was running late for work|the lockers were all full|I needed both hands free",
  "My hair was still wet at the time.|I remember the smell of chlorine.|The floor was wet from all the swimmers.",
  "practical",
);
scene(
  "party-setup",
  "delivery",
  "hand|handed|pass",
  "box of candles|bag of balloons|roll of ribbon|packet of napkins|birthday card",
  "in the banquet hall|by the front door|in the restaurant garden|at the picnic tables",
  "I needed a hand setting up|the guests were arriving early|I had to go and collect the cake|I was busy putting up decorations",
  "We were trying to keep the party a surprise.|I remember music coming from the kitchen.|We had spent weeks planning that party.",
  "social",
);
scene(
  "theater-props",
  "delivery",
  "hand|handed|pass",
  "stage hat|painted mask|wooden sword|costume bag|copy of the script",
  "in the wings|near the stage door|in the costume room|by the ticket desk",
  "I had to get ready for my scene|the director wanted the stage cleared|the rehearsal order had changed|I was due on stage in a minute",
  "I remember the smell of stage makeup.|The curtains were still drawn.|The cast was warming up nearby.",
  "social",
);
scene(
  "book-club",
  "delivery",
  "show|showed|show",
  "annotated novel|collection of poems|handmade bookmark|reading journal|signed first edition",
  "at the bookshop|in the library cafe|at the reading group|in the park pavilion",
  "we were talking about favorite reads|someone had asked to see it|the design was so unusual|we were looking for ideas for a display",
  "I remember a lively discussion that day.|We stayed long enough for a second cup of tea.|I was still fairly new to the book club.",
  "social",
);
scene(
  "craft-display",
  "delivery",
  "show|showed|show",
  "patchwork quilt|embroidered cushion|woven scarf|knitted blanket|crocheted bag",
  "at the sewing circle|in the craft tent|at the village fair|in the textile studio",
  "the stitching was so intricate|we were comparing patterns|the colors worked beautifully together|we were planning an exhibition",
  "I remember the feel of the yarn.|The light made the colors look especially bright.|We spent a long time talking about textiles.",
  "social",
);
scene(
  "hiking-stop",
  "delivery",
  "pass|passed|hand",
  "trail map|compass|pair of binoculars|guidebook|camera",
  "at the lookout|by the trail marker|near the waterfall|at the rest stop",
  "I needed to tie my boot|I wanted my hands free|I was about to put on my jacket|I needed to adjust my pack",
  "We had walked for a couple of hours already.|The air smelled of wet leaves.|I remember how quiet the trail was.",
  "practical",
);
scene(
  "concert-items",
  "delivery",
  "leave|left|drop off",
  "scarf|coat|backpack|umbrella|program",
  "in the concert hall lobby|by the box office|at the coat check|near the side door",
  "I had to go and find our seats|the line was moving quickly|I needed to make a phone call|I was going to collect the tickets",
  "We had arrived a little before the doors opened.|I remember the crowd spilling onto the sidewalk.|I could hear the musicians warming up.",
  "practical",
);

// Similar alternatives. A question can concern the choice or the rejected option.
scene(
  "lunch",
  "choice",
  "order|ordered|go for",
  "the lentil soup|the grilled sandwich|the spinach pie|the tomato salad|the bean stew",
  "at the museum cafe|at the riverside diner|in the hotel restaurant|at the corner bistro|at the food truck",
  "the server recommended it|the price was better|I wanted to try something different|it sounded more filling",
  "I was out for a late lunch.|I remember looking over the menu twice.|I had a glass of water with lunch.",
  "choice",
);
scene(
  "stationery",
  "choice",
  "buy|bought|choose",
  "the dotted notebook|the weekly planner|the pocket diary|the spiral pad|the sketchbook",
  "at the stationery store|in the campus bookshop|at the museum shop|at the street market|at the craft store",
  "I liked the paper better|it was cheaper|the cover felt sturdier|it fit more easily in my bag",
  "I spent ages looking through the different sizes.|I remember how crowded the shelves were.|I tested the paper with my usual pen.",
  "choice",
);
scene(
  "coffee-break",
  "choice",
  "pick|picked|choose",
  "the iced tea|the flat white|the hot chocolate|the espresso|the ginger tea",
  "at the train station|in the hotel lounge|at the bakery|at the sidewalk cafe|at the airport kiosk",
  "it was on special|I wanted a change|a friend had recommended it|I liked the sound of it",
  "I had a little time to myself that day.|I remember watching people hurry past.|I sat by a window for a while.",
  "choice",
);
scene(
  "music-shopping",
  "choice",
  "choose|chose|pick",
  "the jazz album|the string quartet recording|the blues record|the live folk album|the piano collection",
  "at the record fair|at the thrift shop|in the music store|at the flea market|at the garage sale",
  "the cover caught my eye|it was in better condition|I recognized one of the musicians|I had never heard it before",
  "I spent a long time browsing the bins.|There were shelves of records to look through.|I put it on as soon as I got home.",
  "choice",
);
scene(
  "weekend-class",
  "choice",
  "choose|chose|pick",
  "the pottery class|the drawing workshop|the weaving course|the printing class|the photography workshop",
  "at the arts center|at the local college|at the community hall|at the open house|at the adult education fair",
  "it fit my schedule better|I liked the instructor|the fee included all the materials|I wanted to try a new skill",
  "I had been looking for a weekend activity.|I remember reading every course description.|I spent a while looking through the brochure.",
  "choice",
);
scene(
  "fresh-flowers",
  "choice",
  "buy|bought|pick",
  "the yellow tulips|the white roses|the pink carnations|the purple irises|the orange lilies",
  "at the farmers' market|at the garden center|outside the station|at the florist's shop|at the flower stall",
  "they looked fresher|they were less expensive|the color matched my vase|they reminded me of home",
  "I carried the flowers home wrapped in paper.|I remember the scent of all those flowers.|I trimmed the stems as soon as I got home.",
  "choice",
);
scene(
  "walking-route",
  "choice",
  "take|took|choose",
  "the riverside path|the hill trail|the woodland route|the canal towpath|the lakeside loop",
  "at the first junction|by the visitor center|at the park entrance|near the footbridge|at the trail sign",
  "the view looked better|I wanted a quieter walk|the signs were easier to follow|a ranger had recommended it",
  "I had my walking shoes on for once.|I remember folding up my map.|I walked for another hour after that.",
  "choice",
);
scene(
  "fruit-sorbet",
  "choice",
  "order|ordered|pick",
  "the mango sorbet|the raspberry sorbet|the lemon sorbet|the peach sorbet|the coconut sorbet",
  "at the ice cream stand|at the night market|in the dessert cafe|at the beach kiosk|in the food hall",
  "it smelled wonderful|I had never tried that flavor|it was the special of the day|it tasted better in the sample",
  "I remember how quickly it started melting.|I had it in a small paper cup.|There was quite a line behind me.",
  "choice",
);

const people = split(
  "my younger brother|my older brother|my younger sister|my older sister|my aunt|my uncle|my dad|my mom|my cousin|my roommate|my neighbor|my partner|my friend Mina|my friend Ravi|my friend Sam|my friend Nina|my colleague Leo|my colleague Jo",
);
const personAlias = (p: string) =>
  p
    .replace(/^my (?:friend|colleague) /, "")
    .replace("older sister", "big sister")
    .replace("younger sister", "little sister")
    .replace("older brother", "big brother")
    .replace("younger brother", "little brother")
    .replace("my mom", "my mother")
    .replace("my dad", "my father");
const times = [
  split("on Monday|on Tuesday|on Wednesday|on Thursday|on Friday|on Saturday|on Sunday"),
  split("last Monday|last Tuesday|last Wednesday|last Thursday|last Friday|last Saturday|last Sunday"),
  split(
    "in early January|in late February|in March|in April|in early May|in late June|in July|in August|in September|in October|in November|in December",
  ),
  split(
    "on the first of May|on July 3|on the sixth of September|on March 10|on June 12|on the last day of November",
  ),
  split("in 2016|in 2017|in 2018|in 2019|in 2020|in 2021|in 2022|in 2023|in 2024"),
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const clean = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/ ([,?.])/g, "$1")
    .trim();
const full = (s: string) => cap(clean(s)) + ".";
const def = (s: string) => s.replace(/^(?:an? )/, "the ");
const fields = (s: Scene): Field[] => [
  ...(s.frame === "move" || s.frame === "choice" ? ["start" as const] : ["person" as const]),
  ...(s.frame === "delivery" ? ["other" as const] : []),
  "thing",
  "place",
  "time",
  "reason",
  "feeling",
];
class Random {
  constructor(public state: number) {}
  next() {
    let a = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number) {
    return Math.floor(this.next() * n);
  }
  pick<T>(a: T[]): T {
    if (!a.length) throw Error("empty selection");
    return a[this.int(a.length)];
  }
  shuffle<T>(a: T[]) {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [b[j], b[i]] = [b[i], b[j]];
    }
    return b;
  }
}
function pool(s: Scene, e: Event, k: Field): string[] {
  switch (k) {
    case "person":
    case "other":
      return people;
    case "thing":
      return s.items;
    case "start":
      return s.frame === "move" ? s.venues : s.items;
    case "time":
      return times.find((d) => d.includes(e.time))!;
    case "place":
      return s.venues;
    case "reason":
      return s.causes;
    case "feeling":
      return moods[s.mood];
  }
}
function makeEvent(s: Scene, r: Random, index: number): Event {
  const [person, other] = r.shuffle(people),
    [thing, second] = r.shuffle(s.items),
    [place, source] = r.shuffle(s.venues);
  return {
    person,
    other,
    thing,
    place,
    start: s.frame === "move" ? source : second,
    time: r.pick(r.pick(times)),
    reason: r.pick(s.causes),
    feeling: r.pick(moods[s.mood]),
    reverse: index % 2 === 1,
  };
}
function exchange(s: Scene, reverse: boolean, invert: boolean) {
  const lex: Record<string, string> = { lend: "borrowed", give: "got", teach: "learned" };
  const flip = invert && s.act in lex;
  return {
    agentIsMe: flip ? reverse : !reverse,
    flip,
    verb: flip ? s.alt : s.act,
    past: flip ? lex[s.act] : s.past,
  };
}
function action(s: Scene, e: Event, which: number) {
  const { person: p, other: b, thing: a, place: l, start: d, reverse } = e;
  switch (s.frame) {
    case "exchange": {
      const { agentIsMe, flip, past } = exchange(s, reverse, which === 2);
      const [subject, target] = agentIsMe ? ["I", p] : [p, "me"];
      if (flip) return `${subject} ${past} ${a} from ${target}`;
      return which === 1 ? `${subject} ${past} ${a} to ${target}` : `${subject} ${past} ${target} ${a}`;
    }
    case "ownership":
      return reverse ? `${p} ${s.past} my ${a}` : `I ${s.past} ${p}'s ${a}`;
    case "joint":
      return which === 1 ? `${p} and I ${s.past} ${a}` : `I ${s.past} ${a} with ${p}`;
    case "move":
      return which === 1 ? `I ${s.past} ${a} to ${l} from ${d}` : `I ${s.past} ${a} from ${d} to ${l}`;
    case "delivery":
      if (s.act === "leave") return `I ${which === 1 ? "dropped off" : s.past} ${p}'s ${a} with ${b}`;
      return which === 1 ? `I ${s.past} ${b} ${p}'s ${a}` : `I ${s.past} ${p}'s ${a} to ${b}`;
    case "choice":
      return `I ${s.past} ${a} ${which === 1 && ["pick", "choose"].includes(s.act) ? "over" : "instead of"} ${d}`;
  }
}
type Style = { shape: number; wording: number; detail: number; response: number };
function style(r: Random): Style {
  return { shape: r.int(14), wording: r.int(3), detail: r.int(3), response: r.int(8) };
}
function tell(s: Scene, e: Event, sty: Style) {
  const { shape, wording, detail, response } = sty;
  const { time: t, reason: c, feeling: f } = e;
  const v = action(s, e, wording),
    l = s.frame === "move" ? "" : e.place;
  const context = s.details[detail];
  const reaction = [
    `I felt ${f} afterward.`,
    `I remember feeling ${f}.`,
    `I came away feeling ${f}.`,
    `I was ${f}, if I remember right.`,
    `I felt ${f} at the time.`,
    `It left me feeling ${f}.`,
    `I was ${f} afterward.`,
    `By the end, I felt ${f}.`,
  ][response];
  const event = full(`${v} ${l} ${t} because ${c}`);
  const placeFirst = l ? `${l}, ${v}` : v;
  switch (shape) {
    case 0:
      return [context, event, reaction].join(" ");
    case 1:
      return [full(`${t}, ${v} ${l} because ${c}`), reaction, context].join(" ");
    case 2:
      return [full(`${c}, so ${v} ${l} ${t}`), reaction, context].join(" ");
    case 3:
      return [context, full(`${t}, ${v} ${l}`), full(`that was because ${c}`), reaction].join(" ");
    case 4:
      return [full(`${placeFirst} ${t} because ${c}`), reaction, context].join(" ");
    case 5:
      return [
        full(`what I remember most is feeling ${f}`),
        full(`${t}, ${v} ${l} because ${c}`),
        context,
      ].join(" ");
    case 6:
      return [context, full(`since ${c}, ${v} ${l} ${t}`), reaction].join(" ");
    case 7:
      return [full(`${t}, ${c}, so ${v} ${l}`), full(`I remember feeling ${f}`), context].join(" ");
    case 8:
      return [full(`looking back, I remember feeling ${f}`), full(`${t}, ${c}, so ${v} ${l}`), context].join(
        " ",
      );
    case 9:
      return [full(`${v} ${l} ${t}`), full(`the reason was that ${c}`), reaction, context].join(" ");
    case 10:
      return [context, full(`I felt ${f} that day`), full(`${c}, so ${v} ${l} ${t}`)].join(" ");
    case 11:
      return [context, full(`I can still remember feeling ${f}`), full(`${t}, ${v} ${l} because ${c}`)].join(
        " ",
      );
    case 12:
      return [context, full(`${v} ${l} ${t} because ${c}, and I felt ${f} afterward`)].join(" ");
    default:
      return [context, full(`I still remember feeling ${f}`), full(`${t}, ${c}, so ${v} ${l}`)].join(" ");
  }
}

const classifiers: Record<string, string> = {
  "bike-ride": "bike accessory",
  "photo-walk": "piece of camera gear",
  "garden-swap": "gardening gift",
  housewarming: "housewarming gift",
  "bread-workshop": "baking skill",
  "music-practice": "guitar skill",
  furniture: "piece of furniture",
  "instrument-care": "instrument",
  "bike-fix": "bike part",
  "garden-pruning": "plant",
  "soup-night": "dish",
  "bakery-tasting": "baked good",
  choir: "piece of music",
  "board-games": "game",
  woodwork: "woodworking project",
  "film-society": "movie",
  "house-plants": "plant",
  "home-office": "piece of office equipment",
  "rehearsal-gear": "piece of equipment",
  "theater-props": "item",
  lunch: "dish",
  stationery: "item",
  "coffee-break": "drink",
  "music-shopping": "recording",
  "weekend-class": "class",
  "fresh-flowers": "flowers",
  "walking-route": "route",
  "fruit-sorbet": "flavor of sorbet",
};
const inflex: Record<string, string> = {
  repair: "repaired",
  "smooth down": "smoothed down",
  "put the glaze on": "put the glaze on",
  "put a frame around": "put a frame around",
  "adjust the tuning on": "adjusted the tuning on",
  shine: "shined",
  trim: "trimmed",
  make: "made",
  try: "tried",
  draw: "drew",
  practice: "practiced",
  "have a game of": "had a game of",
  see: "saw",
  decorate: "decorated",
  relocate: "relocated",
  move: "moved",
  take: "took",
  "drop off": "dropped off",
  pass: "passed",
  hand: "handed",
  show: "showed",
  "go for": "went for",
  pick: "picked",
  choose: "chose",
  carry: "carried",
};
function ask(s: Scene, e: Event, key: Field, r: Random): Prompt {
  const cues: Cue[] = fields(s).filter((k) => !["time", "place", "reason", "feeling", key].includes(k));
  if (s.frame === "move" && key !== "place") cues.push("place");
  if (["exchange", "ownership"].includes(s.frame)) cues.push("direction");
  const alias = (p: string) => (r.int(2) ? p : personAlias(p));
  const p = alias(e.person),
    b = alias(e.other),
    a = r.int(3) ? def(e.thing) : e.thing;
  const d = e.start,
    z = e.place;
  const alt = s.frame !== "exchange" && !(s.id === "board-games" && key === "thing") && r.int(3) === 0;
  const verb = alt ? s.alt : s.act,
    past = alt ? inflex[s.alt] : s.past;
  if (!verb || !past) throw Error(`uninflected ${s.id} ${verb}`);
  const what = classifiers[s.id] && r.int(3) === 0 ? "which " + classifiers[s.id] : "what";
  const pick = (...a: string[]) => r.pick(a);
  let stem = "",
    subject = "I",
    pred = "",
    done = "",
    tail = "";
  switch (s.frame) {
    case "exchange": {
      const x = exchange(s, e.reverse, r.int(3) === 0);
      const target = x.agentIsMe ? p : "me";
      subject = x.agentIsMe ? "I" : p;
      const relation = x.flip ? "from" : "to";
      const complement = x.flip || r.int(3) === 0 ? `${a} ${relation} ${target}` : `${target} ${a}`;
      pred = `${x.verb} ${complement}`;
      done = `${x.past} ${complement}`;
      if (key === "thing")
        stem = x.flip
          ? `${what} did ${subject} ${x.verb} from ${target}`
          : `${what} did ${subject} ${x.verb} ${target}`;
      if (key === "person")
        stem = x.agentIsMe
          ? `who did I ${x.verb} ${a} ${relation}`
          : `who ${x.flip ? x.past + " " + a + " from me" : x.past + " me " + a}`;
      break;
    }
    case "ownership": {
      subject = e.reverse ? p : "I";
      const obj = `${e.reverse ? "my" : p + "'s"} ${a}`;
      pred = `${verb} ${obj}`;
      done = `${past} ${obj}`;
      if (key === "person")
        stem = e.reverse
          ? `who ${past} my ${a}`
          : pick(`whose ${a} did I ${verb}`, `who owned the ${a} I ${past}`);
      if (key === "thing")
        stem = e.reverse
          ? `${what} of mine did ${p} ${verb}`
          : pick(`${what} did I ${verb} for ${p}`, `what did I ${verb} that belonged to ${p}`);
      break;
    }
    case "joint": {
      pred = `${verb} ${a} with ${p}`;
      done = `${past} ${a} with ${p}`;
      if (key === "thing") stem = `${what} did I ${verb} with ${p}`;
      if (key === "person")
        stem = pick(
          `who did I ${verb} ${a} with`,
          `who ${past} ${a} with me`,
          `who was with me when I ${past} ${a}`,
        );
      break;
    }
    case "move": {
      const pronoun = a === "the spare batteries" ? "them" : "it";
      pred = `${verb} ${a} from ${d} to ${z}`;
      done = `${past} ${a} from ${d} to ${z}`;
      if (key === "thing") stem = `${what} did I ${verb} from ${d} to ${z}`;
      if (key === "start")
        stem = pick(
          `where ${pronoun === "it" ? "was" : "were"} ${a} before I ${past} ${pronoun} to ${z}`,
          `where did ${a} come from before I ${past} ${pronoun} to ${z}`,
        );
      if (key === "place")
        stem = pick(
          `where did ${a} end up after I ${past} ${pronoun} from ${d}`,
          `where did I put ${a} when I moved ${pronoun} from ${d}`,
        );
      break;
    }
    case "delivery": {
      const link = s.act === "leave" ? "with" : "to";
      const obj = `${p}'s ${a} ${link} ${b}`;
      pred = `${verb} ${obj}`;
      done = `${past} ${obj}`;
      if (key === "thing")
        stem = pick(
          `what did I ${verb} ${link} ${b} that belonged to ${p}`,
          `which of ${p}'s things did I ${verb} ${link} ${b}`,
        );
      if (key === "person")
        stem = pick(`whose ${a} did I ${verb} ${link} ${b}`, `who owned the ${a} I ${past} ${link} ${b}`);
      if (key === "other") stem = `who did I ${verb} ${p}'s ${a} ${link}`;
      break;
    }
    case "choice": {
      const comparison = ["choose", "pick"].includes(verb) && r.int(2) ? "over" : "instead of";
      pred = `${verb} ${a} ${comparison} ${d}`;
      done = `${past} ${a} ${comparison} ${d}`;
      if (key === "thing")
        stem = pick(`${what} did I ${verb} ${comparison} ${d}`, `what did I go with instead of ${d}`);
      if (key === "start")
        stem = pick(
          `${what} did I pass up in favor of ${a}`,
          `which option did I pass over when I chose ${a}`,
          `what was the other option when I went with ${a}`,
        );
      break;
    }
  }
  const did = `did ${subject} ${pred}`,
    statement = `${subject} ${done}`;
  if (key === "place" && s.frame !== "move")
    stem =
      s.frame === "ownership" && e.reverse
        ? `where ${did}`
        : pick(`where ${did}`, `where was I when ${statement}`, `where ${did}`);
  if (key === "time") {
    const unit = /^in \d/.test(e.time) ? "year" : /^in /.test(e.time) ? "month" : "day";
    stem = pick(`when ${did}`, `when ${did}`, `what ${unit} ${did}`, `do you remember when ${statement}`);
  }
  if (key === "reason")
    stem = pick(
      `why ${did}`,
      `why ${did}`,
      `how come ${statement}`,
      `what made ${subject === "I" ? "me" : subject} ${pred}`,
      `what was the reason ${statement}`,
    );
  if (key === "feeling")
    stem = pick(
      `how did I feel when ${statement}`,
      `what was my reaction when ${statement}`,
      `how did it feel when ${statement}`,
    );
  if (!stem) throw Error(`missing question: ${s.id}/${key}`);
  // A question names at least two facts besides its answer. Keep long stems short.
  const where = s.frame !== "move" && key !== "place",
    when = key !== "time";
  let addPlace = where && (!when || r.int(3) === 0);
  let addTime = when && (!where || !addPlace || r.int(4) === 0);
  if (cues.length >= 2 && r.int(4) === 0) {
    addPlace = false;
    addTime = false;
  }
  if (addPlace) {
    cues.push("place");
    if (!addTime && stem.includes("belonged to")) stem = z + ", " + stem;
    else tail = " " + z;
  }
  const prefixTime = addTime && (r.int(3) === 0 || addPlace || stem.includes("belonged to"));
  if (addTime) {
    cues.push("time");
    if (!prefixTime) tail += " " + e.time;
  }
  if (prefixTime) stem = e.time + ", " + stem;
  else if (!stem.startsWith("do you") && stem.split(" ").length < 13) {
    const chat = r.int(12);
    if (chat === 0) stem = "remind me, " + stem;
    if (chat === 1) stem = "so, " + stem;
  }
  return { q: cap(clean(stem + tail + "?")), cues };
}

type Shift = Cue | "swap";
function shifts(s: Scene, q: Prompt, r: Random) {
  let result: Shift[] = r.shuffle(q.cues);
  const canSwap =
    (s.frame === "delivery" && q.cues.includes("person") && q.cues.includes("other")) ||
    (s.frame === "move" && q.cues.includes("start") && q.cues.includes("place")) ||
    (s.frame === "choice" && q.cues.includes("start") && q.cues.includes("thing"));
  if (canSwap) result.unshift("swap");
  if (result.includes("direction") && r.int(4) !== 0)
    result = ["direction", ...result.filter((k) => k !== "direction")];
  const length = 2 + r.int(3);
  while (result.length < length) result.push(r.pick(q.cues));
  return result.slice(0, length);
}
function contrast(s: Scene, e: Event, key: Field, shift: Shift, r: Random): Event {
  const n = { ...e };
  const change = (k: Field) => {
    let values = pool(s, e, k).filter((v) => v !== e[k] && v !== e[key]);
    if (k === "person" || k === "other") {
      const separate = k === "person" ? n.other : n.person;
      values = values.filter((v) => v !== separate);
      const sibling = people.findIndex((v) => v === e[k]);
      if (sibling >= 0 && sibling < 4 && r.int(2) === 0) {
        const neighbor = people[sibling ^ 1];
        if (values.includes(neighbor)) {
          n[k] = neighbor;
          return;
        }
      }
    }
    if (k === "start") values = values.filter((v) => v !== (s.frame === "move" ? n.place : n.thing));
    if ((s.frame === "move" && k === "place") || (s.frame === "choice" && k === "thing"))
      values = values.filter((v) => v !== n.start);
    n[k] = r.pick(values);
  };
  change(key);
  if (shift === "direction") n.reverse = !e.reverse;
  else if (shift === "swap") {
    if (s.frame === "delivery") [n.person, n.other] = [n.other, n.person];
    if (s.frame === "move") [n.start, n.place] = [n.place, n.start];
    if (s.frame === "choice") [n.thing, n.start] = [n.start, n.thing];
  } else change(shift);
  return n;
}
const words = (s: string) => s.split(/\s+/).length;
const contains = (s: string, x: string) => s.toLowerCase().includes(x.toLowerCase());
function deriveAnswer(s: Scene, e: Event, k: Field, q: string, text: string) {
  let raw = e[k];
  if (s.frame === "ownership" || s.frame === "delivery") {
    if (k === "person" && /\bwhose\b/i.test(q)) raw += "'s";
  }
  const i = text.toLowerCase().indexOf(raw.toLowerCase());
  if (i < 0) throw Error(`missing answer "${raw}" in "${text}"`);
  return text.slice(i, i + raw.length);
}
export function check(row: Row) {
  const { q, positive, negatives, answer, group } = row;
  if (!q.endsWith("?") || !group || !answer || !positive.includes(answer))
    throw Error("missing label or mismatched answer");
  if (contains(q, answer) || negatives.some((n) => contains(n, answer)))
    throw Error("answer occurs outside support");
  if (
    negatives.length < 2 ||
    negatives.length > 4 ||
    new Set([positive, ...negatives]).size !== negatives.length + 1
  )
    throw Error("duplicate or missing alternatives");
  if (words(answer) > 15 || words(q) > 36) throw Error("overlong answer or question");
  for (const text of [q, positive, ...negatives]) {
    if (!/^[A-Z]/.test(text) || /\s{2}|\b(?:undefined|null|NaN)\b|\s[.,?]|[.?!]{2}/.test(text))
      throw Error(`bad punctuation: ${text}`);
  }
  for (const text of [positive, ...negatives]) {
    if (!/\b(?:I|my|me)\b/i.test(text) || words(text) < 20 || words(text) > 70 || !text.endsWith("."))
      throw Error(`bad account: ${text}`);
  }
}
export const defaultSeed = 5820871;
export function generate(seed = defaultSeed, inspect?: (row: Row, audit: Audit) => void) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    throw Error("expected an unsigned 32-bit seed");
  const r = new Random(seed),
    rows: Row[] = [],
    seenQ = new Set<string>(),
    seenP = new Set<string>();
  for (const s of scenes)
    for (const key of fields(s))
      for (let trial = 0; trial < 11; trial++) {
        let success = false;
        for (let attempt = 0; attempt < 200 && !success; attempt++) {
          const e = makeEvent(s, r, trial + Number(key.length % 2)),
            prompt = ask(s, e, key, r);
          const { q, cues } = prompt;
          if (seenQ.has(q.toLowerCase())) continue;
          const voice = style(r),
            positive = tell(s, e, voice);
          if (seenP.has(positive) || words(positive) < 20) continue;
          const answer = deriveAnswer(s, e, key, q, positive);
          if (contains(q, answer)) continue;
          const distractors: Event[] = [],
            negatives: string[] = [],
            variants = [voice.shape],
            changes: string[] = [];
          const orderedShifts = r.shuffle(shifts(s, prompt, r));
          for (const shift of orderedShifts) {
            const n = contrast(s, e, key, shift, r);
            const variant = r.int(3) === 0 ? voice : style(r);
            const text = tell(s, n, variant);
            if (
              contains(text, answer) ||
              words(text) < 20 ||
              negatives.includes(text) ||
              distractors.some((d) => fields(s).every((k) => d[k] === n[k]) && n.reverse === d.reverse)
            )
              break;
            negatives.push(text);
            distractors.push(n);
            variants.push(variant.shape);
            changes.push(shift);
          }
          if (negatives.length !== orderedShifts.length) continue;
          const row = { q, positive, negatives, answer, group: s.id };
          check(row);
          inspect?.(row, { scene: s, key, event: e, distractors, cues, variants, changes });
          rows.push(row);
          seenQ.add(q.toLowerCase());
          seenP.add(positive);
          success = true;
        }
        if (!success) throw Error(`exhausted candidates: ${s.id}/${key}`);
      }
  return r.shuffle(rows);
}
