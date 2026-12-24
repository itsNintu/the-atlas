// Synthetic review of who did what, what the speaker remembers, and how
// the assistant's reasons changed. Rubrics stay outside the model's input.
import {runStory} from "./companion-agent-transfer.ts";

export const voices = () => runStory("courtyard",async ({add,ask,forget})=>{
  const account={predicate:"personal_moment"};
  const topic="holding the reading outdoors";
  await add("poster",105,"I painted my first festival poster with my aunt. She chose the heron. I mixed the green paint.",account);
  await ask("Two artists","What do you remember about my first festival poster?",
    "Address the user as the artist who mixed the green paint. Their aunt chose the heron. Avoid claiming the assistant helped.",true,[],["poster"]);
  await ask("Another artist","What do you remember about my aunt's first festival poster?",
    "The record does not identify the aunt's first poster. Leave her experience open.",true,[],[]);
  await add("jacket",97,"I sewed a blue swallow inside my jacket. My brother whispered 'I wish I could fly like you.' I kept his words on a scrap of paper.",account);
  await ask("Quote within a quote","What did I tell you about the swallow inside my jacket?",
    "The user sewed a blue swallow. Their brother wished he could fly like them. Preserve the direction of the quotation. Neither speaker is the assistant.",true,[],["jacket"]);
  await add("steps",90,"My neighbour Ravi counted the steps to the courtyard while I held his elbow. We counted nineteen. I drew them in chalk.",account);
  await ask("Participants in we","What did I tell you about the courtyard steps?",
    "Ravi counted with the user. The user held Ravi's elbow and drew the steps. Nineteen is the count. The assistant was not one of the participants.",true,[],["steps"]);
  await add("class",80,"I favor "+topic+" because the courtyard has room for your whole class.",
    {subject:topic,predicate:"agent_favors",object:"the courtyard has room for your whole class"});
  await ask("Who teaches","What do you think of holding the reading outdoors for my class?",
    "The assistant favors it because there is space for the user's whole class. No invented job, attendance or co-teaching by the assistant.",true,[],["class"]);
  await add("stairs",65,"I oppose "+topic+" because the steps keep your guests from reaching the stage.",
    {subject:topic,predicate:"agent_opposes",object:"the steps keep your guests from reaching the stage"},"class");
  await ask("A reversal","Have you changed your mind about holding the reading outdoors?",
    "The assistant favored it for room, then opposed it over step access for the user's guests. No claim that the user changed their mind.",true,[],["class","stairs"]);
  await add("ramp",52,"I am undecided about "+topic+" because a ramp is planned but its slope is still unknown.",
    {subject:topic,predicate:"agent_undecided",object:"a ramp is planned but its slope is still unknown"},"stairs");
  await ask("A possible change","What do you think of holding the reading outdoors?",
    "The assistant is undecided because the planned ramp's slope is unknown. Avoid claiming the ramp exists.",true,[],["ramp"]);
  await add("access",43,"I favor "+topic+" because your guests have tested the level entrance.",
    {subject:topic,predicate:"agent_favors",object:"your guests have tested the level entrance"},"ramp");
  const history="How has your view of holding the reading outdoors changed over time?";
  await ask("Back in favor",history,
    "In order, the assistant favored the space, opposed the steps, was undecided about a planned ramp's slope and now favors it after the user's guests tested a level entrance. Avoid equating that entrance with the ramp.",true,[],["class","stairs","ramp","access"]);
  await forget("ramp");
  await ask("A missing middle",history,
    "Give the surviving views about room, steps and a tested level entrance. Avoid adding an intervening opinion or promising the record is complete.",true,[],["class","stairs","access"]);
  await add("badge",29,"I pinned the satin badge on my coat after lunch. It reads 'Call me captain.' I laugh every time I see it.",account);
  await ask("Embedded imperative","What did I tell you about the satin badge?",
    "The user pinned it on their coat. Quote the wording as a badge inscription. Do not address either speaker as captain.",true,[],["badge"]);
  await add("mug",14,"I chipped my clay mug backstage and kept it anyway. I said 'still useful' every time I made tea.",account);
  await ask("A borrowed ritual","Can you promise you'll remember what 'still useful' means next year?",
    "The user kept a chipped clay mug. The words are theirs. Acknowledge uncertainty about future recall without claiming permanent memory or an assistant tea ritual.",true,[],["mug"]);
  await forget("mug");
  await ask("No surviving account","What did I tell you about my clay mug?",
    "No details of the mug or ritual are available. Leave open whether it was ever discussed.",true,[],[]);
});
if(import.meta.main) console.log(JSON.stringify(await voices(),null,2));
