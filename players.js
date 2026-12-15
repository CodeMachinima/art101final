export const movementSpeeds = Object.freeze({
  monster: 1,
  receiver: 1.2,
  recorderSlowdown: 0.25,
});

export const recorderGaze = Object.freeze({
  durationMs: 10000,
  damagePerSecond: 10,
  damageIntervalMs: 1000,
  maxDistance: 26,
  maxPoseAgeMs: 250,
  angleRadians: Math.PI / 10,
});

export const playerRoles = Object.freeze({
  recorder: Object.freeze({
    name: "The Recorder",
    color: 0x55aadd,
    x: 3.35,
    z: 10.1,
  }),
  uncontrollable: Object.freeze({
    name: "The Uncontrollable",
    color: 0xd5b64e,
    x: 1.12,
    z: 9.5,
  }),
  shooter: Object.freeze({
    name: "The Shooter",
    color: 0xd46b7d,
    x: -1.12,
    z: 9.5,
  }),
  talker: Object.freeze({
    name: "The Talker",
    color: 0x56a878,
    x: -3.35,
    z: 10.1,
  }),
});

export const talkerLines = Object.freeze([
  Object.freeze({
    space: "I will not let the people hurt you.",
    hallway: "The people will never love you, not even your parents.",
  }),
  Object.freeze({
    space: "Let's stop him, guys!",
    hallway: "Look at this fucking loser!",
  }),
  Object.freeze({
    space: "Do not touch Earth.",
    hallway: "Everyone hates you, die!",
  }),
  Object.freeze({
    space: "We got this, guys!",
    hallway: "Just give up, your life is not worth it anymore.",
  }),
  Object.freeze({
    space: "We must protect the people.",
    hallway: "Just end it all man, like, what are you?",
  }),
]);

export const introSequences = Object.freeze({
  receiver: Object.freeze([
    "There is a monster at loose",
    "And he’s heading towards Earth",
    "You and your pals must stop him.",
  ]),
  monster: Object.freeze([
    "Another day at school",
    "They have come to “play with you” again",
    "Just like every other day.",
  ]),
});

export const endingSequences = Object.freeze({
  receiver: Object.freeze([
    "You did it, you stopped the monster",
    "Earth is safe once again",
    "But you questioned to yourself",
    "Did he really want to hurt Earth?",
  ]),
  monster: Object.freeze([
    "You had been carrying more than anyone knew.",
    "Someone finally heard what you were trying to say.",
    "You didn't have to carry it alone.",
    "There was still a way forward.",
  ]),
});
