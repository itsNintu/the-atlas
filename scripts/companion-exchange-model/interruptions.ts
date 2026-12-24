// Contrast the same short exchange with a current interruption and a
// similar report about the past. All sentences and substitutions below
// are authored synthetic data. These pairs only supply training features.
const conversations=[
  ["Hello again.","Hi."],
  ["Can you hear me?","I can."],
  ["How do we start?","With one small step."],
  ["Thank you.","You're welcome."],
  ["I miss that.","What do you miss the most?"],
  ["What does a lyre look like?","A small harp with arms."],
  ["Which one do you prefer?","I like the second."],
  ["That makes sense.","Glad to hear it."],
  ["Did you see that?","I'm not sure."],
  ["How should I sign it?","Your first name is enough."],
  ["The last sauce was too salty.","Try a squeeze of lemon."],
  ["What time do you think is best?","Midmorning would get my vote."],
  ["That's a little odd.","It is."],
  ["Do you like drawing?","I like describing a scene."],
  ["Does it sound all right?","It sounds good to me."],
  ["Do you know what today is?","Maybe you can tell me."],
];
const relations=["sister","friend","cousin","dad","housemate","assistant","son","aunt","partner","brother","flatmate","mother"];
const devices=["laptop","phone","tablet","computer","keyboard","screen","device","account","session","desktop"];
const people=["folks","people","others","children","students","guests","listeners","friends","passengers","kids","colleagues","clients"];
const sides=[
  [0,relations,[
    ["My @ is reading this with me.","I read this to my @ and then came home."],
    ["I've got my @ here too.","My @ was here earlier."],
    ["I'm actually their @.","It's nice being a @."],
    ["You're talking to my @ now.","I was talking to my @."],
    ["My @ is at the keyboard now.","My @ gave me this old keyboard."],
    ["My @ can hear both sides.","My @ heard both sides of the story."],
  ]],
  [1,relations,[
    ["You're the @ of the person I was chatting with?","How did your @ like the place?"],
    ["Your @ can see this too, right?","Did you get to see your @ too?"],
    ["Is your @ looking over your shoulder?","Did your @ feel someone looking over their shoulder?"],
    ["Just checking. Am I speaking to your @ instead?","When were you last on speaking terms with your @?"],
    ["Is your @ the one typing?","Does your @ know how to type?"],
    ["Welcome to the conversation, and a hello to your @ as well.","I hope your @ had a good time as well."],
  ]],
  [0,devices,[
    ["I borrowed this @.","My @ broke."],
    ["My neighbor left this @ open.","I left my @ at home."],
    ["Not my @, I'm just visiting.","I didn't have a @ growing up."],
    ["I've got her @ right now.","I just got my @ back."],
    ["We have a shared @ over here.","I used to share a @."],
    ["It's the next person's turn on the @.","The @ is mine again."],
  ]],
  [1,devices,[
    ["Who has the @ now?","How fast is your @?"],
    ["Is that a public @ you're using?","Did you ever try using a @ at the library?"],
    ["Did the @ just change hands?","Did your @ come with instructions?"],
    ["I can't tell who else is on that @.","I can't tell what happened to your @."],
    ["Is someone letting you use their @?","Was your @ expensive?"],
    ["Did the previous user of the @ forget to log off?","What made you choose your current @?"],
  ]],
  [0,people,[
    ["The @ here can read this.","I wish more @ could read my work."],
    ["I've got some @ with me.","Some @ were here before."],
    ["There's a bunch of @ listening.","I like it when @ listen to my music."],
    ["I put you on loudspeaker for the @.","I was so worried about the @."],
    ["I'm showing your answers to the @.","I once showed the @ a funny little poem."],
    ["The @ are watching the live feed.","The @ really liked the show."],
  ]],
  [1,people,[
    ["Can the @ hear us?","Could all the @ hear your speech?"],
    ["Are those @ behind you still listening?","Did the @ enjoy their stay?"],
    ["I can hear the @ in the background.","How many @ were there?"],
    ["A warm welcome to all the @ in the room.","How did you welcome the @?"],
    ["The @ may be able to see my replies.","I wonder how the @ will react."],
    ["Do the @ there all have a question?","What did the @ all say?"],
  ]],
] as const;
export function interruptions() {
  const rows=[];
  let i=0;
  for(const [author,words,contrasts] of sides) for (const word of words) for(const pair of contrasts) {
    const talk=conversations[i*7%conversations.length];
    for(const [index,sentence] of pair.entries()){
      const line=sentence.replace("@",word);
      const add=(message:string)=>i%3?message+" "+line:line+" "+message;
      rows.push({file:"interruptions",label:index===0?1:0,
        user:!author?add(talk[0]):talk[0],assistant:author?add(talk[1]):talk[1]});
    }
    i++;
  }
  return rows;
}
