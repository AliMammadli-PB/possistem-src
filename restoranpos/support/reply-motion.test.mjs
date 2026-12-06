import test from 'node:test';
import assert from 'node:assert/strict';
import { makeReplyTimeline, minimumThinkingTime } from './reply-motion.mjs';
import { openLocalConversation } from './persistent-chat.mjs';

test('reply pacing leaves a longer pause at punctuation and caps long replies', () => {
  const short = makeReplyTimeline('Salam. Necəsiniz?');
  assert.equal(short.at(0), 0);
  assert.equal(short.at(220), 6);
  assert.ok(short.at(450) > 6);
  assert.equal(short.at(1000), 17);
  const text = 'A'.repeat(1200);
  const long = makeReplyTimeline(text);
  assert.ok(long.at(4000) < 1200);
  assert.equal(long.at(10000), 1200);
});

test('local replies show thinking before publishing the full response', async () => {
  const controller = await openLocalConversation({
    api: {}, has: () => false,
    transport: async ({action}) => ({success:true,data:action==='history:load'
      ? {scope:'motion-fixture',record:{generation:'motion-generation',messages:[]}} : {}}),
  });
  const start = performance.now();
  const reply = controller.replyLocal('Məlumat', 'Hazırdır.');
  assert.equal(controller.get().thinking, true);
  assert.deepEqual(controller.get().messages.map(message=>message.author), ['me']);
  await reply;
  assert.ok(performance.now() - start >= minimumThinkingTime - 20);
  assert.equal(controller.get().thinking, false);
  assert.equal(controller.get().busy, false);
  assert.equal(controller.get().messages.at(-1).body, 'Hazırdır.');
});
