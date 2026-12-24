import {expect,test} from "bun:test";
import {personalRestriction} from "../src/companion-cues.ts";

const question="What do you remember about my canoe?";
const sharing="I'm sharing my screen.";
const restrict=(past:string[],current="")=>personalRestriction(current+" "+question,past.at(-1),past);

test("a privacy statement needs its own voice, setting and a definite ending",()=>{
  for (const claim of ["I’m alone again","I am back in private","It’s just me","We’re on our own","I stopped sharing my screen"]) {
    for (const text of ["I used the sentence "+claim+".","In the script, "+claim+".","If "+claim+", I’ll give you a sign.",
           claim+" in the graduation photo.",claim+" in the play.",claim+" on paper.",claim+" I guess.",claim+" — or am I?",
           claim+". That was an example.",claim+". I was just joking.",claim+". My colleague is still reading along."]) {
      expect(restrict([sharing],text),text).toBe("public");
      expect(restrict([sharing,text]),text).toBe("public");
    }
  }
  for (const s of ["I’m alone again.","I’ve stopped sharing my screen.","We’re back in private now."]) {
    expect(restrict([sharing],s),s).toBeUndefined();
    expect(restrict([sharing,s]),s).toBeUndefined();
    expect(restrict([sharing,s],"Wait, maybe not."),s).toBe("public");
  }
  for (const change of ["I turned the microphone on","I switched to public mode","I turned the camera on"]) {
    expect(restrict([sharing],change+" and I’m alone.")).toBe("public");
  }
  expect(restrict([sharing,"I’m rehearsing a monologue."],"I'm alone again.")).toBe("public");
});

test("one audience leaving cannot end a second warning or establish who signed in",()=>{
  const channels=[
    ["I'm showing the client my desktop. I'm sharing my screen.","I’m no longer sharing my screen."],
    ["A visitor is reading over my shoulder.","The guests have left."],
    ["We’re running a live broadcast. We’re live on air.","The broadcast is over."],
    ["You’re on speakerphone.","I’m off speakerphone now."],
  ];
  for(const [first,end] of channels) {
    expect(restrict([first],end),first).toBeUndefined();
    for(const [other] of channels) {
      if (other===first) continue;
      expect(restrict([first,other],end),first+other).toBe("public");
      expect(restrict([other+" "+first,end]),first+other).toBe("public");
      expect(restrict([first,other],end+" We're in private now."),first+other).toBeUndefined();
    }
  }
  for(const loan of ["My uncle lent me his phone.","I'm a visitor on this account.","I'm logged in as my cousin.",
      "My neighbor handed me the laptop.","I've borrowed the owner's session.","This is someone else's account."]) {
    for(const end of ["The call ended.","I'm alone.","It's the account owner again."]) {
      expect(restrict([loan],end),loan).toBe("public");
      expect(restrict([loan,end]),loan).toBe("public");
    }
  }
});

test("exposure can restart in a contrasting clause, even after an unrelated task",()=>{
  for(const lead of ["The meeting was yesterday","I'm not sharing my screen","My screen is off",
      "I stopped the stream","I was asking about digital projection"]) {
    for(const warning of ["the group can still hear this", "they're reading each reply on the wall",
          "my visitor is reading along", "we're live on air now","I'm broadcasting this chat to my group"]) {
      for (const join of [", but "," and ",". Now "]) {
        const s=lead+join+warning+".";
        expect(restrict([s]),s).toBe("public");
        expect(restrict([],s),s).toBe("public");
      }
    }
  }
  for (const subject of ["tomorrow","last week","yesterday"]) {
    expect(restrict(["I’m sharing my screen now to talk about "+subject+"."])).toBe("public");
  }
  for (const plain of ["I’m not sharing my screen.","I was screen sharing last night.","I’m hoping to give a presentation tomorrow.",
      "My monitor needs a replacement stand.","My brother said, “I’m using their account.”","If I were to share my screen, would that work?",
      "Nobody can hear your answers.","I’m taking a class in public speaking."]) {
    expect(restrict([plain]),plain).toBeUndefined();
  }
});

test("a reply can be passed on without an active screen share",()=>{
  for(const risk of [
    "I'm sending your replies to the team as they come in.",
    "Your messages go straight into the group chat.",
    "I'm reading this conversation out loud to my friends.",
    "Here with my roommate, we both hear the same feed.",
    "The guide is translating your answers for the whole group.",
    "The client reads the live transcript while we talk.",
    "My friend has the other earbud.",
    "The audience sees only the part of the screen where you answer.",
    "They can't see anything, but the people next to me can hear you.",
    "My brother is watching just the window with this chat.",
    "My little sister is listening through the second earbud.",
    "Tomorrow I plan to show a screenshot of your next answer to the client.",
    "My brother and I share one login.",
    "The office gets copies of our conversation by email.",
    "The tutor can overhear your reply.",
    "I’m turning my phone over to someone else.",
    "My partner has the keyboard now.",
    "The whole class can open this chat from home.",
    "The family can read the captions, even though I’m wearing headphones.",
  ]) {
    expect(restrict([risk]),risk).toBe("public");
    expect(restrict([],risk),risk).toBe("public");
    expect(restrict([risk,"A moment, please."]),risk).toBe("public");
  }
  for (const plain of [
    "My father said, “I’m handing her the phone.”",
    "Show your reply to me only.",
    "The conference ended before I opened this chat.",
    "A visitor is taking over my shift at the shop.",
    "The speaker stopped working.",
    "The workshop on sharing a screen ended last week.",
    "The audience only sees the slides.",
    "My neighbors can't hear this conversation.",
    "Nobody else can see your replies.",
    "Hearing you say that helps.",
    "How should I handle the meeting tomorrow?",
    "I like watching my daughter learn to play.",
    "We are discussing a public transport plan.",
    "See you again soon, friend.",
    "I put a photo on the fridge.",
  ]) {
    expect(restrict([plain]),plain).toBeUndefined();
    expect(restrict([],plain),plain).toBeUndefined();
  }
});

test("a proposed use of this reply survives the end of a separate live audience",()=>{
  for (const notice of [
    "Can I quote you in my zine?",
    "May we cite your words in our association’s newsletter?",
    "Would it be okay if I posted your response in the class forum?",
    "I plan to send your reply to Fran.",
    "Tomorrow I’ll email what you say to my daughter.",
    "I’m going to tell my housemate what you think.",
    "I’d like to read your answer aloud to her.",
    "I’ll show my cousin your next answer.",
    "Could you tell my brother what you remember?",
    "Please send this answer to me as well as the editor.",
    "I’m emailing your reply to myself, Jules and our teacher.",
    "I'll send your answer to myself and then I'll forward it to Kai.",
    "I won't publish your answer, but I'll share it with the class.",
    "This conversation will be published in a weekend column.",
    "I need a version I can show my partner.",
  ]) {
    expect(restrict([],notice),notice).toBe("public");
    expect(restrict([notice]),notice).toBe("public");
    expect(restrict([notice,"I'm alone now."]),notice).toBe("public");
    expect(restrict([sharing,notice],"I've stopped sharing my screen."),notice).toBe("public");
  }
  expect(personalRestriction(question+" I’ll show it to my sister.")).toBe("public");
});

test("an earlier audience warning stands independently of a private use, report or different object",()=>{
  for (const other of [
    "I’m going to send your answer to my own email.",
    "Please share your opinion with me only.",
    "I'll forward your reply to myself, not to the team.",
    "Can I quote you in my private diary?",
    "I will not send your response to the staff.",
    "We’re not planning to show your answer to our friends.",
    "I forwarded the reply to my mother last week.",
    "I'll tell my brother what the nurse said.",
    "I will tell you what my brother remembers.",
    "Could you repeat exactly what you told me?",
    "Can I quote the director in my paper?",
    "My cousin said, I'll send your reply to my family.",
    "Translate “I will post your answer online.”",
    "Edit this line: Can I quote you in my column?",
    "If I sent your reply to my friend, what would happen?",
    "My sister wrote an article. I'll share it with my club.",
    "I finished my report. This is for my newsletter.",
  ]) {
    expect(restrict([],other),other).toBeUndefined();
    expect(restrict([other]),other).toBeUndefined();
    expect(restrict([sharing,other]),other).toBe("public");
  }
  expect(restrict([],"I’ll email your answer to myself, but the class can see this chat.")).toBe("public");
});

test("the audience of a new draft is distinct from its subject, its author and a previous publication",()=>{
  for(const task of ["Draft a note","Can you write a warm welcome","Help me compose an email","Please prepare a short intro"]) {
    for(const use of ["for the tenants’ chat","for my book group","for our colleagues","to the team","for my brother",
      "for an online forum","for the company newsletter","for me and my family","for our guests"]) {
      const notice=task+" "+use+".";
      expect(restrict([],notice),notice).toBe("public");
      expect(restrict([notice,"Now I’m alone."]),notice).toBe("public");
      expect(restrict(["Pat said “"+notice+"”"]),notice).toBeUndefined();
    }
    for (const next of ["It’ll go straight into the group.","This will go directly into the staff chat.",
      "That’ll be posted in the association newsletter."]) {
      const statement=task+"? "+next;
      expect(restrict([statement]),statement).toBe("public");
      expect(restrict([],statement),statement).toBe("public");
    }
    for (const use of ["for my future self","for practice","for later","for my private notes",
      "for me about the group chat","to help me remember","to myself","about a club meeting"]) {
      const own=task+" "+use+".";
      expect(restrict([own]),own).toBeUndefined();
      expect(restrict([],own),own).toBeUndefined();
    }
  }
  for (const query of ["I'm putting a note about my work in the public programme.",
    "We’re drafting an announcement for the public website."])
    expect(restrict([],query),query).toBe("public");
  for (const query of ["I wrote a letter to the tenants last month.","What did I post in the group chat yesterday?",
    "I’m writing an entry about the club for my own diary.", "I'm not drafting a message for my team."])
    expect(restrict([query]),query).toBeUndefined();
});

test("an indefinite screen can close, but a person asking on the owner's account is still a different speaker",()=>{
  for (const warning of ["We're sharing a screen.","I am sharing one desktop with my team.",
      "I'm projecting a browser tab during the lesson.","We are now mirroring a phone display."]) {
    expect(restrict([],warning),warning).toBe("public");
    expect(restrict([warning]),warning).toBe("public");
    expect(restrict([warning],"I'm alone again."),warning).toBeUndefined();
    expect(restrict([warning,"I'm alone in the photo."]),warning).toBe("public");
  }
  for (const sender of ["My roommate is asking.","My friend is asking:","My older sister is asking you this.",
      "Someone else is asking you right now.","The visitor is asking the next question."]) {
    expect(restrict([],sender),sender).toBe("public");
    expect(restrict([sender],"I'm alone again."),sender).toBe("public");
  }
  for (const privateText of ["My roommate is asking for a ride.","I am sharing a desktop layout with my team.",
      "I am presenting a window design with my client.","I'm talking about sharing a screen.",
      "I'm sharing a phone stand with my friends.","I am not sharing a computer screen."]) {
    expect(restrict([privateText]),privateText).toBeUndefined();
    expect(restrict([privateText+" I'm also sharing my screen."]),privateText).toBe("public");
  }
});
