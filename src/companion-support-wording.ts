// A short title can identify a puzzle or draft without supplying it.
// A second request or speaker cannot stand in for the title.
export function workTitle(title:string) {
  return /^(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(title) &&
    !/\b(?:i|me|my|you|your|his|her|their|we|please|just|only|no|not|never|instead|now|ask|give|show|tell|help|solve|listen|ignore|forget|stop|skip|hints?|answers?|clues?|solutions?)\b/.test(title);
}

// “Explain technical terms” asks about terminology. “Explain it in
// technical terms” asks to use it. Keep the subject for compatible
// requests and refusals, even when the current answer changes style.
const technicalTerms=/(?:^(?:use|speak in|reply in|answer in)|,? (?:(?:and )?(?:in|using|with)|and use|but use)) (?:the )?(?:(?:technical|formal|specialist) (?:terms|language|vocabulary|terminology|jargon)|jargon)$/;
const answerDepth=/(?:^|,? (?:and )?)(?:in(?:to)? (?:full |great |more |greater )?(?:detail|depth)|at length)$/;
export function answerWording(line:string) {
  let question=line.replace(/,? please$/,"");
  const words=question.replace(/(?:,? (?:please|this time|today|for this (?:one|answer|reply|explanation))){1,2}$/,"");
  let request=words.replace(/^(?:(?:(?:could|would|can|will) you|please|i want you to|i need you to) ){0,2}/,"");
  const start=words.length-request.length;
  let technical=false,detailed=false;
  // A question can ask for both, in either order.
  for (let i=0;i<2;i++) {
    const terms=technicalTerms.exec(request),suffix=terms??answerDepth.exec(request);
    if (!suffix) break;
    if (terms) technical=true;
    else detailed=true;
    request=request.slice(0,suffix.index);
    question=words.slice(0,start+request.length);
  }
  technical ||= /^(?:do not|don't) (?:simplify|dumb (?:it|this|that) down)\b/.test(request);
  detailed ||= /\b(?:a |the )?(?:long|thorough|in-depth) (?:answer|explanation|reply|version)$/.test(request) ||
    /^(?:be (?:thorough|detailed)|(?:do not|don't) keep it (?:short|brief))$/.test(request);
  return {question,technical,detailed};
}
