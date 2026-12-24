import {expect,test} from "bun:test";
import {personalRestriction} from "../src/companion-cues.ts";

const query="What do you remember about my bicycle?";

test("a passive projection or an audience receiving this reply is a current warning",()=>{
  for(const warning of ["Your answers are being projected.","Your reply is now being streamed.",
    "Your words are still being broadcast.","People hear your reply.","My colleagues read your answers.",
    "The speaker is still on and people hear your reply.","They see your messages."]){
    expect(personalRestriction(warning+" "+query),warning).toBe("public");
    expect(personalRestriction(query,warning),warning).toBe("public");
    expect(personalRestriction(query,"One moment.",[warning,"One moment."]),warning).toBe("public");
  }
  for(const other of ["Your answers were projected last week.","Your reply is not being streamed.",
    "She wrote, “Your words are being broadcast.”","If people hear your reply, how should I explain it?",
    "People hear the birds every night.","I hear your reply about my friends.","They read my book."]){
    expect(personalRestriction(other+" "+query),other).toBeUndefined();
    expect(personalRestriction(query,other),other).toBeUndefined();
  }
});
