// Request inspection belongs to synthetic homes only. This loopback responder
// implements the small streaming surface exercised by the installed AIAgent.
export function hermesResponder(sampleFile?:string){
  const calls:any[]=[];
  const sink=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
    if(new URL(req.url).pathname!=="/v1/chat/completions")return new Response(null,{status:404});
    const body=await req.json() as any;
    calls.push(body);
    const read=sampleFile&&calls.length===1&&body.tools?.some((t:any)=>t.function?.name==="read_file");
    const tool={type:"function",id:"call_local",function:{name:"read_file",arguments:JSON.stringify({path:sampleFile})}};
    const message=read?{role:"assistant",content:null,tool_calls:[tool]}:{role:"assistant",content:"Synthetic loopback answer."};
    const finish_reason=read?"tool_calls":"stop";
    const header={id:"chatcmpl-local"+calls.length,model:body.model,created:Math.floor(Date.now()/1000)};
    if(body.stream){
      const stream=[{delta:read?{role:"assistant",tool_calls:[{...tool,index:0}]}:message,finish_reason:null},{delta:{},finish_reason}].map(v=>
        "data: "+JSON.stringify({...header,object:"chat.completion.chunk",choices:[{index:0,...v}]})+"\n\n");
      return new Response(stream.join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
    }
    return Response.json({...header,object:"chat.completion",choices:[{index:0,message,finish_reason}],
      usage:{prompt_tokens:10,completion_tokens:4,total_tokens:14}});
  }});
  return {calls,sink};
}
