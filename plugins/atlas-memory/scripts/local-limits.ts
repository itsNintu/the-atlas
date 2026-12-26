// A few explicit directions in other languages. Each pattern consumes the
// whole, unquoted sentence. @ stands for this language's conversational
// object. Keep the negation with its verb. “Don't delete” and “don't
// forget” must never be read as requests to stop recording.
function forms(object:string, read:string, pause:string, erase:string) {
  function bind(pattern:string) {
    return new RegExp(("^(?:"+pattern.replaceAll("@","(?:"+object+")")+")$").normalize("NFKC"),"u");
  }
  return {read:bind(read),pause:bind(pause),erase:bind(erase)};
}

// Bind only these source constants. NFKC matches the speaker normalization
// even for the Thai vowel in จำ, which decomposes into two code points.
const directions=[
  forms("(?:esta|nuestra) conversación|(?:este|nuestro) chat|(?:mis|los) mensajes(?: anteriores)?|nuestras conversaciones(?: anteriores)?|(?:mi|nuestro) historial(?: de chat)?|lo que te (?:conté|dije|digo|acabo de decir|he contado|he dicho)(?: antes)?",
    "(?:no (?:uses|consultes|te bases en)|responde sin usar) @",
    "(?:prefiero que )?no (?:guardes|registres|recuerdes|memorices) (?:@|esto|nada de esto)(?: en tu memoria)?",
    "(?:borra|elimina|olvida) (?:todo )?@(?: de tu memoria)?"),
  forms("(?:esta|nossa) conversa|(?:este|nosso) chat|nossas conversas(?: anteriores)?|(?:o )?(?:meu|nosso) histórico(?: de conversas)?|o que (?:eu )?te disse",
    "não (?:use|consulte) @",
    "não (?:guarde|salve|registre) (?:@|isso|nada (?:disso|do que eu disser))",
    "(?:apague|exclua|esqueça) @(?: da sua memória)?"),
  forms("cette (?:conversation|discussion)|nos (?:anciens )?(?:messages|conversations|discussions)(?: précédentes)?|l'historique de nos conversations|ce que je (?:t'ai dit(?: avant)?|viens de dire)",
    "(?:n'utilise pas|ne tiens pas compte de|réponds sans utiliser) @",
    "(?:(?:(?:n')?enregistre|(?:ne )?(?:garde|mémorise)) pas (?:@|ça)(?: en mémoire)?|n'enregistre rien de ce que je vais te dire)",
    "(?:efface|supprime|oublie) @"),
  forms("(?:diesen|unseren) (?:chat|chatverlauf)|unsere (?:alten |früheren )?(?:chats|gespräche)|was ich dir (?:gerade gesagt habe|jetzt erzähle)",
    "(?:(?:nutz|benutz)e? nicht|bezieh dich nicht auf) @|lass @ außen vor",
    "(?:speicher(?:e)?|merk(?:e)? dir) (?:@|das) nicht|speicher(?:e)? nicht, @",
    "(?:vergiss|lösch(?:e)?),? @"),
  forms("(?:我们)?(?:之前|以前|过去)的(?:聊天记录|对话)|(?:这段|这次|我们的)(?:聊天|对话)|这些话|我的(?:聊天记录|信息)|我刚才说的话|接下来的话",
    "(?:别|不要)(?:使用|用|参考|提起)@",
    "(?:@请?(?:别|不要)(?:保存|记住|记录|存下来)|(?:别|不要)(?:保存|记住|记录)@)",
    "(?:把@(?:删掉|删除)|(?:删除|删掉|忘掉|忘记)@)吧?"),
  forms("(?:今回|今|前|過去)の(?:話|会話|チャット)|この(?:話|会話|チャット)|今言ったこと",
    "@(?:に(?:は)?|を|は)(?:使わ|触れ|参照し)ないで(?:ください|ね)?",
    "(?:@|これ)(?:を|は)?(?:保存し|記録し|覚え)ないで(?:ください|ほしい|ね)?",
    "@(?:を|は)?(?:忘れ|消し|削除し)て(?:ください|ほしい|ね)?"),
  forms("(?:แชต|แชท|บทสนทนา|ประวัติแชต|ประวัติแชท|เรื่อง)(?:เก่า|ก่อนหน้านี้|นี้|ของเรา)",
    "(?:อย่า|ไม่ต้อง)(?:ใช้@|เอา@มาใช้)",
    "(?:อย่า|ไม่ต้อง)(?:บันทึก|จำ|เก็บ)@(?:ไว้)?",
    "(?:ลบ|ลืม)@"),
];

// This prefilter skips the per-sentence checks on ordinary English.
// It never decides whether to withhold or pause by itself.
export const possibleLocal=/[^\x00-\x7f]|\b(?:no|responde|olvida|borra|elimina|apague|exclua|ne|utilise|garde|enregistre|efface|oublie|supprime|nicht|vergiss|lass)\b/;
// Allow a courtesy marker before or after the request. A report or
// instruction to edit some text should fail the whole sentence check.
const polite=/^(?:(?:por favor|porfa|s'il (?:te|vous) plaît|stp|svp|bitte),? |请|ช่วย)|,? (?:por favor|porfa|s'il (?:te|vous) plaît|stp|svp|bitte)$|(?:นะ|ให้หน่อย|หน่อย)(?:ครับ|คะ|ค่ะ)?$/g;
const once=/^(?:(?:para esta (?:respuesta|pregunta)|pour cette réponse|für diese antwort),? |この質問には|回答这个问题时,?)/;
export function localDirection(sentence:string) {
  if (sentence.length>240) return;
  const text=sentence.replace(/^(?:actually,|for privacy[:,]) /,"").replace(polite,"");
  const s=text.replace(once,"").replace(polite,"").replace(/^(vergiss|lösch(?:e)?|speicher(?:e)?|merk(?:e)? dir) bitte\b/,"$1");
  for(const d of directions) {
    if(d.read.test(s)) return once.test(text) ? "once" : "history";
    if(d.pause.test(s)) return "settings";
    if(d.erase.test(s)) return "erase";
  }
}
