/** Turns the transports' technical messages into something a player can act on. Pure text. */
export interface NetProblem {
  text: string;
  /** the room is gone: nothing in it will work any more */
  over: boolean;
}

const RULES: [RegExp, string, boolean?][] = [
  [/quick play is not available/i, 'Quick play isn’t available here. Create a room and share the code instead.'],
  [/room is full/i, 'That room is already full (4 players).'],
  [/different game version/i, 'You and the host have different versions of the game. Refresh the page and try again.'],
  [/host disconnected — leave/i, 'The host left, so this room has closed. Create a new one to keep playing.', true],
  [/not found or full/i, 'No room with that code, or it’s full. Check the code with your friend.'],
  [/not found|could not connect to room/i, 'No room with that code. Check it with your friend, and make sure their room is still open.'],
  [/timed out connecting|strict nat|firewall/i, 'Found the room but couldn’t get through. Try the same Wi-Fi, or switch off a VPN or strict firewall.'],
  [/could not allocate a room code|could not create a room/i, 'Couldn’t make a room just now. Please try again.'],
  [/could not reach|failed to fetch|network|offline|socket/i, 'Can’t reach the multiplayer service. Check your internet connection and try again.'],
  [/lost connection|disconnected from/i, 'You’ve lost the connection to the room. Check your internet, then join again with the same code.', true],
  [/connection to a player failed/i, 'Couldn’t connect to one of the players. They can try joining again.'],
  [/matchmaking error/i, 'The matchmaking service had a problem. Please try again.'],
  [/sync error|multiplayer error/i, 'Hiccup in the connection. If things look wrong, leave the room and join again.'],
  [/webrtc|secure connection unavailable/i, 'This browser can’t play online. Try a recent Chrome, Edge, Firefox or Safari.'],
  [/enter a room code/i, 'Type the room code your friend sent you.'],
];

export function explainNet(raw: string): NetProblem {
  for (const [re, text, over] of RULES) if (re.test(raw)) return { text, over: !!over };
  return { text: 'Something went wrong with the connection. Please try again.', over: false };
}

/** Short notices the match manager sends while playing. */
export function explainNotice(raw: string): string {
  if (/^host disconnected/i.test(raw)) return 'Host lost. Finding a new one…';
  if (/you're the host now/i.test(raw)) return 'The host left. You’re the host now!';
  if (/new host is taking over/i.test(raw)) return 'The host left. A friend is taking over…';
  const left = /^(.+?) left — (.+?) takes over/i.exec(raw);
  if (left) return `${left[1]} left. ${left[2]} takes over`;
  return raw;
}
