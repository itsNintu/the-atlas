import type {Condition} from "./companion-support-scope.ts";

// Being stuck planning a meal and being stuck making it are different
// requests. A list of available ingredients can continue the first one.
const meal=/^(?:breakfast|brunch|lunch|dinner|supper)$/;
export const mealPlan=/^planning (?:(?:breakfast|brunch|lunch|dinner|supper)(?: menu)?|meals)$/;
const weekday=/^(?:mon|tues|wednes|thurs|fri|satur|sun)day /;
// Preserve the weekday of a current plan for narrower refusals. An
// instruction for one dated menu cannot establish an everyday rule.
function menuPlan(subject:string,recurring=false) {
  const name=/^(?:menu for (.+)|(.+) menu)$/.exec(subject.replace(/^(?:the|my|a) /,""));
  if (!name) return;
  const occasion=name[1]??name[2];
  if (meal.test(recurring ? occasion : occasion.replace(weekday,""))) return "planning "+occasion+" menu";
}

// A menu is part of planning the meal. A cooking problem or a
// restaurant menu cannot work in reverse to activate a menu request.
export function* menuScopes(subject:string) {
  const menu=menuPlan(subject.replace(/^planning /,""));
  if (!menu) return;
  if (menu!==subject) yield menu;
  const general="planning "+menu.slice("planning ".length).replace(weekday,"");
  if (general!==menu) yield general;
  yield general.slice(0,-" menu".length);
}

// Older workers could retain the full wording of "stuck on planning
// a lunch menu". Use these alternatives only to check a refusal.
export function* earlierMenuTopics(topic:string) {
  const kind=/^planning (.+) menu$/.exec(topic)?.[1];
  if (!kind || menuPlan(kind+" menu")!==topic) return;
  yield kind+" menu";
  yield "menu for "+kind;
  for (const article of ["","the ","my ","a "]) {
    if (article) yield "planning "+article+kind+" menu";
    yield "planning "+article+"menu for "+kind;
  }
}

export function mealPlanning(words:string,recurring=false):Condition|undefined {
  const name=/^i('m| am| feel| get) (?:still |really |completely )?stuck (?:on |with )?planning (.+)$/.exec(words);
  if (!name || !recurring && name[1]===" get") return;
  const topic=meal.test(name[2]) || name[2]==="meals" ? "planning "+name[2] : menuPlan(name[2],recurring);
  if (topic) return {trigger:"stuck",topic};
}
// Check the head of each item. A rice cooker, an instruction about
// rice or a book about rice is not an inventory of ingredients.
function inventory(line:string,proposed=false) {
  const items=proposed
    ? /^(?:the only thing|all) i have in mind(?: so far)? is ([\p{L}\p{N} ,-]{2,120})$/u.exec(line)?.[1]
    : /^(?:all i(?:'ve got| have) (?:is|are)|i (?:only )?have|i've (?:only )?got) ([\p{L}\p{N} ,-]{2,120})$/u.exec(line)?.[1];
  if (!items) return false;
  const list=items.split(/, (?:and )?| and /);
  return list.length<=8 && list.every(part=>{
    const food=part.replace(/^(?:an?|some|one|two|three|[1-9]) (?:(?:bags?|cans?|tins?|bottles?|cartons?|jars?|packs?|boxes|box|cups?) of )?/,"");
    if (!/^(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(food) ||
        /\b(?:to|about|on|in|of|with|for|or|not|no|except|but|if|please|help|need|want|give|offer|ignore|skip|instead|suggest|question|advice|idea)\b/.test(food)) return false;
    const head=food.split(" ").at(-1)!;
    return /^(?:bread|rice|noodles|pasta|eggs?|fish|meat|chicken|beef|pork|cheese|yogurt|beans|chickpeas|lentils|vegetables?|greens|tofu|potato(?:es)?|tomato(?:es)?|carrots?|onions?|garlic|mustard|fruit|flour|milk|soup|leftovers|tarts?|pies?|salad|stew|curry|roast|sandwich(?:es)?|cake|pudding)$/.test(head);
  });
}

export function mealReport(first:string,detail?:string) {
  const plan=mealPlanning(first);
  const dish=detail!==undefined && inventory(detail,true);
  if (plan) return detail===undefined || dish || inventory(detail) ? plan.topic : undefined;
  // An isolated menu can be a restaurant's. Require a proposed dish
  // before treating a difficulty with it as a planning problem.
  const menu=/^i(?:'m| am| feel) (?:still |really |completely )?stuck (?:on|with) (.+)$/.exec(first);
  if (menu && dish) return menuPlan(menu[1]);
}
