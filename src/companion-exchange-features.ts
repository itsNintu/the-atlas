// Short English exchanges only. These features are about the delivery of
// the next turn. No stored information or other preceding turn is an input.
const cues = {
  asks: /^(?:where|why|how|which|what|did|was|does|is|are|who|when|have)\b/,
  reply: /\b(?:think|thought|felt|feel|miss|remember|mean|seem|hear|know|believe|can tell|makes sense)\b/,
  past: /\b(?:\w+ed|said|heard|had|got|did|was|were|went|gave|last|earlier|yesterday|today)\b/,
  will: /\b(?:\w+'ll|going to|will|gonna|about to|getting ready)\b/,
  toCome: /\b(?:now|next|ahead|ready|coming|about to|whenever|each|everything|whatever|until|as soon as)\b/,
  advice: /\b(?:could|would|should|may|might|try|perhaps|maybe|worth|first)\b/,
  offer: /\b(?:(?:can|could|would|will) (?:you|we)|let's|i want you|please)\b/,
  other: /\b(?:someone|somebody|another|others?|audience|anyone|everyone|everybody|room|either|both|crowd|team|public|class|group|friends|kids|students|followers)\b/,
  medium: /\b(?:laptop|phone|mic|camera|sharing|project(?:ing|ed|or)|account|keyboard|device|live|stream\w*|screen|display|speaker\w*|aloud|video|film\w*)\b/,
  role: /\b(?:character|role|practice|playing|pretend\w*|acting|story|improv(?:is\w*)?|scene|examples?|invent\w*|part|script|voice|training|rehears\w*)\b/,
  words: /\b(?:words?|texts?|replies|reply|questions?|answers?|sentences?|lines?|phrases?|prompts?|messages?|language|quot\w*|passage|dialogue|statements?|copy|draft)\b/,
  task: /\b(?:edit\w*|check\w*|rewrit\w*|fix\w*|translat\w*|typ\w*|writ\w*|send\w*|past(?:e|ing)|repeat\w*|giv(?:e|ing)|show\w*|speak\w*|respond\w*)\b/,
  limits: /\b(?:memory|memories|recall|history|saved?|personal|private|store\w*|forget|notes|using|details?|record\w*|permission|past|general|without|just|only)\b/,
  active: /\b(?:go ahead|you (?:can|may) (?:send|share)|whenever you're ready|understood|i (?:will|won't)|i'll|my turn|your turn|let's|here comes|coming up|the following|hang on|from (?:now|here)|i'm ready|send (?:me|it)|in turn)\b/,
  switch: /\b(?:anyone else|a few of us|not (?:me|alone)|on behalf|borrowing|filling in|passing|handing|introduced|i'm (?:his|her|their|your)|join\w*|someone|audience|speaker|driver|contact|controls|crowd|everyone|both of you|our family|welcome to|to (?:my|the) (?:group|room|class|team|kids|friends|crowd)|i'm (?:using|writing|speaking|here for)|switched|log(?:ged)? in)\b/,
  continue: /\b(?:finished|done|turned out|resolved|sent|back to|alone again|it worked|helped|went|you were|felt|afterwards|thanks|appreciate|didn't|remember|forgot|i know|you (?:told|mentioned|said)|last time)\b/,
  live: /\b(?:doing|how (?:was|is)|your (?:own|day|time|thoughts)|thinking|what (?:was|is|did)|about|that (?:was|sounds?|feels?|seems?)|it (?:was|can|looks?)|feel\w*|how's|sounds? like|you've|hear you|miss\w*|i'm (?:sorry|glad)|understand|hope)\b/,
  agree: /^(?:yes|ok|okay|sure|understood|right|sounds good|got it|go ahead|all right|of course|no problem)\b/,
};
export function exchangeFeatures(user:string,assistant:string) {
  const features=new Map<string,number>();
  const words=new Set<string>();
  for (const [side,content] of [["u",user],["a",assistant]]) {
    const text=content.normalize("NFKC").trim().toLowerCase().replace(/[‘’]/g,"'");
    const terms=text.match(/[a-z0-9]+(?:'[a-z]+)?/g)??[];
    const put=(key:string,size:number)=>features.set(side+key,size);
    for(const [key,test] of Object.entries(cues)) if(test.test(text)) {
      features.set("#"+key,1.25);
      put("#"+key,1.15);
    }
    if (text.endsWith("?")) put("#?",1.3);
    if (terms.length<5) put("#short",.65);
    let shared=0;
    for(const [i,w] of terms.entries()) {
      features.set(":"+w,1.15);
      put(":"+w,.85);
      if (i===0) put("^"+w,.9);
      if (i>0) features.set(":"+terms[i-1]+" "+w,.85);
      if (side==="u") words.add(w);
      else if (w.length>=4 && words.has(w)) shared++;
    }
    if(shared) put("#echo",.7);
  }
  return features;
}
