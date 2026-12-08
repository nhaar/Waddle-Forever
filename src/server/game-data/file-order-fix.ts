/**
 * Groups of file that the functionality depends on the order they are served.
 * This fixes race condition bugs for specific file groups
 * */
export const GROUPS_TO_SERVE_IN_ORDER: Array<Set<String>> = [
  new Set([
    'play/v2/games/quests/q11/common/rooms/maze.swf',
    'play/v2/games/quests/q11/common/rooms/mazePopcorn.swf',
    'play/v2/games/quests/q11/common/rooms/mazeEnd.swf',
    'play/v2/games/quests/q11/common/rooms/mazeRiver.swf'
  ])
];
