// Programmed test responses only. Always listen on ephemeral loopback.
// These are the only synthetic utterances allowed to produce a claim.
const answers=new Map<string,[string,string,string]>([
  ["I always prefer bergamot tea for breakfast.",["Alex","breakfast_tea_preference","bergamot tea"]],
  ["The Willow project uses the juniper palette.",["Willow project","color_palette","juniper palette"]],
  ["For my Willow project I use the juniper color palette.",["Willow project","color_palette","juniper palette"]],
  ["I chose marigold glazing for my private Pomelo project.",["Pomelo","glazing","marigold glazing"]],
  ["Correction to my breakfast tea preference. My earlier mention of bergamot was a mistake. I always prefer jasmine tea.",
    ["Alex","breakfast_tea_preference","jasmine tea"]],
  ["My earlier statement was mistaken. I prefer jasmine tea for breakfast.",["Alex","breakfast_tea_preference","jasmine tea"]],
  ["I take breakfast at nine.",["Alex","breakfast_time","09:00"]],
]);

// Opt in only for the local Worker rehearsal. Other fixtures keep the
// original allowlist and cannot infer an episode from this message.
export const workerSupportRequest="When I’m nervous, please listen first.";
export function syntheticProviders(companion=false,broker?:(req:Request)=>Promise<Response>){
  const calls:string[]=[],phases:string[]=[];
  let outcome="respond";
  const sink=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
    const path=new URL(req.url).pathname;
    if(broker&&path.startsWith("/atlas/"))return broker(req);
    const body=await req.json() as any;
    calls.push(path);
    const credential=path==="/jev"?"local-jev-fixture":"local-fixture";
    if(req.method!=="POST"||req.headers.get("authorization")!=="Bearer "+credential||
       JSON.stringify(body).includes("test-forbidden-machine-content")){
      phases.push("rejected");
      return new Response(null,{status:403});
    }
    if(outcome==="hold"||outcome==="responses_hold"&&path==="/v1/responses")
      return new Response("sensitive-test-do-not-print",{status:429,headers:{"Retry-After":"90"}});
    const usage={input_tokens:1,output_tokens:1};
    if(path==="/jev"){
      const names=Object.keys(body.questions.decision.criteria);
      const phase=names.includes("session_context")?"admission":names.includes("irrelevant")?"relationship":"area";
      const episode=companion && body.state?.companion_curation===true &&
        body.state?.latest?.content===workerSupportRequest;
      const choice=names.includes("session_context")&&!episode&&!answers.has(body.state?.latest?.content)
        ?"session_context":names[0]!;
      phases.push(choice);
      const model=outcome==="wrong_"+phase+"_model"?"sensitive-test-do-not-print":body.model;
      return Response.json({model,usage:outcome==="missing_usage"?undefined:usage,answers:{decision:{type:"choice",confidence:1,choice,
        probabilities:Object.fromEntries(names.map(k=>[k,Number(k===choice)]))}}});
    }
    if(req.headers.get("openai-project")!=="proj_fixture")return new Response(null,{status:403});
    if(path==="/v1/embeddings"){
      phases.push("embedding");
      if(outcome==="slow_embedding")await new Promise<void>(resolve=>{
        const timer=setTimeout(resolve,2200);
        req.signal.addEventListener("abort",()=>{clearTimeout(timer);resolve()},{once:true});
      });
      const model=outcome==="wrong_query_model"&&body.input[0].endsWith("?")?"sensitive-test-do-not-print":body.model;
      return Response.json({model,data:body.input.map((text:string,index:number)=>{
        const slot=/tea|bergamot|jasmine/i.test(text)?0:/juniper|willow/i.test(text)?1:/glazing|marigold/i.test(text)?2:3;
        const embedding=[0,1,2,3].map(i=>Number(i===slot));
        if(outcome==="different_query_dimensions"&&text.endsWith("?")||
           outcome==="different_index_dimensions"&&text.includes("marigold glazing"))embedding.push(0);
        return {index,embedding};
      })});
    }
    if(path!=="/v1/responses"||body.store!==false||body.tools?.length!==0)return new Response(null,{status:400});
    const msg=body.input[0].content[0].text;
    const input=JSON.parse(msg.slice(msg.indexOf("\n")+1));
    phases.push(input.phase??"extract");
    let data:any;
    if(input.phase==="answer"){
      const rows=input.context?JSON.parse(input.context.split("\n")[2]):[];
      data={answer:outcome==="incorrect"?"sensitive-test-do-not-print":rows.map((r:any)=>r.fact.split(" (never-true")[0]).join(" "),
        memory_ids:rows.map((r:any)=>r.id),speaker:rows[0]?.source.speaker??null,abstained:!rows.length};
    }else if(input.phase==="identity"){
      data={identity:{subject:input.incoming[0].subject,object:input.incoming[0].object,entity_aliases:[]}};
    }else if(input.phase==="reconcile"){
      data={assessments:input.candidates.map((c:any)=>({id:c.id,
        disposition:input.incoming[0].object==="jasmine tea"&&c.object==="bergamot tea"?"correction":"unaffected"}))};
    }else if(companion && input.event.content===workerSupportRequest){
      const e=input.event;
      if(e.role!=="user"||e.author_id!=="alex"||JSON.stringify(input.allowed_scopes)!=='["agent:manual"]')
        return new Response(null,{status:400});
      data={decisions:[{kind:"episode",subject:"speaker",predicate:"support_preference",object:workerSupportRequest,
        object_entity:false,scope:"agent:manual",valid_from:e.occurred_at,valid_to:null,
        confidence:.95,importance:.9,evidence_event_ids:[e.event_id]}]};
    }else{
      const e=input.event;
      const fields=answers.get(e.content);
      if(!fields||e.role!=="user")return new Response(null,{status:400});
      const [subject,predicate,object]=fields;
      data={decisions:[{subject,predicate,object,scope:input.allowed_scopes.includes("user:alex")?"user:alex":input.allowed_scopes[0],
        kind:"assertion",valid_from:e.occurred_at,valid_to:null,confidence:.95,importance:.9,evidence_event_ids:[e.event_id]}]};
    }
    return Response.json({model:body.model,status:"completed",usage,output:[
      {type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(data)}]}]});
  }});
  return {sink,calls,phases,set:(v:string)=>{outcome=v}};
}
