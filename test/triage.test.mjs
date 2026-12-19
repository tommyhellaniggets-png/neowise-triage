import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { createApp } from "../app.mjs";

const server = createApp();
const manual = { status: "manual_review", topic: null, draft: null };
const draft = "Спасибо за обращение. Уточним детали заявки.";

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
});

after(() => new Promise(resolve => server.close(resolve)));

async function post(body, expectedStatus = 200) {
  const url = `http://127.0.0.1:${server.address().port}/api/triage`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(response.status, expectedStatus, body);
  return response.json();
}

function triage(text) {
  return post(JSON.stringify({ text }));
}

test("Пустое тело, битый JSON и некорректный text дают HTTP 400", async () => {
  const invalidText = ["", " \t\n ", 42, true, null, [], {}];
  const bodies = ["", "{", "null", "[]", "{}", ...invalidText.map(text => JSON.stringify({ text }))];
  for (const body of bodies) {
    assert.deepEqual(await post(body, 400), { status: "invalid_input" }, body);
  }
});

for (const [text, topic] of [
  ["  Когда доставка?  ", "delivery"],
  ["Уточните стоимость", "pricing"],
  ["Нужна консультация", "other"],
]) {
  test(`Валидный ответ даёт тему ${topic} и черновик`, async () => {
    assert.deepEqual(await triage(text), { status: "ready", topic, draft });
  });
}

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`${marker} требует ручного разбора без темы и черновика`, async () => {
    assert.deepEqual(await triage(`Цена ${marker}`), manual);
  });
}

test("Таймаут ограничивает ожидание и не мешает следующей заявке", async () => {
  const start = performance.now();
  assert.deepEqual(await triage("[timeout]"), manual);
  const elapsed = performance.now() - start;
  // Допуск на HTTP и планировщик. Без таймаута имитатор отвечает через 1200 мс.
  assert.ok(elapsed >= 250 && elapsed < 900, `Ожидание заняло ${elapsed} мс`);
  assert.deepEqual(await triage("Цена?"), { status: "ready", topic: "pricing", draft });
});
