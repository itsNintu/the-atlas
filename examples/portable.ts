// A tiny independent host. The caller owns the authenticated input boundary.
// Store stable native IDs in the host, never generate an ID from prompt text.
import { Client } from "../plugins/atlas-memory/scripts/client.ts";
import { loadCredential } from "../plugins/atlas-memory/scripts/wire.ts";
import { stdin } from "../plugins/atlas-memory/scripts/wire.ts";

const [file,state]=process.argv.slice(2);
const {session,id,text,at}=await stdin();
const client=new Client(loadCredential(file,"portable"),state);
try{
  const capture=client.capture({producer:"owner_input",session,source:id,text,occurred_at:at,visibility:"shared"});
  const input:{role:"user";content:string}[]=[];
  if(capture==="captured"||capture==="duplicate"){
    const packet=await client.recall({session,turn:id,query:text});
    await client.emit(session,packet,content=>input.push({role:"user",content}));
    if(input.length&&packet.recall_id)client.injected(session,id,packet.recall_id);
  }
  input.push({role:"user",content:text});
  // An actual host passes input to its model here. This example returns only counts.
  console.log(JSON.stringify({capture,context_injected:input.length===2,delivered:await client.box.flush()}));
} finally{client.close()}
