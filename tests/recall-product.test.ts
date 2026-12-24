import { expect, test } from 'bun:test';
import { assistant, at, companionFixture } from './companion-fixture.ts';
import { memoryTokens } from '../src/memory.ts';

function fixture() {
  const f = companionFixture();
  const put = (id: string, subject: string, predicate: string, object: string, text?: string, options = {}) =>
    f.seed(id, at(2), text ?? subject + "'s " + predicate.replaceAll('_', ' ') + ' is ' + object + '.', {
      kind: 'assertion', subject, predicate, object,
    }, options);
  const read = (query: string, opts = {}, day = 20) => f.recall(query, at(day), {
    unverified_speaker: false, companion_details: true, ...opts,
  });
  const ids = async (...args: Parameters<typeof read>) =>
    (await read(...args)).memories.map(m => m.supports[0].event_id);
  return { ...f, put, read, ids };
}

test('item and feature stay bound to the full recipient and the owner’s own words', async () => {
  const f = fixture();
  try {
    const who = "Ari Vale O'Neil";
    const gift = 'I’m bringing a box of oat crackers for Ari Vale O’Neil. Which flavour do they like?';
    const favor = 'Ari Vale O’Neil is helping me practice, so I’m buying them some oat crackers. What flavor would they like?';
    const direct = "Which flavor of oat crackers does Ari Vale O'Neil prefer?";
    f.put('first', 'Ari', 'favorite_oat_crackers_flavor', 'lime');
    f.put('last', "O'Neil", 'favorite_oat_crackers', 'honey');
    f.put('speaker', 'Alex', 'favorite_oat_crackers', 'lemon');
    f.put('generic', who, 'favorite_flavor', 'apple');
    f.put('other', who, 'favorite_crackers', 'mint');
    f.put('brand', who, 'favorite_oat_crackers', 'Harbor Mill');
    f.put('wrong', who, 'favorite_oat_crackers', 'orange', "Ari Vale O’Neil’s favorite oat crackers are Orange.");
    f.put('agent', who, 'favorite_oat_crackers_flavor', 'lime', undefined, assistant);
    f.put('guest', who, 'favorite_oat_crackers_flavor', 'honey', undefined, { author_id: 'visitor', thread_id: 'guest' });
    f.put('doubt', who, 'favorite_oat_crackers_flavor', 'plum',
      "Ari Vale O’Neil's favorite oat crackers flavor is plum. I was teasing.");
    f.put('quote', who, 'favorite_oat_crackers_flavor', 'rose',
      "Translate this. Ari Vale O’Neil's favorite oat crackers flavor is rose.");
    const questions = [gift, favor, direct, "Which oat crackers flavor does Ari Vale O’Neil like?", "What's Ari Vale O’Neil’s favourite flavour of oat crackers?"];
    for (const q of questions) expect(await f.ids(q), q).toEqual([]);
    f.put('plain', who, 'favorite_oat_crackers', 'lemon and pepper',
      "Ari Vale O’Neil’s favourite oat crackers are lemon and pepper. We bought some yesterday.");
    for (const q of questions) expect(await f.ids(q), q).toEqual(['plain']);
    f.put('specific', who, 'preferred_oat_crackers_flavour', 'sumac');
    for (const q of questions) expect(await f.ids(q), q).toEqual(['specific']);
    f.put('conflict', who, 'favorite_flavor_of_oat_crackers', 'smoked paprika');
    expect(await f.ids(gift)).toEqual([]);
    f.remove('conflict');
    const packet = await f.read(gift);
    expect(packet.memories.map(m => m.object)).toEqual(['sumac']);
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
    expect(await f.ids("What flavor does Ari Vale O’Neil like?")).toEqual(['generic']);
  } finally { f.store.close(); }
});

test('ambiguous purchases, mismatched pronouns and staged prompts do not license generic recall', async () => {
  const f = fixture();
  try {
    f.put('generic', 'Ada', 'favorite_flavor', 'mint');
    f.put('specific', 'Ada', 'favorite_tea', 'cinnamon');
    f.put('other', 'Jun', 'favorite_tea', 'rose');
    f.put('other-class', 'Ada', 'favorite_album', 'orange');
    f.put('shift', 'Ada', 'preferred_shift', 'evening');
    const ask = ' What flavor does she like?';
    const offer = 'I’m getting Ada some tea.';
    const controls = ['I’m getting tea for Ada and Jun.', 'I’m buying Ada and Jun some tea.',
      'I’m buying Ada some tea or coffee.', 'I’m buying Ada some tea for Jun.',
      'I’m getting Ada’s cousin some tea.', 'I’m buying Ada an album.', 'I’m buying Ada hot tea.', 'I’m getting Ada crackers.',
      'I’m bringing Ada a box of black tea.', 'I’m getting Ada some tea with sweets.',
      'Ada is covering for me, so I’m getting him some tea.', 'Can you buy Ada some tea?',
      'I’m writing a dialogue. ' + offer, 'Translate. ' + offer, 'I’m sharing my screen. ' + offer];
    for (const setup of controls) expect(await f.ids(setup + ask), setup).toEqual([]);
    expect(await f.ids('“' + offer + ask + '”')).toEqual([]);
    expect(await f.ids("Can you bring Ada tea? What's her favorite flavor?")).toEqual([]);
    expect(await f.ids(offer + ask)).toEqual(['specific']);
    expect(await f.ids("I'm getting Ada tea." + ask)).toEqual(['specific']);
    expect(await f.ids("What’s Ada's favorite album?")).toEqual(['other-class']);
    expect(await f.ids('Which shift does Ada prefer?')).toEqual(['shift']);
    expect(await f.ids('Ada is getting married. What’s her favorite flavor?')).toEqual(['generic']);
  } finally { f.store.close(); }
});

test('explicit attributes and polarity stay distinct, even for a single recipient', async () => {
  const f = fixture();
  try {
    f.put('general', 'Wèi Shao', 'favorite_color', 'violet');
    f.put('item', 'Wèi Shao', 'favorite_socks', 'orange');
    f.put('size', 'Wèi Shao', 'favorite_socks_size', 'small');
    f.put('color', 'Wèi Shao', 'favorite_socks_colour', 'gold');
    f.put('avoid', 'Wèi Shao', 'least_favorite_socks_color', 'red');
    const gift = "I'm bringing Wèi Shao a pair of socks. ";
    expect(await f.ids(gift + 'What flavor does she like?')).toEqual([]);
    expect(await f.ids(gift + 'Which colour does she like?')).toEqual(['color']);
    expect(await f.ids(gift + 'Which size does she prefer?')).toEqual(['size']);
    expect(await f.ids('Which size of socks does Wèi Shao prefer?')).toEqual(['size']);
    expect(await f.ids(gift + 'What color does she like least?')).toEqual(['avoid']);
    expect(await f.ids(gift + 'Which size does she dislike?')).toEqual([]);
    for (const opts of [{ withhold_history: true }, { token_budget: 0 },
      { conversation_scope: 'thread', thread_id: 'another' },
      { conversation_scope: 'thread', thread_id: 'another', unverified_speaker: true }]) {
      expect(await f.ids(gift + 'Which size does she prefer?', opts)).toEqual([]);
    }
  } finally { f.store.close(); }
});

test('item-specific recall rechecks revisions, effective time and source withdrawals', async () => {
  const f = fixture();
  try {
    const setup = 'Dion is working late so I’m bringing him a bottle of juice. ';
    const q = setup + 'Which flavor does he like?';
    const prior = f.put('prior', 'Dion', 'favorite_juice', 'apple');
    const update = (name: string, taste: string, type: 'state_change' | 'correction', id: string) =>
      f.seed(name, at(8), 'Dion’s favorite juice is ' + taste + '.', {
        kind: 'assertion', subject: 'Dion', predicate: 'favorite_juice', object: taste,
        change: { type, target_ids: [id] },
      });
    const current = update('current', 'cherry', 'state_change', prior.id);
    expect(await f.ids(q)).toEqual(['current']);
    expect(await f.ids(q, {}, 6)).toEqual(['prior']);
    const past = await f.read(setup + 'Which flavor did he prefer before?');
    expect(past.memories.map(m => [m.id, m.historical])).toEqual([[prior.id, true]]);
    update('fixed', 'lychee', 'correction', current.id);
    expect(await f.ids(q)).toEqual(['fixed']);
    const pending = f.read(q);
    f.remove('fixed');
    await expect(pending).rejects.toMatchObject({ code: 'memory_context_changed' });
    expect(await f.ids(q)).toEqual(['current']);
    f.remove('current');
    expect(await f.ids(q)).toEqual(['prior']);
    f.remove('prior');
    expect(await f.ids(q)).toEqual([]);
  } finally { f.store.close(); }
});

test('a granted shared attribute answers the exact named question without exposing its source dialogue', async () => {
  const f = fixture();
  try {
    f.seed('published', at(3), 'Ira’s favorite paper format is A4. My private schedule is changing.', {
      kind: 'assertion', scope: 'user:alex', subject: 'Ira', predicate: 'favorite_paper_format', object: 'A4',
    });
    const direct = 'Which paper format does Ira prefer?';
    const packet = await f.read(direct);
    expect(packet.memories.map(m => m.supports[0].event_id)).toEqual(['published']);
    expect(packet.memories[0].supports[0].excerpt).toBe('A4');
    expect(packet.agent_context).not.toContain('private schedule');
    expect(await f.ids('I’m getting Ira some paper. What format do they like?')).toEqual([]);
    const pending = f.read(direct);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'", f.actor.id);
    await expect(pending).rejects.toMatchObject({ code: 'memory_context_changed' });
    expect(await f.ids(direct)).toEqual([]);
  } finally { f.store.close(); }
});
