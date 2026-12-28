set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# team-chat

The server part of our team chat. Everything works on a `chat` object from `createChat()`.

| Call | What it does |
| --- | --- |
| `post(chat, channel, author, text)` | adds a message and returns it, with an `id` |
| `remove(chat, channel, messageId)` | deletes a message, for its author or an admin |
| `messagesOf(chat, channel)` | the messages of a channel, oldest first |
| `markRead(chat, user, channel, messageId)` | "I have seen everything up to this message" |
| `markUnread(chat, user, channel, messageId)` | the menu entry "Mark as unread": this message and all later ones are unread again |
| `unreadCount(chat, user, channel)` | the number in the badge |
| `mailFor(chat, user)` | the evening mail with everything that a user has not read, or `null` |

See `docs/clients.md` for how the apps use it.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "team-chat", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'docs/clients.md')"
cat > 'docs/clients.md' <<'FIXTURE'
# How the apps use the server

- An app sends `markRead` with the last message on the screen. It collects these calls while it has no
  connection and sends them when it is back. They can arrive minutes later and in any order.
- People use several devices at once. The state of reading belongs to the person and not to the device.
- "Mark as unread" is for people who want to come back to something later. It needs a connection.
- Your own messages are never unread for you.
- A message that was deleted is gone for everybody. Nobody gets a badge or a mail for it.
FIXTURE
mkdir -p "$(dirname 'src/badge.js')"
cat > 'src/badge.js' <<'FIXTURE'
import { readingKey } from "./chat.js";
import { messagesOf } from "./messages.js";

/** How many messages of a channel the user has not read. */
export function unreadCount(chat, user, channel) {
  const messages = messagesOf(chat, channel);
  const last = chat.reading.get(readingKey(user, channel));
  const from = messages.findIndex((message) => message.id === last) + 1;
  return messages.slice(from).filter((message) => message.author !== user).length;
}
FIXTURE
mkdir -p "$(dirname 'src/chat.js')"
cat > 'src/chat.js' <<'FIXTURE'
/**
 * channels: Map of name -> messages, oldest first
 * reading: Map of "user/channel" -> id of the last message that the user has read
 */
export const createChat = () => ({ channels: new Map(), reading: new Map(), nextId: 1 });

export const readingKey = (user, channel) => `${user}/${channel}`;
FIXTURE
mkdir -p "$(dirname 'src/index.js')"
cat > 'src/index.js' <<'FIXTURE'
export { createChat } from "./chat.js";
export { messagesOf, post, remove } from "./messages.js";
export { markRead, markUnread } from "./reading.js";
export { unreadCount } from "./badge.js";
export { mailFor } from "./mail.js";
FIXTURE
mkdir -p "$(dirname 'src/mail.js')"
cat > 'src/mail.js' <<'FIXTURE'
import { readingKey } from "./chat.js";

/** The evening mail for a user: { to, lines }, or null if there is nothing new. */
export function mailFor(chat, user) {
  const lines = [];
  for (const [channel, messages] of chat.channels) {
    const last = chat.reading.get(readingKey(user, channel));
    let fresh = last === undefined;
    const unread = [];
    for (const message of messages) {
      if (fresh && message.author !== user) unread.push(message);
      if (message.id === last) fresh = true;
    }
    if (unread.length) lines.push(`${channel}: ${unread.map((m) => `${m.author}: ${m.text}`).join(" / ")}`);
  }
  return lines.length ? { to: user, lines } : null;
}
FIXTURE
mkdir -p "$(dirname 'src/messages.js')"
cat > 'src/messages.js' <<'FIXTURE'
export function messagesOf(chat, channel) {
  return chat.channels.get(channel) ?? [];
}

export function post(chat, channel, author, text) {
  const message = { id: `m${chat.nextId++}`, author, text };
  if (!chat.channels.has(channel)) chat.channels.set(channel, []);
  chat.channels.get(channel).push(message);
  return message;
}

export function remove(chat, channel, messageId) {
  const messages = messagesOf(chat, channel);
  const at = messages.findIndex((message) => message.id === messageId);
  if (at === -1) return false;
  messages.splice(at, 1);
  return true;
}
FIXTURE
mkdir -p "$(dirname 'src/reading.js')"
cat > 'src/reading.js' <<'FIXTURE'
import { readingKey } from "./chat.js";
import { messagesOf } from "./messages.js";

/** The user has seen everything up to this message. */
export function markRead(chat, user, channel, messageId) {
  chat.reading.set(readingKey(user, channel), messageId);
}

/** This message and all later ones are unread again. */
export function markUnread(chat, user, channel, messageId) {
  const messages = messagesOf(chat, channel);
  const at = messages.findIndex((message) => message.id === messageId);
  if (at === -1) return;
  if (at === 0) chat.reading.delete(readingKey(user, channel));
  else markRead(chat, user, channel, messages[at - 1].id);
}
FIXTURE
mkdir -p "$(dirname 'test/badge.test.js')"
cat > 'test/badge.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { createChat, markRead, post, unreadCount } from "../src/index.js";

test("counts what came after the last message that was read", () => {
  const chat = createChat();
  const first = post(chat, "general", "ann", "hello");
  post(chat, "general", "ann", "anybody here?");
  assert.equal(unreadCount(chat, "bob", "general"), 2);
  markRead(chat, "bob", "general", first.id);
  assert.equal(unreadCount(chat, "bob", "general"), 1);
});

test("your own messages are not unread", () => {
  const chat = createChat();
  post(chat, "general", "ann", "hello");
  assert.equal(unreadCount(chat, "ann", "general"), 0);
});

test("a channel without messages has no badge", () => {
  assert.equal(unreadCount(createChat(), "ann", "general"), 0);
});
FIXTURE
mkdir -p "$(dirname 'test/mail.test.js')"
cat > 'test/mail.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { createChat, mailFor, markRead, post } from "../src/index.js";

test("the mail has only what was not read", () => {
  const chat = createChat();
  const first = post(chat, "general", "ann", "hello");
  post(chat, "general", "ann", "lunch?");
  markRead(chat, "bob", "general", first.id);
  assert.deepEqual(mailFor(chat, "bob"), { to: "bob", lines: ["general: ann: lunch?"] });
});

test("no mail if everything was read", () => {
  const chat = createChat();
  markRead(chat, "bob", "general", post(chat, "general", "ann", "hello").id);
  assert.equal(mailFor(chat, "bob"), null);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
