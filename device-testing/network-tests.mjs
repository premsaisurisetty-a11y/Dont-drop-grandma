/** The multiplayer checks for real people. Every one starts as NOT TESTED; only a person can change that. */
export const NETWORK_TESTS = [
  ['two', 'Two players', 'Two people, each with a device. Carry her 200 m.', 'Both see each other move, and both can save her.'],
  ['three', 'Three players', 'Three people in one game. Stand still for 10 seconds, then carry her 300 m. Say which corner is empty.', 'She stays on for most of the way. Note how far the chair leans when everybody stands still, and who feels it most.'],
  ['four', 'Four players', 'Four people in one game. Carry her 200 m.', 'Nobody is in the way of the others, and the game stays smooth.'],
  ['laptopphone', 'Laptop and phone', 'One person on a laptop, one on a phone. Swap after 5 minutes.', 'Both can keep up. Nobody is clearly worse off.'],
  ['wifis', 'Two different Wi-Fi networks', 'Public website. Two people in different Wi-Fi networks.', 'The room opens, joining works, no long stops.'],
  ['mobiledata', 'Wi-Fi and mobile data', 'Public website. One on Wi-Fi, one on mobile data with Wi-Fi switched off. Note the mobile provider.', 'The room opens, joining works, no long stops.'],
  ['dropshort', 'Short loss of internet', 'Public website. A guest switches flight mode on for 5 seconds, then off.', 'The guest is back in the same game without doing anything, or gets a clear message.'],
  ['droplong', 'Long loss of internet', 'Public website. A guest switches flight mode on for 30 seconds, then off, then joins again with the same code.', 'A bot takes the place after 15 to 20 seconds. Joining again works.'],
  ['hostleaves', 'The host leaves', 'The person who made the room closes the page.', 'The others keep playing with a new host after a short pause, from the last checkpoint. On this laptop’s own test address the room ends instead, with a clear message.'],
  ['hostoffline', 'The host loses internet', 'Public website. The person who made the room switches flight mode on.', 'After 15 to 20 seconds another player is host. The old host gets a message.'],
  ['guestleaves', 'A guest leaves', 'A guest closes the page while carrying.', 'Grandma is not lost for that reason alone, and the others are told.'],
  ['botin', 'A bot takes over', 'After a guest has left: play on for 2 minutes.', 'The bot takes a handle and really helps.'],
  ['joinlate', 'Joining in the middle', 'Somebody joins with the code while the others are playing.', 'They take over the bot’s place and can play at once.'],
  ['versions', 'Old page', 'Only after an update of the website: one person keeps the old page open and tries to join.', 'Both get a message that says to refresh the page.'],
].map(([id, name, how, expect]) => ({ id, name, how, expect }));
export const NETWORK_ANSWERS = ['NOT TESTED', 'PASS', 'FAIL'];
