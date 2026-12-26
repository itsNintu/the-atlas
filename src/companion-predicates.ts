// Shared by speech validation and the evidence queries. Keep this
// list independent of the modules that build and read a packet.
export const viewpoints = {
  agent_favors: /^i(?: (?:prefer|favou?r|support|recommend|like|love|lean towards?)|(?:'d| would) (?:choose|pick|prefer|rather|go with)|(?:'m| am) (?:in favou?r of|leaning towards?)) /,
  agent_opposes: /^i(?: (?:oppose|dislike|avoid|reject|object to)|(?:'d| would) avoid|(?:'m| am) (?:against|opposed to)) /,
  agent_undecided: /^i(?:'m| am| remain| feel) (?:torn|unsure|undecided|ambivalent|uncertain|of two minds) (?:about|on|over|regarding) /,
  agent_values: /^i (?:value|care about|believe in|prioriti[sz]e) /,
};
export const viewpointPredicates = Object.keys(viewpoints);
export const personalPredicates = ["shared_experience","personal_moment"];
export const companionPredicates = [...personalPredicates, ...viewpointPredicates,"support_preference"];
