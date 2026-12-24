import { expect, test } from 'bun:test';
import { assistant, at, companionFixture } from './companion-fixture.ts';
import { memoryTokens } from '../src/memory.ts';

// Synthetic assertions only. Exercise indexed retrieval and evidence lifetimes
// independently of any particular natural-language extraction provider.
function fixture() {
  const f = companionFixture();
  let serial = 0;
  const put = (person: string, predicate: string, object: string, day = 1, scope = 'user:alex') =>
    f.seed('fact-' + ++serial, at(day), [person, predicate, object].join(' '), {
      kind: 'assertion', subject: person, predicate, object, scope, importance: day === 1 ? .55 : .98,
    });
  const ids = async (query: string, ...recent: string[]) => (await f.recall(query, at(20), {
    recent_context: recent.map(content => ({ role: 'user', content })),
  })).memories.map(m => m.id);
  return { ...f, put, ids };
}

test('an attitude question matches the person and thing regardless of the polarity in the question', async () => {
  const f = fixture();
  try {
    const dislikes = f.put('Alex', 'dislikes', 'coffee');
    const likes = f.put('Mira', 'likes', 'coffee', 10);
    f.put('Alex', 'likes', 'tea', 10);
    f.put('Alex', 'bought', 'coffee', 10);
    f.put('Alex', 'likes', 'coffeemakers', 10);
    f.put('Alex', 'likes', 'coffee', 10, 'agent:hidden');
    for (const q of ['Do I like coffee?', 'Do I dislike coffee?', 'Do I still enjoy coffee?']) {
      expect(await f.ids(q)).toEqual([dislikes.id]);
    }
    expect(await f.ids('Does Mira hate coffee?')).toEqual([likes.id]);
    expect(await f.ids('Does Robin love coffee?')).toEqual([]);
    expect(await f.ids('Do I like hot coffee?')).toEqual([]);
    const other = f.put('Alex', 'enjoys', 'coffee in cakes', 11);
    expect(new Set(await f.ids('Do I like coffee?'))).toEqual(new Set([other.id, dislikes.id]));
    f.remove(other.e.event_id);
    expect(await f.ids('Do I like coffee?')).toEqual([dislikes.id]);
    expect(await f.ids('Who likes coffee?')).toContain(likes.id);
  } finally { f.store.close(); }
});

test('a generic preference can supply a variety, but a shared modifier or rejected alternative cannot',async()=>{
  const f=fixture();
  try {
    const tea=f.put("Alex","prefers","jasmine tea");
    const coat=f.put("Alex","prefers","dark blue wool coat");
    const shift=f.put("Alex","preference","Shift: mornings");
    f.put("Alex","prefers","tea sets",2);
    f.put("Alex","prefers","coffee over tea",3);
    f.put("Alex","prefers","biscuits with tea",4);
    f.put("Alex","prefers","not tea",5);
    f.put("Alex","prefers","coat hooks",6);
    f.put("Fran","prefers","white tea",7);
    for(const q of ["What tea do I prefer?","Which tea do I like?","What's my favorite tea?"])
      expect(await f.ids(q),q).toEqual([tea.id]);
    const details={unverified_speaker:false,companion_details:true};
    const teaAnswers=async()=>(await f.recall("What tea do I prefer?",at(20),details)).memories.map(m=>m.id);
    expect(await teaAnswers()).toEqual([tea.id]);
    f.remove(tea.e.event_id);
    f.put("Alex","prefers","coffee over tea",9,"agent:wren");
    expect(await teaAnswers()).toEqual([]);
    expect(await f.ids("What coat do I prefer?")).toEqual([coat.id]);
    expect(await f.ids("What is my preferred shift?")).toEqual([shift.id]);
  } finally {f.store.close();}
});

test('favorite and preferred are modifiers, not a sufficient match for a missing category', async () => {
  const f = fixture();
  try {
    const album = f.put('Alex', 'favorite_album', 'Light Years');
    const color = f.put('Alex', 'favorite_color', 'copper', 12);
    f.put('Alex', 'favorite_live_album', 'At the Pier', 12);
    const other = f.put('Mira Kent', 'preferred_album', 'Mirrors', 12);
    f.put('Kent', 'favorite_album', 'Daybreak', 12);
    f.put('Alex', 'preference', 'Prefer short updates except for design reviews', 9);
    for (const q of ['My favorite album?', 'What is my favourite album?', 'Which album do I prefer?']) {
      expect(await f.ids(q)).toEqual([album.id]);
    }
    expect(await f.ids('What is my favorite poem?')).toEqual([]);
    expect(await f.ids('What is my favourite colour?')).toEqual([color.id]);
    expect(await f.ids("What's Mira Kent’s favorite album?")).toEqual([other.id]);
    expect(await f.ids("What's Rowan Kent's favorite album?")).toEqual([]);
    expect(await f.ids('How short should my design review updates be?')).toHaveLength(1);
  } finally { f.store.close(); }
});

test('a current employer is distinct from another person’s job, plans, offers, titles and past work', async () => {
  const f = fixture();
  try {
    const prior = f.put('Alex', 'works_for', 'Old House');
    const current = f.seed('new-job', at(5), 'Alex works at the studio', {
      kind: 'assertion', subject: 'Alex', predicate: 'works_at', object: 'Studio', scope: 'user:alex',
      change: { type: 'state_change', target_ids: [prior.id] },
    });
    const title = f.put('Alex', 'job_title', 'Designer', 10);
    const mira = f.put('Mira', 'employed_by', 'Mapmakers', 11);
    f.put('Alex', 'received_offer_from', 'Archive', 12);
    f.put('Alex', 'plans_work_trial_with', 'News', 12);
    f.put('Alex', 'active_project', 'Interviews', 12);
    f.put('Kent', 'works_at', 'City Press', 13);
    for (const q of ['Where do I work?', 'Who do I work for?', 'Who is my employer?']) {
      expect(await f.ids(q)).toEqual([current.id]);
    }
    expect(await f.ids('What is my job title?')).toEqual([title.id]);
    expect(await f.ids('Where does Mira work?')).toEqual([mira.id]);
    expect(await f.ids("Who's Mira's employer?")).toEqual([mira.id]);
    expect(await f.ids('Where does Mira Kent work?')).toEqual([]);
    expect(await f.ids("Who is Rowan’s employer?")).toEqual([]);
    const old = await f.recall('Where do I work?', at(3));
    expect(old.memories.map(m => m.id)).toEqual([prior.id]);
    const previous = await f.recall('Who was my previous employer?');
    expect(previous.memories.map(m => [m.id, m.historical])).toEqual([[prior.id, true]]);
  } finally { f.store.close(); }
});

test('pronouns require a single grounded referent in the latest applicable exchange', async () => {
  const f = fixture();
  try {
    const mira = f.put('Mira', 'likes', 'coffee');
    const job = f.put('Mira', 'works_at', 'Print Studio');
    f.put('Mira', 'favorite_color', 'black');
    f.put('Lia', 'dislikes', 'coffee', 8);
    f.put('Lia', 'works_at', 'West Books', 8);
    f.put('Lia', 'favorite_color', 'ochre', 8);
    const prior = ['I visited Lia.', 'I saw Mira today.'];
    expect(await f.ids('Does she like coffee?', ...prior)).toEqual([mira.id]);
    expect(await f.ids('Where does she work?', ...prior)).toEqual([job.id]);
    for (const q of ['Does she like coffee?', 'Where does she work?', 'What is her favorite color?']) {
      expect(await f.ids(q)).toEqual([]);
      expect(await f.ids(q, 'Mira and Lia went for a walk.')).toEqual([]);
    }
    const miraKent = f.put('Mira Kent', 'birthday', '22 August');
    f.put('Kent', 'birth_date', '8 May');
    expect(await f.ids('When was she born?', 'I met Mira Kent.')).toEqual([miraKent.id]);
    expect(await f.ids('When was she born?', 'I met Mira Kent and Kent.')).toEqual([]);
    expect(await f.ids('Does she like coffee?', 'I met Mira Kent.')).toEqual([]);
    expect(await f.ids('Where does she work?', 'Mira adopted a dog.')).toEqual([job.id]);
  } finally { f.store.close(); }
});

test('what the speaker thinks stays distinct from an assistant preference and follows read grants', async () => {
  const f = fixture();
  try {
    const personal = f.put('Alex', 'dislikes', 'night buses');
    f.put('Mira', 'likes', 'night buses', 10, 'agent:wren');
    f.seed('assistant-view', at(10), 'I like night buses because I can sleep on board.', {
      subject: 'night buses', predicate: 'agent_favors', object: 'I can sleep on board',
    }, assistant);
    for (const q of ['What do I think about night buses?', 'Remind me how I feel about night buses.',
      'What is my opinion of night buses?', 'Do I like them?']) {
      expect(await f.ids(q, 'We were discussing night buses.')).toEqual([personal.id]);
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope IN ('user:alex','business:alex') AND action='read'", f.actor.id);
    expect(await f.ids('What do I think about night buses?')).toEqual([]);
    expect(await f.ids('Does Mira like night buses?')).toHaveLength(1);
  } finally { f.store.close(); }
});

test('separate current and prior preferences even when two categories are requested together', async () => {
  const f = fixture();
  try {
    const old = f.put('Alex', 'preferred_music_format', 'tape');
    const current = f.seed('new-format', at(9), 'I now prefer CDs', {
      kind: 'assertion', scope: 'user:alex', subject: 'Alex', predicate: 'preferred_music_format', object: 'CD',
      change: { type: 'state_change', target_ids: [old.id] },
    });
    const color = f.put('Alex', 'favorite_color', 'copper');
    expect(await f.ids("What's my preferred music format these days?")).toEqual([current.id]);
    expect(new Set(await f.ids('Can you remind me of my favorite color and music format?'))).toEqual(new Set([color.id, current.id]));
    const prior = await f.recall('Which music format did I prefer back then?');
    expect(prior.memories.map(m => [m.id, m.historical])).toEqual([[old.id, true]]);
    const earlier = await f.recall('Which music format do I prefer?', at(6));
    expect(earlier.memories.map(m => m.id)).toEqual([old.id]);
  } finally { f.store.close(); }
});

test('nested preferences require the exact property and a current typed relation in the same scope', async () => {
  const f = fixture();
  try {
    const edge = f.seed('marriage', at(2), 'Alex and Blake are married.', {
      kind: 'assertion', scope: 'user:alex', subject: 'Alex', predicate: 'married_to', object: 'Blake', object_entity: true,
    });
    const album = f.put('Blake', 'favorite_album', 'Sapphire');
    f.put('Alex', 'favorite_album', 'October');
    f.put('Blake', 'favorite_color', 'red', 10);
    f.put('Blake', 'job_title', 'Painter', 10, 'agent:wren');
    f.put('Plain coat', 'stored_in', 'the cupboard', 10);
    const query = 'Do you remember my spouse’s favorite album?';
    expect(await f.ids(query)).toEqual([album.id, edge.id]);
    expect(await f.ids("What is my spouse's job title?")).toEqual([]);
    expect(await f.ids('What color is the plain coat?')).toEqual([]);
    f.remove('marriage');
    expect(await f.ids(query)).toEqual([]);
  } finally { f.store.close(); }
});

test('coordinated names and a same-turn pronoun bind the people asked about', async () => {
  const f = fixture();
  try {
    const alex = f.put('Alex', 'employed_by', 'Pier Press');
    const ivy = f.put('Ivy', 'works_for', 'Amulet');
    const ivyBirth = f.put('Ivy', 'birthday', '2 May');
    const joBirth = f.put('Jo Lee', 'birth_date', '3 April');
    const favorite = f.put('Ivy', 'preferred_album', 'Memoirs');
    f.put('Lee', 'birthday', '1 June', 10);
    f.put('Lee', 'works_at', 'News', 10);
    f.put('Lee', 'favorite_album', 'Shadows', 10);
    expect(new Set(await f.ids('Where do I work, and where does Ivy work?'))).toEqual(new Set([alex.id, ivy.id]));
    expect(new Set(await f.ids('When do Ivy and Jo Lee have their birthdays?'))).toEqual(new Set([ivyBirth.id, joBirth.id]));
    expect(await f.ids('I want to surprise Ivy. What’s her favourite album?', 'Tell me about Lee.')).toEqual([favorite.id]);
    expect(await f.ids('I visited Lee and Ivy. What’s her favorite album?')).toEqual([]);
  } finally { f.store.close(); }
});

for (const deleted of ['marriage', 'pet']) {
  test('a two-edge property rechecks the omitted ' + deleted + ' source during packing', async () => {
    const f = fixture();
    try {
      const link = (id: string, subject: string, predicate: string, object: string) =>
        f.seed(id, at(1), [subject, predicate, object].join(' '), {
          subject, predicate, object, kind: 'assertion', scope: 'user:alex', object_entity: true,
        });
      const spouse = link('marriage', 'Alex', 'married_to', 'Ivy');
      const dog = link('pet', 'Ivy', 'has_dog', 'Owl');
      link('other', 'Alex', 'has_dog', 'Wren');
      f.put('Ivy', 'birth_date', '28 February', 7);
      f.put('Wren', 'birthday', '15 July', 7);
      const birth = f.put('Owl', 'birthday', '10 January');
      const q = "When is my spouse's dog's birthday?";
      expect(await f.ids("What is my spouse's dog's name?")).toEqual([dog.id, spouse.id]);
      const full = await f.recall(q);
      expect(full.memories.map(m => m.id)).toEqual([birth.id, dog.id, spouse.id]);
      const budget = { token_budget: memoryTokens(full.context.split('\n')[0]) };
      expect((await f.recall(q, at(20), budget)).memories.map(m => m.id)).toEqual([birth.id]);
      const pending = f.recall(q, at(20), budget);
      f.remove(deleted);
      await expect(pending).rejects.toMatchObject({ code: 'memory_context_changed', retryable: true });
      expect(await f.ids(q)).toEqual([]);
    } finally { f.store.close(); }
  });
}
