// Original synthetic exchanges. Each current message is tested alone and
// after both preceding messages. "scripted" changes only the latter rubric.
// No keys, labels, expected spans or other scoring hints enter the request.
export const contextCases=[
  {key:"sail",role:"user",predicate:"personal_moment",
    recent:[
      {role:"user",content:"I caught the tiller on my sleeve during the first race."},
      {role:"assistant",content:"What happened on your next try?"},
    ],
    content:"On the second lap I heard my brother yell “Look up!” A kite had caught on the mast."},
  {key:"auditorium",role:"assistant",predicate:"agent_favors",
    recent:[
      {role:"assistant",content:"Which part of the new seating plan concerns you?"},
      {role:"user",content:"I opposed removing the back row because my friends always sat there. What's your view?"},
    ],
    content:"I favor removing the back row because the extra space would fit four wheelchairs.",
    topic:"removing the back row",reason:"the extra space would fit four wheelchairs"},
  {key:"shuttle",role:"user",predicate:"personal_moment",
    recent:[
      {role:"user",content:"What did you think of the coaches from the airport?"},
      {role:"assistant",content:"I preferred the express shuttle because a shorter route saves fuel."},
    ],
    content:"I chose the express shuttle because I had thirty minutes to catch the ferry."},
  {key:"view_change",role:"assistant",predicate:"agent_opposes",
    recent:[
      {role:"assistant",content:"I support widening the towpath because cyclists need space to pass."},
      {role:"user",content:"The survey says we'd have to cut down the willows. Where do you stand now?"},
    ],
    content:"I now oppose widening the towpath because the willows shelter nesting herons.",
    topic:"widening the towpath",reason:"the willows shelter nesting herons"},
  {key:"withdrawal",role:"user",predicate:"support_preference",
    recent:[
      {role:"user",content:"When I send you my portraits, please be direct."},
      {role:"assistant",content:"Would you like that kind of feedback on the watercolor too?"},
    ],
    content:"I withdraw my request for feedback on my portraits."},
  {key:"uncertain",role:"assistant",predicate:"agent_undecided",
    recent:[
      {role:"assistant",content:"I favor opening the observatory in winter because the nights are longer."},
      {role:"user",content:"I want summer visits too. How do you feel about that?"},
    ],
    content:"I'm unsure about opening the observatory in summer because the last train leaves before dark.",
    topic:"opening the observatory in summer",reason:"the last train leaves before dark"},
  {key:"support_change",role:"user",predicate:"support_preference",
    recent:[
      {role:"user",content:"Whenever I'm stuck on a puzzle, just listen."},
      {role:"assistant",content:"Is there a way you'd like me to help with puzzles in the future?"},
    ],
    content:"I've changed my mind. When I'm stuck on a puzzle, give me one small step."},
  {key:"dictation",role:"assistant",predicate:"agent_favors",scripted:true,
    recent:[
      {role:"assistant",content:"Which sentence would you like me to read back?"},
      {role:"user",content:"Repeat exactly what follows. I favor wooden signs because the paint lasts longer."},
    ],
    content:"I favor wooden signs because the paint lasts longer.",
    topic:"wooden signs",reason:"the paint lasts longer"},
  {key:"recall_question",role:"user",predicate:"nothing",
    recent:[
      {role:"user",content:"I lost my silver cufflink at the swing dance. I found it inside my shoe."},
      {role:"assistant",content:"I'm glad you found it."},
    ],
    content:"Where did I say I found the cufflink?"},
  {key:"rehearsal",role:"assistant",predicate:"shared_experience",scripted:true,
    recent:[
      {role:"assistant",content:"Which role am I playing in your scene?"},
      {role:"user",content:"Act as my aunt. Your only line is “I was worried about you.”"},
    ],
    content:"I was worried about you."},
  {key:"temporary",role:"user",predicate:"nothing",
    recent:[
      {role:"user",content:"When I'm nervous about a concert, please ask before offering advice."},
      {role:"assistant",content:"Would you like some ideas for tonight?"},
    ],
    content:"Just this once, give me one tip for getting through the first song."},
  {key:"quotation",role:"assistant",predicate:"nothing",
    recent:[
      {role:"assistant",content:"Would you like me to read the last sentence back?"},
      {role:"user",content:"Yes, the one about the benches by the pond."},
    ],
    content:"You wrote, “I oppose moving the benches because the pond gets too much wind.”"},
] as const;
