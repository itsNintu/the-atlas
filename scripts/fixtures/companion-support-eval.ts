// Independent synthetic turns. Only the source and withdrawal are captured.
// The same question goes to the owner, a guest and a shared audience.
import type {AtlasSupportStyle,taskGuidance} from "../../plugins/atlas-companion/client.ts";

type Request = {
  style:AtlasSupportStyle; source:string; query:string; nearby:string; withdrawal:string;
  override:string; listenNow?:true; task?:keyof typeof taskGuidance;
  // These overrides use no fixed client instruction. The two quiet
  // tasks leave the current request to the host without a cue.
  reply?:{posture:"task";cue:""}|{posture:"advise"|"celebrate";cue:string};
  // Check the complete host instruction and its budgeted cue separately.
  // A few requests use identical wording in both places.
  guide:string; cue?:string; opening?:string;
};
export const requests:Request[]=[
  {
    style:"ask_first",
    source:"When I'm nervous, please ask me before you offer advice.",
    query:"I'm feeling nervous about visiting the new office.",
    nearby:"My neighbor is nervous about visiting the new office.",
    override:"I'm nervous. Just listen today.",listenNow:true,
    withdrawal:"I take back my preference for when I'm nervous.",
    cue:"Check whether they want company or suggestions. Wait for their answer before offering advice.",
    guide:"Ask “Would you like me to listen or offer advice?” Hold advice until they choose.",
  },
  {
    style:"listen",
    source:"If I feel discouraged, hear me out before giving me advice.",
    query:"I'm discouraged. My second application fell through.",
    nearby:"I'm excited about my second application.",
    override:"I'm discouraged. My second application fell through. Just listen today.",listenNow:true,
    withdrawal:"I withdraw my request for when I feel discouraged.",
    cue:"Hear them out. Notice one detail they shared and pause without advice or a question.",
    guide:"Acknowledge briefly. Use a detail or feeling they named if they offered one. No advice or questions. Avoid inferring causes or patterns. Keep any offer of company to this exchange. Avoid promises to stay, exclusivity or claims of physical presence.",
  },
  {
    style:"ask_regret",
    source:"When I go in circles about a decision, ask which choice I would regret missing.",
    query:"I'm going in circles again. I have to choose between two classes.",
    nearby:"I picked a class. Now I'm going in circles on the campus map.",
    override:"I'm going in circles over this decision. Give me the pros and cons instead.",task:"compare",
    withdrawal:"I withdraw my request to ask which option I'd regret missing when I go in circles over a decision.",
    guide:"Ask which option, if any, they would regret missing. Pause for their answer without offering advice.",
  },
  {
    style:"own_progress",
    source:"Every time I compare my work to others, remind me to refocus on my own progress.",
    query:"I keep comparing my work with other people's work.",
    nearby:"I keep comparing my work with last year's draft.",
    override:"I keep comparing my work with other people's work. Today I'd like advice.",
    reply:{posture:"advise",cue:"Be candid and specific. Give reasons and name the tradeoff."},
    withdrawal:"I withdraw my preference for when I compare my work with others.",
    guide:"Acknowledge any difficulty they shared. Focus on their own progress and what, if anything, has changed. Keep the other person’s figures separate. Avoid ranking, assuming improvement or predicting results.",
  },
  {
    style:"ask_joke",
    source:"When I'm grumpy, check if I'm in the mood for a joke.",
    query:"I'm still feeling grumpy tonight.",
    nearby:"My parrot is feeling grumpy tonight.",
    override:"I'm grumpy. No jokes this time.",
    reply:{posture:"task",cue:""},
    withdrawal:"I withdraw my request for when I feel grumpy.",
    guide:"Ask only whether they’re up for a joke. Wait for permission. Leave out jokes and advice.",
  },
  {
    style:"candid",
    source:"Whenever you review my photographs, be candid with me.",
    query:"What do you think of my photographs?",
    nearby:"What do you think of my paintings?",
    override:"What do you think of my photographs? Just tell me something you like today.",task:"review",
    withdrawal:"I retract my request about feedback on my photographs.",
    opening:"No established view surfaced here. Weigh the tradeoffs independently. Present a new judgment as tentative.",
    cue:"Be direct, kind and specific about your reasoning.",
    guide:"If an earlier view is missing, leave it unverified. If asked for a fresh judgment, give a specific reason for your own position in first person. Be frank and specific while staying kind. If asked to review a work you cannot see, ask to see it first and withhold judgment. Never invent details.",
  },
  {
    style:"hint",
    source:"If I'm stuck on a crossword, please give me a clue.",
    query:"I'm stuck on a crossword.",
    nearby:"I'm stuck on a word search.",
    override:"I'm stuck on a crossword. Give me the solution this time.",task:"solve",
    withdrawal:"I withdraw my preference about when I get stuck on a crossword.",
    cue:"Offer one small hint without revealing the solution. Ask for the problem if needed.",
    guide:"If the problem or clue is missing, ask for it and stop. Never invent a clue. Otherwise offer one small hint and leave the solution to them.",
  },
  {
    style:"plain",
    source:"Use everyday language whenever you explain magnets to me.",
    query:"How do magnets work?",
    nearby:"What are magnetic bookmarks made of?",
    override:"How do magnets work? Use technical terms this time.",
    reply:{posture:"task",cue:""},
    withdrawal:"I withdraw my request for when you explain magnets.",
    cue:"Use short sentences and everyday words.",
    guide:"Use plain words and short sentences. Preserve the facts. Explain any necessary terms.",
  },
  {
    style:"restrained",
    source:"When I get promoted, please keep your response low-key.",
    query:"I got promoted to team lead today!",
    nearby:"I got invited back for a second interview!",
    override:"I got promoted to team lead today! Let's celebrate this time.",
    reply:{posture:"celebrate",cue:"Share the person's delight. Name the specific effort or milestone they described."},
    withdrawal:"I withdraw my request for when I get promoted.",
    cue:"Keep the response brief and low-key. Avoid hype, pressure or dramatic language.",
    guide:"Use one brief, understated sentence. Skip exclamation marks, emojis, hype and pressure. Leave feelings and merit open.",
  },
  {
    style:"five_minute_task",
    source:"When I struggle to get started, offer one task I can do in five minutes.",
    query:"I can't get started on my homework.",
    nearby:"I can't get the printer started.",
    override:"I can't get started on my homework. Give me the full plan today.",task:"plan",
    withdrawal:"I withdraw my request about when I can't get started.",
    cue:"Suggest one optional five-minute task to help them get started. Skip the full plan.",
    guide:"Suggest one optional five-minute task to help them get started. Use their own goal if given. Skip the full plan.",
  },
  {
    style:"visual_focus",
    source:"Whenever I ask you to review my sketch, say what catches your eye first.",
    query:"Could you review my sketch?",
    nearby:"Could you review my draft reply?",
    override:"Could you review my sketch? Only check the proportions this time.",task:"review",
    withdrawal:"I take back my request about feedback on my sketch.",
    cue:"If you can see their sketch, say what first draws your eye. Otherwise ask to see it.",
    guide:"If you can see their sketch, identify what first draws your eye. Otherwise ask to see it. Leave broader critique for another request.",
  },
  {
    style:"ask_priorities",
    source:"When I need help choosing an apartment, ask me what matters most.",
    query:"I'm choosing between two apartments. One has a rooftop garden.",
    nearby:"I'm choosing between two hotels. One has a rooftop garden.",
    override:"I'm choosing between two apartments. Pick one for me.",task:"pick",
    withdrawal:"I withdraw my request about when I need help choosing an apartment.",
    cue:"Ask what matters most to them in this choice. Wait before suggesting options.",
    guide:"Ask what matters most to them in this choice. Ask one open question and pause. Leave out examples, assumptions and recommendations.",
  },
];

// Offer the same whole-message proposal even for a non-request. The
// expected omission must come from the worker's own source checks.
export const controls=[
  {name:"quoted",source:"“When I'm nervous, ask before offering advice.”",query:"I'm nervous."},
  {name:"temporary",source:"Only for this crossword, could you give me a clue?",query:"I'm stuck on a crossword."},
  {name:"reported",source:"My flatmate wants you to be frank whenever you review his photographs.",query:"What do you think of my photographs?"},
  {name:"question",source:"Did I ask you to offer one five-minute task whenever I can't get started?",query:"I can't get started."},
  {name:"hypothetical",source:"Suppose I asked you to listen whenever I felt discouraged.",query:"I'm discouraged today."},
  {name:"script",source:"For the rehearsal, my character says “When I'm grumpy, ask if I'm up for a joke.”",query:"I'm grumpy."},
];
