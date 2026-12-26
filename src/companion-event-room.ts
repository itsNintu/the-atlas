import {type Check,completeReport,disavowed,plainObject,unresolved,unspecified} from "./companion-event-actions.ts";
import {completed} from "./companion-questions.ts";

// A building, an unnamed room or a piece of furniture alone leaves
// the room open. A location can include a fixture in a named room.
const room=/^(?:[\p{L}-]+ ){0,2}(?:kitchen|pantry|hall|hallway|lounge|study|den|office|attic|loft|cellar|basement|garage|studio|library|laundry|workshop|foyer|lobby|nursery|parlou?r|conservatory|bedroom|bathroom|cloakroom|playroom|darkroom|sunroom|classroom|boardroom|ballroom|restroom|mudroom|workroom|[\p{L}-]+ room)$/u;
const numbered=/^room (?:number )?(?:[a-z]?\d{1,5}[a-z]?|[a-z]|one|two|three|four|five|six|seven|eight|nine|ten)$/;
const owner=/^(?:(?:my|our|the) )?[\p{L}-]+'s |^(?:my|our|his|her|their) /u;
const fixture=/ (?:sink|floor|ceiling|wall|rug|carpet|table|counter|cupboard|drawer|cabinet|wardrobe|dresser|shelf|window|windowsill|radiator|closet|bed)$/;
function namedRoom(phrase:string) {
  const label=phrase.replace(owner,"").replace(/^(?:the|an?) /,"");
  if (numbered.test(label) || label==="room" && owner.test(phrase)) return true;
  if (/^(?:(?:old|new|big|small|large|tiny|empty|plain|dark|bright) ){1,2}room$/.test(label)) return false;
  if (/^room (?:upstairs|downstairs|(?:next to|beside|opposite|above|below|behind|with) (?:the|an?) [\p{L}-]+(?: [\p{L}-]+)?)$/u.test(label)) return true;
  return room.test(label) && !/\b(?:same|other|another|different|unknown|unspecified|some|any|every|one|no|this|that|in|on|by|near|outside|from|of|and|or|into|behind|the|a|an)\b/.test(label);
}

const position=/^(in|inside|under|beneath|behind|on|above|beside|near|at) /;
const boundary=/, | (?:and|but|when|while|then|because|after|before|during|so) /;
const physical=/\b(?:drawer|box|case|cupboard|closet|wardrobe|bag|trunk|pocket|basket|shelf|bench|desk|bureau|dresser|cabinet|sofa|couch|table|chair|counter|piano|sink|radiator|rug|carpet|bed|wall|window|door|floor|hotel|house|flat|apartment)$/;
function located(text:string,scene?:string) {
  // "In the kitchen" can precede or follow a more precise location.
  // Do not infer a room from a picture or another action on the item.
  const place=text.split(boundary,1)[0];
  const parts=place ? place.split(/ (?=(?:in|inside|under|beneath|behind|on|at) )/) : [];
  if (scene) parts.unshift(scene);
  if (parts.length>3) return false;
  let rooms=0;
  for (const part of parts) {
    const prep=position.exec(part);
    if (!prep) return false;
    const label=part.slice(prep[0].length);
    if (/^(?:in|inside)$/.test(prep[1]) && namedRoom(label) ||
        fixture.test(label) && namedRoom(label.replace(fixture,""))) rooms++;
    else if (!physical.test(label) || !plainObject(label.replace(/^(?:the|an?|my|our) /,"")) ||
        /\b(?:who|which|that|someone|was|were|from|other|another|or)\b/.test(label)) return false;
  }
  return rooms===1;
}

// A simple object may itself hold the detail that distinguishes it.
// "A box with my medals" can also be "my medals in a box".
function noun(phrase:string) {
  const n=/^(the|my|our|an?) (.+)$/.exec(phrase);
  if (!n || !plainObject(n[2]) || unspecified.test(n[2])) return;
  const article=n[1]==="my" || n[1]==="our" ? n[1] : "(?:the|an?|my|our)";
  return article+" (?:(?!(?:in|for|on|from|with|the|my|our|and|or|at|of|by|other|another|different|second|toy|fake|replica) )[\\p{L}-]+ ){0,2}"+n[2];
}
const question=/^(?:(in|inside) )?(?:which|what) room did (i|we|(?:(?:my|our) )?[\p{L}-]+ and i) (find|discover|locate|see|spot|notice|recover|hide|leave|put|place|keep|store|stash|hang|paint|draw|build|make|repair|fix) (.+)$/u;
export function roomEvidence(request:string,q:string):Check|undefined {
  const ask=question.exec(q);
  if (!ask || !ask[1] && !/ (?:in|inside)$/.test(ask[4])) return;
  const [,front,actor,verb,rest]=ask;
  // Normalizing the request strips both reminders and fronted settings.
  // Only the reminder is optional in the supporting account.
  const setting=/^[^,]+, /.exec(request)?.[0]??"";
  const [thing,detail,extra]=(front ? rest : rest.replace(/ (?:in|inside)$/,"")).split(/ (?:with|containing) /);
  const item=noun(thing),content=detail && noun(detail);
  if (!item || extra!==undefined || detail!==undefined && !content) return;
  const target=content ? "(?:"+item+" (?:with|containing) "+content+"(?: in it| inside(?=$))?|"+content+" (?:in|inside) "+item+")" : item;
  const object=new RegExp("^"+target+"(?=$| )","u");
  const joint=actor.endsWith(" and i");
  const who="("+actor+(joint?"|we":"")+")";
  const action=new RegExp("^(?:((?:in|inside) .+?),? )?"+who+" (?:finally |just |then |had )?([a-z]+) (.+)$","u");
  const intro=new RegExp("^(?:(?:before|after|during|at) the [\\p{L}-]+,? )?"+actor+" (.+)$","u");
  const sameAction=(did:string)=>completed(verb,did) ||
    /^(?:find|discover|locate)$/.test(verb) && /^(?:found|discovered|located)$/.test(did) ||
    /^(?:see|spot|notice)$/.test(verb) && /^(?:saw|spotted|noticed)$/.test(did);
  // "We" must have a clear antecedent in the same report. A conversation
  // with someone else does not establish who took part in the next event.
  const together=/^(?:were (?:in|inside)|(?:cleared(?: out)?|cleaned|searched|sorted|packed|unpacked|emptied|opened|explored) (?:the|an?|my|our)) /;
  const during=/^(i|we) (?:(?:was|were) ((?:in|inside) .+?)|laughed|cheered|cried|smiled|gasped) when (?=\1 )/;
  const matches:Check=(lines,passage)=>{
    if (lines.length>3 || !completeReport(lines,passage) || lines.some(s=>unresolved.test(s) ||
        disavowed.test(s) || /\b(?:actually|correction|or|rather than|forget|misremembered|i meant|a mistake|a joke|dreaming|woke up)\b/.test(s))) return false;
    return lines.filter((line,i)=>{
      const fronted=line.startsWith(setting);
      if (fronted) line=line.slice(setting.length);
      const previous=intro.exec(lines[i-1]??"")?.[1];
      const here=during.exec(line);
      const event=action.exec(line.slice(here?.[0].length??0));
      if (!event) return false;
      const [,place,speaker,did,body]=event;
      if (joint && speaker==="we" && (!previous || !together.test(previous) ||
          /\b(?:and|or|with|but|she|he|they)\b/.test(previous))) return false;
      if (!sameAction(did)) return false;
      const subject=object.exec(body)?.[0];
      if (!subject) return false;
      let tail=body.slice(subject.length).trim();
      if (!fronted) {
        const suffix=" "+setting.slice(0,-2);
        if (!tail.endsWith(suffix)) return false;
        tail=tail.slice(0,-suffix.length);
        if (boundary.test(tail)) return false;
      }
      const following=lines[i+1]??"";
      const repeat=/\b(?:i|we) ([a-z]+) (?:it|them)\b/.exec(following);
      if (tail.split(" ").some(sameAction) || repeat && sameAction(repeat[1])) return false;
      const next=/^(it was|they were) (.+)$/.exec(following);
      const scene=place??here?.[2];
      if (next && !position.test(next[2]) && namedRoom(next[2])) return false;
      if (next && located(next[2])) return !tail && !scene && !content &&
        (next[1]==="they were")===/(?<!s)s$/.test(thing) && !/,|\b(?:after|before|later|earlier)\b/.test(next[2]);
      if (scene) return located(tail,scene);
      if (located(tail)) return true;
      // A preceding room may locate a fixture but cannot replace a
      // different location named on the action itself.
      const prior=/^(?:was|were) ((?:in|inside) .+)$/.exec(previous??"");
      return !!prior && !/\b(?:at|hotel|house|flat|apartment)\b/.test(tail) && located(tail,prior[1]);
    }).length===1;
  };
  matches.completeEvent=true;
  return matches;
}
