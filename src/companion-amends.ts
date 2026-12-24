// These checks use normalized, unquoted speech. An update on a family or an
// apology to a friend says little about the relationship with this assistant.
const status=/^we(?:'re| are) (?:good|okay) now\b/;
const gesture=/^(?:i(?: want|(?:'m| am) (?:ready|willing)) to make (?:amends|(?:it|things) right)|(?:i(?:'m| am) (?:really |so )?)?sorry)$/;
const pair=/^(?:(?!(?:you|ya|u|we|i|yes|okay|well)\b)(?:(?:my|our) (?:[\p{L}'-]+ ){0,2})?[\p{L}'-]+ and (?:i|me)\b|me and (?!you\b)\p{L}|(?:my|our) (?:family|team|household)\b)/u;
const report=/^(?:(?:my|our) )?(?!you\b)[\p{L}'-]+ (?:(?:said|says|told me) (?:that )?(?:he|she|they) )?(?:forgave me|forgives? me|apologi[sz]ed to me)\b/u;
const dispute=/^i (?:made up|argued|fought|spoke|talked|had (?:an argument|a fight|a falling out)|was (?:angry|upset)) with (?!you\b)/;
// Test the object of an action. “I'm sorry I blamed you for missing my
// sister's wedding” still has the listener as the recipient.
const act=/^(?:hurt(?:ing)?|upset(?:ting)?|angered|blam(?:e|ed|ing)|(?:mis)?treat(?:ed|ing)|betray(?:ed|ing)?|accus(?:e|ed|ing)|offend(?:ed|ing)?|hit(?:ting)?|ignor(?:e|ed|ing)|li(?:ed|ying) to|(?:yelled|snapped|yelling|snapping) at|(?:was|being) (?:rude|unkind|mean|cruel) to|acted (?:with|towards?)|apologi[sz]ed to|let(?:ting)?(?= .{1,48} down\b)) (?!(?:you|your|ya|u|ur)\b)/;
function namesOthers(line:string) {
  return line.split(/ *[,–—] */,8).some(part=>{
    const s=part.replace(/^(?:by we )?i mean /,"");
    const statement=s.replace(/^(?:i(?:'m| am) (?:so |really )?)?sorry /,"");
    return pair.test(s) || report.test(s) || dispute.test(s) || (statement.startsWith("i ") && act.test(statement.slice(2)));
  });
}

// An adjacent statement can identify an otherwise ambiguous “we”. Keep
// that qualification tied to the utterance even in a shorter excerpt.
export function differentPair(line:string, previous:string, next:string) {
  const update=status.test(line) && !/\b(?:you|your|between us)\b/.test(line);
  if (!gesture.test(line) && !update) return false;
  return namesOthers(previous.replace(/\s+/g," ")) || namesOthers(next);
}

// An attached qualification can change what “okay” describes. Preserve
// references to the conversation and to the addressee.
export function unrelatedStatus(clause:string,line:string) {
  if (!status.test(clause)) return false;
  if (namesOthers(line)) return true;
  const tail=clause.replace(status,"").trim() ||
    /now *[,–—] *((?:because|since|after|(?:now )?that|financially|medically|physically)\b.*)/.exec(line)?.[1];
  return !!tail && !/^(?:between us|with (?:you|each other)|after our (?:talk|chat|conversation|argument|fight|disagreement)|(?:that|because|after|since) (?:you\b|we(?:'ve| have)? (?:talked|spoke|spoken|made up))|at least$|again$)\b/.test(tail);
}

const apology=/^(i (?:(?:want|need|have) to )?apologi[sz]e|i was wrong|(?:i(?:'m| am| feel) (?:really |so )?)?sorry) (.+)$/;
export function unrelatedApology(clause:string,line:string) {
  const match=apology.exec(clause);
  if (!match) return gesture.test(clause) && namesOthers(line);
  const [,head,rest]=match;
  if (/apologi[sz]e$/.test(head) && /^to (?!you\b)/.test(rest)) return true;
  if (head==="i was wrong" && /^(?:about|on) (?!(?:you|your|us|our)\b)/.test(rest)) return true;
  if (act.test(rest.replace(/^(?:i |to |for (?:how i |what i )?)/,""))) return true;
  const main=rest.split(/ (?:when|because|after|before|while|instead of|and|but|yet) /,1)[0];
  return /^for (?:the loss of|(?:his|her|their) loss)\b/.test(main) ||
    (!/\b(?:you|your|our|us)\b/.test(main) &&
      /^(?:i (?:missed|lost|failed|forgot)|for (?:missing|losing|failing|forgetting)) (?:a|an|the|my) /.test(main));
}
