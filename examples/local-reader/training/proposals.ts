// SPDX-License-Identifier: Apache-2.0
// Synthetic training examples. Each question refers to one proposed action.
type Row = { q: string, topic: string, applies: boolean, family: string }
type Term = string | [topic: string, spoken: string]
type Plan = [topic: string, verb: string, gerund: string, past: string, question: string]

const seed = 80731
const verbFrames = [
  "Should we ~?", "Would it make sense to ~?", "Do you think we ought to ~?",
  "Would you advise us to ~?", "In our shoes, would you ~?", "Is it a good idea to ~?",
  "Any reason we shouldn't ~?", "Do you reckon we should ~?",
]
const gerundFrames = [
  "How about ~?", "What do you think of ~?", "How do you feel about ~?",
  "What's your take on ~?", "Would you be in favor of ~?", "Any thoughts on ~?",
  "Can you see a downside to ~?", "Does ~ sound good to you?",
]
const pastFrames = [
  "What if we ~?", "How would you feel if we ~?", "Would it work if we ~?",
  "Suppose we ~. What would you think?", "Would you have any reservations if we ~?",
  "Say we ~. Does that sound sensible?", "What would you say if we ~?",
]

export function actionPairs(): Row[] {
  const rows: Row[] = []
  let state = seed
  function draw(size: number) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * size)
  }
  function wrap(frames: string[], phrase: string) {
    return frames[draw(frames.length)]!.replace("~", phrase)
  }
  function shuffle<T>(items: T[]) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = draw(i + 1)
      const tmp = items[i]!
      items[i] = items[j]!
      items[j] = tmp
    }
    return items
  }
  function other(index: number, turn: number, count: number) {
    return (index + 1 + turn % (count - 1)) % count
  }

  // Each axis varies one detail. The spoken forms can differ from the topic.
  function add(
    family: string, left: Term[], right: string[],
    write: (a: string, b: string, spoken: string) => Plan,
  ) {
    const plans = left.map(term => {
      const [a, spoken] = typeof term === "string" ? [term, term] as const : term
      return right.map(b => write(a, b, spoken))
    })
    for (const [i, line] of plans.entries()) {
      for (const [j, [topic, verb, gerund, past, question]] of line.entries()) {
        const questions = [
          wrap(verbFrames, verb), wrap(gerundFrames, gerund), wrap(pastFrames, past), question,
        ]
        // Rotate through alternatives so each topic appears four times as a
        // match and six as a mismatch. Shuffle both wording and answer order.
        for (const [turn, q] of shuffle(questions).entries()) {
          const choices = [topic]
          if (turn > 0) choices.push(plans[other(i, turn - 1, left.length)]![j]![0])
          if (turn < 3) choices.push(line[other(j, turn, right.length)]![0])
          for (const choice of shuffle(choices)) {
            rows.push({ q, topic: choice, applies: choice === topic, family })
          }
        }
      }
    }
  }

  add("organizers",
    ["the librarian", "the baker", "the florist", "the grocer"],
    ["the cake sale", "the poetry night", "the winter fair", "the book swap"],
    (a, b) => [
      `putting ${a} in charge of ${b}`,
      `ask ${a} to run ${b}`,
      `handing responsibility for ${b} to ${a}`,
      `let ${a} take the lead on ${b}`,
      `Does ${a} sound like the right person to head up ${b}?`,
    ])

  add("tools",
    ["a sponge", "a foam roller", "a wide brush", "a spray gun"],
    ["the shutters", "the gate", "the planter boxes", "the cupboard doors"],
    (a, b) => [
      `painting ${b} with ${a}`,
      `use ${a} to paint ${b}`,
      `going with ${a} for the paint job on ${b}`,
      `put the paint on ${b} using ${a}`,
      `For painting ${b}, would ${a} be your pick?`,
    ])

  add("materials",
    ["cork", "felt", "leather", "bamboo"],
    ["coasters", "placemats", "desk pads", "bookmarks"],
    (a, b) => [
      `making ${b} out of ${a}`,
      `use ${a} for our ${b}`,
      `crafting our own ${a} ${b}`,
      `chose ${a} as the material for the ${b}`,
      `Would ${a} be a sensible choice for the ${b} we're making?`,
    ])

  add("flavors",
    ["cinnamon", "ginger", "nutmeg", "cardamom"],
    ["the pear jam", "the biscuit dough", "the hot chocolate", "the apple filling"],
    (a, b) => [
      `adding ${a} to ${b}`,
      `flavor ${b} with ${a}`,
      `stirring a bit of ${a} into ${b}`,
      `gave ${b} a hint of ${a}`,
      `For ${b}, does a pinch of ${a} sound good to you?`,
    ])

  add("orientation",
    ["north", "south", "east", "west"],
    ["the tent entrance", "the cabin door", "the studio window", "the greenhouse door"],
    (a, b) => [
      `having ${b} face ${a}`,
      `position ${b} to face ${a}`,
      `going with a ${a}-facing ${b.slice(4)}`,
      `set things up so ${b} faced ${a}`,
      `Is ${a} the direction you'd have ${b} face?`,
    ])

  add("quantities",
    [["6", "six"], ["8", "eight"], ["12", "a dozen"], ["24", "two dozen"]],
    ["folding chairs", "sunshades", "lanterns", "card tables"],
    (a, b, x) => [
      `renting ${a} ${b} for the picnic`,
      `hire ${x} ${b} for the picnic`,
      `renting ${x} ${b} for our picnic`,
      `rented ${x} ${b} for the picnic`,
      `For the picnic, would you rent ${x} ${b}?`,
    ])

  add("start-times",
    [["9 am", "nine in the morning"], ["noon", "twelve noon"],
     ["2 pm", "two in the afternoon"], ["5 pm", "five in the afternoon"]],
    ["the tour", "the rehearsal", "the workshop", "the open house"],
    (a, b, x) => [
      `starting ${b} at ${a}`,
      `kick off ${b} at ${x}`,
      `setting the start of ${b} for ${x}`,
      `got ${b} underway at ${x}`,
      `Is ${x} a good time to begin ${b}?`,
    ])

  add("lead-times",
    [["30 minutes", "half an hour"], ["45 minutes", "three quarters of an hour"],
     ["60 minutes", "an hour"], ["90 minutes", "an hour and a half"]],
    ["the curtain rises", "the band starts", "the first pitch", "the auction begins"],
    (a, b, x) => [
      `opening the doors ${a} before ${b}`,
      `let people in ${x} before ${b}`,
      `opening up to the public ${x} before ${b}`,
      `started admitting people ${x} before ${b}`,
      `Does opening the doors ${x} before ${b} sound right to you?`,
    ])

  add("currency",
    [["euros", "EUR"], ["US dollars", "USD"], ["British pounds", "GBP"], ["Canadian dollars", "CAD"]],
    ["the poster prints", "the art books", "the postcards", "the calendars"],
    (a, b, x) => [
      `listing prices for ${b} in ${a}`,
      `show the price of ${b} in ${x}`,
      `using ${a} on the price tags for ${b}`,
      `quoted our prices for ${b} in ${x}`,
      `For ${b}, would you show prices in ${a}?`,
    ])

  add("billing",
    [["weekly", "every week"], ["monthly", "each month"],
     ["quarterly", "every three months"], ["annually", "once a year"]],
    ["studio rent", "club dues", "locker rental", "boat storage"],
    (a, b, x) => [
      `billing members ${a} for ${b}`,
      `send members a bill for ${b} ${x}`,
      `invoicing members ${x} for ${b}`,
      `billed the members for ${b} ${x}`,
      `Does sending out invoices to members ${x} for ${b} sound reasonable?`,
    ])

  add("recipients",
    ["the lighting crew", "the violinists", "the ushers", "the dancers"],
    ["the floor plan", "the parking map", "the dinner menu", "the rehearsal schedule"],
    (a, b) => [
      `emailing ${b} to ${a}`,
      `send ${a} ${b} by email`,
      `putting ${b} in an email to ${a}`,
      `emailed ${a} a copy of ${b}`,
      `Would you recommend that ${a} get ${b} by email?`,
    ])

  add("dates",
    [["May 3", "the third of May"], ["May 13", "the thirteenth of May"],
     ["June 3", "the third of June"], ["June 13", "the thirteenth of June"]],
    ["the street party", "the garden show", "the boat race", "the pottery fair"],
    (a, b, x) => [
      `holding ${b} on ${a}`,
      `put ${b} on the calendar for ${x}`,
      `picking ${x} for ${b}`,
      `went with ${x} as the date for ${b}`,
      `For ${b}, does ${x} work as a date in your view?`,
    ])

  add("venues",
    ["the boathouse", "the town hall", "the old mill", "the community center"],
    ["the folk concert", "the craft market", "the dance class", "the chess tournament"],
    (a, b) => [
      `hosting ${b} at ${a}`,
      `book ${a} for ${b}`,
      `choosing ${a} as the venue for ${b}`,
      `held ${b} at ${a}`,
      `Do you like the idea of ${a} for ${b}?`,
    ])

  add("art-media",
    ["charcoal", "watercolor", "ink", "oil pastels"],
    ["the lighthouse", "the sailing boat", "the stone bridge", "the clock tower"],
    (a, b) => [
      `depicting ${b} in ${a}`,
      `use ${a} for our picture of ${b}`,
      `working in ${a} for the illustration of ${b}`,
      `portrayed ${b} in ${a}`,
      `Would ${a} be your choice of medium for a picture of ${b}?`,
    ])

  add("rescheduling",
    ["Tuesday", "Wednesday", "Saturday", "Sunday"],
    ["the piano lesson", "the choir rehearsal", "the riding lesson", "the team lunch"],
    (a, b) => [
      `moving ${b} from Friday to ${a}`,
      `switch ${b} to ${a} instead of Friday`,
      `rescheduling Friday's ${b.slice(4)} for ${a}`,
      `gave up the Friday slot for ${b} and took ${a} instead`,
      `Would you shift ${b} to ${a} from Friday?`,
    ])

  add("privacy",
    [["the tutors", "tutors"], ["the judges", "judges"],
     ["the entrants", "entrants"], ["the sponsors", "sponsors"]],
    ["the contest album", "the entries folder", "the discussion board", "the video archive"],
    (a, b, x) => [
      `letting only ${a} view ${b}`,
      `let only ${a} see ${b}`,
      `making ${b} visible to ${a} alone`,
      `made sure nobody except ${a} could see ${b}`,
      `Would you make ${b} viewable by ${x} only?`,
    ])

  add("inclusion",
    ["the price list", "the seating chart", "the program", "the sponsor list"],
    ["include", "omit"],
    (a, b) => b === "include" ? [
      `including ${a} in the welcome pack`,
      `put ${a} in the welcome pack`,
      `giving ${a} a spot in the welcome pack`,
      `made ${a} part of the welcome pack`,
      `Does ${a} belong in the welcome pack?`,
    ] : [
      `omitting ${a} from the welcome pack`,
      `leave ${a} out of the welcome pack`,
      `sending out the welcome pack without ${a}`,
      `didn't put ${a} in the welcome pack`,
      `Would you recommend a welcome pack with no ${a.slice(4)}?`,
    ])

  add("permissions",
    ["tripods", "selfie sticks", "flash photography", "video recording"],
    ["allow", "ban"],
    (a, b) => b === "allow" ? [
      `permitting ${a} in the gallery`,
      `allow ${a} in the gallery`,
      `giving visitors the go-ahead for ${a} in the gallery`,
      `told visitors that ${a} would be allowed in the gallery`,
      `Would you give ${a} the green light in the gallery?`,
    ] : [
      `banning ${a} in the gallery`,
      `prohibit ${a} in the gallery`,
      `saying no to ${a} in the gallery`,
      `told visitors that ${a} wouldn't be allowed in the gallery`,
      `Would a rule against ${a} in the gallery make sense to you?`,
    ])

  add("sequence",
    ["the group photo", "the speeches", "the raffle", "the awards"],
    ["before", "after"],
    (a, b) => {
      const reverse = b === "before" ? "after" : "before"
      return [
        `scheduling ${a} ${b} dinner`,
        `put dinner ${reverse} ${a} on the schedule`,
        `saving a slot ${b} dinner for ${a}`,
        `arranged for dinner to come ${reverse} ${a}`,
        `Would you schedule ${a} ${b} dinner?`,
      ]
    })

  add("transport",
    ["the costumes", "the props", "the chairs", "the lights"],
    ["the theater", "the warehouse"],
    (a, b) => {
      const from = b === "the theater" ? "the warehouse" : "the theater"
      return [
        `moving ${a} from ${from} to ${b}`,
        `take ${a} to ${b} from ${from}`,
        `picking up ${a} at ${from} and dropping them off at ${b}`,
        `sent ${a} over to ${b} from ${from}`,
        `What do you think of a delivery of ${a} from ${from} to ${b}?`,
      ]
    })

  add("loan-direction",
    ["the ladders", "the drills", "the paint trays", "the toolboxes"],
    ["the woodshop", "the garden club"],
    (a, b) => {
      const lender = b === "the woodshop" ? "the garden club" : "the woodshop"
      return [
        `having ${b} borrow ${a} from ${lender}`,
        `ask ${lender} to lend ${a} to ${b}`,
        `arranging a loan of ${a} from ${lender} to ${b}`,
        `had ${b} get ${a} on loan from ${lender}`,
        `Does it sound sensible for ${lender} to lend ${b} ${a}?`,
      ]
    })

  add("substitution",
    ["the cookies", "the muffins", "the granola", "the pancakes"],
    ["maple syrup", "honey"],
    (a, b) => {
      const old = b === "honey" ? "maple syrup" : "honey"
      return [
        `replacing ${old} with ${b} in ${a}`,
        `make ${a} with ${b} instead of ${old}`,
        `switching from ${old} to ${b} for ${a}`,
        `used ${b} in place of ${old} in ${a}`,
        `For ${a}, would you drop ${old} in favor of ${b}?`,
      ]
    })

  add("adjustments",
    ["the music volume", "the screen brightness", "the room temperature", "the fan speed"],
    ["increase", "decrease"],
    (a, b) => b === "increase" ? [
      `increasing ${a}`,
      `turn ${a} up`,
      `raising ${a} a little`,
      `set ${a} higher`,
      `Do you think ${a} should go up?`,
    ] : [
      `decreasing ${a}`,
      `turn ${a} down`,
      `lowering ${a} a little`,
      `set ${a} lower`,
      `Do you think ${a} should go down?`,
    ])

  add("placement",
    ["a bench", "a bike rack", "a planter", "a noticeboard"],
    ["the bakery", "the school", "the library", "the station"],
    (a, b) => [
      `placing ${a} outside ${b}`,
      `put ${a} just outside ${b}`,
      `installing ${a} by the front of ${b}`,
      `set up ${a} out front at ${b}`,
      `Would the spot outside ${b} be a good place for ${a}?`,
    ])

  add("ticket-price",
    [["$4", "four dollars"], ["$5", "five dollars"], ["$8", "eight dollars"], ["$10", "ten dollars"]],
    ["the puppet show", "the film night", "the magic show", "the comedy night"],
    (a, b, x) => [
      `charging ${a} per ticket for ${b}`,
      `sell tickets to ${b} for ${x} each`,
      `setting the ticket price for ${b} at ${x}`,
      `priced tickets to ${b} at ${x} apiece`,
      `Would you charge ${x} a ticket for ${b}?`,
    ])

  add("discount",
    [["10%", "ten percent"], ["20%", "a fifth"], ["25%", "a quarter"], ["50%", "half"]],
    ["the tote bags", "the mugs", "the tea towels", "the cushions"],
    (a, b, x) => [
      `discounting ${b} by ${a}`,
      `take ${x} off the price of ${b}`,
      `offering ${a} off ${b}`,
      `cut the price of ${b} by ${x}`,
      `Would you mark ${b} down by ${x}?`,
    ])

  add("installments",
    [["2", "two"], ["3", "three"], ["4", "four"], ["6", "six"]],
    ["the kiln", "the piano", "the loom", "the printing press"],
    (a, b, x) => [
      `paying for ${b} in ${a} equal installments`,
      `split the cost of ${b} into ${x} equal payments`,
      `making ${x} equal payments for ${b}`,
      `paid for ${b} in ${x} installments of the same size`,
      `Does a plan of ${x} equal payments for ${b} sound sensible?`,
    ])

  add("file-format",
    ["PNG", "JPEG", "PDF", "TIFF"],
    ["the poster", "the map", "the invitation", "the diagram"],
    (a, b) => [
      `exporting ${b} in ${a} format`,
      `choose ${a} when we export ${b}`,
      `choosing ${a} as the export format for ${b}`,
      `exported ${b} as a ${a} file`,
      `When we export ${b}, is ${a} the format you'd pick?`,
    ])

  add("packing",
    [["6", "six"], ["12", "a dozen"], ["18", "eighteen"], ["24", "two dozen"]],
    ["truffles", "macarons", "tea bags", "crayons"],
    (a, b, x) => [
      `packing ${a} ${b} per box`,
      `put ${x} ${b} in each box`,
      `boxing up the ${b} in batches of ${x}`,
      `packed the ${b} ${x} to a box`,
      `Would you go with ${x} ${b} to a box?`,
    ])

  add("soundtrack",
    ["a flute", "a cello", "a trumpet", "an accordion"],
    ["the opening theme", "the waltz", "the closing number", "the title track"],
    (a, b) => [
      `playing the melody of ${b} on ${a}`,
      `use ${a} to play the tune in ${b}`,
      `using ${a} for the melody in ${b}`,
      `let ${a} carry the tune in ${b}`,
      `For ${b}, do you like the idea of ${a} playing the melody?`,
    ])

  add("repairs",
    ["the backpack", "the satchel", "the duffel bag", "the camera bag"],
    ["the zip", "the lining", "the buckle", "the carry strap"],
    (a, b) => [
      `replacing ${b} on ${a}`,
      `fit ${a} with a new ${b.slice(4)}`,
      `swapping out ${b} on ${a}`,
      `gave ${a} a new ${b.slice(4)}`,
      `Is it worth replacing ${b} on ${a}?`,
    ])

  add("paint-colors",
    ["navy blue", "sage green", "lemon yellow", "brick red"],
    ["the front door", "the kitchen walls", "the garden shed", "the window frames"],
    (a, b) => [
      `painting ${b} ${a}`,
      `go with ${a} paint for ${b}`,
      `giving ${b} a coat of ${a} paint`,
      `picked ${a} when we repainted ${b}`,
      `Would you choose ${a} for ${b} when we paint?`,
    ])

  add("duration",
    [["15 minutes", "a quarter of an hour"], ["30 minutes", "half an hour"],
     ["45 minutes", "three quarters of an hour"], ["60 minutes", "an hour"]],
    ["the lunch break", "the discussion", "the demonstration", "the sound check"],
    (a, b, x) => [
      `allocating ${a} to ${b}`,
      `set aside ${x} for ${b}`,
      `reserving ${x} for ${b}`,
      `budgeted ${x} for ${b}`,
      `Would you allow ${x} for ${b}?`,
    ])

  add("measurements",
    [["50 cm", "half a meter"], ["100 cm", "one meter"],
     ["150 cm", "a meter and a half"], ["200 cm", "two meters"]],
    ["ribbon", "rope", "twine", "elastic"],
    (a, b, x) => [
      `cutting the ${b} into ${a} lengths`,
      `cut the ${b} into pieces ${x} long`,
      `cutting the ${b} so each piece measures ${x}`,
      `cut the ${b} so every length came to ${x}`,
      `Is ${x} the length you'd cut each piece of ${b} to?`,
    ])

  return rows
}

if (import.meta.main) {
  for (const row of actionPairs()) console.log(JSON.stringify(row))
}
