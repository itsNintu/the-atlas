import { expect, test } from 'bun:test';
import { Store, now } from '../src/store.ts';
import { Memory, MemoryWorker, memoryTokens } from '../src/memory.ts';
import { analyzeRecallQuery } from '../src/entity-model.ts';
import { continuityOnly, needsRecallContext } from '../src/recall-query.ts';

// Explicit synthetic decisions exercise retrieval only. No model calls.
const at = '2026-02-01T00:00:00.000Z';
function fixture() {
  const store = new Store(':memory:');
  const actor = store.authenticate(store.bootstrap('Fictional personal recall').token);
  const inputs: string[] = [];
  const inference = {
    async curate() { throw Error('No curation during recall'); },
    async embed(texts: string[]) { inputs.push(...texts); return { model: 'disabled', vectors: [] }; },
  };
  const memory = new Memory(store, inference), worker = new MemoryWorker(store, inference);
  memory.bind(actor, actor.id, 'fixture');
  let counter = 0;
  const event = (event_id: string, content: string, remove = false) => memory.event(actor, {
    client_id: 'personal', event_id, revision: remove ? 2 : 1, operation: remove ? 'delete' : 'upsert',
    agent_id: 'fixture', thread_id: 'intake', role: 'user', author_id: 'alex',
    occurred_at: at, observed_at: now(), content,
  });
  function seed(subject: string, predicate: string, object: string, entity = false, scope = 'user:alex') {
    const event_id = 'fact-' + (++counter);
    event(event_id, [subject, predicate, object].join(' '));
    const source = store.one('SELECT * FROM memory_events WHERE event_id=?', event_id);
    const id = worker.apply(source, {
      subject, predicate, object, object_entity: entity, scope, kind: 'assertion', importance: .7, confidence: .9,
      valid_from: at, valid_to: null, evidence_event_ids: [event_id],
    }, undefined, 'disabled', [scope]);
    return { id, erase: () => event(event_id, '', true) };
  }
  const recall = (query: string, overrides: Record<string, unknown> = {}) =>
    memory.recall(actor, { agent_id: 'fixture', thread_id: 'ask', query, ...overrides });
  const ids = async (query: string, overrides: Record<string, unknown> = {}) =>
    (await recall(query, overrides)).memories.map(m => m.id);
  return { seed, recall, ids, store, inputs };
}

test('a short first question takes precedence over session continuity, including under an exact one-fact budget', async () => {
  const f = fixture();
  try {
    f.seed('Alex', 'married_to', 'Esta');
    f.seed('Alex', 'lives_in', 'Harborland');
    f.seed('Alex', 'working_on', 'Map gallery restoration');
    const expected = f.seed('Spare key', 'stored_under', 'blue ceramic planter');
    const query = 'Where is the spare key?';
    const direct = await f.recall(query);
    const start = await f.recall(query, { session_start: true, token_budget: memoryTokens(direct.context) });
    expect(start.retrieval.path).toBe('query');
    expect(start.context).toBe(direct.context);
    expect(start.memories.map(m => m.id)).toEqual([expected.id]);
    const project = await f.recall('What am I working on?', { session_start: true });
    expect(project.context.split('\n')[0]).toContain('Alex | working_on | Map gallery restoration');
    for (const greeting of ['Hi!', 'Good evening.', "I'm back", 'Hey there']) {
      const result = await f.recall(greeting, { session_start: true });
      expect(result.retrieval.path).toBe('thin_start_continuity');
      expect(result.context).toContain('married_to');
      expect(result.context).not.toContain('planter');
    }
    expect(f.inputs).toEqual([query, query, 'What am I working on?']);
    expect(await f.ids('', { session_start: true })).toEqual([]);
    expect(await f.ids(query, { session_start: true, token_budget: 0 })).toEqual([]);
  } finally { f.store.close(); }
});

test('short topic changes do not inherit unrelated pet context, but pronouns resolve across whole labels', async () => {
  const f = fixture();
  try {
    f.seed('Alex', 'has_dog', 'Willow', true);
    f.seed('Willow', 'is_a', 'dog');
    const willow = f.seed('Willow', 'favorite_color', 'ochre');
    f.seed('Will', 'favorite_color', 'blue');
    f.seed('Alex', 'favorite_color', 'cyan');
    const key = f.seed('Spare key', 'stored_under', 'planter');
    const music = f.seed('Alex', 'loves', 'baroque music after a hard day');
    const prior = { recent_context: [
      { role: 'user', content: 'Tell me about Will.' },
      { role: 'assistant', content: 'We were talking about your dog Willow.' },
    ] };
    for (const [query, expected] of [['Where is the spare key?', key.id], ['What music comforts me?', music.id]]) {
      const reply = await f.recall(query, prior);
      expect(reply.memories.map(m => m.id)).toEqual([expected]);
      expect(reply.retrieval.context_messages_used).toBe(0);
      expect(f.inputs.at(-1)).toBe(query);
    }
    const follow = await f.recall('What is her favorite color?', prior);
    expect(follow.retrieval.context_messages_used).toBeGreaterThan(0);
    expect(follow.memories.map(m => m.id)).toEqual([willow.id]);
    expect(await f.ids('Tea or coffee?', prior)).toEqual([]);
  } finally { f.store.close(); }
});

for (const mutation of ['forget', 'literal'] as const) {
  test(`a ${mutation} change during packing fences a linked answer even when the relationship line did not fit`, async () => {
    const f = fixture();
    try {
      const link = f.seed('Alex', 'has_dog', 'Niko', true);
      const birthday = f.seed('Niko', 'birthday', 'May 4');
      const query = "When is my dog's birthday?";
      const full = await f.recall(query);
      const budget = memoryTokens(full.context.split('\n')[0]);
      const args = { token_budget: budget, embedding_wait_ms: 0 };
      expect(await f.ids(query, args)).toEqual([birthday.id]);
      // Lexical-only recall first yields at token packing.
      const pending = f.recall(query, args);
      if (mutation === 'forget') link.erase();
      else f.store.run('UPDATE memory_entity_targets SET entity_id=NULL WHERE memory_id=?', link.id);
      await expect(pending).rejects.toMatchObject({ code: 'memory_context_changed', retryable: true });
      expect(f.store.one('SELECT count(*) n FROM memory_recalls').n).toBe(2);
      expect(await f.ids(query, args)).toEqual([]);
    } finally { f.store.close(); }
  });
}

test('query resolution excludes machine notices before taking the two recent messages', async () => {
  const f = fixture();
  try {
    f.seed('Yan', 'birth_date', 'July 30');
    const result = await f.recall('When is his birthday?', { recent_context: [
      { role: 'assistant', content: 'You asked about Yan.' },
      { role: 'assistant', content: '[completion] automated delivery' },
      { role: 'tool', content: 'not a conversation' },
      { role: 'user', content: 'automated delivery', metadata: { display_kind: 'internal_notification' } },
    ] });
    expect(result.retrieval.context_messages_used).toBe(1);
    expect(f.inputs.at(-1)).toBe('When is his birthday?\nYou asked about Yan.');
    expect(result.context).toContain('July 30');
  } finally { f.store.close(); }
});

test('direct personal questions bind self, named people, and apostrophes without borrowing other answers', async () => {
  const f = fixture();
  try {
    const self = f.seed('Alex', 'birth_date', 'May 7');
    const mira = f.seed('Mira', 'birthday', 'April 3');
    f.seed('Mira', 'speaks', 'French');
    f.seed('Mira', 'favorite_toy', 'marbles');
    f.seed('Mira', 'allergic_to', 'nuts');
    f.seed('Mira', 'preferred_name', 'M');
    f.seed('Alex', 'preferred_dessert', 'apricot tart');
    f.seed('Alex', 'has_dog', 'Otter', true);
    const dog = f.seed('Mira', 'has_dog', 'Willow', true);
    const color = f.seed('Mira', 'favorite_color', 'indigo');
    const allergy = f.seed('Alex', 'allergic_to', 'cherries');
    const spouse = f.seed('Alex', 'married_to', 'Tara', true);
    const multi = f.seed('Ana María', 'birth_date', 'November 12');
    f.seed('María', 'birthday', 'June 19');
    const punctuated = f.seed("Jo O'Neill", 'birth_date', 'November 18');
    for (const [question, answer] of [
      ['When is my birthday?', self], ['When was I born?', self], ['How old am I?', self],
      ["What's Mira's birthday?", mira], ['When was Mira born?', mira], ['Mira’s favourite colour?', color],
      ['What am I allergic to?', allergy], ['Who am I married to?', spouse],
      ["What's the name of Mira's dog?", dog], ['When is Ana María’s birthday?', multi], ["When is Jo O'Neill's birthday?", punctuated],
    ] as const) {
      expect(await f.ids(question)).toEqual([answer.id]);
    }
    for (const question of ['What is my favorite color?', 'When is Orion’s birthday?', 'What is my preferred name?']) {
      expect(await f.ids(question)).toEqual([]);
    }
  } finally { f.store.close(); }
});

test('a pet property follows the supported same-scope typed edge and disappears immediately when it is forgotten', async () => {
  const f = fixture();
  try {
    const link = f.seed('Alex', 'has_dog', 'Otter', true);
    const birthday = f.seed('Otter', 'birthday', 'July 21');
    const toy = f.seed('Otter', 'favorite_toy', 'green ball');
    f.seed('Otter', 'birthday', 'private decoy', false, 'agent:fixture');
    f.seed('Otter', 'birthday', 'private decoy', false, 'agent:hidden');
    f.seed('Alex', 'birthday', 'March 22');
    f.seed('Mira', 'has_dog', 'Willow', true);
    f.seed('Willow', 'is_a', 'dog');
    f.seed('Willow', 'birthday', 'January 30');
    f.seed('Willow', 'favorite_toy', 'blue rope');
    const query = "When is my dog's birthday?";
    const answer = await f.recall(query);
    expect(answer.memories.map(m => m.id)).toEqual([birthday.id, link.id]);
    expect(await f.ids('What toy does my dog love?')).toEqual([toy.id, link.id]);
    link.erase();
    expect(await f.ids(query)).toEqual([]);
    expect(await f.ids("What is my dog's name?")).toEqual([]);
    expect(await f.ids('When is Otter’s birthday?')).toContain(birthday.id);
  } finally { f.store.close(); }
});

test('one hop never turns an explicit literal into an unrelated entity', async () => {
  const f = fixture();
  try {
    const cover = f.seed('Bud', 'covers_for', 'Alex', false);
    f.seed('Alex', 'is_frightened_of', 'lightning');
    f.seed('Alex', 'has_dog', 'Willow', true);
    expect(await f.ids('Who covers for Alex?')).toEqual([cover.id]);
  } finally { f.store.close(); }
});

test('query planning differentiates questions, references, and contractions', () => {
  for (const query of ['Hi, where is that key?', "What's my pet's name?", 'What is this afternoon’s forecast?', '哪种音乐让我平静？']) {
    expect(continuityOnly(query)).toBe(false);
    expect(needsRecallContext(query)).toBe(false);
  }
  for (const query of ['When did that happen?', 'What about them?', 'Why?', 'And the breed?']) expect(needsRecallContext(query)).toBe(true);
  expect(analyzeRecallQuery("What's Robin’s kitty’s name?").owner).toBe('Robin');
  expect(analyzeRecallQuery('Who am I married to?').mode).toBe('narrow');
});
